import { and, inArray } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { chatPushCategories } from "#contracts/notifications";
import type { ChatPushCategory } from "#contracts/notifications";
import type { Database } from "#platform/api";
import { chatPushEvent, pushJob } from "../db/schema/notifications.js";
import type { pushDevice } from "../db/schema/notifications.js";

export const chatDeviceCategory = {
  "community-chat": "communityChat",
  announcements: "announcements",
  reaction: "reactions",
} as const satisfies Record<ChatPushCategory, keyof typeof pushDevice.$inferSelect>;

/** Discard the job and its lookup together when a preference or reaction is withdrawn. */
export function deleteChatEvents(db: Pick<Database, "select" | "delete">, first: SQL, ...rest: SQL[]) {
  const condition = and(first, ...rest);
  const events = db.select({ id: chatPushEvent.id }).from(chatPushEvent).where(condition);
  db.delete(pushJob).where(and(inArray(pushJob.category, chatPushCategories), inArray(pushJob.messageId, events))).run();
  db.delete(chatPushEvent).where(condition).run();
}
