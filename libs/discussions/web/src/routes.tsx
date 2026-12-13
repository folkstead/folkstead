import { createRoute, notFound } from "@tanstack/react-router";
import { areaOn } from "@folkstead/contracts/areas";
import { areaPages, onDemand } from "#platform/web";
import type { CommunityParent, OwnRouter } from "#platform/web";

/** Discussions' pages, downloaded when a member first opens Discussions. A community with Discussions off never downloads them. */
export const discussionsPages = onDemand(() => import("./discussions-pages"));

export function discussionRoutes(community: CommunityParent) {
  const conversations = createRoute({
    getParentRoute: () => community,
    path: "/conversations",
    // Off answers like a missing page, before any request for the topics or download of the pages.
    beforeLoad: ({ context }) => {
      if (!areaOn(context.community.features, "discussions")) notFound({ throw: true });
    },
    loader: async ({ context, abortController }) =>
      (await areaPages(context.community, "discussions", discussionsPages)).loadThreads(context.community.id, abortController.signal),
    component: function Conversations() {
      const { ConversationsPage } = discussionsPages.loaded();
      const current = conversations.useRouteContext<OwnRouter<typeof conversations>>().community;
      return <ConversationsPage community={current} initial={conversations.useLoaderData<OwnRouter<typeof conversations>>()} />;
    },
  });

  const thread = createRoute({
    getParentRoute: () => community,
    path: "/conversations/$threadId",
    // Off answers like a missing page, before any request for the topics or download of the pages.
    beforeLoad: ({ context }) => {
      if (!areaOn(context.community.features, "discussions")) notFound({ throw: true });
    },
    loader: async ({ context, params, abortController }) =>
      (await areaPages(context.community, "discussions", discussionsPages)).loadThread(context.community.id, params.threadId, abortController.signal),
    component: function Thread() {
      const { ThreadPage } = discussionsPages.loaded();
      const { topic, replies } = thread.useLoaderData<OwnRouter<typeof thread>>();
      return <ThreadPage key={topic.id} community={thread.useRouteContext<OwnRouter<typeof thread>>().community} thread={topic} initial={replies} />;
    },
  });

  return [conversations, thread] as const;
}
