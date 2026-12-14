import { sql } from "drizzle-orm";
import { check, foreignKey, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { chatMessage } from "#chat/api/schema";
import { directMessage } from "#direct-messages/api/schema";

// Legacy message IDs share one namespace across the feeds and private pairs of a source community.
export const virtueCrewMessage = sqliteTable("virtue_crew_import_message", {
  communityId: text("community_id").notNull(),
  sourceId: integer("source_id").notNull(),
  messageId: text("message_id").notNull().unique(),
  feed: text("feed", { enum: ["community", "announcements"] }),
  conversationId: text("conversation_id"),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.sourceId] }),
  check("virtue_crew_import_message_source", sql`${table.sourceId} > 0`),
  check("virtue_crew_import_message_scope", sql`(${table.feed} is null and ${table.conversationId} is not null)
    or (${table.feed} is not null and ${table.conversationId} is null)`),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId],
    foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId],
    foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }).onDelete("cascade"),
]);
