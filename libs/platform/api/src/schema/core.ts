import { sql } from "drizzle-orm";
import { sqliteTable, check, integer, text, index, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { communityEmailPolicies, communityRoles, communityThemes } from "#contracts/community";

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  emailFree: integer("email_free", { mode: "boolean" }).notNull().default(false),
  username: text("username"),
  passwordResetNotice: text("password_reset_notice"),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status", { enum: ["active", "suspended", "staged"] }).notNull().default("active"),
  // Guided setup. Null completion means it is still open. Steps the member skipped are a JSON array of step ids; everything else is read from saved data.
  accountSetupCompletedAt: integer("account_setup_completed_at", { mode: "timestamp_ms" }),
  accountSetupSkippedSteps: text("account_setup_skipped_steps"),
}, (table) => [uniqueIndex("user_username").on(table.username)]);

export type CommunityEmailPolicy = (typeof communityEmailPolicies)[number];

// A null target retains the one-time record after consumption or removal.
export const switchingPrompt = sqliteTable("switching_prompt", {
  accountId: text("account_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  membershipId: text("membership_id").references(() => membership.id, { onDelete: "set null" }),
});

export const community = sqliteTable("community", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  purpose: text("purpose").notNull(),
  guidelines: text("guidelines").notNull(),
  theme: text("theme", { enum: communityThemes }).notNull(),
  chatHistory: text("chat_history", { enum: ["all", "after-join"] }).notNull().default("all"),
  timeZone: text("time_zone").notNull().default("UTC"),
  emailPolicy: text("email_policy", { enum: communityEmailPolicies }).notNull().default("verified-email-required"),
  // JSON text of the owner's feature choices, kept plain so it moves to PostgreSQL unchanged.
  featureSwitches: text("feature_switches").notNull().default("{}"),
  adminPermissions: text("admin_permissions").notNull().default("{}"),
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
  // A removed membership keeps only an anonymous key for retained community history.
  accountId: text("account_id").references(() => user.id),
  displayName: text("display_name").notNull(),
  role: text("role", { enum: communityRoles }).notNull(),
  createOperationKey: text("create_operation_key"),
  createRequestFingerprint: text("create_request_fingerprint"),
  status: text("status", { enum: ["active", "suspended", "revoked"] }).notNull().default("active"),
  accessVersion: integer("access_version").notNull().default(0),
  // Most recent reported calendar date in this community, with no time of day.
  lastActiveOn: text("last_active_on"),
  showMemberSince: integer("show_member_since", { mode: "boolean" }).notNull().default(true),
  // Guided setup for this membership alone, kept the same way as the account's.
  setupCompletedAt: integer("setup_completed_at", { mode: "timestamp_ms" }),
  setupSkippedSteps: text("setup_skipped_steps"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("membership_account").on(table.communityId, table.accountId),
  unique("membership_community_id").on(table.communityId, table.id),
  index("membership_account_status").on(table.accountId, table.status),
  uniqueIndex("membership_create_operation").on(table.accountId, table.createOperationKey),
  check("membership_detached", sql`account_id is not null or (status = 'revoked' and role = 'member' and display_name = 'Former member' and create_operation_key is null and create_request_fingerprint is null)`),
]);
