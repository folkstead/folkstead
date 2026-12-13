import { replyPageSchema, threadDetailSchema, threadPageSchema } from "#discussions/contracts";
import { api, routeResourceError } from "#platform/web";
import { threadPath, threadsPath } from "./resource";

/*
 * Discussions' pages and what their routes load, downloaded when a member first opens Discussions. The routes in
 * `routes.tsx` stay in the app's first download and reach these only through `discussionsPages`.
 */

export { ConversationsPage, ThreadPage } from "./discussions";

export function loadThreads(communityId: string, signal: AbortSignal) {
  return api(threadsPath(communityId), threadPageSchema, { signal }).catch(routeResourceError);
}

/** A topic and the first page of its replies. */
export async function loadThread(communityId: string, threadId: string, signal: AbortSignal) {
  const path = threadPath(communityId, threadId);
  const [topic, replies] = await Promise.all([
    api(path, threadDetailSchema, { signal }),
    api(path + "/replies", replyPageSchema, { signal }),
  ]).catch(routeResourceError);
  return { topic, replies };
}
