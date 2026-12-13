import { and, asc, eq, isNull, or } from "drizzle-orm";
import type { ChatFeed } from "../../../../libs/contracts/src/chat.js";
import { readableMentions } from "#messaging/api";
import type { MentionAlias, MentionSpan, ReadMentions } from "#messaging/api";
import type { Database } from "#platform/api";
import { activeCommunityMember } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { chatMessageMention } from "../db/schema.js";

type ReadDatabase = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** What a Community Chat message's saved mentions said, as text to match again when the message is edited. */
export function chatMentionAliases(db: ReadDatabase, communityId: string, feed: ChatFeed, messageId: string, body: string | null): MentionAlias[] {
  if (body === null) return [];
  return db.select({ start: chatMessageMention.start, end: chatMessageMention.end, memberId: chatMessageMention.memberId })
    .from(chatMessageMention).where(and(
      eq(chatMessageMention.communityId, communityId), eq(chatMessageMention.feed, feed), eq(chatMessageMention.messageId, messageId),
    )).all().flatMap((row) => row.memberId === null ? [] : [{ text: body.slice(row.start + 1, row.end), memberId: row.memberId }]);
}

export function replaceChatMentions(tx: Transaction, communityId: string, feed: ChatFeed, messageId: string, spans: readonly MentionSpan[]) {
  clearChatMentions(tx, communityId, feed, messageId);
  for (const span of spans) tx.insert(chatMessageMention).values({ communityId, feed, messageId, ...span }).run();
}

export function clearChatMentions(tx: Transaction, communityId: string, feed: ChatFeed, messageId: string) {
  tx.delete(chatMessageMention).where(and(
    eq(chatMessageMention.communityId, communityId), eq(chatMessageMention.feed, feed), eq(chatMessageMention.messageId, messageId),
  )).run();
}

export function readChatMentions(db: ReadDatabase, row: { communityId: string; feed: ChatFeed; id: string }, viewerId: string, isOwn: boolean): ReadMentions {
  return readableMentions(db.select({
    start: chatMessageMention.start, end: chatMessageMention.end, memberId: chatMessageMention.memberId, displayName: membership.displayName,
  }).from(chatMessageMention)
    .leftJoin(membership, and(eq(membership.communityId, chatMessageMention.communityId), eq(membership.id, chatMessageMention.memberId)))
    .leftJoin(user, eq(user.id, membership.accountId))
    .where(and(
      eq(chatMessageMention.communityId, row.communityId), eq(chatMessageMention.feed, row.feed), eq(chatMessageMention.messageId, row.id),
      or(isNull(chatMessageMention.memberId), activeCommunityMember()),
    )).orderBy(asc(chatMessageMention.start)).all(), viewerId, isOwn);
}

