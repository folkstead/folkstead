import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, ne, or } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { ChangeMeetupWelcome, MeetupWelcome } from "#contracts/meetup";
import type { Database, MemberVisibility } from "#platform/api";
import { membership } from "#platform/api/schema";
import { meetupRsvp, meetupWelcomeOffer, meetupWelcomeRequest } from "./schema.js";
import type { meetup } from "./schema.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Reader = Pick<Database, "select">;
type Meetup = typeof meetup.$inferSelect;
type Request = typeof meetupWelcomeRequest.$inferSelect;

function requestScope(row: Meetup) {
  return and(eq(meetupWelcomeRequest.communityId, row.communityId), eq(meetupWelcomeRequest.meetupId, row.id));
}

function offerScope(row: Meetup) {
  return and(eq(meetupWelcomeOffer.communityId, row.communityId), eq(meetupWelcomeOffer.meetupId, row.id));
}

function participates(memberId: string) {
  return or(eq(meetupWelcomeRequest.requesterId, memberId), eq(meetupWelcomeRequest.volunteerId, memberId));
}

const activeRequests = () => inArray(meetupWelcomeRequest.status, ["pending", "accepted"]);

function beforeEnd(row: Meetup, now: Date) {
  return now.getTime() < row.startAt.getTime() + row.durationMinutes * 60_000;
}

function canOpen(row: Meetup, now: Date) {
  return row.status === "confirmed" && row.mode === "in-person" && beforeEnd(row, now);
}

function eligiblePeople(db: Reader, visibility: MemberVisibility, row: Meetup, viewerId: string, subjectIds: readonly string[]) {
  const visible = [...visibility.visibleIds(db, { communityId: row.communityId, viewerId, subjectIds })];
  if (visible.length === 0) return new Map<string, string>();
  const replies = db.select({ id: membership.id, displayName: membership.displayName }).from(meetupRsvp)
    .innerJoin(membership, and(eq(membership.communityId, meetupRsvp.communityId), eq(membership.id, meetupRsvp.memberId)))
    .where(and(
      eq(meetupRsvp.communityId, row.communityId), eq(meetupRsvp.meetupId, row.id), eq(meetupRsvp.proposalRevision, row.proposalRevision),
      eq(meetupRsvp.answer, "yes"), eq(meetupRsvp.participationMode, "in-person"), ne(meetupRsvp.memberId, row.organizerId), inArray(meetupRsvp.memberId, visible),
    )).all();
  return new Map(replies.map(({ id, displayName }) => [id, displayName]));
}

function peer(request: Request, memberId: string) {
  return request.requesterId === memberId ? request.volunteerId : request.requesterId;
}

function receivesEndedNotice(request: Request, viewerId: string) {
  if (request.status === "ended") return true;
  if (request.requesterId === viewerId) {
    return request.status === "declined" || request.status === "volunteer-withdrew" || request.status === "superseded";
  }
  return request.status === "requester-cancelled";
}

function offers(db: Reader, row: Meetup, condition?: SQL) {
  return db.select().from(meetupWelcomeOffer).where(and(offerScope(row), eq(meetupWelcomeOffer.proposalRevision, row.proposalRevision), condition));
}

/** A private projection. Terminal notices never carry a person's name or a reason access changed. */
export function welcomeFor(db: Reader, visibility: MemberVisibility, row: Meetup, viewerId: string, ownYes: boolean, now: Date): MeetupWelcome | null {
  if (viewerId === row.organizerId || !beforeEnd(row, now)) return null;
  const canParticipate = canOpen(row, now) && ownYes;
  const mine = db.select().from(meetupWelcomeRequest).where(and(requestScope(row), participates(viewerId)))
    .orderBy(asc(meetupWelcomeRequest.createdAt), asc(meetupWelcomeRequest.id)).all();
  if (!canParticipate && mine.length === 0) return null;
  const ended = mine.some((entry) => receivesEndedNotice(entry, viewerId));
  const state: MeetupWelcome = { canParticipate, volunteering: false, volunteers: [], incoming: [], greeting: null, ended };
  if (!canParticipate) return ended ? state : null;

  const currentOffers = offers(db, row).all();
  const live = mine.filter((entry) => entry.proposalRevision === row.proposalRevision && (entry.status === "pending" || entry.status === "accepted"));
  state.volunteering = currentOffers.some(({ memberId }) => memberId === viewerId);
  const eligible = eligiblePeople(db, visibility, row, viewerId, [
    ...live.map((entry) => peer(entry, viewerId)), ...currentOffers.filter(({ memberId }) => memberId !== viewerId).map(({ memberId }) => memberId),
  ]);
  for (const entry of live) {
    const membershipId = peer(entry, viewerId);
    const displayName = eligible.get(membershipId);
    if (displayName === undefined) {
      state.ended = true;
      continue;
    }
    const role = entry.requesterId === viewerId ? "requester" : "volunteer";
    if (entry.status === "accepted") state.greeting = { id: entry.id, status: "accepted", role, membershipId, displayName };
    if (entry.status === "pending") {
      if (role === "requester") state.greeting = { id: entry.id, status: "pending", role, displayName };
      else state.incoming.push({ id: entry.id, displayName });
    }
  }
  if (state.volunteering || state.greeting) return state;

  const booked = db.select({ volunteerId: meetupWelcomeRequest.volunteerId }).from(meetupWelcomeRequest)
    .where(and(requestScope(row), eq(meetupWelcomeRequest.status, "accepted"))).all();
  const unavailable = new Set(booked.map(({ volunteerId }) => volunteerId));
  for (const entry of mine) {
    if (entry.status === "declined" && entry.requesterId === viewerId && entry.proposalRevision === row.proposalRevision) unavailable.add(entry.volunteerId);
  }
  state.volunteers = currentOffers.flatMap(({ id, memberId }) => {
    const displayName = eligible.get(memberId);
    return displayName === undefined || unavailable.has(memberId) ? [] : [{ id, displayName }];
  }).sort((first, second) => first.displayName.localeCompare(second.displayName));
  return state;
}

/** Ends consent on rescheduling, cancellation, or a participant leaving their in-person Yes. */
export function endWelcome(tx: Transaction, row: Meetup, memberId?: string) {
  tx.delete(meetupWelcomeOffer).where(and(offerScope(row), memberId ? eq(meetupWelcomeOffer.memberId, memberId) : undefined)).run();
  tx.update(meetupWelcomeRequest).set({ status: "ended" }).where(and(
    requestScope(row), activeRequests(), memberId ? participates(memberId) : undefined,
  )).run();
}

function endOffer(tx: Transaction, row: Meetup, memberId: string) {
  tx.delete(meetupWelcomeOffer).where(and(offerScope(row), eq(meetupWelcomeOffer.memberId, memberId))).run();
  tx.update(meetupWelcomeRequest).set({ status: "volunteer-withdrew" }).where(and(
    requestScope(row), activeRequests(), eq(meetupWelcomeRequest.volunteerId, memberId),
  )).run();
}

/** Who sees a volunteer's offer come or go: the volunteer, and the attending members who can see them. */
function offerAudience(db: Reader, visibility: MemberVisibility, row: Meetup, volunteerId: string) {
  const attending = db.select({ memberId: meetupRsvp.memberId }).from(meetupRsvp).where(and(
    eq(meetupRsvp.communityId, row.communityId), eq(meetupRsvp.meetupId, row.id), eq(meetupRsvp.proposalRevision, row.proposalRevision),
    eq(meetupRsvp.answer, "yes"),
  )).all();
  return [volunteerId, ...eligiblePeople(db, visibility, row, volunteerId, attending.map(({ memberId }) => memberId)).keys()];
}

/**
 * Runs in the same write transaction as the operation receipt. Returns the members whose own Welcome Buddies changed, for a
 * wakeup after the commit: only the two people for a request, and the attending members who can see a volunteer whose offer
 * came or went. False conflates unavailable or private targets.
 */
export function changeWelcome(
  tx: Transaction, visibility: MemberVisibility, row: Meetup, memberId: string, input: ChangeMeetupWelcome, now: Date,
): readonly string[] | false {
  if (!canOpen(row, now) || !eligiblePeople(tx, visibility, row, memberId, [memberId]).has(memberId)) return false;
  const ownOffer = offers(tx, row, eq(meetupWelcomeOffer.memberId, memberId)).get();
  const outbound = tx.select({ id: meetupWelcomeRequest.id }).from(meetupWelcomeRequest).where(and(
    requestScope(row), activeRequests(), eq(meetupWelcomeRequest.requesterId, memberId),
  )).get();

  if (input.action === "volunteer") {
    if (outbound) return false;
    if (!ownOffer) tx.insert(meetupWelcomeOffer).values({
      id: randomUUID(), communityId: row.communityId, meetupId: row.id, memberId, proposalRevision: row.proposalRevision,
    }).run();
    return offerAudience(tx, visibility, row, memberId);
  }
  if (input.action === "stop") {
    if (!ownOffer) return false;
    endOffer(tx, row, memberId);
    return offerAudience(tx, visibility, row, memberId);
  }
  if (input.action === "request") {
    if (ownOffer || outbound) return false;
    const offer = offers(tx, row, eq(meetupWelcomeOffer.id, input.offerId)).get();
    if (!offer || offer.memberId === memberId || !eligiblePeople(tx, visibility, row, memberId, [offer.memberId]).has(offer.memberId)) return false;
    const taken = tx.select({ id: meetupWelcomeRequest.id }).from(meetupWelcomeRequest).where(and(
      requestScope(row), eq(meetupWelcomeRequest.volunteerId, offer.memberId), eq(meetupWelcomeRequest.proposalRevision, row.proposalRevision),
      or(eq(meetupWelcomeRequest.status, "accepted"), and(eq(meetupWelcomeRequest.status, "declined"), eq(meetupWelcomeRequest.requesterId, memberId))),
    )).get();
    if (taken) return false;
    tx.insert(meetupWelcomeRequest).values({
      id: randomUUID(), communityId: row.communityId, meetupId: row.id, proposalRevision: row.proposalRevision,
      volunteerId: offer.memberId, requesterId: memberId, status: "pending", createdAt: now,
    }).run();
    return [memberId, offer.memberId];
  }

  const entry = tx.select().from(meetupWelcomeRequest).where(and(
    requestScope(row), activeRequests(), participates(memberId), eq(meetupWelcomeRequest.id, input.requestId),
    eq(meetupWelcomeRequest.proposalRevision, row.proposalRevision),
  )).get();
  if (!entry || !eligiblePeople(tx, visibility, row, memberId, [peer(entry, memberId)]).has(peer(entry, memberId))) return false;
  const isVolunteer = entry.volunteerId === memberId;
  const target = and(requestScope(row), eq(meetupWelcomeRequest.id, entry.id));
  const pair = [entry.requesterId, entry.volunteerId];
  if (input.action === "cancel") {
    if (isVolunteer && entry.status === "pending") return false;
    if (isVolunteer) endOffer(tx, row, memberId);
    else tx.update(meetupWelcomeRequest).set({ status: "requester-cancelled" }).where(target).run();
    // Ending an arranged greeting changes whether others can ask this volunteer; ending a pending request does not.
    return entry.status === "accepted" ? offerAudience(tx, visibility, row, entry.volunteerId) : pair;
  }
  if (!isVolunteer || !ownOffer || entry.status !== "pending") return false;
  tx.update(meetupWelcomeRequest).set({ status: input.action === "accept" ? "accepted" : "declined" }).where(target).run();
  if (input.action === "accept") tx.update(meetupWelcomeRequest).set({ status: "superseded" }).where(and(
    requestScope(row), eq(meetupWelcomeRequest.volunteerId, memberId), eq(meetupWelcomeRequest.status, "pending"),
  )).run();
  return input.action === "accept" ? offerAudience(tx, visibility, row, memberId) : pair;
}
