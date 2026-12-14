import { sqliteTable, integer, text, index } from "drizzle-orm/sqlite-core";
import { community, user } from "#platform/api/schema";

export const invitation = sqliteTable("invitation", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => community.id),
  email: text("email").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  acceptedAt: integer("accepted_at", { mode: "timestamp_ms" }),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  deliveryStatus: text("delivery_status", { enum: ["pending", "sent", "failed", "not_requested"] }).notNull().default("pending"),
}, (table) => [index("invitation_community_email").on(table.communityId, table.email)]);

export const invitationEnrollment = sqliteTable("invitation_enrollment", {
  keyHash: text("key_hash").primaryKey(),
  invitationId: text("invitation_id").notNull().references(() => invitation.id, { onDelete: "cascade" }),
  accountId: text("account_id").unique().references(() => user.id, { onDelete: "set null" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  admittedAt: integer("admitted_at", { mode: "timestamp_ms" }),
}, (table) => [
  index("invitation_enrollment_invite_expiry").on(table.invitationId, table.expiresAt),
  index("invitation_enrollment_expiry").on(table.expiresAt),
]);
