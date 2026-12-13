import { and, asc, eq, exists } from "drizzle-orm";
import type { MeetupFeedback } from "../../../../libs/contracts/src/meetup.js";
import type { Database } from "#platform/api";
import type { meetup } from "../db/schema.js";
import { activeCommunityMember } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { directBlock, directConversation } from "#direct-messages/api";
import { meetupFeedback, meetupRsvp } from "../db/schema.js";

type Reader = Pick<Database, "select">;
type MeetupRow = typeof meetup.$inferSelect;

/** True when either member has blocked the other. A block lives on the pair's direct conversation. */
export function blockedBetween(db: Reader, communityId: string, first: string, second: string) {
  const [low, high] = first < second ? [first, second] : [second, first];
  return Boolean(db.select({ id: directConversation.id }).from(directConversation).where(and(
    eq(directConversation.communityId, communityId), eq(directConversation.lowMemberId, low), eq(directConversation.highMemberId, high),
    exists(db.select({ one: directBlock.blockerId }).from(directBlock).where(and(
      eq(directBlock.communityId, directConversation.communityId), eq(directBlock.conversationId, directConversation.id),
    ))),
  )).get());
}

export function feedbackOpen(row: MeetupRow, now: Date) {
  return row.status === "confirmed" && row.startAt <= now;
}

function hasCurrentReply(db: Reader, row: MeetupRow, memberId: string) {
  const reply = db.select({ answer: meetupRsvp.answer }).from(meetupRsvp).where(and(
    eq(meetupRsvp.communityId, row.communityId), eq(meetupRsvp.meetupId, row.id),
    eq(meetupRsvp.proposalRevision, row.proposalRevision), eq(meetupRsvp.memberId, memberId),
  )).get();
  return Boolean(reply?.answer);
}

/** Sending or editing: a started, confirmed Meetup, a current reply, an active organizer, and no block. */
export function canWriteFeedback(db: Reader, row: MeetupRow, memberId: string, now: Date) {
  if (memberId === row.organizerId || !feedbackOpen(row, now) || !hasCurrentReply(db, row, memberId)) return false;
  const organizer = db.select({ id: membership.id }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(membership.communityId, row.communityId), eq(membership.id, row.organizerId), activeCommunityMember())).get();
  return Boolean(organizer) && !blockedBetween(db, row.communityId, memberId, row.organizerId);
}

export function feedbackNote(db: Reader, row: MeetupRow, authorId: string) {
  return db.select().from(meetupFeedback).where(and(
    eq(meetupFeedback.communityId, row.communityId), eq(meetupFeedback.meetupId, row.id), eq(meetupFeedback.authorId, authorId),
  )).get();
}

export function hasFeedback(db: Reader, row: MeetupRow) {
  return Boolean(db.select({ id: meetupFeedback.authorId }).from(meetupFeedback).where(and(
    eq(meetupFeedback.communityId, row.communityId), eq(meetupFeedback.meetupId, row.id),
  )).get());
}

/** What the viewer may read of a Meetup's private feedback. Owners and admins have no shortcut. */
export function feedbackFor(db: Reader, row: MeetupRow, viewerId: string, now: Date): MeetupFeedback | null {
  if (viewerId === row.organizerId) {
    const notes = db.select({
      authorId: meetupFeedback.authorId, authorDisplayName: membership.displayName, body: meetupFeedback.body, updatedAt: meetupFeedback.updatedAt,
    }).from(meetupFeedback)
      .innerJoin(membership, and(eq(membership.communityId, meetupFeedback.communityId), eq(membership.id, meetupFeedback.authorId)))
      .where(and(eq(meetupFeedback.communityId, row.communityId), eq(meetupFeedback.meetupId, row.id)))
      .orderBy(asc(meetupFeedback.createdAt), asc(meetupFeedback.authorId)).all()
      .filter(({ authorId }) => !blockedBetween(db, row.communityId, authorId, viewerId))
      .map(({ authorDisplayName, body, updatedAt }) => ({ authorDisplayName, body, updatedAt: updatedAt.toISOString() }));
    return feedbackOpen(row, now) || notes.length > 0 ? { role: "organizer", notes } : null;
  }
  const own = feedbackNote(db, row, viewerId);
  const canWrite = canWriteFeedback(db, row, viewerId, now);
  if (!own && !(feedbackOpen(row, now) && hasCurrentReply(db, row, viewerId))) return null;
  return {
    role: "author", canWrite,
    note: own ? { body: own.body, version: own.version, updatedAt: own.updatedAt.toISOString() } : null,
  };
}
