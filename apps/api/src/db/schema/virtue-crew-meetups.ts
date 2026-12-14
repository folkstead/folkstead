import { sql } from "drizzle-orm";
import { check, foreignKey, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { meetup, meetupSeries } from "#meetups/api/schema";

export const virtueCrewMeetup = sqliteTable("virtue_crew_import_meetup", {
  communityId: text("community_id").notNull(),
  sourceId: integer("source_id").notNull(),
  meetupId: text("meetup_id").notNull().unique(),
  seriesAdjusted: integer("series_adjusted", { mode: "boolean" }),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.sourceId] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }).onDelete("cascade"),
  check("virtue_crew_import_meetup_source", sql`${table.sourceId} > 0`),
]);

export const virtueCrewMeetupSeries = sqliteTable("virtue_crew_import_meetup_series", {
  communityId: text("community_id").notNull(),
  sourceId: integer("source_id").notNull(),
  seriesId: text("series_id").notNull().unique(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.sourceId] }),
  foreignKey({ columns: [table.communityId, table.seriesId], foreignColumns: [meetupSeries.communityId, meetupSeries.id] }).onDelete("cascade"),
  check("virtue_crew_import_meetup_series_source", sql`${table.sourceId} > 0`),
]);
