import { createRoute } from "@tanstack/react-router";
import { useContext } from "react";
import { accountStorageKey, NoticeContext } from "#platform/web";
import type { OwnRouter, SecureParent } from "#platform/web";
import type { DashboardControl } from "./dashboard-replies";
import { CommunitiesDashboardPage } from "./communities-dashboard";
import { readCommunities } from "./communities-data";
import { CommunitiesPage } from "./communities-page";
import { CreateCommunityPage } from "./create-community";

/** Your Communities, the Communities Dashboard, and Create a community, under the app's signed-in route. */
export function communitiesRoutes(
  secure: SecureParent, reply?: DashboardControl, suggestedName?: (signal: AbortSignal) => Promise<string | undefined>,
) {
  const communities = createRoute({
    getParentRoute: () => secure,
    path: "/communities",
    loader: ({ abortController: { signal } }) => readCommunities(signal),
    component: function Communities() {
      const { session } = communities.useRouteContext<OwnRouter<typeof communities>>();
      return <CommunitiesPage key={session.id} initial={communities.useLoaderData<OwnRouter<typeof communities>>()} />;
    },
  });

  const communitiesDashboard = createRoute({
    getParentRoute: () => secure,
    path: "/communities/dashboard",
    component: function Dashboard() {
      const { session } = communitiesDashboard.useRouteContext<OwnRouter<typeof communitiesDashboard>>();
      return <CommunitiesDashboardPage key={session.id} accountId={session.id} storageKey={accountStorageKey(session)} reply={reply} />;
    },
  });

  const createCommunity = createRoute({
    getParentRoute: () => secure,
    path: "/communities/new",
    loader: async ({ abortController }) => ({ name: await suggestedName?.(abortController.signal) }),
    component: function CreateCommunity() {
      const setNotice = useContext(NoticeContext);
      const { name } = createCommunity.useLoaderData<OwnRouter<typeof createCommunity>>();
      return <CreateCommunityPage suggestedName={name} onCreated={() => setNotice("Community created.")} />;
    },
  });

  return [communities, communitiesDashboard, createCommunity] as const;
}
