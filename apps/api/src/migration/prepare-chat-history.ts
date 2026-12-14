import { randomUUID } from "node:crypto";
import type { ChatEmoji, ChatFeed } from "#contracts/chat";
import type { HistoryScope, SyntheticChatHistory, SyntheticChatMessage, SyntheticReadCursor } from "./chat-history-fixture.js";

const legacyReactions = new Map<string, ChatEmoji>([
  ["👍", "like"], ["❤️", "love"], ["😂", "laugh"], ["🎉", "celebrate"], ["😮", "surprised"], ["🙏", "folded-hands"],
]);

export interface ChatHistoryIssue {
  reason: "invalid-message" | "duplicate-message" | "invalid-quote" | "invalid-reaction" | "duplicate-reaction"
    | "invalid-read-cursor" | "duplicate-read-cursor" | "invalid-direct-mute" | "duplicate-direct-mute"
    | "invalid-feed-mute" | "duplicate-feed-mute";
  source?: { kind: "chatMessages"; id: number };
}

interface PreparedMessage {
  source: SyntheticChatMessage;
  destinationId: string;
  sequence: number;
  quoteMessageId: string | null;
  reactions: Map<string, { memberId: number; emoji: ChatEmoji }>;
}

interface HistoryGroup {
  scope: HistoryScope;
  messages: PreparedMessage[];
  cursors: Map<number, SyntheticReadCursor>;
  muted: Set<number>;
}

function scopeKey(scope: HistoryScope) {
  return typeof scope === "string" ? scope : `${Math.min(...scope)}:${Math.max(...scope)}`;
}

function validInstant(instant: Date, since: Date) {
  return Number.isFinite(instant.getTime()) && instant >= since;
}

export function prepareChatHistory(source: SyntheticChatHistory, memberIds: ReadonlySet<number>, contentIds?: ReadonlySet<number>) {
  const issues: ChatHistoryIssue[] = [];
  const groups = new Map<string, HistoryGroup>();
  const indexed = new Map<number, PreparedMessage>();
  const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
  const messageIssue = (reason: ChatHistoryIssue["reason"], id: number) => issues.push(validId(id)
    ? { reason, source: { kind: "chatMessages", id } }
    : { reason });
  const memberIn = (scope: HistoryScope, id: number) => memberIds.has(id) && (typeof scope === "string"
    ? scope === "community" || scope === "announcements"
    : scope[0] !== scope[1] && scope.includes(id) && scope.every((memberId) => memberIds.has(memberId)));

  function group(scope: HistoryScope) {
    const key = scopeKey(scope);
    const existing = groups.get(key);
    if (existing) return existing;
    const created: HistoryGroup = { scope, messages: [], cursors: new Map(), muted: new Set() };
    groups.set(key, created);
    return created;
  }

  // Legacy IDs order the timeline even when its timestamps do not increase.
  for (const row of [...source.messages].sort((a, b) => a.id - b.id)) {
    if (!validId(row.id) || !memberIn(row.scope, row.authorId) || !Number.isFinite(row.createdAt.getTime())
      || (row.editedAt && !validInstant(row.editedAt, row.createdAt))
      || (row.removedAt && !validInstant(row.removedAt, row.editedAt ?? row.createdAt))
      || (!row.removedAt && row.body.trim().length === 0 && !contentIds?.has(row.id))) {
      messageIssue("invalid-message", row.id);
      continue;
    }
    if (indexed.has(row.id)) {
      messageIssue("duplicate-message", row.id);
      continue;
    }
    const timeline = group(row.scope);
    let quoteMessageId: string | null = null;
    if (!row.removedAt && row.quoteId !== undefined) {
      const quote = indexed.get(row.quoteId);
      if (!quote || scopeKey(quote.source.scope) !== scopeKey(row.scope)) messageIssue("invalid-quote", row.id);
      else quoteMessageId = quote.destinationId;
    }
    const prepared: PreparedMessage = {
      source: row, destinationId: randomUUID(), sequence: timeline.messages.length + 1, quoteMessageId, reactions: new Map(),
    };
    indexed.set(row.id, prepared);
    timeline.messages.push(prepared);
  }

  let removedReactions = 0;
  for (const reaction of source.reactions) {
    const target = indexed.get(reaction.messageId);
    const emoji = legacyReactions.get(reaction.emoji);
    if (!target || !emoji || !memberIn(target.source.scope, reaction.memberId)) {
      messageIssue("invalid-reaction", reaction.messageId);
      continue;
    }
    const key = `${reaction.memberId}:${emoji}`;
    if (target.reactions.has(key)) {
      messageIssue("duplicate-reaction", reaction.messageId);
      continue;
    }
    target.reactions.set(key, { memberId: reaction.memberId, emoji });
    if (target.source.removedAt) removedReactions++;
  }

  for (const cursor of source.readCursors) {
    if (!memberIn(cursor.scope, cursor.memberId) || !Number.isSafeInteger(cursor.lastReadId) || cursor.lastReadId < 0) {
      issues.push({ reason: "invalid-read-cursor" });
      continue;
    }
    const timeline = group(cursor.scope);
    if (timeline.cursors.has(cursor.memberId)) issues.push({ reason: "duplicate-read-cursor" });
    else timeline.cursors.set(cursor.memberId, cursor);
  }

  for (const { memberId, peerId } of source.directMutes) {
    const pair = [memberId, peerId] as const;
    if (!memberIn(pair, memberId)) {
      issues.push({ reason: "invalid-direct-mute" });
      continue;
    }
    const timeline = group(pair);
    if (timeline.muted.has(memberId)) issues.push({ reason: "duplicate-direct-mute" });
    else timeline.muted.add(memberId);
  }

  const feedMutes = new Map<number, Set<ChatFeed>>();
  for (const feed of ["community", "announcements"] as const) {
    for (const memberId of source.sharedFeedMutes?.[feed] ?? []) {
      if (!validId(memberId) || !memberIds.has(memberId)) {
        issues.push({ reason: "invalid-feed-mute" });
        continue;
      }
      const feeds = feedMutes.get(memberId) ?? new Set<ChatFeed>();
      if (feeds.has(feed)) issues.push({ reason: "duplicate-feed-mute" });
      feeds.add(feed);
      feedMutes.set(memberId, feeds);
    }
  }
  return { groups, issues, removedReactions, feedMutes };
}

// A cursor may point beyond this scope's last message or between its messages. Look only in this scope.
export function translatedSequence(messages: readonly PreparedMessage[], sourceId: number) {
  let start = 0;
  let end = messages.length;
  while (start < end) {
    const mid = Math.floor((start + end) / 2);
    const message = messages[mid];
    if (message && message.source.id <= sourceId) start = mid + 1;
    else end = mid;
  }
  return messages[start - 1]?.sequence ?? 0;
}
