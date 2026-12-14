import { sql } from "drizzle-orm";
import { sqliteTable, integer, text, index, unique, uniqueIndex, foreignKey, primaryKey, check } from "drizzle-orm/sqlite-core";
import { chatEmojis } from "#contracts/chat";
import { pollOptionLimit } from "#contracts/chat-poll";
import type { StoredChatPoll } from "#messaging/api";
import { membership, user } from "#platform/api/schema";

// A private 1:1 conversation between two memberships of one community. The pair is stored in a fixed
// order (low < high) so each unordered pair has exactly one conversation. Direct messages live only in these
// tables, so no shared-feed query can return one.
export const directConversation = sqliteTable("direct_conversation", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  lowMemberId: text("low_member_id").notNull(),
  highMemberId: text("high_member_id").notNull(),
  createdById: text("created_by_id").notNull(),
  createOperationKey: text("create_operation_key").notNull(),
  createFingerprint: text("create_fingerprint").notNull(),
  messageHead: integer("message_head").notNull().default(0),
  changeHead: integer("change_head").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  lastActivityAt: integer("last_activity_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("direct_conversation_community_id").on(table.communityId, table.id),
  unique("direct_conversation_pair").on(table.communityId, table.lowMemberId, table.highMemberId),
  check("direct_conversation_ordered_pair", sql`${table.lowMemberId} < ${table.highMemberId}`),
  check("direct_conversation_creator", sql`${table.createdById} in (${table.lowMemberId}, ${table.highMemberId})`),
  foreignKey({ columns: [table.communityId, table.lowMemberId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.highMemberId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("direct_conversation_create_operation").on(table.communityId, table.createdById, table.createOperationKey),
  index("direct_conversation_high_member").on(table.communityId, table.highMemberId),
  index("direct_conversation_created").on(table.communityId, table.createdById, table.createdAt),
]);

export const directMessage = sqliteTable("direct_message", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  authorId: text("author_id").notNull(),
  createOperationKey: text("create_operation_key").notNull(),
  createFingerprint: text("create_fingerprint").notNull(),
  sequence: integer("sequence").notNull(),
  version: integer("version").notNull().default(1),
  reactionRevision: integer("reaction_revision").notNull().default(0),
  body: text("body"),
  poll: text("poll", { mode: "json" }).$type<StoredChatPoll>(),
  pollRevision: integer("poll_revision").notNull().default(0),
  quoteMessageId: text("quote_message_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  removedAt: integer("removed_at", { mode: "timestamp_ms" }),
}, (table) => [
  unique("direct_message_conversation_id").on(table.communityId, table.conversationId, table.id),
  unique("direct_message_sequence").on(table.communityId, table.conversationId, table.sequence),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.conversationId, table.quoteMessageId], foreignColumns: [table.communityId, table.conversationId, table.id] }),
  uniqueIndex("direct_message_create_operation").on(table.communityId, table.conversationId, table.authorId, table.createOperationKey),
  index("direct_message_quote").on(table.communityId, table.conversationId, table.quoteMessageId),
]);

export const directPollVote = sqliteTable("direct_poll_vote", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  messageId: text("message_id").notNull(),
  memberId: text("member_id").notNull(),
  optionIndex: integer("option_index").notNull(),
  revision: integer("revision").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.messageId, table.memberId] }),
  check("direct_poll_vote_option_index", sql`${table.optionIndex} >= 0 and ${table.optionIndex} < ${sql.raw(String(pollOptionLimit))}`),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId], foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
]);

export const directMessageReaction = sqliteTable("direct_message_reaction", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  messageId: text("message_id").notNull(),
  memberId: text("member_id").notNull(),
  emoji: text("emoji", { enum: chatEmojis }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.messageId, table.emoji, table.memberId] }),
  check("direct_message_reaction_emoji", sql.raw(`"emoji" in (${chatEmojis.map((emoji) => `'${emoji}'`).join(", ")})`)),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId], foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const directMessageChange = sqliteTable("direct_message_change", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  cursor: integer("cursor").notNull(),
  kind: text("kind", { enum: ["created", "edited", "removed", "reaction-updated", "poll-updated"] }).notNull(),
  messageId: text("message_id").notNull(),
  messageVersion: integer("message_version").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.cursor] }),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId], foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }),
  index("direct_message_change_message").on(table.communityId, table.conversationId, table.messageId),
]);

// Private to the participant: how far they have read, whether they muted the conversation.
export const directReadPosition = sqliteTable("direct_read_position", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  memberId: text("member_id").notNull(),
  sequence: integer("sequence").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const directMute = sqliteTable("direct_mute", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  memberId: text("member_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

// A block set by one participant. While any block exists in a conversation, neither participant can send.
export const directBlock = sqliteTable("direct_block", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  blockerId: text("blocker_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.blockerId] }),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.blockerId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const directMutation = sqliteTable("direct_mutation", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  memberId: text("member_id").notNull(),
  messageId: text("message_id").notNull(),
  operationKey: text("operation_key").notNull(),
  kind: text("kind", { enum: ["edit", "remove", "reaction", "poll"] }).notNull(),
  fingerprint: text("fingerprint").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.memberId, table.operationKey] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId], foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }),
]);

// A member report about one direct message. It mirrors chat_message_report, and the review flows read both
// tables together. The evidence is the one message's text, stored apart from it so removal does not erase it.
export const directMessageReport = sqliteTable("direct_message_report", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  messageId: text("message_id").notNull(),
  messageVersion: integer("message_version").notNull(),
  reporterId: text("reporter_id").notNull(),
  reportedId: text("reported_id").notNull(),
  audience: text("audience", { enum: ["owners", "moderators", "staff"] }).notNull(),
  operationKey: text("operation_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
  evidenceText: text("evidence_text"),
  // The reported photo, a `chat_photo` id. No foreign key: Direct Messages cannot reach Chat's table. Chat sets and
  // reads it, and clears it when the evidence expires.
  evidencePhotoId: text("evidence_photo_id"),
  reason: text("reason"),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
  version: integer("version").notNull().default(1),
  outcome: text("outcome", { enum: ["no-action", "message-removed", "member-action", "community-suspended", "account-suspended"] }),
  note: text("note"),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  resolverId: text("resolver_id"),
  resolvedByStaffId: text("resolved_by_staff_id").references(() => user.id),
  resolveOperationKey: text("resolve_operation_key"),
  resolveFingerprint: text("resolve_fingerprint"),
}, (table) => [
  check("direct_message_report_outcome", sql`${table.outcome} is null or ${table.outcome} <> 'message-removed'`),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId], foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }),
  foreignKey({ columns: [table.communityId, table.reporterId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.reportedId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.resolverId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("direct_message_report_operation").on(table.communityId, table.reporterId, table.operationKey),
  uniqueIndex("direct_message_report_open").on(table.communityId, table.messageId, table.reporterId).where(sql`${table.status} = 'open'`),
  index("direct_message_report_review").on(table.communityId, table.submittedAt, table.id),
  index("direct_message_report_reporter").on(table.communityId, table.reporterId, table.submittedAt),
  index("direct_message_report_expiry").on(table.expiresAt),
]);
