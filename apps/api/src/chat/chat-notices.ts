import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { AppDatabase } from "../db/database.js";
import { chatMessage } from "../db/schema.js";
import { recordChatChange, reserveSequence } from "./feed-changes.js";

type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
export type NoticeRow = typeof chatMessage.$inferSelect;

// Activity notices are chat_message rows with a notice kind. They take a feed sequence and change cursor like any
// message, so paging and catch-up need no second path, and the author is the member the notice is about. Every
// writer below runs inside the caller's transaction, beside the membership or RSVP write that caused the notice.

function insertNotice(
  tx: Transaction, communityId: string, authorId: string, now: Date,
  notice: Pick<typeof chatMessage.$inferInsert, "noticeKind" | "noticeMeetupId" | "noticeShared">,
) {
  const row = tx.insert(chatMessage).values({
    id: randomUUID(), communityId, feed: "community", authorId, createOperationKey: "notice:" + randomUUID(), createFingerprint: "notice",
    sequence: reserveSequence(tx, communityId, "community"), body: null, createdAt: now, updatedAt: now, ...notice,
  }).returning().get();
  recordChatChange(tx, { communityId, feed: "community", kind: "created", messageId: row.id, messageVersion: row.version });
  return row;
}

// Both writers must run in an immediate transaction, so checking for the notice before inserting cannot race. The unique
// partial indexes remain the backstop, and a notice that already exists counts as posted: they return undefined.

/** One notice per membership, ever: a suspended member who returns is not announced a second time. */
export function recordMemberJoined(tx: Transaction, communityId: string, memberId: string, now: Date) {
  const existing = tx.select({ id: chatMessage.id }).from(chatMessage).where(and(
    eq(chatMessage.communityId, communityId), eq(chatMessage.authorId, memberId), eq(chatMessage.noticeKind, "member-joined"),
  )).get();
  if (existing) return undefined;
  return insertNotice(tx, communityId, memberId, now, { noticeKind: "member-joined", noticeMeetupId: null, noticeShared: null });
}

export function liveAttendanceNotice(tx: Pick<AppDatabase, "select">, communityId: string, memberId: string, meetupId: string) {
  return tx.select().from(chatMessage).where(and(
    eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"), eq(chatMessage.authorId, memberId),
    eq(chatMessage.noticeKind, "meetup-attendance"), eq(chatMessage.noticeMeetupId, meetupId), isNull(chatMessage.removedAt),
  )).get();
}

/** A new attendance notice takes the next sequence, so live clients always append it. */
export function recordAttendance(tx: Transaction, communityId: string, memberId: string, meetupId: string, shared: boolean, now: Date) {
  if (liveAttendanceNotice(tx, communityId, memberId, meetupId)) return undefined;
  return insertNotice(tx, communityId, memberId, now, { noticeKind: "meetup-attendance", noticeMeetupId: meetupId, noticeShared: shared });
}

/** Sharing changed on a live notice: bump it so clients that cached the old author line replace it. */
export function updateAttendanceSharing(tx: Transaction, notice: NoticeRow, shared: boolean, now: Date) {
  const version = notice.version + 1;
  tx.update(chatMessage).set({ noticeShared: shared, version, updatedAt: now }).where(eq(chatMessage.id, notice.id)).run();
  recordChatChange(tx, { communityId: notice.communityId, feed: "community", kind: "meetup-updated", messageId: notice.id, messageVersion: version });
}

/** The answer left Yes: the notice is removed entirely (the row stays only so the change feed can tell clients to drop it). */
export function removeAttendance(tx: Transaction, notice: NoticeRow, now: Date) {
  const version = notice.version + 1;
  tx.update(chatMessage).set({ removedAt: now, version, updatedAt: now }).where(eq(chatMessage.id, notice.id)).run();
  recordChatChange(tx, { communityId: notice.communityId, feed: "community", kind: "removed", messageId: notice.id, messageVersion: version });
}
