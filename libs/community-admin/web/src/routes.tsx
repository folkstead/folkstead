import { Link, createRoute, notFound, redirect } from "@tanstack/react-router";
import { Suspense, useContext } from "react";
import { chatHistorySettingSchema, chatNoticesSettingSchema, chatPhotosSettingSchema, directMessagePhotosSettingSchema, directMessagesSettingSchema } from "@folkstead/contracts/community";
import { areaOn } from "@folkstead/contracts/areas";
import { featureRecords, featureSettingsSchema } from "@folkstead/contracts/features";
import { chatReportDetailSchema, chatReportListSchema, chatReportSummarySchema } from "#chat/contracts";
import { celebrationSettingsSchema, profileDateSettingsSchema } from "#profile-dates/contracts";
import { BackLink, Button, PageHeader, Spinner } from "@folkstead/ui/controls";
import { api, communityPath, NoticeContext, idSearch, requireCommunityOwner, routeResourceError } from "#platform/web";
import type { CommunityAdminParent, CommunityParent, OwnRouter } from "#platform/web";
import { ProfileDateSettingsPage } from "#profile-dates/web";
import { InvitationsPage, requestInvitations } from "#invitations/web";
import { CommunityReportPage, CommunityReportsPage } from "./chat-reports-admin";
import { AdminSection, AutomaticPostsPage, CommunityAdminPage, PrivacyAndAccessPage } from "./community-admin";
import { NavigationPage } from "./navigation";
import { FeaturePage, FeaturesPage, hiddenReason } from "./features";
import { AppearancePage, CommunityDetailsPage } from "./community-settings";
import { MemberAccess, requestMemberAccess } from "./member-access";

/** A page that does not exist answers as one. `notFound` throws, but its type does not say so. */
function unavailable(): never {
  notFound({ throw: true });
  throw new Error("Unreachable: notFound throws.");
}

/** Community Admin, open only to the community's owner. Its pages register through `communityAdminRoutes`. */
export function communityAdminRoute(community: CommunityParent) {
  return createRoute({
    getParentRoute: () => community,
    path: "/admin",
    beforeLoad: ({ context }) => requireCommunityOwner(context.community),
  });
}

/** Addresses from before Community Admin, kept so saved links still open the page that replaced them. */
export function legacyCommunityAdminRoutes(community: CommunityParent) {
  const legacyInvitations = createRoute({
    getParentRoute: () => community,
    path: "/invitations",
    beforeLoad: ({ context, params }) => {
      requireCommunityOwner(context.community);
      redirect({ to: "/c/$slug/admin/members-and-invitations", params, replace: true, throw: true });
    },
  });

  const legacyProfileDateSettings = createRoute({
    getParentRoute: () => community,
    path: "/settings/profile-dates",
    beforeLoad: ({ context, params }) => {
      requireCommunityOwner(context.community);
      redirect({ to: "/c/$slug/admin/profile-fields", params, replace: true, throw: true });
    },
  });

  return [legacyInvitations, legacyProfileDateSettings] as const;
}

export function communityAdminRoutes(communityAdmin: CommunityAdminParent) {
  const communityAdminHome = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/",
    // The count is a hint on a menu entry; the page must open without it.
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/chat/reports/summary", chatReportSummarySchema, { signal: abortController.signal, cache: "no-store" },
    ).then(({ open }) => open).catch(() => 0),
    component: function Admin() {
      return <CommunityAdminPage community={communityAdminHome.useRouteContext<OwnRouter<typeof communityAdminHome>>().community} openReports={communityAdminHome.useLoaderData<OwnRouter<typeof communityAdminHome>>()} />;
    },
  });

  const communityDetails = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/community-details",
    component: function Details() {
      const current = communityDetails.useRouteContext<OwnRouter<typeof communityDetails>>().community;
      return <AdminSection slug={current.slug}><CommunityDetailsPage community={current} /></AdminSection>;
    },
  });

  const communityAppearance = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/appearance",
    component: function Appearance() {
      const current = communityAppearance.useRouteContext<OwnRouter<typeof communityAppearance>>().community;
      return <AdminSection slug={current.slug}><AppearancePage community={current} /></AdminSection>;
    },
  });

  const loadFeatures = ({ context, abortController }: { context: { community: { id: string } }; abortController: AbortController }) => api(
    communityPath(context.community.id) + "/features", featureSettingsSchema, { signal: abortController.signal, cache: "no-store" },
  ).catch(routeResourceError);

  const features = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/features",
    loader: loadFeatures,
    component: function Features() {
      const current = features.useRouteContext<OwnRouter<typeof features>>().community;
      return <AdminSection slug={current.slug}><FeaturesPage community={current} settings={features.useLoaderData<OwnRouter<typeof features>>()} /></AdminSection>;
    },
  });

  const feature = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/features/$featureId",
    loader: async ({ context, params, abortController }) => {
      const settings = await loadFeatures({ context, abortController });
      const record = featureRecords.find(({ id }) => id === params.featureId);
      const own = settings.features.find(({ id }) => id === params.featureId);
      if (!record || !own) return unavailable();
      const hidden = hiddenReason(settings, record);
      return {
        record, mode: own.mode, locked: own.locked, ancestorOff: hidden && !hidden.locked ? hidden.parent.title : undefined,
        ancestorLocked: hidden?.locked ? hidden.parent.title : undefined,
      };
    },
    component: function Feature() {
      const current = feature.useRouteContext<OwnRouter<typeof feature>>().community;
      const { record, mode, ancestorOff, ancestorLocked, locked } = feature.useLoaderData<OwnRouter<typeof feature>>();
      return <>
        <BackLink><Link to="/c/$slug/admin/features" params={{ slug: current.slug }}>Back to Features</Link></BackLink>
        <FeaturePage key={record.id} community={current} record={record} mode={mode} {...(ancestorOff ? { ancestorOff } : {})} {...(ancestorLocked ? { ancestorLocked } : {})} {...(locked ? { locked } : {})} />
      </>;
    },
  });

  const navigation = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/navigation",
    component: function Navigation() {
      const current = navigation.useRouteContext<OwnRouter<typeof navigation>>().community;
      return <AdminSection slug={current.slug}><NavigationPage community={current} /></AdminSection>;
    },
  });

  const privacyAndAccess = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/privacy-and-access",
    loader: async ({ context, abortController }) => {
      const [history, photos, directPhotos, direct] = await Promise.all([
        api(communityPath(context.community.id) + "/settings/chat-history", chatHistorySettingSchema, { signal: abortController.signal, cache: "no-store" }),
        api(communityPath(context.community.id) + "/settings/chat-photos", chatPhotosSettingSchema, { signal: abortController.signal, cache: "no-store" }),
        api(communityPath(context.community.id) + "/settings/direct-message-photos", directMessagePhotosSettingSchema, { signal: abortController.signal, cache: "no-store" }),
        api(communityPath(context.community.id) + "/settings/direct-messages", directMessagesSettingSchema, { signal: abortController.signal, cache: "no-store" }),
      ]).catch(routeResourceError);
      return {
        chatHistory: history.chatHistory, directMessages: direct.directMessages,
        photos: { chat: photos.chatPhotos, direct: directPhotos.directMessagePhotos },
      };
    },
    component: function Privacy() {
      const current = privacyAndAccess.useRouteContext<OwnRouter<typeof privacyAndAccess>>().community;
      const { chatHistory, photos, directMessages } = privacyAndAccess.useLoaderData<OwnRouter<typeof privacyAndAccess>>();
      return <AdminSection slug={current.slug}><PrivacyAndAccessPage community={current} chatHistory={chatHistory} photos={photos} directMessages={directMessages} /></AdminSection>;
    },
  });

  const automaticPosts = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/automatic-posts",
    loader: async ({ context, abortController }) => {
      const [notices, celebrations] = await Promise.all([
        api(communityPath(context.community.id) + "/settings/chat-notices", chatNoticesSettingSchema, { signal: abortController.signal, cache: "no-store" }),
        api(communityPath(context.community.id) + "/profile-dates/celebrations", celebrationSettingsSchema, { signal: abortController.signal, cache: "no-store" }),
      ]).catch(routeResourceError);
      return { notices, celebrations };
    },
    component: function AutomaticPostsRoute() {
      const current = automaticPosts.useRouteContext<OwnRouter<typeof automaticPosts>>().community;
      const { notices, celebrations } = automaticPosts.useLoaderData<OwnRouter<typeof automaticPosts>>();
      return <AdminSection slug={current.slug}><AutomaticPostsPage community={current} notices={notices} celebrations={celebrations} /></AdminSection>;
    },
  });

  const membersAndInvitations = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/members-and-invitations",
    loader: async ({ context, abortController }) => {
      const memberAccess = requestMemberAccess(context.community.id, { signal: abortController.signal });
      const { sequence, response } = requestInvitations(
        communityPath(context.community.id) + "/invitations", { signal: abortController.signal },
      );
      const [access, rows] = await Promise.all([memberAccess, response]).catch(routeResourceError);
      return { access, invitations: { sequence, rows } };
    },
    component: function Invitations() {
      const current = membersAndInvitations.useRouteContext<OwnRouter<typeof membersAndInvitations>>().community;
      const initial = membersAndInvitations.useLoaderData<OwnRouter<typeof membersAndInvitations>>();
      const setNotice = useContext(NoticeContext);
      return <AdminSection slug={current.slug}>
        <PageHeader eyebrow={current.name} title="Members & Invitations" actions={areaOn(current.features, "members") ? (
          <Button asChild variant="secondary">
            <Link to="/c/$slug/members" params={{ slug: current.slug }}>View member directory</Link>
          </Button>
        ) : undefined}>Invite people and manage member access.</PageHeader>
        <div className="stack">
          <MemberAccess key={current.id + "-access"} community={current} initial={initial.access} setNotice={setNotice} />
          <InvitationsPage key={current.id + "-invitations"} community={current} initial={initial.invitations} setNotice={setNotice} />
        </div>
      </AdminSection>;
    },
  });

  const communityReports = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/reports",
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/chat/reports", chatReportListSchema, { signal: abortController.signal, cache: "no-store" },
    ).catch(routeResourceError),
    component: function Reports() {
      const current = communityReports.useRouteContext<OwnRouter<typeof communityReports>>().community;
      return <AdminSection slug={current.slug}><CommunityReportsPage community={current} initial={communityReports.useLoaderData<OwnRouter<typeof communityReports>>()} /></AdminSection>;
    },
  });

  const communityReport = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/reports/$reportId",
    loader: ({ context, params, abortController }) => {
      if (!idSearch(params.reportId)) notFound({ throw: true });
      return api(
        communityPath(context.community.id) + "/chat/reports/" + encodeURIComponent(params.reportId), chatReportDetailSchema, { signal: abortController.signal, cache: "no-store" },
      ).catch(routeResourceError);
    },
    component: function Report() {
      return <CommunityReportPage community={communityReport.useRouteContext<OwnRouter<typeof communityReport>>().community} initial={communityReport.useLoaderData<OwnRouter<typeof communityReport>>()} />;
    },
  });

  const profileDateSettings = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/profile-fields",
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/profile-dates/settings", profileDateSettingsSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Settings() {
      const current = profileDateSettings.useRouteContext<OwnRouter<typeof profileDateSettings>>().community;
      const initial = profileDateSettings.useLoaderData<OwnRouter<typeof profileDateSettings>>();
      return <AdminSection slug={current.slug}>
        <Suspense fallback={<div className="loading-center"><Spinner size="lg" label="Loading profile fields" /></div>}>
          <ProfileDateSettingsPage community={current} initial={initial} />
        </Suspense>
      </AdminSection>;
    },
  });

  return [communityAdminHome, communityDetails, communityAppearance, features, feature, navigation, automaticPosts, privacyAndAccess, membersAndInvitations, profileDateSettings, communityReports, communityReport] as const;
}
