import { and, eq, gt, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { isMeetupNotificationPath } from "#contracts/notification-path";
import { effectiveNotificationDetail } from "#contracts/notifications";
import type { MeetupNotificationCategory } from "#contracts/notifications";
import { blockedMemberIds } from "#direct-messages/api";
import { meetup, meetupBallot, meetupBallotOption, meetupBallotSelection, meetupRsvp } from "#meetups/api";
import { activeCommunityMember, featureEnabled } from "#platform/api";
import type { Database } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { meetupPushEvent, notificationLimit, notificationPreference } from "../db/schema/notifications.js";
import type { pushDevice } from "../db/schema/notifications.js";
import { timingSuppresses } from "./push-timing.js";

type Reader = Pick<Database, "select">;
export type MeetupPushEvent = typeof meetupPushEvent.$inferSelect;
export type MeetupPushDevice = typeof pushDevice.$inferSelect;

export const meetupCategoryFor = {
  proposed: "meetupInvitations", ballot: "meetupInvitations", confirmed: "meetupChanges", updated: "meetupChanges",
  cancelled: "meetupChanges", reply: "meetupReplies", reminder: "meetupReminders",
} satisfies Record<MeetupPushEvent["kind"], MeetupNotificationCategory>;

export function meetupReply(db: Reader, communityId: string, meetupId: string, revision: number, memberId: string) {
  return db.select({ answer: meetupRsvp.answer }).from(meetupRsvp).where(and(
    eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, meetupId),
    eq(meetupRsvp.proposalRevision, revision), eq(meetupRsvp.memberId, memberId),
  )).get()?.answer ?? null;
}

function activeActor(db: Reader, communityId: string, id: string) {
  return db.select({ name: membership.displayName }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(membership.communityId, communityId), eq(membership.id, id), activeCommunityMember())).get();
}

function currentMeetup(db: Reader, event: MeetupPushEvent, now: Date, blocked: ReadonlySet<string>) {
  const { communityId, meetupId, recipientId, kind } = event;
  if (!meetupId) return;
  const row = db.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.id, meetupId))).get();
  if (!row || (kind === "cancelled" ? row.status !== "cancelled" : row.status === "cancelled" || row.startAt <= now)) return;
  if (row.organizerId !== event.actorId && !activeActor(db, communityId, row.organizerId)) return;
  if (blocked.has(row.organizerId)) return;
  const currentRevision = event.proposalRevision === row.proposalRevision;
  if (kind === "proposed") {
    if (!currentRevision || row.status !== "proposed" || row.organizerId !== event.actorId || recipientId === row.organizerId ||
      meetupReply(db, communityId, meetupId, row.proposalRevision, recipientId) !== null) return;
  } else if (kind === "reply") {
    if (!currentRevision || recipientId !== row.organizerId || event.actorId !== row.organizerId) return;
    const eligible = (event.replyActors ?? []).filter((id) => id !== row.organizerId && !blocked.has(id));
    const reply = db.select({ id: meetupRsvp.memberId }).from(meetupRsvp)
      .innerJoin(membership, and(eq(membership.communityId, communityId), eq(membership.id, meetupRsvp.memberId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, meetupId),
        eq(meetupRsvp.proposalRevision, row.proposalRevision), inArray(meetupRsvp.memberId, eligible), isNotNull(meetupRsvp.answer), activeCommunityMember())).get();
    if (!reply) return;
  } else if (kind === "reminder") {
    if (!currentRevision || row.status !== "confirmed" || row.organizerId !== event.actorId || recipientId === row.organizerId ||
      meetupReply(db, communityId, meetupId, row.proposalRevision, recipientId) !== "yes") return;
  } else {
    if (event.meetupVersion !== row.version || (kind === "confirmed" && row.status !== "confirmed") ||
      meetupReply(db, communityId, meetupId, event.proposalRevision, recipientId) === null) return;
  }
  return { destination: row.id, subject: row.title };
}

function currentBallot(db: Reader, event: MeetupPushEvent, now: Date) {
  const { communityId, ballotId, actorId, recipientId } = event;
  if (!ballotId || recipientId === actorId) return;
  const row = db.select({ title: meetupBallot.title }).from(meetupBallot).where(and(
    eq(meetupBallot.communityId, communityId), eq(meetupBallot.id, ballotId), eq(meetupBallot.organizerId, actorId), eq(meetupBallot.status, "open"),
  )).get();
  if (!row) return;
  const future = db.select({ id: meetupBallotOption.id }).from(meetupBallotOption).where(and(
    eq(meetupBallotOption.communityId, communityId), eq(meetupBallotOption.ballotId, ballotId), gt(meetupBallotOption.startAt, now),
  )).get();
  const replied = db.select({ id: meetupBallotSelection.optionId }).from(meetupBallotSelection).where(and(
    eq(meetupBallotSelection.communityId, communityId), eq(meetupBallotSelection.ballotId, ballotId), eq(meetupBallotSelection.memberId, recipientId),
  )).get();
  if (future && !replied) return { destination: `ballots/${ballotId}`, subject: row.title };
}

export function eligibleMeetup(db: Reader, device: MeetupPushDevice, event: MeetupPushEvent, now: Date) {
  if (event.deviceId !== device.id || event.revoked || !device[meetupCategoryFor[event.kind]] ||
    event.expiresAt <= now || timingSuppresses(device, event.dueAt)) return;
  const recipient = db.select({ community, detail: notificationPreference.detail, limit: notificationLimit.detail })
    .from(membership).innerJoin(user, eq(user.id, membership.accountId)).innerJoin(community, eq(community.id, membership.communityId))
    .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
    .leftJoin(notificationLimit, eq(notificationLimit.communityId, community.id)).where(and(
      eq(membership.communityId, event.communityId), eq(membership.id, event.recipientId), eq(membership.accountId, device.accountId),
      activeCommunityMember(), or(isNull(notificationPreference.muted), eq(notificationPreference.muted, false)),
    )).get();
  if (!recipient || !featureEnabled(recipient.community, event.kind === "ballot" ? "find-a-time" : "meetups")) return;
  const actor = activeActor(db, event.communityId, event.actorId);
  if (!actor) return;
  const blocked = blockedMemberIds(db, event.communityId, event.recipientId);
  if (blocked.has(event.actorId)) return;
  const subject = event.kind === "ballot" ? currentBallot(db, event, now) : currentMeetup(db, event, now, blocked);
  if (!subject) return;
  const path = `/c/${recipient.community.slug}/meetups/${subject.destination}`;
  if (!isMeetupNotificationPath(path)) return;
  return { path, title: recipient.community.name, subject: subject.subject, kind: event.kind, actor: actor.name,
    detail: effectiveNotificationDetail(recipient.detail ?? "full", recipient.limit ?? "full") };
}

export function findMeetupAlert(db: Reader, device: MeetupPushDevice, id: string, now: Date) {
  const event = db.select().from(meetupPushEvent).where(and(eq(meetupPushEvent.id, id), eq(meetupPushEvent.deviceId, device.id))).get();
  if (event && event.dueAt <= now) return eligibleMeetup(db, device, event, now);
}

export function meetupAlert({ path, title, subject, kind, actor, detail }: NonNullable<ReturnType<typeof findMeetupAlert>>) {
  if (detail === "private") return { path, title: "Folkstead", body: "New activity" };
  const phrases = {
    proposed: `${actor} proposed a Meetup`, ballot: `${actor} proposed Meetup times`, confirmed: `${actor} confirmed a Meetup`,
    updated: `${actor} changed a Meetup`, cancelled: `${actor} cancelled a Meetup`, reply: "New replies to your Meetup", reminder: "Your Meetup starts soon",
  };
  const phrase = phrases[kind];
  return { path, title, body: detail === "full" ? `${phrase} · ${subject}` : phrase };
}
