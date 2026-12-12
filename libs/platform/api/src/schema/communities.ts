import { sqliteTable, text, foreignKey } from "drizzle-orm/sqlite-core";
import { community, membership } from "./core.js";

export const communityLogo = sqliteTable("community_logo", {
  communityId: text("community_id").primaryKey().references(() => community.id),
  storageKey: text("storage_key").notNull().unique(),
  uploaderId: text("uploader_id").notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.uploaderId], foreignColumns: [membership.communityId, membership.id] }),
]);
