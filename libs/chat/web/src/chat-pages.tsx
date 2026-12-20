import { chatPageSchema } from "@folkstead/contracts/chat";
import type { ChatFeed } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { chatReportMineSchema } from "#chat/contracts";
import { dailyTipListSchema } from "@folkstead/contracts/daily-tips";
import { directConversationSchema, directMessagePageSchema } from "#direct-messages/contracts";
import { memberDirectorySchema } from "#members/contracts";
import { api, communityPath, routeResourceError } from "#platform/web";
import { chatPath } from "./chat";
import { directMessagesPath, directPage } from "./direct-messages";

/*
 * Chat's pages and what their routes load, downloaded when a member first opens Chat. The routes in `routes.tsx` stay
 * in the app's first download and reach these only through `chatPages`.
 */

export { ChatPageView } from "./chat";
export { MyReportsPage } from "./chat-reports";
export { ChatSearchPage } from "./chat-search";
export { DailyTipsPage } from "./daily-tips";
export { useLiveDirectInbox } from "./direct-inbox";
export { DirectConversationPage, DirectMessagesPage, NewMessagePage } from "./direct-messages";

const around = (message: string | undefined) => message ? "?around=" + encodeURIComponent(message) : "";

/** Community Chat from the first unread message, Announcements from the newest, or either around one message. */
export function loadFeed(communityId: string, feed: ChatFeed, message: string | undefined, signal: AbortSignal) {
  return api(chatPath(communityId, feed) + "/messages" + (feed === "announcements" && !message ? "?newest=true" : around(message)), chatPageSchema, { signal }).catch(routeResourceError);
}

export function loadDailyTips(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/chat/daily-tips", dailyTipListSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

/** The members a new direct message can go to. */
export function loadMessageChoices(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/members/choices", memberDirectorySchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

/** One direct conversation and its messages, from the newest or around one message. */
export async function loadConversation(community: Community, conversationId: string, message: string | undefined, signal: AbortSignal) {
  const base = directMessagesPath(community.id) + "/" + encodeURIComponent(conversationId);
  const [conversation, page] = await Promise.all([
    api(base, directConversationSchema, { signal, cache: "no-store" }),
    api(base + "/messages" + around(message), directMessagePageSchema, { signal, cache: "no-store" }),
  ]).catch(routeResourceError);
  return { conversation, page: directPage(page, community, conversation) };
}

/** The reports the member has made. */
export function loadMyReports(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/chat/reports/mine", chatReportMineSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}
