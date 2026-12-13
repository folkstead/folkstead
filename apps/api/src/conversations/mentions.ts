import { asc, and, eq } from "drizzle-orm";
import { readableMentions } from "#messaging/api";
import type { MentionSpan, ReadMentions } from "#messaging/api";
import type { Database } from "#platform/api";
import { activeCommunityMember } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { replyMention, threadMention } from "../db/schema.js";

type ReadDatabase = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function saveThreadMentions(tx: Transaction, communityId: string, threadId: string, spans: readonly MentionSpan[]) {
  for (const { start, end, memberId } of spans) {
    if (memberId !== null) tx.insert(threadMention).values({ communityId, threadId, start, end, memberId }).run();
  }
}

export function saveReplyMentions(tx: Transaction, communityId: string, threadId: string, replyId: string, spans: readonly MentionSpan[]) {
  for (const { start, end, memberId } of spans) {
    if (memberId !== null) tx.insert(replyMention).values({ communityId, threadId, replyId, start, end, memberId }).run();
  }
}

export function readThreadMentions(db: ReadDatabase, communityId: string, threadId: string, viewerId: string, isOwn: boolean): ReadMentions {
  return readableMentions(db.select({
    start: threadMention.start, end: threadMention.end, memberId: threadMention.memberId, displayName: membership.displayName,
  }).from(threadMention)
    .innerJoin(membership, and(eq(membership.communityId, threadMention.communityId), eq(membership.id, threadMention.memberId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(threadMention.communityId, communityId), eq(threadMention.threadId, threadId), activeCommunityMember()))
    .orderBy(asc(threadMention.start)).all(), viewerId, isOwn);
}

export function readReplyMentions(db: ReadDatabase, communityId: string, replyId: string, viewerId: string, isOwn: boolean): ReadMentions {
  return readableMentions(db.select({
    start: replyMention.start, end: replyMention.end, memberId: replyMention.memberId, displayName: membership.displayName,
  }).from(replyMention)
    .innerJoin(membership, and(eq(membership.communityId, replyMention.communityId), eq(membership.id, replyMention.memberId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(replyMention.communityId, communityId), eq(replyMention.replyId, replyId), activeCommunityMember()))
    .orderBy(asc(replyMention.start)).all(), viewerId, isOwn);
}
