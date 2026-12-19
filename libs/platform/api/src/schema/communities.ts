import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, foreignKey, check, primaryKey, uniqueIndex } from "drizzle-orm/sqlite-core";
import { memberReminderKinds } from "#contracts/member-reminders";
import { community, membership } from "./core.js";

export const communityLogo = sqliteTable("community_logo", {
  communityId: text("community_id").primaryKey().references(() => community.id),
  storageKey: text("storage_key").notNull().unique(),
  uploaderId: text("uploader_id").notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.uploaderId], foreignColumns: [membership.communityId, membership.id] }),
]);

// A member's profile photo: one row for each membership, with the key of its file and the last upload's client key and fingerprint.
export const memberPhoto = sqliteTable("member_photo", {
  membershipId: text("membership_id").primaryKey().references(() => membership.id),
  communityId: text("community_id").notNull().references(() => community.id),
  storageKey: text("storage_key").notNull().unique(),
  operationKey: text("operation_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// A committed deletion removes the photo row first. This queue survives process and filesystem failures.
export const memberPhotoRemoval = sqliteTable("member_photo_removal", {
  storageKey: text("storage_key").primaryKey(),
  communityId: text("community_id").notNull().references(() => community.id),
});

// One pending row per kind and membership. Inactive rows remember request keys so retries cannot reopen a task.
export const memberReminder = sqliteTable("member_reminder", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  id: text("id").notNull(),
  kind: text("kind", { enum: memberReminderKinds }).notNull(),
  pending: integer("pending", { mode: "boolean" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.membershipId, table.communityId, table.id] }),
  foreignKey({ columns: [table.communityId, table.membershipId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  check("member_reminder_kind", sql`${table.kind} IN ('profile-photo', 'usual-times', 'setup')`),
  uniqueIndex("member_reminder_pending").on(table.membershipId, table.communityId, table.kind).where(sql`${table.pending} = 1`),
]);
