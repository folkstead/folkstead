import { check, foreignKey, index, integer, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { notificationDetails } from "#contracts/notifications";
import { community, membership, user } from "#platform/api/schema";
import { quickInvite } from "#meetups/api/schema";
import { session } from "./auth.js";

export const notificationLimit = sqliteTable("notification_limit", {
  communityId: text("community_id").primaryKey().references(() => community.id, { onDelete: "cascade" }),
  detail: text("detail", { enum: notificationDetails }).notNull(),
}, (table) => [check("notification_limit_detail", sql`${table.detail} in ('full', 'names', 'private')`)]);

export const notificationPreference = sqliteTable("notification_preference", {
  membershipId: text("membership_id").primaryKey().references(() => membership.id, { onDelete: "cascade" }),
  detail: text("detail", { enum: notificationDetails }).notNull().default("full"),
  muted: integer("muted", { mode: "boolean" }).notNull().default(false),
}, (table) => [check("notification_preference_detail", sql`${table.detail} in ('full', 'names', 'private')`)]);

export const pushDevice = sqliteTable("push_device", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  sessionId: text("session_id").notNull().references(() => session.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  timeZone: text("time_zone"),
  quietFrom: text("quiet_from"),
  quietUntil: text("quiet_until"),
  pausedUntil: integer("paused_until", { mode: "timestamp_ms" }),
  timingRevision: integer("timing_revision").notNull().default(0),
  directMessages: integer("direct_messages", { mode: "boolean" }).notNull().default(true),
  quickInvites: integer("quick_invites", { mode: "boolean" }).notNull().default(false),
}, (table) => [index("push_device_account").on(table.accountId), uniqueIndex("push_device_session").on(table.sessionId)]);

export const pushIdentity = sqliteTable("push_identity", {
  id: integer("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
}, (table) => [check("push_identity_singleton", sql`${table.id} = 1`)]);

export const pushJob = sqliteTable("push_job", {
  id: text("id").primaryKey(),
  category: text("category", { enum: ["direct-message", "quick-invite"] }).notNull(),
  communityId: text("community_id").notNull(),
  recipientId: text("recipient_id").notNull(),
  actorId: text("actor_id").notNull(),
  deviceId: text("device_id").notNull().references(() => pushDevice.id, { onDelete: "cascade" }),
  // The reference names a direct message or a quick-invite event, according to the category.
  messageId: text("message_id").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  availableAt: integer("available_at", { mode: "timestamp_ms" }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  version: integer("version").notNull().default(0),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.recipientId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.actorId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  unique("push_job_message_device").on(table.deviceId, table.category, table.messageId),
  index("push_job_due").on(table.availableAt),
]);

/** Kept until expiry so a delivered reference can be authorized and described after its queue job is removed. */
export const quickInvitePushEvent = sqliteTable("quick_invite_push_event", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  inviteId: text("invite_id").notNull(),
  inviteVersion: integer("invite_version").notNull(),
  deviceId: text("device_id").notNull().references(() => pushDevice.id, { onDelete: "cascade" }),
  recipientId: text("recipient_id").notNull(),
  actorId: text("actor_id").notNull(),
  kind: text("kind", { enum: ["posted", "interested", "withdrawn", "updated", "cancelled"] }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.inviteId], foreignColumns: [quickInvite.communityId, quickInvite.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.recipientId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.actorId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  index("quick_invite_push_by_actor").on(table.communityId, table.inviteId, table.actorId),
  index("quick_invite_push_expiry").on(table.expiresAt),
]);
