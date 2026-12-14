import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { activityKinds } from "#contracts/activity-log";
import { community } from "./core.js";

export const communityActivity = sqliteTable("community_activity", {
  id: integer("id").notNull(),
  communityId: text("community_id").notNull().references(() => community.id, { onDelete: "cascade" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  kind: text("kind", { enum: activityKinds }).notNull(),
  // Community-local identities and names at the time of the event outlive membership removal for the retention window.
  actorId: text("actor_id").notNull(),
  actorName: text("actor_name").notNull(),
  subjectId: text("subject_id").notNull(),
  subjectName: text("subject_name").notNull(),
  previousName: text("previous_name"),
  reason: text("reason"),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.id] }),
  index("community_activity_page").on(table.communityId, table.createdAt, table.id),
  index("community_activity_expiry").on(table.createdAt),
]);
