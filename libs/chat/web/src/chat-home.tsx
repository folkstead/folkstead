import { chatUnreadSummarySchema } from "#chat/contracts";
import { dataCards } from "#platform/web";
import type { AreaHome } from "#platform/web";
import { UnreadFeeds } from "./unread-feeds";

/** Chat's card on Home, Announcements & Chat, drawn from Chat's entry of Home's response. Downloaded only while Chat is on. */
export const home: AreaHome = dataCards(chatUnreadSummarySchema, { "unread-feeds": UnreadFeeds });
