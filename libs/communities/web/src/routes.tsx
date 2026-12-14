import { createRoute } from "@tanstack/react-router";
import { useContext } from "react";
import { communitiesSchema } from "@folkstead/contracts/community";
import { api, NoticeContext } from "#platform/web";
import type { OwnRouter, SecureParent } from "#platform/web";
import { CommunitiesDashboardPage } from "./communities-dashboard";
import { CommunitiesPage } from "./communities-page";
import { CreateCommunityPage } from "./create-community";

/** Your Communities, the Communities Dashboard, and Create a community, under the app's signed-in route. */
export function communitiesRoutes(secure: SecureParent) {
  const communities = createRoute({
    getParentRoute: () => secure,
    path: "/communities",
    loader: ({ abortController }) => api("/api/me/communities", communitiesSchema, { signal: abortController.signal }),
    component: function Communities() {
      return <CommunitiesPage communities={communities.useLoaderData<OwnRouter<typeof communities>>()} />;
    },
  });

  const communitiesDashboard = createRoute({
    getParentRoute: () => secure,
    path: "/communities/dashboard",
    component: function Dashboard() {
      const { session } = communitiesDashboard.useRouteContext<OwnRouter<typeof communitiesDashboard>>();
      return <CommunitiesDashboardPage key={session.id} accountId={session.id} />;
    },
  });

  const createCommunity = createRoute({
    getParentRoute: () => secure,
    path: "/communities/new",
    component: function CreateCommunity() {
      const setNotice = useContext(NoticeContext);
      return <CreateCommunityPage onCreated={() => setNotice("Community created.")} />;
    },
  });

  return [communities, communitiesDashboard, createCommunity] as const;
}
