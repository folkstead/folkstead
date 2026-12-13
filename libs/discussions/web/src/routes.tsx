import { createRoute, notFound } from "@tanstack/react-router";
import { areaOn } from "@folkstead/contracts/areas";
import { replyPageSchema, threadDetailSchema, threadPageSchema } from "#discussions/contracts";
import { api, routeResourceError } from "#platform/web";
import type { CommunityParent, OwnRouter } from "#platform/web";
import { ConversationsPage, ThreadPage } from "./discussions";
import { threadPath, threadsPath } from "./resource";

export function discussionRoutes(community: CommunityParent) {
  const conversations = createRoute({
    getParentRoute: () => community,
    path: "/conversations",
    // Off answers like a missing page, before any request for the topics.
    beforeLoad: ({ context }) => {
      if (!areaOn(context.community.features, "discussions")) notFound({ throw: true });
    },
    loader: ({ context, abortController }) => api(
      threadsPath(context.community.id), threadPageSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Conversations() {
      const current = conversations.useRouteContext<OwnRouter<typeof conversations>>().community;
      return <ConversationsPage community={current} initial={conversations.useLoaderData<OwnRouter<typeof conversations>>()} />;
    },
  });

  const thread = createRoute({
    getParentRoute: () => community,
    path: "/conversations/$threadId",
    // Off answers like a missing page, before any request for the topics.
    beforeLoad: ({ context }) => {
      if (!areaOn(context.community.features, "discussions")) notFound({ throw: true });
    },
    loader: async ({ context, params, abortController }) => {
      const path = threadPath(context.community.id, params.threadId);
      const [topic, replies] = await Promise.all([
        api(path, threadDetailSchema, { signal: abortController.signal }),
        api(path + "/replies", replyPageSchema, { signal: abortController.signal }),
      ]).catch(routeResourceError);
      return { topic, replies };
    },
    component: function Thread() {
      const { topic, replies } = thread.useLoaderData<OwnRouter<typeof thread>>();
      return <ThreadPage key={topic.id} community={thread.useRouteContext<OwnRouter<typeof thread>>().community} thread={topic} initial={replies} />;
    },
  });

  return [conversations, thread] as const;
}
