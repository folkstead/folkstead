import { Fragment } from "react";
import { UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";
import { createRoute, Link, useRouter } from "@tanstack/react-router";
import { hasFeature } from "@folkstead/contracts/features";
import { areaPages, onDemand, routeResourceError } from "#platform/web";
import type { CommunityParent, MemberSetting, OwnRouter } from "#platform/web";

/** The member's own Profile page, downloaded when a member first opens it. */
export const profilePages = onDemand(() => import("./profile-pages"));

/** The member's own profile page. Other features add panels through `settings`, in the order given; one whose feature is off is not loaded or shown. */
export function profileRoutes(community: CommunityParent, { settings, privacy }: { settings: readonly MemberSetting[]; privacy: readonly MemberSetting[] }) {
  const profile = createRoute({
    getParentRoute: () => community,
    path: "/profile",
    loader: ({ context, abortController }) => {
      const current = context.community;
      const { signal } = abortController;
      const loadPanels = (items: readonly MemberSetting[]) => Promise.all(items
        .filter((setting) => setting.feature === null || hasFeature(current, setting.feature))
        .map(async (setting) => ({ id: setting.id, panel: await setting.load(current, signal) })));
      return Promise.all([
        areaPages(current, "profile", profilePages).then((pages) => pages.loadOwnProfile(current.id, signal)),
        loadPanels(settings), loadPanels(privacy),
      ]).then(([[profile, sharing], panels, privacyPanels]) => ({ profile, sharing, panels, privacyPanels })).catch(routeResourceError);
    },
    component: function Profile() {
      const { ProfileDateEditor, ProfilePrivacy } = profilePages.loaded();
      const router = useRouter();
      const current = profile.useRouteContext<OwnRouter<typeof profile>>().community;
      const { profile: initial, sharing, panels, privacyPanels } = profile.useLoaderData<OwnRouter<typeof profile>>();
      const reload = () => router.invalidate();
      const renderPanels = (items: typeof panels) => items.map(({ id, panel }) =>
        <Fragment key={id}>{panel({ onAccessDenied: reload })}</Fragment>);
      return <ProfileDateEditor community={current} initial={initial} onAccessDenied={reload} onIdentityChanged={reload}
        navigation={(dirty) => <>
          <UnsavedChangesGuard when={dirty} />
          <Link to="/c/$slug/profile/view" params={{ slug: current.slug }}>View profile</Link>
        </>}
        settings={<>
          {renderPanels(panels)}
          <ProfilePrivacy community={current} initial={sharing} onAccessDenied={reload}>{renderPanels(privacyPanels)}</ProfilePrivacy>
        </>} />;
    },
  });

  return [profile] as const;
}
