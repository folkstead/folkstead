import { Fragment } from "react";
import { createRoute, useRouter } from "@tanstack/react-router";
import { hasFeature } from "@folkstead/contracts/features";
import { selfProfileDatesSchema } from "#profile-dates/contracts";
import { api, communityPath, routeResourceError } from "#platform/web";
import type { CommunityParent, MemberSetting, OwnRouter } from "#platform/web";
import { ProfileDateEditor } from "./profile-date-editor";

/** The member's own profile page. Other features add panels through `settings`, in the order given; one whose feature is off is not loaded or shown. */
export function profileRoutes(community: CommunityParent, { settings }: { settings: readonly MemberSetting[] }) {
  const profile = createRoute({
    getParentRoute: () => community,
    path: "/profile",
    loader: ({ context, abortController }) => {
      const path = communityPath(context.community.id);
      const { signal } = abortController;
      const shown = settings.filter((setting) => setting.feature === null || hasFeature(context.community, setting.feature));
      return Promise.all([
        api(path + "/profile-dates/me", selfProfileDatesSchema, { signal }),
        Promise.all(shown.map(async (setting) => ({ id: setting.id, panel: await setting.load(context.community, signal) }))),
      ]).then(([profile, panels]) => ({ profile, panels })).catch(routeResourceError);
    },
    component: function Profile() {
      const router = useRouter();
      const current = profile.useRouteContext<OwnRouter<typeof profile>>().community;
      const { profile: initial, panels } = profile.useLoaderData<OwnRouter<typeof profile>>();
      const reload = () => router.invalidate();
      return <ProfileDateEditor community={current} initial={initial} onAccessDenied={reload} onPhotoChanged={reload}
        settings={<>{panels.map(({ id, panel }) => <Fragment key={id}>{panel({ onAccessDenied: reload })}</Fragment>)}</>} />;
    },
  });

  return [profile] as const;
}
