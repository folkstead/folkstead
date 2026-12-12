import { createRoute, notFound, useRouter, useRouterState } from "@tanstack/react-router";
import { chatPageSchema } from "@folkstead/contracts/chat";
import { chatReportMineSchema } from "@folkstead/contracts/chat-report";
import { directConversationSchema, directMessagePageSchema } from "@folkstead/contracts/direct-message";
import { memberDirectorySchema } from "@folkstead/contracts/members";
import { api, communityPath } from "#platform/web";
import { chatSearch, chatSearchQuery, idSearch, routeResourceError } from "../../routing";
import type { CommunityParent } from "../../routing";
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
      const appRouter = useRouter();
      const current = chat.useRouteContext().community;
      const message = chat.useSearch().message;
      const initial = chat.useLoaderData();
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
      const appRouter = useRouter();
      const current = announcements.useRouteContext().community;
      const message = announcements.useSearch().message;
      const initial = announcements.useLoaderData();
      useLiveDirectInbox(current.id);
      return <ChatPageView key={initial.viewerMembershipId + ":announcements:" + (message ?? "live")} community={current} feed="announcements" initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const directMessages = createRoute({
    getParentRoute: () => community,
    path: "/chat/messages",
    component: function DirectMessages() {
      const appRouter = useRouter();
      return <DirectMessagesPage community={directMessages.useRouteContext().community} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const newDirectMessage = createRoute({
    getParentRoute: () => community,
    path: "/chat/messages/new",
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/members", memberDirectorySchema, { signal: abortController.signal, cache: "no-store" },
    ).catch(routeResourceError),
    component: function NewDirectMessage() {
      const appRouter = useRouter();
      return <NewMessagePage community={newDirectMessage.useRouteContext().community} directory={newDirectMessage.useLoaderData()} navigate={(url) => appRouter.history.push(url)} />;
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
      const appRouter = useRouter();
      const current = directConversation.useRouteContext().community;
      const message = directConversation.useSearch().message;
      const initial = directConversation.useLoaderData();
      return <DirectConversationPage key={initial.page.viewerMembershipId + ":direct:" + initial.conversation.id + ":" + (message ?? "live")} community={current}
        initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  const searchMessages = createRoute({
    getParentRoute: () => community,
    path: "/chat/search",
    validateSearch: chatSearchQuery,
    component: function SearchMessages() {
      const appRouter = useRouter();
      const current = searchMessages.useRouteContext().community;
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
      const appRouter = useRouter();
      return <MyReportsPage community={myReports.useRouteContext().community} initial={myReports.useLoaderData()} navigate={(url) => appRouter.history.push(url)} />;
    },
  });

  return [chat, announcements, directMessages, newDirectMessage, directConversation, searchMessages, myReports] as const;
}
