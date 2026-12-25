import { and, asc, eq, inArray, isNotNull, or } from "drizzle-orm";
import type { MeetupTimeSuggestion } from "#contracts/meetup";
import type { Database, MemberVisibility } from "#platform/api";
import { membership } from "#platform/api/schema";
import { meetup, meetupTimeSuggestion } from "./schema.js";

type Reader = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type MeetupTarget = Pick<typeof meetup.$inferSelect, "id" | "communityId" | "organizerId" | "status" | "startAt" | "proposalRevision">;

export function timeSuggestionsOpen(row: MeetupTarget, now: Date) {
  return row.status !== "cancelled" && row.startAt > now;
}

/** Sending or editing: an open upcoming Meetup, a non-organizing member, and an organizer the member can see (active, no block either way). */
export function canWriteTimeSuggestion(db: Reader, visibility: MemberVisibility, row: MeetupTarget, memberId: string, now: Date) {
  if (memberId === row.organizerId || !timeSuggestionsOpen(row, now)) return false;
  return visibility.visibleIds(db, { communityId: row.communityId, viewerId: memberId, subjectIds: [row.organizerId] }).has(row.organizerId);
}

export function memberTimeSuggestion(db: Reader, row: MeetupTarget, memberId: string) {
  return db.select().from(meetupTimeSuggestion).where(and(
    eq(meetupTimeSuggestion.communityId, row.communityId),
    eq(meetupTimeSuggestion.meetupId, row.id),
    eq(meetupTimeSuggestion.proposalRevision, row.proposalRevision),
    eq(meetupTimeSuggestion.memberId, memberId),
  )).get();
}

/** Expires all suggestions for one Meetup (on reschedule or cancellation). */
export function expireMeetupTimeSuggestions(tx: Transaction, communityId: string, meetupId: string) {
  tx.delete(meetupTimeSuggestion).where(and(
    eq(meetupTimeSuggestion.communityId, communityId),
    eq(meetupTimeSuggestion.meetupId, meetupId),
  )).run();
}

/** Expires suggestions authored by, or directed to meetups organized by, a member who lost access. */
export function expireMemberTimeSuggestions(tx: Transaction, communityId: string, membershipId: string) {
  const organized = tx.select({ id: meetup.id }).from(meetup).where(and(
    eq(meetup.communityId, communityId),
    eq(meetup.organizerId, membershipId),
  ));
  tx.delete(meetupTimeSuggestion).where(and(
    eq(meetupTimeSuggestion.communityId, communityId),
    or(
      eq(meetupTimeSuggestion.memberId, membershipId),
      inArray(meetupTimeSuggestion.meetupId, organized),
    ),
  )).run();
}

/** Expires all suggestions across every community for an account that is deleted. */
export function expireAccountTimeSuggestions(tx: Transaction, accountId: string) {
  const memberIds = tx.select({ id: membership.id }).from(membership).where(eq(membership.accountId, accountId));
  const organized = tx.select({ id: meetup.id }).from(meetup).where(inArray(meetup.organizerId, memberIds));
  tx.delete(meetupTimeSuggestion).where(or(
    inArray(meetupTimeSuggestion.memberId, memberIds),
    inArray(meetupTimeSuggestion.meetupId, organized),
  )).run();
}

/**
 * What the viewer may read of a Meetup's private time suggestions.
 * Owners and admins who did not organize the Meetup get the member view only.
 * Organizer entries include only display name and suggested start, ordered deterministically by
 * suggested start and name so no reply, reason, origin, or reply-linked timing is exposed.
 */
export function timeSuggestionsFor(
  db: Reader, visibility: MemberVisibility, row: MeetupTarget, viewerId: string, now: Date, saved: boolean,
): MeetupTimeSuggestion | null {
  if (!timeSuggestionsOpen(row, now)) return null;
  if (viewerId === row.organizerId) {
    if (!saved) return { role: "organizer", suggestions: [] };
    const rows = db.select({
      memberId: meetupTimeSuggestion.memberId,
      authorDisplayName: membership.displayName,
      startAt: meetupTimeSuggestion.startAt,
    }).from(meetupTimeSuggestion)
      .innerJoin(membership, and(
        eq(membership.communityId, meetupTimeSuggestion.communityId),
        eq(membership.id, meetupTimeSuggestion.memberId),
      ))
      .where(and(
        eq(meetupTimeSuggestion.communityId, row.communityId),
        eq(meetupTimeSuggestion.meetupId, row.id),
        eq(meetupTimeSuggestion.proposalRevision, row.proposalRevision),
        isNotNull(meetupTimeSuggestion.startAt),
      ))
      .orderBy(asc(meetupTimeSuggestion.startAt), asc(membership.displayName), asc(meetupTimeSuggestion.memberId))
      .all();
    const visible = visibility.visibleIds(db, { communityId: row.communityId, viewerId, subjectIds: rows.map(({ memberId }) => memberId) });
    const suggestions = rows.flatMap(({ memberId, authorDisplayName, startAt }) =>
      visible.has(memberId) && startAt !== null ? [{ authorDisplayName, startAt: startAt.toISOString() }] : []);
    return { role: "organizer", suggestions };
  }
  const own = saved ? memberTimeSuggestion(db, row, viewerId) : undefined;
  const canWrite = canWriteTimeSuggestion(db, visibility, row, viewerId, now);
  return {
    role: "member",
    suggestion: own?.startAt ? { startAt: own.startAt.toISOString() } : null,
    version: own?.version ?? 0,
    canWrite,
  };
}
