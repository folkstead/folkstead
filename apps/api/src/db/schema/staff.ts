import { sqliteTable, integer, text, index } from "drizzle-orm/sqlite-core";
import { chatMessageReport } from "#chat/api/schema";
import { user } from "#platform/api/schema";
import { directMessageReport } from "#direct-messages/api/schema";

// One row per platform staff review request, kept for as long as the report record.
export const staffAccessLog = sqliteTable("staff_access_log", {
  id: text("id").primaryKey(),
  staffAccountId: text("staff_account_id").notNull().references(() => user.id),
  reportId: text("report_id").references(() => chatMessageReport.id),
  directReportId: text("direct_report_id").references(() => directMessageReport.id),
  action: text("action", { enum: ["list", "view", "resolve"] }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("staff_access_log_staff").on(table.staffAccountId, table.createdAt)]);
