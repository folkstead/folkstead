import { sqliteTable, text, integer, foreignKey } from "drizzle-orm/sqlite-core";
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
