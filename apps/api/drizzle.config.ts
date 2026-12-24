import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  // Shared tables live in the platform library and feature tables with their feature; the rest are still in the app.
  schema: ["./libs/platform/api/src/schema", "./libs/communities/api/src/schema.ts", "./libs/members/api/src/schema.ts", "./libs/usual-times/api/src/schema.ts", "./libs/profile-dates/api/src/schema.ts", "./libs/direct-messages/api/src/schema.ts", "./libs/discussions/api/src/schema.ts", "./libs/meetups/api/src/schema.ts", "./libs/chat/api/src/schema.ts", "./libs/invitations/api/src/schema.ts", "./apps/api/src/db/schema"],
  out: "./apps/api/migrations",
});
