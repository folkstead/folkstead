import { sqliteTable, integer, text, index, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { communityThemes } from "#contracts/community";

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
});

export const community = sqliteTable("community", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  purpose: text("purpose").notNull(),
  guidelines: text("guidelines").notNull(),
  theme: text("theme", { enum: communityThemes }).notNull(),
  chatHistory: text("chat_history", { enum: ["all", "after-join"] }).notNull().default("all"),
  directMessages: text("direct_messages", { enum: ["on", "off"] }).notNull().default("on"),
  chatPhotos: text("chat_photos", { enum: ["on", "off"] }).notNull().default("on"),
  directMessagePhotos: text("direct_message_photos", { enum: ["on", "off"] }).notNull().default("on"),
  timeZone: text("time_zone").notNull().default("UTC"),
  joinNotices: text("join_notices", { enum: ["on", "off"] }).notNull().default("on"),
  attendanceNotices: text("attendance_notices", { enum: ["on", "off"] }).notNull().default("on"),
  // JSON text of the owner's feature choices, kept plain so it moves to PostgreSQL unchanged.
  featureSwitches: text("feature_switches").notNull().default("{}"),
  // A JSON array of area ids: the owner's order of the movable tabs. `[]` means record order.
  tabOrder: text("tab_order").notNull().default("[]"),
  // Set by platform staff. The plan is plain text so a retired plan never breaks a read; availability is JSON text kept the same way as the switches.
  plan: text("plan").notNull().default("standard"),
  featureAvailability: text("feature_availability").notNull().default("{}"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const membership = sqliteTable("membership", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => community.id),
  accountId: text("account_id").notNull().references(() => user.id),
  displayName: text("display_name").notNull(),
  role: text("role", { enum: ["owner", "member"] }).notNull(),
  createOperationKey: text("create_operation_key"),
  createRequestFingerprint: text("create_request_fingerprint"),
  status: text("status", { enum: ["active", "suspended", "revoked"] }).notNull().default("active"),
  accessVersion: integer("access_version").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("membership_account").on(table.communityId, table.accountId),
  unique("membership_community_id").on(table.communityId, table.id),
  index("membership_account_status").on(table.accountId, table.status),
  uniqueIndex("membership_create_operation").on(table.accountId, table.createOperationKey),
]);
