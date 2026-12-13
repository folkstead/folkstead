import { createRoute, useRouter } from "@tanstack/react-router";
import { selfProfileDatesSchema } from "#profile-dates/contracts";
import { api, communityPath, routeResourceError } from "#platform/web";
import type { CommunityParent, OwnRouter } from "#platform/web";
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
      const current = profile.useRouteContext<OwnRouter<typeof profile>>().community;
      return <ProfileDateEditor community={current} initial={profile.useLoaderData<OwnRouter<typeof profile>>()}
        onAccessDenied={() => router.invalidate()} onPhotoChanged={() => router.invalidate()} />;
    },
  });

  return [profile] as const;
}
