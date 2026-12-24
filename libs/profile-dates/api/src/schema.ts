import { sql } from "drizzle-orm";
import { sqliteTable, integer, text, index, unique, foreignKey, primaryKey, check, uniqueIndex } from "drizzle-orm/sqlite-core";
import { profileDefaultKeys, profileSectionIcons } from "#profile-dates/contracts";
import { community, membership } from "#platform/api/schema";

export const profileDateSettings = sqliteTable("profile_date_settings", {
  communityId: text("community_id").primaryKey().references(() => community.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
});

export const profileDateSection = sqliteTable("profile_date_section", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => profileDateSettings.communityId, { onDelete: "cascade" }),
  parentId: text("parent_id"),
  name: text("name").notNull(),
  icon: text("icon", { enum: profileSectionIcons }),
  position: integer("position").notNull(),
}, (table) => [
  unique("profile_date_section_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.parentId], foreignColumns: [table.communityId, table.id] }),
]);

export const profileDateField = sqliteTable("profile_date_field", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => profileDateSettings.communityId, { onDelete: "cascade" }),
  sectionId: text("section_id"),
  name: text("name").notNull(),
  helpText: text("help_text").notNull(),
  type: text("type", { enum: ["date", "choice", "text", "link", "phone", "email"] }).notNull().default("date"),
  // The fixed-at-creation setting, which has no database constraint: a date stores "month-day" or "full-date",
  // a choice "single" or "multiple", a text "short" or "multiline", a link "https", and a phone or email "none".
  // Only choice, text, and link fields can be community-visible.
  format: text("format", { enum: ["month-day", "full-date", "single", "multiple", "short", "multiline", "https", "none"] }).notNull(),
  archived: integer("archived", { mode: "boolean" }).notNull(),
  // Members missing a required value are nudged, never blocked.
  required: integer("required", { mode: "boolean" }).notNull().default(false),
  sharing: text("sharing", { enum: ["only-me", "selected-members", "member-chooses", "selected-or-community", "community-visible"] }).notNull().default("member-chooses"),
  position: integer("position").notNull(),
  // Set only by the default-field seed, so a copy from Your Details knows which field it was made for. Cleared for good when an
  // owner edits the label or help. Never set from a label or a position.
  defaultKey: text("default_key", { enum: profileDefaultKeys }),
}, (table) => [
  unique("profile_date_field_community_id").on(table.communityId, table.id),
  uniqueIndex("profile_date_field_default_key").on(table.communityId, table.defaultKey),
  foreignKey({ columns: [table.communityId, table.sectionId], foreignColumns: [profileDateSection.communityId, profileDateSection.id] }),
]);

export const profileDateEntry = sqliteTable("profile_date_entry", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
  value: text("value"),
  shared: integer("shared", { mode: "boolean" }).notNull(),
  version: integer("version").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId] }),
  foreignKey({ columns: [table.communityId, table.membershipId], foreignColumns: [membership.communityId, membership.id] })
    .onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.fieldId], foreignColumns: [profileDateField.communityId, profileDateField.id] })
    .onDelete("cascade"),
  index("profile_date_entry_field").on(table.communityId, table.fieldId),
]);

/** The required fields a member was missing when they dismissed the Home card. */
export const profileRequiredDismissal = sqliteTable("profile_required_dismissal", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId] }),
  foreignKey({ columns: [table.communityId, table.membershipId], foreignColumns: [membership.communityId, membership.id] })
    .onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.fieldId], foreignColumns: [profileDateField.communityId, profileDateField.id] })
    .onDelete("cascade"),
]);

/**
 * Which Date field Community Chat celebrates while the `celebrations` feature is on. No row means no field. The field is a
 * full-date, active Date field; archiving it clears the choice. Saving never changes the layout revision.
 */
export const profileCelebrationSettings = sqliteTable("profile_celebration_settings", {
  communityId: text("community_id").primaryKey().references(() => community.id, { onDelete: "cascade" }),
  fieldId: text("field_id"),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.fieldId], foreignColumns: [profileDateField.communityId, profileDateField.id] }),
]);

/** A member's consent to be celebrated for one field. Only that member ever reads it. Removed with the membership or the field. */
export const profileCelebrationConsent = sqliteTable("profile_celebration_consent", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
  consentedAt: integer("consented_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId] }),
  foreignKey({ columns: [table.communityId, table.membershipId], foreignColumns: [membership.communityId, membership.id] })
    .onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.fieldId], foreignColumns: [profileDateField.communityId, profileDateField.id] })
    .onDelete("cascade"),
  index("profile_celebration_consent_field").on(table.communityId, table.fieldId),
]);

/**
 * A milestone that came due and was settled: one row per member, field, starting date, and milestone, and one per member, field,
 * and day. Written when the celebration comes due, whether or not Chat took the post, so a celebration that comes due while Chat
 * is off is never posted late. Chat keeps the card itself in `chat_celebration`.
 */
export const profileDateCelebration = sqliteTable("profile_date_celebration", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
  startDate: text("start_date").notNull(),
  day: text("day").notNull(),
  unit: text("unit", { enum: ["week", "month", "year"] }).notNull(),
  count: integer("count").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId, table.startDate, table.unit, table.count] }),
  check("profile_date_celebration_count", sql`${table.count} > 0`),
  foreignKey({ columns: [table.communityId, table.membershipId], foreignColumns: [membership.communityId, membership.id] })
    .onDelete("cascade"),
  unique("profile_date_celebration_day").on(table.communityId, table.membershipId, table.fieldId, table.day),
]);

export const profileDateGrant = sqliteTable("profile_date_grant", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
  recipientId: text("recipient_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId, table.recipientId] }),
  foreignKey({
    columns: [table.communityId, table.membershipId, table.fieldId],
    foreignColumns: [profileDateEntry.communityId, profileDateEntry.membershipId, profileDateEntry.fieldId],
  }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.recipientId], foreignColumns: [membership.communityId, membership.id] })
    .onDelete("cascade"),
  check("profile_date_grant_not_self", sql`${table.membershipId} <> ${table.recipientId}`),
  index("profile_date_grant_recipient").on(table.communityId, table.recipientId),
]);

export const profileFieldOption = sqliteTable("profile_field_option", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  fieldId: text("field_id").notNull(),
  label: text("label").notNull(),
  position: integer("position").notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.fieldId], foreignColumns: [profileDateField.communityId, profileDateField.id] })
    .onDelete("cascade"),
  unique("profile_field_option_field_id").on(table.communityId, table.fieldId, table.id),
]);

export const profileFieldChoice = sqliteTable("profile_field_choice", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
  optionId: text("option_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId, table.optionId] }),
  foreignKey({
    columns: [table.communityId, table.membershipId, table.fieldId],
    foreignColumns: [profileDateEntry.communityId, profileDateEntry.membershipId, profileDateEntry.fieldId],
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.communityId, table.fieldId, table.optionId],
    foreignColumns: [profileFieldOption.communityId, profileFieldOption.fieldId, profileFieldOption.id],
  }).onDelete("cascade"),
  index("profile_field_choice_option").on(table.communityId, table.fieldId, table.optionId),
]);
