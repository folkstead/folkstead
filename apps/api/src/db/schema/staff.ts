import { sqliteTable, integer, text, index } from "drizzle-orm/sqlite-core";
import { chatMessageReport, meetupPhotoReport } from "#chat/api/schema";
import { community, user } from "#platform/api/schema";
import { directMessageReport } from "#direct-messages/api/schema";

// One row per platform staff review request, kept for as long as the report record.
export const staffAccessLog = sqliteTable("staff_access_log", {
  id: text("id").primaryKey(),
  staffAccountId: text("staff_account_id").references(() => user.id, { onDelete: "set null" }),
  reportId: text("report_id").references(() => chatMessageReport.id),
  meetupPhotoReportId: text("meetup_photo_report_id").references(() => meetupPhotoReport.id),
  directReportId: text("direct_report_id").references(() => directMessageReport.id),
  action: text("action", { enum: ["list", "view", "resolve"] }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("staff_access_log_staff").on(table.staffAccountId, table.createdAt)]);

// One row per change staff make to a community's plan or a feature's availability, with who made it.
export const staffCommunityChange = sqliteTable("staff_community_change", {
  id: text("id").primaryKey(),
  staffAccountId: text("staff_account_id").references(() => user.id, { onDelete: "set null" }),
  communityId: text("community_id").notNull().references(() => community.id),
  kind: text("kind", { enum: ["plan", "availability"] }).notNull(),
  featureId: text("feature_id"),
  from: text("from_value").notNull(),
  to: text("to_value").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("staff_community_change_community").on(table.communityId, table.createdAt)]);
