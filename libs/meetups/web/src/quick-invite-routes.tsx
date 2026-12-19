import { createRoute, notFound, useRouter } from "@tanstack/react-router";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { areaPages, idSearch, onDemand } from "#platform/web";
import type { CommunityParent, OnDemand, OwnRouter } from "#platform/web";
import type { MeetupMessageAction } from "./meetup-welcome";

const pages = onDemand(() => import("./quick-invite-pages"));

export function quickInviteRoutes(parent: CommunityParent, messageAction?: OnDemand<MeetupMessageAction>) {
  async function loadPages(community: Community, withMessages: boolean) {
    const [loaded] = await Promise.all([
      areaPages(community, "meetups", pages),
      withMessages && hasFeature(community, "direct-messages") ? messageAction?.load().catch(() => undefined) : undefined,
    ]);
    return loaded;
  }

  const list = createRoute({
    getParentRoute: () => parent,
    path: "/meetups/quick-invites",
    validateSearch: (search: Record<string, unknown>): { view?: "history" } => search.view === "history" ? { view: "history" } : {},
    loader: async ({ context, abortController }) => (await loadPages(context.community, true)).loadQuickInvites(context.community.id, abortController.signal),
    component: function QuickInvitesPage() {
      const { QuickInviteList } = pages.loaded();
      const community = list.useRouteContext<OwnRouter<typeof list>>().community;
      const initial = list.useLoaderData<OwnRouter<typeof list>>();
      const view = list.useSearch<OwnRouter<typeof list>>().view ?? "active";
      const router = useRouter<OwnRouter<typeof list>>();
      const MessageAction = hasFeature(community, "direct-messages") ? messageAction?.peek() : undefined;
      return <QuickInviteList key={community.id} community={community} initial={initial} view={view}
        {...(MessageAction && { messageAction: (organizer) => <MessageAction community={community} membershipId={organizer.id}
          label={"Message " + organizer.displayName} variant="secondary" navigate={(url) => router.history.push(url)} /> })} />;
    },
  });

  const create = createRoute({
    getParentRoute: () => parent,
    path: "/meetups/quick-invites/new",
    loader: async ({ context }) => { await loadPages(context.community, false); },
    component: function NewQuickInvite() {
      const { QuickInviteForm } = pages.loaded();
      const { community } = create.useRouteContext<OwnRouter<typeof create>>();
      return <QuickInviteForm key={community.id} community={community} />;
    },
  });

  const detail = createRoute({
    getParentRoute: () => parent,
    path: "/meetups/quick-invites/$inviteId",
    loader: async ({ context, params, abortController }) => {
      if (!idSearch(params.inviteId)) notFound({ throw: true });
      return (await loadPages(context.community, true)).loadQuickInvite(context.community.id, params.inviteId, abortController.signal);
    },
    component: function QuickInviteDetail() {
      const { QuickInviteDetails } = pages.loaded();
      const { community } = detail.useRouteContext<OwnRouter<typeof detail>>();
      const initial = detail.useLoaderData<OwnRouter<typeof detail>>();
      const router = useRouter<OwnRouter<typeof detail>>();
      const MessageAction = hasFeature(community, "direct-messages") ? messageAction?.peek() : undefined;
      return <QuickInviteDetails key={community.id + ":" + initial.id} community={community} initial={initial}
        {...(MessageAction && { messageAction: (organizer) => <MessageAction community={community} membershipId={organizer.id}
          label={"Message " + organizer.displayName} variant="secondary" navigate={(url) => router.history.push(url)} /> })} />;
    },
  });

  const edit = createRoute({
    getParentRoute: () => parent,
    path: "/meetups/quick-invites/$inviteId/edit",
    loader: async ({ context, params, abortController }) => {
      if (!idSearch(params.inviteId)) notFound({ throw: true });
      return (await loadPages(context.community, false)).loadQuickInvite(context.community.id, params.inviteId, abortController.signal);
    },
    component: function EditQuickInvitePage() {
      const { EditQuickInvite } = pages.loaded();
      const { community } = edit.useRouteContext<OwnRouter<typeof edit>>();
      const initial = edit.useLoaderData<OwnRouter<typeof edit>>();
      return <EditQuickInvite key={community.id + ":" + initial.id} community={community} initial={initial} />;
    },
  });

  return [list, create, detail, edit] as const;
}
