import { createRoute, notFound, useRouter, useRouterState } from "@tanstack/react-router";
import { hasFeature } from "@folkstead/contracts/features";
import type { FeatureId } from "@folkstead/contracts/features";
import { areaPages, chatSearch, chatSearchQuery, idSearch, onDemand } from "#platform/web";
import type { CommunityParent, OwnRouter } from "#platform/web";

/** Chat's pages, downloaded when a member first opens Chat. A community with Chat off never downloads them. */
export const chatPages = onDemand(() => import("./chat-pages"));
const myReportsPage = onDemand(() => import("./my-reports-page"));

/** A page of a feature that is off answers like a missing page, before any request or download. */
function requireFeature(community: { features: readonly string[] }, id: FeatureId) {
  if (!hasFeature(community, id)) notFound({ throw: true });
}

export function chatRoutes(community: CommunityParent) {
  const chat = createRoute({
    getParentRoute: () => community,
    path: "/chat",
    validateSearch: chatSearch,
    loaderDeps: ({ search }) => ({ message: search.message }),
    loader: async ({ context, deps, abortController }) =>
      (await areaPages(context.community, "chat", chatPages)).loadFeed(context.community.id, "community", deps.message, abortController.signal),
    component: function Chat() {
      // The pages arrived before the loader finished, so these are the same on every render.
      const { ChatPageView, useLiveDirectInbox } = chatPages.loaded();
      const appRouter = useRouter<OwnRouter<typeof chat>>();
      const current = chat.useRouteContext<OwnRouter<typeof chat>>().community;
      const message = chat.useSearch<OwnRouter<typeof chat>>().message;
      const initial = chat.useLoaderData<OwnRouter<typeof chat>>();
      useLiveDirectInbox(current);
      return <ChatPageView key={initial.viewerMembershipId + ":community:" + (message ?? "live")} community={current} feed="community" initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const announcements = createRoute({
    getParentRoute: () => community,
    path: "/chat/announcements",
    validateSearch: chatSearch,
    loaderDeps: ({ search }) => ({ message: search.message }),
    loader: async ({ context, deps, abortController }) => {
      requireFeature(context.community, "announcements");
      return (await areaPages(context.community, "chat", chatPages)).loadFeed(context.community.id, "announcements", deps.message, abortController.signal);
    },
    component: function Announcements() {
      const { ChatPageView, useLiveDirectInbox } = chatPages.loaded();
      const appRouter = useRouter<OwnRouter<typeof announcements>>();
      const current = announcements.useRouteContext<OwnRouter<typeof announcements>>().community;
      const message = announcements.useSearch<OwnRouter<typeof announcements>>().message;
      const initial = announcements.useLoaderData<OwnRouter<typeof announcements>>();
      useLiveDirectInbox(current);
      return <ChatPageView key={initial.viewerMembershipId + ":announcements:" + (message ?? "live")} community={current} feed="announcements" initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const directMessages = createRoute({
    getParentRoute: () => community,
    path: "/chat/messages",
    loader: async ({ context }) => {
      requireFeature(context.community, "direct-messages");
      await areaPages(context.community, "chat", chatPages);
    },
    component: function DirectMessages() {
      const { DirectMessagesPage } = chatPages.loaded();
      const appRouter = useRouter<OwnRouter<typeof directMessages>>();
      const current = directMessages.useRouteContext<OwnRouter<typeof directMessages>>().community;
      return <DirectMessagesPage community={current} navigate={(url) => appRouter.history.push(url)}
        startFromEmpty={(url) => appRouter.history.push(url, { emptyMessagesOrigin: { communityId: current.id, stage: "picker" } })}
        clearReturnFocus={() => {
          const { href, state } = appRouter.history.location;
          if (state.emptyMessagesOrigin?.stage !== "return" || state.emptyMessagesOrigin.communityId !== current.id) return;
          const nextState = { ...state };
          delete nextState.emptyMessagesOrigin;
          appRouter.history.replace(href, nextState);
        }} />;
    },
  });

  const newDirectMessage = createRoute({
    getParentRoute: () => community,
    path: "/chat/messages/new",
    loader: async ({ context, abortController }) => {
      requireFeature(context.community, "direct-messages");
      return (await areaPages(context.community, "chat", chatPages)).loadMessageChoices(context.community.id, abortController.signal);
    },
    component: function NewDirectMessage() {
      const { NewMessagePage } = chatPages.loaded();
      const appRouter = useRouter<OwnRouter<typeof newDirectMessage>>();
      const current = newDirectMessage.useRouteContext<OwnRouter<typeof newDirectMessage>>().community;
      return <NewMessagePage community={current} directory={newDirectMessage.useLoaderData<OwnRouter<typeof newDirectMessage>>()}
        navigate={(url) => appRouter.history.push(url)}
        cancelFromEmpty={(url) => appRouter.history.replace(url, { emptyMessagesOrigin: { communityId: current.id, stage: "return" } })} />;
    },
  });

  const directConversation = createRoute({
    getParentRoute: () => community,
    path: "/chat/messages/$conversationId",
    validateSearch: chatSearch,
    loaderDeps: ({ search }) => ({ message: search.message }),
    loader: async ({ context, deps, params, abortController }) => {
      if (!idSearch(params.conversationId)) notFound({ throw: true });
      requireFeature(context.community, "direct-messages");
      const pages = await areaPages(context.community, "chat", chatPages);
      return pages.loadConversation(context.community, params.conversationId, deps.message, abortController.signal);
    },
    component: function DirectConversation() {
      const { DirectConversationPage } = chatPages.loaded();
      const appRouter = useRouter<OwnRouter<typeof directConversation>>();
      const current = directConversation.useRouteContext<OwnRouter<typeof directConversation>>().community;
      const message = directConversation.useSearch<OwnRouter<typeof directConversation>>().message;
      const initial = directConversation.useLoaderData<OwnRouter<typeof directConversation>>();
      return <DirectConversationPage key={initial.page.viewerMembershipId + ":direct:" + initial.conversation.id + ":" + (message ?? "live")} community={current}
        initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const searchMessages = createRoute({
    getParentRoute: () => community,
    path: "/chat/search",
    validateSearch: chatSearchQuery,
    loader: async ({ context }) => {
      await areaPages(context.community, "chat", chatPages);
    },
    component: function SearchMessages() {
      const { ChatSearchPage } = chatPages.loaded();
      const appRouter = useRouter<OwnRouter<typeof searchMessages>>();
      const current = searchMessages.useRouteContext<OwnRouter<typeof searchMessages>>().community;
      const raw = useRouterState({ select: (state) => state.location.searchStr });
      const parsed = new URLSearchParams(raw);
      const { q, cursor } = chatSearchQuery({ q: parsed.get("q"), cursor: parsed.get("cursor") });
      return <ChatSearchPage key={current.id + ":" + (q ?? "") + ":" + (cursor ?? "")} community={current} q={q ?? ""} {...(cursor ? { cursor } : {})} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const myReports = createRoute({
    getParentRoute: () => community,
    path: "/chat/reports/mine",
    loader: async ({ context, abortController }) =>
      (await areaPages(context.community, "chat", myReportsPage)).loadMyReports(context.community.id, abortController.signal),
    component: function MyChatReports() {
      const { MyReportsPage } = myReportsPage.loaded();
      const appRouter = useRouter<OwnRouter<typeof myReports>>();
      return <MyReportsPage community={myReports.useRouteContext<OwnRouter<typeof myReports>>().community} initial={myReports.useLoaderData<OwnRouter<typeof myReports>>()} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const dailyTips = createRoute({
    getParentRoute: () => community,
    path: "/chat/daily-tips",
    loader: async ({ context, abortController }) => {
      requireFeature(context.community, "daily-tip");
      return (await areaPages(context.community, "chat", chatPages)).loadDailyTips(context.community.id, abortController.signal);
    },
    component: function DailyTips() {
      const { DailyTipsPage } = chatPages.loaded();
      const router = useRouter<OwnRouter<typeof dailyTips>>();
      const current = dailyTips.useRouteContext<OwnRouter<typeof dailyTips>>().community;
      const { tips } = dailyTips.useLoaderData<OwnRouter<typeof dailyTips>>();
      return <DailyTipsPage community={current} tips={tips} navigate={(url) => router.history.push(url)} />;
    },
  });

  return [chat, announcements, directMessages, newDirectMessage, directConversation, searchMessages, myReports, dailyTips] as const;
}
