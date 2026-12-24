import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "#platform/api/schema";

/** One private draft per account. Never join it to a membership or an auth projection. */
export const accountDetails = sqliteTable("account_details", {
  accountId: text("account_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  details: text("details").notNull(),
});
