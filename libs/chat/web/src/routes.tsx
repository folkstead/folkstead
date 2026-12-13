import { createRoute, notFound, useRouter, useRouterState } from "@tanstack/react-router";
import { chatPageSchema } from "@folkstead/contracts/chat";
import { chatReportMineSchema } from "#chat/contracts";
import { directConversationSchema, directMessagePageSchema } from "#direct-messages/contracts";
import { memberDirectorySchema } from "#members/contracts";
import { api, communityPath, chatSearch, chatSearchQuery, idSearch, routeResourceError } from "#platform/web";
import type { CommunityParent, OwnRouter } from "#platform/web";
import { ChatPageView, chatPath } from "./chat";
import { MyReportsPage } from "./chat-reports";
import { ChatSearchPage } from "./chat-search";
import { useLiveDirectInbox } from "./direct-inbox";
import { DirectConversationPage, DirectMessagesPage, NewMessagePage, directMessagesPath, directPage } from "./direct-messages";

export function chatRoutes(community: CommunityParent) {
  const chat = createRoute({
    getParentRoute: () => community,
    path: "/chat",
    validateSearch: chatSearch,
    loaderDeps: ({ search }) => ({ message: search.message }),
    loader: ({ context, deps, abortController }) => api(
      chatPath(context.community.id, "community") + "/messages" + (deps.message ? "?around=" + encodeURIComponent(deps.message) : ""),
      chatPageSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Chat() {
      const appRouter = useRouter<OwnRouter<typeof chat>>();
      const current = chat.useRouteContext<OwnRouter<typeof chat>>().community;
      const message = chat.useSearch<OwnRouter<typeof chat>>().message;
      const initial = chat.useLoaderData<OwnRouter<typeof chat>>();
      useLiveDirectInbox(current.id);
      return <ChatPageView key={initial.viewerMembershipId + ":community:" + (message ?? "live")} community={current} feed="community" initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const announcements = createRoute({
    getParentRoute: () => community,
    path: "/chat/announcements",
    validateSearch: chatSearch,
    loaderDeps: ({ search }) => ({ message: search.message }),
    loader: ({ context, deps, abortController }) => api(
      chatPath(context.community.id, "announcements") + "/messages" + (deps.message ? "?around=" + encodeURIComponent(deps.message) : ""),
      chatPageSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Announcements() {
      const appRouter = useRouter<OwnRouter<typeof announcements>>();
      const current = announcements.useRouteContext<OwnRouter<typeof announcements>>().community;
      const message = announcements.useSearch<OwnRouter<typeof announcements>>().message;
      const initial = announcements.useLoaderData<OwnRouter<typeof announcements>>();
      useLiveDirectInbox(current.id);
      return <ChatPageView key={initial.viewerMembershipId + ":announcements:" + (message ?? "live")} community={current} feed="announcements" initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const directMessages = createRoute({
    getParentRoute: () => community,
    path: "/chat/messages",
    component: function DirectMessages() {
      const appRouter = useRouter<OwnRouter<typeof directMessages>>();
      return <DirectMessagesPage community={directMessages.useRouteContext<OwnRouter<typeof directMessages>>().community} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const newDirectMessage = createRoute({
    getParentRoute: () => community,
    path: "/chat/messages/new",
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/members/choices", memberDirectorySchema, { signal: abortController.signal, cache: "no-store" },
    ).catch(routeResourceError),
    component: function NewDirectMessage() {
      const appRouter = useRouter<OwnRouter<typeof newDirectMessage>>();
      return <NewMessagePage community={newDirectMessage.useRouteContext<OwnRouter<typeof newDirectMessage>>().community} directory={newDirectMessage.useLoaderData<OwnRouter<typeof newDirectMessage>>()} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const directConversation = createRoute({
    getParentRoute: () => community,
    path: "/chat/messages/$conversationId",
    validateSearch: chatSearch,
    loaderDeps: ({ search }) => ({ message: search.message }),
    loader: async ({ context, deps, params, abortController }) => {
      if (!idSearch(params.conversationId)) notFound({ throw: true });
      const base = directMessagesPath(context.community.id) + "/" + encodeURIComponent(params.conversationId);
      const [conversation, page] = await Promise.all([
        api(base, directConversationSchema, { signal: abortController.signal, cache: "no-store" }),
        api(base + "/messages" + (deps.message ? "?around=" + encodeURIComponent(deps.message) : ""), directMessagePageSchema, { signal: abortController.signal, cache: "no-store" }),
      ]).catch(routeResourceError);
      return { conversation, page: directPage(page, context.community, conversation) };
    },
    component: function DirectConversation() {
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
    component: function SearchMessages() {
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
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/chat/reports/mine", chatReportMineSchema, { signal: abortController.signal, cache: "no-store" },
    ).catch(routeResourceError),
    component: function MyChatReports() {
      const appRouter = useRouter<OwnRouter<typeof myReports>>();
      return <MyReportsPage community={myReports.useRouteContext<OwnRouter<typeof myReports>>().community} initial={myReports.useLoaderData<OwnRouter<typeof myReports>>()} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  return [chat, announcements, directMessages, newDirectMessage, directConversation, searchMessages, myReports] as const;
}
