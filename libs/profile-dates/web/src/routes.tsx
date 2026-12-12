import { createRoute, useRouter } from "@tanstack/react-router";
import { selfProfileDatesSchema } from "#profile-dates/contracts";
import { api, communityPath, routeResourceError } from "#platform/web";
import type { CommunityParent } from "#platform/web";
import { ProfileDateEditor } from "./profile-date-editor";

export function profileRoutes(community: CommunityParent) {
  const profile = createRoute({
    getParentRoute: () => community,
    path: "/profile",
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/profile-dates/me", selfProfileDatesSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Profile() {
      const router = useRouter();
      // A library cannot see the app's registered router, which types the context hooks, so the parent's context type is named here.
      const current = profile.useRouteContext({ select: (context: CommunityParent["types"]["allContext"]) => context.community });
      return <ProfileDateEditor community={current} initial={profile.useLoaderData()}
        onAccessDenied={() => router.invalidate()} />;
    },
  });

  return [profile] as const;
}
