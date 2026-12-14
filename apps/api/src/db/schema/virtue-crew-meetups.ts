import { sql } from "drizzle-orm";
import { check, foreignKey, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { meetup } from "#meetups/api/schema";

export const virtueCrewMeetup = sqliteTable("virtue_crew_import_meetup", {
  communityId: text("community_id").notNull(),
  sourceId: integer("source_id").notNull(),
  meetupId: text("meetup_id").notNull().unique(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.sourceId] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }).onDelete("cascade"),
  check("virtue_crew_import_meetup_source", sql`${table.sourceId} > 0`),
]);
