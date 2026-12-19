import { and, eq } from "drizzle-orm";
import { meetupWallTime } from "#contracts/meetup";
import { activeCommunityMember } from "#platform/api";
import type { Database } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { usuallyFreeMembers } from "#usual-times/api";
import { meetupRsvp } from "./schema.js";
import type { meetup } from "./schema.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Meetup = typeof meetup.$inferSelect;
type Details = Pick<Meetup, "startAt" | "durationMinutes" | "planningZone" | "mode" | "location" | "meetingUrl">;

const localDay = ({ startAt, planningZone }: Details) => meetupWallTime(startAt, planningZone).slice(0, 10);

/** Whether an edit only moves or resizes a Meetup within the same calendar day, so a Yes that still fits can stand. */
export function yesMayCarry(before: Details, after: Details) {
  return (before.startAt.getTime() !== after.startAt.getTime() || before.durationMinutes !== after.durationMinutes)
    && before.planningZone === after.planningZone && before.mode === after.mode
    && before.location === after.location && before.meetingUrl === after.meetingUrl
    && localDay(before) === localDay(after);
}

/** The Yes replies that stand for the edited Meetup: active members whose saved usual times cover its new time. */
export function carriedReplies(tx: Transaction, row: Meetup, details: Details) {
  if (!yesMayCarry(row, details)) return [];
  const replies = tx.select({
    memberId: meetupRsvp.memberId, participationMode: meetupRsvp.participationMode, chatNoticeDueAt: meetupRsvp.chatNoticeDueAt,
  }).from(meetupRsvp)
    .innerJoin(membership, and(eq(membership.communityId, meetupRsvp.communityId), eq(membership.id, meetupRsvp.memberId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(
      eq(meetupRsvp.communityId, row.communityId), eq(meetupRsvp.meetupId, row.id),
      eq(meetupRsvp.proposalRevision, row.proposalRevision), eq(meetupRsvp.answer, "yes"), activeCommunityMember(),
    )).all();
  const free = usuallyFreeMembers(tx, row.communityId, replies.map(({ memberId }) => memberId), details);
  return replies.filter(({ memberId }) => free.has(memberId));
}

/** Saves the carried replies on the next proposal revision. A pending attendance notice keeps its due time. */
export function saveCarriedReplies(tx: Transaction, row: Meetup, replies: ReturnType<typeof carriedReplies>) {
  if (replies.length === 0) return;
  tx.insert(meetupRsvp).values(replies.map((reply) => ({
    ...reply, communityId: row.communityId, meetupId: row.id, proposalRevision: row.proposalRevision + 1,
    answer: "yes" as const, declineReason: null, version: 1,
  }))).run();
}
