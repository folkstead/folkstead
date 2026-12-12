import { sql } from "drizzle-orm";
import { sqliteTable, integer, text, index, unique, uniqueIndex, foreignKey, primaryKey, check } from "drizzle-orm/sqlite-core";
import { community, membership } from "#platform/api/schema";

export const thread = sqliteTable("thread", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => community.id),
  authorId: text("author_id").notNull(),
  createOperationKey: text("create_operation_key"),
  title: text("title").notNull(),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("thread_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
  index("thread_page").on(table.communityId, table.createdAt, table.id),
  uniqueIndex("thread_create_operation").on(table.communityId, table.authorId, table.createOperationKey),
]);

export const reply = sqliteTable("reply", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  threadId: text("thread_id").notNull(),
  authorId: text("author_id").notNull(),
  createOperationKey: text("create_operation_key"),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.threadId], foreignColumns: [thread.communityId, thread.id] }),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("reply_thread_id").on(table.communityId, table.threadId, table.id),
  index("reply_page").on(table.communityId, table.threadId, table.createdAt, table.id),
  uniqueIndex("reply_create_operation").on(table.communityId, table.threadId, table.authorId, table.createOperationKey),
]);

export const threadOutcome = sqliteTable("thread_outcome", {
  communityId: text("community_id").notNull(),
  threadId: text("thread_id").notNull(),
  replyId: text("reply_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.threadId] }),
  foreignKey({ columns: [table.communityId, table.threadId], foreignColumns: [thread.communityId, thread.id] }),
  foreignKey({ columns: [table.communityId, table.threadId, table.replyId], foreignColumns: [reply.communityId, reply.threadId, reply.id] }),
]);

export const threadMention = sqliteTable("thread_mention", {
  communityId: text("community_id").notNull(),
  threadId: text("thread_id").notNull(),
  start: integer("start_offset").notNull(),
  end: integer("end_offset").notNull(),
  memberId: text("member_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.threadId, table.start] }),
  check("thread_mention_span", sql`${table.start} >= 0 and ${table.end} > ${table.start}`),
  foreignKey({ columns: [table.communityId, table.threadId], foreignColumns: [thread.communityId, thread.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  index("thread_mention_member").on(table.communityId, table.memberId),
]);

export const replyMention = sqliteTable("reply_mention", {
  communityId: text("community_id").notNull(),
  threadId: text("thread_id").notNull(),
  replyId: text("reply_id").notNull(),
  start: integer("start_offset").notNull(),
  end: integer("end_offset").notNull(),
  memberId: text("member_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.threadId, table.replyId, table.start] }),
  check("reply_mention_span", sql`${table.start} >= 0 and ${table.end} > ${table.start}`),
  foreignKey({ columns: [table.communityId, table.threadId, table.replyId], foreignColumns: [reply.communityId, reply.threadId, reply.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  index("reply_mention_member").on(table.communityId, table.memberId),
]);
