import { sqliteTable, integer, text, index } from "drizzle-orm/sqlite-core";
import { community } from "#platform/api/schema";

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
