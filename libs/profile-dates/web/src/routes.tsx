import type { ComponentType } from "react";
import { createRoute, useRouter } from "@tanstack/react-router";
import { selfProfileDatesSchema } from "#profile-dates/contracts";
import { availableToCallSettingSchema } from "#usual-times/contracts";
import { AvailableToCallSetting } from "#usual-times/web";
import { api, communityPath, routeResourceError } from "#platform/web";
import type { Community } from "@folkstead/contracts/community";
import type { CommunityParent, OwnRouter } from "#platform/web";
import { ProfileDateEditor } from "./profile-date-editor";

/** A settings panel another feature owns, shown on the member's own profile page with the data its loader fetched. */
export type ProfileSection<T> = {
  load(communityId: string, signal: AbortSignal): Promise<T>;
  Panel: ComponentType<{ community: Community; initial: T; onAccessDenied(): void | Promise<void> }>;
};

export function profileRoutes<T>(community: CommunityParent, { privacy }: { privacy: ProfileSection<T> }) {
  const profile = createRoute({
    getParentRoute: () => community,
    path: "/profile",
    loader: ({ context, abortController }) => {
      const path = communityPath(context.community.id);
      const { signal } = abortController;
      return Promise.all([
        api(path + "/profile-dates/me", selfProfileDatesSchema, { signal }),
        api(path + "/available-to-call/me", availableToCallSettingSchema, { signal, cache: "no-store" }),
        privacy.load(context.community.id, signal),
      ]).then(([profile, availableToCall, section]) => ({ profile, availableToCall, section })).catch(routeResourceError);
    },
    component: function Profile() {
      const router = useRouter();
      const current = profile.useRouteContext<OwnRouter<typeof profile>>().community;
      const { profile: initial, availableToCall, section } = profile.useLoaderData<OwnRouter<typeof profile>>();
      const reload = () => router.invalidate();
      return <ProfileDateEditor community={current} initial={initial} onAccessDenied={reload} onPhotoChanged={reload}
        settings={<>
          <AvailableToCallSetting community={current} initial={availableToCall} onAccessDenied={reload} />
          <privacy.Panel community={current} initial={section} onAccessDenied={reload} />
        </>} />;
    },
  });

  return [profile] as const;
}
