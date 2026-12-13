import { and, asc, eq } from "drizzle-orm";
import type { MeetupFeedback } from "#contracts/meetup";
import type { Database, MemberVisibility } from "#platform/api";
import type { meetup } from "./schema.js";
import { membership } from "#platform/api/schema";
import { meetupFeedback, meetupRsvp } from "./schema.js";

type Reader = Pick<Database, "select">;
type MeetupRow = typeof meetup.$inferSelect;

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

/** Sending or editing: a started, confirmed Meetup, a current reply, and an organizer the member can see (active, and no block either way). */
export function canWriteFeedback(db: Reader, visibility: MemberVisibility, row: MeetupRow, memberId: string, now: Date) {
  if (memberId === row.organizerId || !feedbackOpen(row, now) || !hasCurrentReply(db, row, memberId)) return false;
  return visibility.visibleIds(db, { communityId: row.communityId, viewerId: memberId, subjectIds: [row.organizerId] }).has(row.organizerId);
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
export function feedbackFor(db: Reader, visibility: MemberVisibility, row: MeetupRow, viewerId: string, now: Date): MeetupFeedback | null {
  if (viewerId === row.organizerId) {
    const written = db.select({
      authorId: meetupFeedback.authorId, authorDisplayName: membership.displayName, body: meetupFeedback.body, updatedAt: meetupFeedback.updatedAt,
    }).from(meetupFeedback)
      .innerJoin(membership, and(eq(membership.communityId, meetupFeedback.communityId), eq(membership.id, meetupFeedback.authorId)))
      .where(and(eq(meetupFeedback.communityId, row.communityId), eq(meetupFeedback.meetupId, row.id)))
      .orderBy(asc(meetupFeedback.createdAt), asc(meetupFeedback.authorId)).all();
    // One batch: notes from a member the organizer cannot see (blocked, or not active now) stay hidden until that changes.
    const visible = visibility.visibleIds(db, { communityId: row.communityId, viewerId, subjectIds: written.map(({ authorId }) => authorId) });
    const notes = written.filter(({ authorId }) => visible.has(authorId))
      .map(({ authorDisplayName, body, updatedAt }) => ({ authorDisplayName, body, updatedAt: updatedAt.toISOString() }));
    return feedbackOpen(row, now) || notes.length > 0 ? { role: "organizer", notes } : null;
  }
  const own = feedbackNote(db, row, viewerId);
  const canWrite = canWriteFeedback(db, visibility, row, viewerId, now);
  if (!own && !(feedbackOpen(row, now) && hasCurrentReply(db, row, viewerId))) return null;
  return {
    role: "author", canWrite,
    note: own ? { body: own.body, version: own.version, updatedAt: own.updatedAt.toISOString() } : null,
  };
}
