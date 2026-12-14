import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { community } from "#platform/api/schema";

// The community publishes the ordered list in one save. Its revision protects that whole list from stale edits.
export const communityHelp = sqliteTable("community_help", {
  communityId: text("community_id").primaryKey().references(() => community.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  questions: text("questions").notNull(),
}, (table) => [check("community_help_revision_positive", sql`${table.revision} > 0`)]);
