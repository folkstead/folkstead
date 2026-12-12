import { createRoute } from "@tanstack/react-router";
import { replyPageSchema, threadDetailSchema, threadPageSchema } from "@folkstead/contracts/conversation";
import { api } from "#platform/web";
import { routeResourceError } from "../../routing";
import type { CommunityParent } from "../../routing";
import { ConversationsPage, ThreadPage } from "./discussions";
import { threadPath, threadsPath } from "./resource";

export function discussionRoutes(community: CommunityParent) {
  const conversations = createRoute({
    getParentRoute: () => community,
    path: "/conversations",
    loader: ({ context, abortController }) => api(
      threadsPath(context.community.id), threadPageSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Conversations() {
      return <ConversationsPage community={conversations.useRouteContext().community} initial={conversations.useLoaderData()} />;
    },
  });

  const thread = createRoute({
    getParentRoute: () => community,
    path: "/conversations/$threadId",
    loader: async ({ context, params, abortController }) => {
      const path = threadPath(context.community.id, params.threadId);
      const [topic, replies] = await Promise.all([
        api(path, threadDetailSchema, { signal: abortController.signal }),
        api(path + "/replies", replyPageSchema, { signal: abortController.signal }),
      ]).catch(routeResourceError);
      return { topic, replies };
    },
    component: function Thread() {
      const { topic, replies } = thread.useLoaderData();
      return <ThreadPage key={topic.id} community={thread.useRouteContext().community} thread={topic} initial={replies} />;
    },
  });

  return [conversations, thread] as const;
}
