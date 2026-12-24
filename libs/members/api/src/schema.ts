import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "#platform/api/schema";

/** One private draft per account. Never join it to a membership or an auth projection. */
export const accountDetails = sqliteTable("account_details", {
  accountId: text("account_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  details: text("details").notNull(),
});

/** One private photo per account, apart from every membership photo. The row outlives removal to keep its revision. */
export const accountPhoto = sqliteTable("account_photo", {
  accountId: text("account_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  storageKey: text("storage_key"),
  preference: text("preference", { enum: ["community", "skip"] }).notNull(),
  operationKey: text("operation_key"),
  fingerprint: text("fingerprint"),
});
