import { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";
import { user } from "#platform/api/schema";

export const accountUsualTimes = sqliteTable("account_usual_times", {
  accountId: text("account_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  slots: text("slots").notNull(),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" }).notNull(),
});
