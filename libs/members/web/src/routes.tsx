import { createRoute } from "@tanstack/react-router";
import { memberDirectorySchema } from "#members/contracts";
import { api, communityPath, routeResourceError } from "#platform/web";
import type { CommunityParent } from "#platform/web";
import { MembersPage } from "./members-page";

/** The community's Members directory. A member's profile stays in the app, which composes Profile Dates and Chat. */
export function membersRoutes(community: CommunityParent) {
  const members = createRoute({
    getParentRoute: () => community,
    path: "/members",
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/members", memberDirectorySchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Members() {
      // A library cannot see the app's registered router, which types the context hooks, so the parent's context type is named here.
      const current = members.useRouteContext({ select: (context: CommunityParent["types"]["allContext"]) => context.community });
      return <MembersPage community={current} directory={members.useLoaderData()} />;
    },
  });

  return [members] as const;
}
