import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { Database } from "#platform/api";
import type { CelebrationMilestone } from "#contracts/chat";
import type { StoredDailyRoundup } from "./schema.js";
import { chatCelebration, chatMessage } from "./schema.js";
import { recordChatChange, reserveSequence } from "./feed-changes.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type NoticeRow = typeof chatMessage.$inferSelect;

// Activity notices are chat_message rows with a notice kind. They take a feed sequence and change cursor like any
// message, so paging and catch-up need no second path. Member activity names the member it is about when they share it.
// Every writer below runs inside the caller's transaction.

function insertNotice(
  tx: Transaction, communityId: string, authorId: string, now: Date,
  notice: Pick<typeof chatMessage.$inferInsert,
    "noticeKind" | "noticeMeetupId" | "noticeShared" | "cardKind" | "dailyTipDay" | "body" | "dailyRoundupDay" | "dailyRoundupEndsAt" | "dailyRoundup">,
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

export function liveAttendanceNotice(tx: Pick<Database, "select">, communityId: string, memberId: string, meetupId: string) {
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

export interface CelebrationPost {
  communityId: string;
  memberId: string;
  fieldId: string;
  /** The date the milestone counts from, YYYY-MM-DD. */
  startDate: string;
  /** The celebration day it is posted for, YYYY-MM-DD. */
  day: string;
  milestone: CelebrationMilestone;
}

/**
 * A celebration card: an entry authored by the member celebrated, with no body and no notice columns (`card_kind` marks it). The
 * caller has checked that nothing was posted for this member, field, start date, milestone, or day; two unique indexes back it.
 */
export function recordCelebration(tx: Transaction, post: CelebrationPost, now: Date) {
  const row = insertNotice(tx, post.communityId, post.memberId, now, { cardKind: "celebration" });
  tx.insert(chatCelebration).values({
    communityId: post.communityId, feed: "community", messageId: row.id, memberId: post.memberId, fieldId: post.fieldId,
    startDate: post.startDate, day: post.day, unit: post.milestone.unit, count: post.milestone.count,
  }).run();
  return row;
}

export function recordDailyTip(tx: Transaction, communityId: string, ownerId: string, day: string, text: string, now: Date) {
  // The feed's membership foreign key records the owner at posting time. Daily Tip has no displayed author or member actions.
  return insertNotice(tx, communityId, ownerId, now, { dailyTipDay: day, body: text });
}

export function recordDailyRoundup(tx: Transaction, communityId: string, ownerId: string, roundup: StoredDailyRoundup, now: Date) {
  return insertNotice(tx, communityId, ownerId, now, {
    dailyRoundupDay: roundup.date, dailyRoundupEndsAt: new Date(roundup.endsAt), dailyRoundup: roundup,
  });
}
