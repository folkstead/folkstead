// Tables every feature may read: accounts, communities, and memberships. Feature tables live with their feature;
// apps/api/src/db/database.ts combines them with the app's tables, and drizzle-kit reads this file as well as the app's schema folder.
export * from "./schema/core.js";
export * from "./schema/communities.js";
export * from "./schema/activity-log.js";
export * from "./schema/passkey.js";
