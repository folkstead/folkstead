import { createRoute, useRouter } from "@tanstack/react-router";
import { selfProfileDatesSchema } from "@folkstead/contracts/profile-dates";
import { api, communityPath } from "#platform/web";
import { routeResourceError } from "../../routing";
import type { CommunityParent } from "../../routing";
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
      return <ProfileDateEditor community={profile.useRouteContext().community} initial={profile.useLoaderData()}
        onAccessDenied={() => router.invalidate()} />;
    },
  });

  return [profile] as const;
}
