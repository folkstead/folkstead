import { createRoute, useRouter } from "@tanstack/react-router";
import { selfProfileDatesSchema } from "#profile-dates/contracts";
import { availableToCallSettingSchema } from "#usual-times/contracts";
import { AvailableToCallSetting } from "#usual-times/web";
import { api, communityPath, routeResourceError } from "#platform/web";
import type { CommunityParent, OwnRouter } from "#platform/web";
import { ProfileDateEditor } from "./profile-date-editor";

export function profileRoutes(community: CommunityParent) {
  const profile = createRoute({
    getParentRoute: () => community,
    path: "/profile",
    loader: ({ context, abortController }) => {
      const path = communityPath(context.community.id);
      const { signal } = abortController;
      return Promise.all([
        api(path + "/profile-dates/me", selfProfileDatesSchema, { signal }),
        api(path + "/available-to-call/me", availableToCallSettingSchema, { signal, cache: "no-store" }),
      ]).then(([profile, availableToCall]) => ({ profile, availableToCall })).catch(routeResourceError);
    },
    component: function Profile() {
      const router = useRouter();
      const current = profile.useRouteContext<OwnRouter<typeof profile>>().community;
      const { profile: initial, availableToCall } = profile.useLoaderData<OwnRouter<typeof profile>>();
      const reload = () => router.invalidate();
      return <ProfileDateEditor community={current} initial={initial} onAccessDenied={reload} onPhotoChanged={reload}
        settings={<AvailableToCallSetting community={current} initial={availableToCall} onAccessDenied={reload} />} />;
    },
  });

  return [profile] as const;
}
