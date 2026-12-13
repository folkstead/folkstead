import { Fragment } from "react";
import { createRoute, useRouter } from "@tanstack/react-router";
import { hasFeature } from "@folkstead/contracts/features";
import { areaPages, onDemand, routeResourceError } from "#platform/web";
import type { CommunityParent, MemberSetting, OwnRouter } from "#platform/web";

/** The member's own Profile page, downloaded when a member first opens it. */
export const profilePages = onDemand(() => import("./profile-pages"));

/** The member's own profile page. Other features add panels through `settings`, in the order given; one whose feature is off is not loaded or shown. */
export function profileRoutes(community: CommunityParent, { settings }: { settings: readonly MemberSetting[] }) {
  const profile = createRoute({
    getParentRoute: () => community,
    path: "/profile",
    loader: ({ context, abortController }) => {
      const current = context.community;
      const { signal } = abortController;
      const shown = settings.filter((setting) => setting.feature === null || hasFeature(current, setting.feature));
      return Promise.all([
        areaPages(current, "profile", profilePages).then((pages) => pages.loadOwnProfile(current.id, signal)),
        Promise.all(shown.map(async (setting) => ({ id: setting.id, panel: await setting.load(current, signal) }))),
      ]).then(([profile, panels]) => ({ profile, panels })).catch(routeResourceError);
    },
    component: function Profile() {
      const { ProfileDateEditor } = profilePages.loaded();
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
