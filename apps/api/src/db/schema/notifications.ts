import { check, foreignKey, index, integer, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { chatEmojis } from "#contracts/chat";
import { chatPushCategories, defaultMeetupReminderMinutes, notificationDetails } from "#contracts/notifications";
import type { ChatNotificationPlace, MeetupReminderMinutes } from "#contracts/notifications";
import { community, membership, user } from "#platform/api/schema";
import { meetup, meetupBallot, quickInvite } from "#meetups/api/schema";
import { session } from "./auth.js";

export const notificationLimit = sqliteTable("notification_limit", {
  communityId: text("community_id").primaryKey().references(() => community.id, { onDelete: "cascade" }),
  detail: text("detail", { enum: notificationDetails }).notNull(),
}, (table) => [check("notification_limit_detail", sql`${table.detail} in ('full', 'names', 'private')`)]);

export const notificationPreference = sqliteTable("notification_preference", {
  membershipId: text("membership_id").primaryKey().references(() => membership.id, { onDelete: "cascade" }),
  detail: text("detail", { enum: notificationDetails }).notNull().default("full"),
  muted: integer("muted", { mode: "boolean" }).notNull().default(false),
  chatMuted: integer("chat_muted", { mode: "boolean" }).notNull().default(false),
  announcementsMuted: integer("announcements_muted", { mode: "boolean" }).notNull().default(false),
}, (table) => [check("notification_preference_detail", sql`${table.detail} in ('full', 'names', 'private')`)]);

export const dailyCheckIn = sqliteTable("daily_check_in", {
  communityId: text("community_id").primaryKey().references(() => community.id, { onDelete: "cascade" }),
  enabledSince: integer("enabled_since", { mode: "timestamp_ms" }),
  title: text("title").notNull(),
  message: text("message").notNull(),
});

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
  communityChat: integer("community_chat", { mode: "boolean" }).notNull().default(false),
  announcements: integer("announcements", { mode: "boolean" }).notNull().default(false),
  reactions: integer("reactions", { mode: "boolean" }).notNull().default(false),
  checkInFirst: text("check_in_first"),
  checkInSecond: text("check_in_second"),
  checkInSince: integer("check_in_since", { mode: "timestamp_ms" }),
  meetupInvitations: integer("meetup_invitations", { mode: "boolean" }).notNull().default(false),
  meetupChanges: integer("meetup_changes", { mode: "boolean" }).notNull().default(false),
  meetupReplies: integer("meetup_replies", { mode: "boolean" }).notNull().default(false),
  meetupReminders: integer("meetup_reminders", { mode: "boolean" }).notNull().default(false),
  meetupReminderMinutes: integer("meetup_reminder_minutes").$type<MeetupReminderMinutes>().notNull().default(defaultMeetupReminderMinutes),
}, (table) => [index("push_device_account").on(table.accountId), uniqueIndex("push_device_session").on(table.sessionId),
  check("push_device_meetup_reminder_minutes", sql`${table.meetupReminderMinutes} in (15, 30, 60)`)]);

export const dailyCheckInOccurrence = sqliteTable("daily_check_in_occurrence", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull().references(() => session.id, { onDelete: "cascade" }),
  communityId: text("community_id").notNull(),
  recipientId: text("recipient_id").notNull(),
  deviceId: text("device_id").notNull(),
  localDate: text("local_date").notNull(),
  slot: integer("slot").notNull(),
  dueAt: integer("due_at", { mode: "timestamp_ms" }).notNull(),
  timeZone: text("time_zone").notNull(),
  timingRevision: integer("timing_revision").notNull(),
  issued: integer("issued", { mode: "boolean" }).notNull().default(false),
  displayed: integer("displayed", { mode: "boolean" }).notNull().default(false),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.recipientId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  uniqueIndex("daily_check_in_occurrence_slot").on(table.sessionId, table.communityId, table.localDate, table.slot),
  index("daily_check_in_occurrence_age").on(table.dueAt),
  index("daily_check_in_occurrence_recipient").on(table.communityId, table.recipientId),
]);

export const pushIdentity = sqliteTable("push_identity", {
  id: integer("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
}, (table) => [check("push_identity_singleton", sql`${table.id} = 1`)]);

export const openChatWindow = sql`"category" = 'community-chat' AND "attempts" = 0`;

export const pushJob = sqliteTable("push_job", {
  id: text("id").primaryKey(),
  category: text("category", { enum: ["direct-message", "quick-invite", "daily-check-in", "meetup", "test", ...chatPushCategories] }).notNull(),
  communityId: text("community_id").notNull(),
  recipientId: text("recipient_id").notNull(),
  actorId: text("actor_id").notNull(),
  deviceId: text("device_id").notNull().references(() => pushDevice.id, { onDelete: "cascade" }),
  // The reference names a direct message or a category-specific event.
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
  uniqueIndex("push_job_chat_window").on(table.deviceId, table.communityId).where(openChatWindow),
]);

/** An opaque, device-bound reference for a current feed post or reaction lookup. */
export const chatPushEvent = sqliteTable("chat_push_event", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  messageId: text("message_id").notNull(),
  deviceId: text("device_id").notNull().references(() => pushDevice.id, { onDelete: "cascade" }),
  recipientId: text("recipient_id").notNull(),
  actorId: text("actor_id").notNull(),
  place: text("place").$type<ChatNotificationPlace>().notNull(),
  category: text("category", { enum: chatPushCategories }).notNull(),
  emoji: text("emoji", { enum: chatEmojis }),
  timingRevision: integer("timing_revision").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.recipientId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.actorId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  check("chat_push_event_source", sql`(${table.category} = 'reaction' and ${table.emoji} is not null and ${table.place} in ('community', 'announcements', 'direct'))
    or (${table.category} = 'community-chat' and ${table.emoji} is null and ${table.place} = 'community')
    or (${table.category} = 'announcements' and ${table.emoji} is null and ${table.place} = 'announcements')`),
  index("chat_push_event_expiry").on(table.expiresAt),
  index("chat_push_event_reaction").on(table.communityId, table.place, table.messageId, table.actorId, table.emoji),
  index("chat_push_event_recipient").on(table.recipientId),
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

export const meetupPushEvent = sqliteTable("meetup_push_event", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id"),
  ballotId: text("ballot_id"),
  actorId: text("actor_id").notNull(),
  recipientId: text("recipient_id").notNull(),
  deviceId: text("device_id").notNull().references(() => pushDevice.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["proposed", "ballot", "confirmed", "updated", "cancelled", "reply", "reminder"] }).notNull(),
  proposalRevision: integer("proposal_revision").notNull(),
  meetupVersion: integer("meetup_version").notNull(),
  replyActors: text("reply_actors", { mode: "json" }).$type<string[]>(),
  dueAt: integer("due_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  revoked: integer("revoked", { mode: "boolean" }).notNull().default(false),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.ballotId], foreignColumns: [meetupBallot.communityId, meetupBallot.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.recipientId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.actorId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  check("meetup_push_subject", sql`(${table.meetupId} is not null and ${table.ballotId} is null and ${table.kind} <> 'ballot')
    or (${table.meetupId} is null and ${table.ballotId} is not null and ${table.kind} = 'ballot')`),
  index("meetup_push_by_meetup").on(table.communityId, table.meetupId, table.kind),
  index("meetup_push_by_device").on(table.deviceId, table.kind),
  index("meetup_push_expiry").on(table.expiresAt),
  uniqueIndex("meetup_push_reminder_once").on(table.deviceId, table.meetupId, table.proposalRevision).where(sql`${table.kind} = 'reminder'`),
]);

export const notificationPrompt = sqliteTable("notification_prompt", {
  memberId: text("member_id").primaryKey().references(() => membership.id, { onDelete: "cascade" }),
  claimedAt: integer("claimed_at", { mode: "timestamp_ms" }).notNull(),
});

/** One current test per recipient. Losing its device invalidates delivery while retaining the cooldown. */
export const notificationTest = sqliteTable("notification_test", {
  recipientId: text("recipient_id").primaryKey(),
  id: text("id").notNull().unique(),
  communityId: text("community_id").notNull(),
  actorId: text("actor_id").notNull(),
  actorVersion: integer("actor_version").notNull(),
  recipientVersion: integer("recipient_version").notNull(),
  deviceId: text("device_id").references(() => pushDevice.id, { onDelete: "set null" }),
  timingRevision: integer("timing_revision").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  displayedAt: integer("displayed_at", { mode: "timestamp_ms" }),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.recipientId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.actorId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  index("notification_test_expiry").on(table.expiresAt),
]);
