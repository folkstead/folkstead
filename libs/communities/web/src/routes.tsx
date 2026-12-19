import { createRoute } from "@tanstack/react-router";
import { useContext } from "react";
import { communitiesSchema } from "@folkstead/contracts/community";
import { accountSetupSchema } from "@folkstead/contracts/setup";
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
    loader: async ({ abortController: { signal } }) => {
      const [list, setupOpen] = await Promise.all([
        api("/api/me/communities", communitiesSchema, { signal }),
        // The list matters more than the offer to finish setup, which is left out when it cannot be read.
        api("/api/account/setup", accountSetupSchema, { signal, cache: "no-store" }).then(({ complete }) => !complete, () => false),
      ]);
      return { list, setupOpen };
    },
    component: function Communities() {
      const { list, setupOpen } = communities.useLoaderData<OwnRouter<typeof communities>>();
      return <CommunitiesPage communities={list} setupOpen={setupOpen} />;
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
