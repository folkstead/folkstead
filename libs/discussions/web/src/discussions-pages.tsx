import { threadPageSchema } from "#discussions/contracts";
import { api, routeResourceError } from "#platform/web";
import { readThread, threadsPath } from "./resource";

/*
 * Discussions' pages and what their routes load, downloaded when a member first opens Discussions. The routes in
 * `routes.tsx` stay in the app's first download and reach these only through `discussionsPages`.
 */

export { ConversationsPage, ThreadPage } from "./discussions";

export function loadThreads(communityId: string, signal: AbortSignal) {
  return api(threadsPath(communityId), threadPageSchema, { signal }).catch(routeResourceError);
}

export function loadThread(communityId: string, threadId: string, signal: AbortSignal) {
  return readThread(communityId, threadId, signal).catch(routeResourceError);
}
