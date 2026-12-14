import { canAdminister, hasAdminPermission } from "@folkstead/contracts/community";
import type { AdminPermission, Community } from "@folkstead/contracts/community";
import { hasFeature, ownerOnlyFeature } from "@folkstead/contracts/features";
import { createRoute, notFound, redirect } from "@tanstack/react-router";
import { areaPages, idSearch, onDemand } from "#platform/web";
import type { CommunityAdminParent, CommunityParent, OwnRouter } from "#platform/web";

/** Admin's pages, downloaded when a reviewer first opens Admin. */
export const adminPages = onDemand(() => import("./admin-pages"));

/** Admin is core and always on; the role check on `/admin` decides who opens it. */
const pages = (community: { features: readonly string[] }) => areaPages(community, "admin", adminPages);

/** Community Admin, open to the community’s owner and admins. Its pages register through `communityAdminRoutes`. */
function requireAdmin(community: Community) {
  if (!canAdminister(community.membership.role)) notFound({ throw: true });
}

const permissionGate = (permission: AdminPermission) => ({ context }: { context: { community: Community } }) => {
  if (!hasAdminPermission(context.community.membership, permission)) notFound({ throw: true });
};

export function communityAdminRoute(community: CommunityParent) {
  return createRoute({
    getParentRoute: () => community,
    path: "/admin",
    beforeLoad: ({ context }) => requireAdmin(context.community),
  });
}

/** Addresses from before Community Admin, kept so saved links still open the page that replaced them. */
export function legacyCommunityAdminRoutes(community: CommunityParent) {
  const legacyInvitations = createRoute({
    getParentRoute: () => community,
    path: "/invitations",
    beforeLoad: ({ context, params }) => {
      requireAdmin(context.community);
      redirect({ to: "/c/$slug/admin/members-and-invitations", params, replace: true, throw: true });
    },
  });

  const legacyProfileDateSettings = createRoute({
    getParentRoute: () => community,
    path: "/settings/profile-dates",
    beforeLoad: ({ context, params }) => {
      permissionGate("profileFields")({ context });
      redirect({ to: "/c/$slug/admin/profile-fields", params, replace: true, throw: true });
    },
  });

  return [legacyInvitations, legacyProfileDateSettings] as const;
}

export function communityAdminRoutes(communityAdmin: CommunityAdminParent) {
  const communityAdminHome = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/",
    loader: async ({ context, abortController }) => (await pages(context.community)).loadOpenReports(context.community.id, abortController.signal),
    component: function Admin() {
      const { CommunityAdminPage } = adminPages.loaded();
      return <CommunityAdminPage community={communityAdminHome.useRouteContext<OwnRouter<typeof communityAdminHome>>().community} openReports={communityAdminHome.useLoaderData<OwnRouter<typeof communityAdminHome>>()} />;
    },
  });

  const communityDetails = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/community-details",
    beforeLoad: permissionGate("settings"),
    loader: async ({ context }) => {
      await pages(context.community);
    },
    component: function Details() {
      const { AdminSection, CommunityDetailsPage } = adminPages.loaded();
      const current = communityDetails.useRouteContext<OwnRouter<typeof communityDetails>>().community;
      return <AdminSection slug={current.slug}><CommunityDetailsPage community={current} /></AdminSection>;
    },
  });

  const communityAppearance = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/appearance",
    beforeLoad: permissionGate("settings"),
    loader: async ({ context }) => {
      await pages(context.community);
    },
    component: function Appearance() {
      const { AdminSection, AppearancePage } = adminPages.loaded();
      const current = communityAppearance.useRouteContext<OwnRouter<typeof communityAppearance>>().community;
      return <AdminSection slug={current.slug}><AppearancePage community={current} /></AdminSection>;
    },
  });

  const helpQuestions = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/help-questions",
    beforeLoad: permissionGate("settings"),
    loader: async ({ context, abortController }) => (await pages(context.community)).loadHelpQuestions(context.community.id, abortController.signal),
    component: function HelpQuestions() {
      const { AdminSection, HelpQuestionsPage } = adminPages.loaded();
      const current = helpQuestions.useRouteContext<OwnRouter<typeof helpQuestions>>().community;
      return <AdminSection slug={current.slug}><HelpQuestionsPage community={current} initial={helpQuestions.useLoaderData<OwnRouter<typeof helpQuestions>>()} /></AdminSection>;
    },
  });

  const communityPages = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/community-pages",
    beforeLoad: permissionGate("settings"),
    loader: {
      // A save must refresh the revision before the editor unlocks.
      staleReloadMode: "blocking",
      handler: async ({ context, abortController }) => (await pages(context.community)).loadCommunityPages(context.community.id, abortController.signal),
    },
    component: function Pages() {
      const { AdminSection, CommunityPagesPage } = adminPages.loaded();
      const current = communityPages.useRouteContext<OwnRouter<typeof communityPages>>().community;
      return <AdminSection slug={current.slug}><CommunityPagesPage community={current} initial={communityPages.useLoaderData<OwnRouter<typeof communityPages>>()} /></AdminSection>;
    },
  });

  const features = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/features",
    beforeLoad: permissionGate("settings"),
    loader: async ({ context, abortController }) => (await pages(context.community)).loadFeatures(context.community.id, abortController.signal),
    component: function Features() {
      const { AdminSection, FeaturesPage } = adminPages.loaded();
      const current = features.useRouteContext<OwnRouter<typeof features>>().community;
      return <AdminSection slug={current.slug}><FeaturesPage community={current} settings={features.useLoaderData<OwnRouter<typeof features>>()} /></AdminSection>;
    },
  });

  const feature = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/features/$featureId",
    beforeLoad: ({ context, params }) => {
      permissionGate("settings")({ context });
      if (ownerOnlyFeature(params.featureId) && context.community.membership.role !== "owner") notFound({ throw: true });
    },
    loader: async ({ context, params, abortController }) =>
      (await pages(context.community)).loadFeature(context.community.id, params.featureId, abortController.signal),
    component: function Feature() {
      const { SingleFeaturePage } = adminPages.loaded();
      return <SingleFeaturePage community={feature.useRouteContext<OwnRouter<typeof feature>>().community} feature={feature.useLoaderData<OwnRouter<typeof feature>>()} />;
    },
  });

  const navigation = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/navigation",
    beforeLoad: permissionGate("settings"),
    loader: async ({ context }) => {
      await pages(context.community);
    },
    component: function Navigation() {
      const { AdminSection, NavigationPage } = adminPages.loaded();
      const current = navigation.useRouteContext<OwnRouter<typeof navigation>>().community;
      return <AdminSection slug={current.slug}><NavigationPage community={current} /></AdminSection>;
    },
  });

  // Automatic Posts moved: its two switches are features and its date is on Celebrations.
  const legacyAutomaticPosts = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/automatic-posts",
    beforeLoad: ({ context, params }) => {
      permissionGate("settings")({ context });
      redirect({ to: "/c/$slug/admin/features", params, replace: true, throw: true });
    },
  });

  const privacyAndAccess = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/privacy-and-access",
    beforeLoad: permissionGate("settings"),
    loader: async ({ context, abortController }) => {
      const view = await pages(context.community);
      return context.community.membership.role === "owner"
        ? view.loadPrivacyAndAccess(context.community.id, abortController.signal)
        : { chatHistory: undefined };
    },
    component: function Privacy() {
      const { AdminSection, PrivacyAndAccessPage } = adminPages.loaded();
      const current = privacyAndAccess.useRouteContext<OwnRouter<typeof privacyAndAccess>>().community;
      const { chatHistory } = privacyAndAccess.useLoaderData<OwnRouter<typeof privacyAndAccess>>();
      return <AdminSection slug={current.slug}><PrivacyAndAccessPage community={current} chatHistory={chatHistory} /></AdminSection>;
    },
  });

  const celebrations = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/celebrations",
    beforeLoad: permissionGate("settings"),
    loader: async ({ context, abortController }) => {
      // Off, the page does not exist: nothing is requested and nothing is downloaded.
      if (!hasFeature(context.community, "celebrations")) notFound({ throw: true });
      return (await pages(context.community)).loadCelebrations(context.community.id, abortController.signal);
    },
    component: function CelebrationsRoute() {
      const { AdminSection, CelebrationsPage } = adminPages.loaded();
      const current = celebrations.useRouteContext<OwnRouter<typeof celebrations>>().community;
      return <AdminSection slug={current.slug}><CelebrationsPage community={current} celebrations={celebrations.useLoaderData<OwnRouter<typeof celebrations>>()} /></AdminSection>;
    },
  });

  const membersAndInvitations = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/members-and-invitations",
    loader: async ({ context, abortController }) =>
      (await pages(context.community)).loadMembersAndInvitations(context.community.id, abortController.signal),
    component: function Invitations() {
      const { MembersAndInvitationsPage } = adminPages.loaded();
      const current = membersAndInvitations.useRouteContext<OwnRouter<typeof membersAndInvitations>>().community;
      return <MembersAndInvitationsPage community={current} initial={membersAndInvitations.useLoaderData<OwnRouter<typeof membersAndInvitations>>()} />;
    },
  });

  const communityReports = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/reports",
    loader: async ({ context, abortController }) => (await pages(context.community)).loadReports(context.community.id, abortController.signal),
    component: function Reports() {
      const { AdminSection, CommunityReportsPage } = adminPages.loaded();
      const current = communityReports.useRouteContext<OwnRouter<typeof communityReports>>().community;
      return <AdminSection slug={current.slug}><CommunityReportsPage community={current} initial={communityReports.useLoaderData<OwnRouter<typeof communityReports>>()} /></AdminSection>;
    },
  });

  const communityReport = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/reports/$reportId",
    loader: async ({ context, params, abortController }) => {
      if (!idSearch(params.reportId)) notFound({ throw: true });
      return (await pages(context.community)).loadReport(context.community.id, params.reportId, abortController.signal);
    },
    component: function Report() {
      const { CommunityReportPage } = adminPages.loaded();
      return <CommunityReportPage community={communityReport.useRouteContext<OwnRouter<typeof communityReport>>().community} initial={communityReport.useLoaderData<OwnRouter<typeof communityReport>>()} />;
    },
  });

  const profileDateSettings = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/profile-fields",
    beforeLoad: permissionGate("profileFields"),
    loader: async ({ context, abortController }) => (await pages(context.community)).loadProfileFields(context.community.id, abortController.signal),
    component: function Settings() {
      const { ProfileFieldsPage } = adminPages.loaded();
      const current = profileDateSettings.useRouteContext<OwnRouter<typeof profileDateSettings>>().community;
      return <ProfileFieldsPage community={current} initial={profileDateSettings.useLoaderData<OwnRouter<typeof profileDateSettings>>()} />;
    },
  });

  const activityLog = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/activity-log",
    beforeLoad: permissionGate("activityLog"),
    loader: async ({ context }) => { await pages(context.community); },
    component: function ActivityLog() {
      const { ActivityLogPage } = adminPages.loaded();
      const { community } = activityLog.useRouteContext<OwnRouter<typeof activityLog>>();
      return <ActivityLogPage key={community.id} community={community} />;
    },
  });

  return [communityAdminHome, communityDetails, communityAppearance, helpQuestions, communityPages, features, feature, navigation, celebrations, legacyAutomaticPosts, privacyAndAccess, membersAndInvitations, profileDateSettings, communityReports, communityReport, activityLog] as const;
}
