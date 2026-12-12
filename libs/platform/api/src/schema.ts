// Tables every feature may read: accounts, communities, and memberships. Feature tables live with their feature;
// apps/api/src/db/schema.ts gathers them all, and drizzle-kit reads this file as well as the app's schema folder.
export * from "./schema/core.js";
export * from "./schema/communities.js";
