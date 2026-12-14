import { sql } from "drizzle-orm";
import { check, foreignKey, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { membership } from "#platform/api/schema";

export const virtueCrewIdentity = sqliteTable("virtue_crew_import_identity", {
  communityId: text("community_id").notNull(),
  sourceKind: text("source_kind", { enum: ["member"] }).notNull(),
  sourceId: integer("source_id").notNull(),
  membershipId: text("membership_id").notNull().unique(),
  emailKey: text("email_key").unique(),
  googleSubject: text("google_subject").unique(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.sourceKind, table.sourceId] }),
  foreignKey({ columns: [table.communityId, table.membershipId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  check("virtue_crew_import_member_source", sql`${table.sourceKind} = 'member' and ${table.sourceId} > 0`),
]);
