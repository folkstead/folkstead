import { and, count, eq, isNotNull } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Database } from "#platform/api";
import { communityActivity } from "#platform/api/schema";
import {
  chatChange, chatFeedHead, chatMessage, chatReaction, chatReadPosition, directConversation, directMessage,
  directMessageChange, directMessageReaction, directMute, directReadPosition, pushJob, virtueCrewMessage,
} from "../db/schema.js";
import type { notificationPreference } from "../db/schema/notifications.js";
import type { SyntheticChatHistory } from "./chat-history-fixture.js";
import type { prepareChatHistory } from "./prepare-chat-history.js";

type PreparedHistory = ReturnType<typeof prepareChatHistory>;
type FeedFlags = Pick<typeof notificationPreference.$inferSelect, "chatMuted" | "announcementsMuted">;

export function countChatHistory(db: Pick<Database, "select">, communityId: string, preferences: readonly FeedFlags[]) {
  const rows = (table: SQLiteTable & { communityId: SQLiteColumn }, filter?: SQL) =>
    db.select({ value: count() }).from(table).where(and(eq(table.communityId, communityId), filter)).get()?.value ?? 0;
  return {
    communityMessages: rows(chatMessage, eq(chatMessage.feed, "community")),
    announcementMessages: rows(chatMessage, eq(chatMessage.feed, "announcements")),
    directMessages: rows(directMessage),
    directConversations: rows(directConversation),
    feedHeads: rows(chatFeedHead),
    mappings: rows(virtueCrewMessage),
    quotes: rows(chatMessage, isNotNull(chatMessage.quoteMessageId)) + rows(directMessage, isNotNull(directMessage.quoteMessageId)),
    reactions: rows(chatReaction) + rows(directMessageReaction),
    readCursors: rows(chatReadPosition) + rows(directReadPosition),
    directMutes: rows(directMute),
    communityChatMutes: preferences.filter(({ chatMuted }) => chatMuted).length,
    announcementMutes: preferences.filter(({ announcementsMuted }) => announcementsMuted).length,
    pushJobs: rows(pushJob),
    activityLogEntries: rows(communityActivity),
    messageChanges: rows(chatChange) + rows(directMessageChange),
  };
}

const emptyChat = {
  communityMessages: 0, announcementMessages: 0, directMessages: 0, directConversations: 0, feedHeads: 0,
  mappings: 0, quotes: 0, reactions: 0, readCursors: 0, directMutes: 0, communityChatMutes: 0, announcementMutes: 0,
  pushJobs: 0, activityLogEntries: 0, messageChanges: 0,
} satisfies ReturnType<typeof countChatHistory>;

function historyCounts(source: SyntheticChatHistory, history: PreparedHistory, mapped: boolean) {
  const disposition = (total: number, omitted = 0) => ({
    source: total, mapped: mapped ? total - omitted : 0, omitted, unresolved: mapped ? 0 : total - omitted,
  });
  const quotes = source.messages.filter((row) => row.quoteId !== undefined);
  return {
    communityMessages: disposition(source.messages.filter(({ scope }) => scope === "community").length),
    announcementMessages: disposition(source.messages.filter(({ scope }) => scope === "announcements").length),
    directMessages: disposition(source.messages.filter(({ scope }) => typeof scope !== "string").length),
    quotes: disposition(quotes.length, quotes.filter(({ removedAt }) => removedAt !== undefined).length),
    reactions: disposition(source.reactions.length, history.removedReactions),
    readCursors: disposition(source.readCursors.length),
    directMutes: disposition(source.directMutes.length),
    communityChatMutes: disposition(source.sharedFeedMutes?.community.length ?? 0),
    announcementMutes: disposition(source.sharedFeedMutes?.announcements.length ?? 0),
  };
}

export function matchesChatHistory(source: SyntheticChatHistory, history: PreparedHistory, actual: ReturnType<typeof countChatHistory>) {
  const expected = historyCounts(source, history, true);
  const feedHeads = [...history.groups.values()].filter(({ scope }) => typeof scope === "string").length;
  return actual.communityMessages === expected.communityMessages.mapped
    && actual.announcementMessages === expected.announcementMessages.mapped
    && actual.directMessages === expected.directMessages.mapped
    && actual.quotes === expected.quotes.mapped && actual.reactions === expected.reactions.mapped
    && actual.readCursors === expected.readCursors.mapped && actual.directMutes === expected.directMutes.mapped
    && actual.mappings === source.messages.length && actual.feedHeads === feedHeads
    && actual.directConversations === history.groups.size - feedHeads
    && actual.pushJobs === 0 && actual.activityLogEntries === 0 && actual.messageChanges === 0;
}

export function chatHistoryReport(outcome: "committed" | "dry-run" | "refused", source: SyntheticChatHistory, history: PreparedHistory, checked = emptyChat) {
  return {
    issues: history.issues,
    counts: historyCounts(source, history, outcome !== "refused"),
    checkedDestination: chatDestination(checked),
    destination: chatDestination(outcome === "committed" ? checked : emptyChat),
  };
}

function chatDestination({ mappings, ...counts }: typeof emptyChat) {
  return { ...counts, messageMappings: mappings };
}
