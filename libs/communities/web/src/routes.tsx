import { createRoute } from "@tanstack/react-router";
import { useContext } from "react";
import { z } from "zod";
import { communitiesSchema } from "@folkstead/contracts/community";
import { api, NoticeContext } from "#platform/web";
import type { SecureParent } from "#platform/web";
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
      return <CommunitiesPage communities={communities.useLoaderData()} />;
    },
  });

  const communitiesDashboard = createRoute({
    getParentRoute: () => secure,
    path: "/communities/dashboard",
    loader: ({ context }) => context.email,
    component: function Dashboard() {
      // Route hooks in a library are untyped: the route tree is registered in the app. So the loader passes the
      // account on, and it is checked here.
      const email = z.string().parse(communitiesDashboard.useLoaderData());
      return <CommunitiesDashboardPage key={email} email={email} />;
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
