import { sqliteTable, integer, text, foreignKey, primaryKey } from "drizzle-orm/sqlite-core";
import { membership, user } from "#platform/api/schema";

export const accountUsualTimes = sqliteTable("account_usual_times", {
  accountId: text("account_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  slots: text("slots").notNull(),
  // The device's IANA zone, never returned by any route. Day parts for the Available to call badge are read in it.
  timeZone: text("time_zone"),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" }).notNull(),
});

/** A member who chose to show the Available to call badge in one community. */
export const availableToCall = sqliteTable("available_to_call", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId] }),
  foreignKey({ columns: [table.communityId, table.membershipId], foreignColumns: [membership.communityId, membership.id] }),
]);
