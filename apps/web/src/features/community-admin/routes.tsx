import { Link, createRoute, lazyRouteComponent, notFound, redirect } from "@tanstack/react-router";
import { Suspense, useContext } from "react";
import { chatHistorySettingSchema, chatNoticesSettingSchema, chatPhotosSettingSchema, directMessagesSettingSchema } from "@folkstead/contracts/community";
import { chatReportDetailSchema, chatReportListSchema, chatReportSummarySchema } from "@folkstead/contracts/chat-report";
import { profileDateSettingsSchema } from "@folkstead/contracts/profile-dates";
import { Button, PageHeader, Spinner } from "@folkstead/ui/controls";
import { api, communityPath } from "../../api";
import { InvitationsPage, requestInvitations } from "../../routes/invitations";
import { idSearch, requireCommunityOwner, routeResourceError } from "../../routing";
import type { CommunityAdminParent, CommunityParent } from "../../routing";
import { NoticeContext } from "../../state";
import { CommunityReportPage, CommunityReportsPage } from "./chat-reports-admin";
import { AdminSection, AutomaticPostsPage, CommunityAdminPage, PrivacyAndAccessPage } from "./community-admin";
import { AppearancePage, CommunityDetailsPage } from "./community-settings";
import { MemberAccess, requestMemberAccess } from "./member-access";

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

const ProfileDateSettingsPage = lazyRouteComponent(
  () => import("../profile-dates/profile-date-settings"), "ProfileDateSettingsPage",
);

export function communityAdminRoutes(communityAdmin: CommunityAdminParent) {
  const communityAdminHome = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/",
    // The count is a hint on a menu entry; the page must open without it.
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/chat/reports/summary", chatReportSummarySchema, { signal: abortController.signal, cache: "no-store" },
    ).then(({ open }) => open).catch(() => 0),
    component: function Admin() {
      return <CommunityAdminPage community={communityAdminHome.useRouteContext().community} openReports={communityAdminHome.useLoaderData()} />;
    },
  });

  const communityDetails = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/community-details",
    component: function Details() {
      const current = communityDetails.useRouteContext().community;
      return <AdminSection slug={current.slug}><CommunityDetailsPage community={current} /></AdminSection>;
    },
  });

  const communityAppearance = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/appearance",
    component: function Appearance() {
      const current = communityAppearance.useRouteContext().community;
      return <AdminSection slug={current.slug}><AppearancePage community={current} /></AdminSection>;
    },
  });

  const privacyAndAccess = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/privacy-and-access",
    loader: async ({ context, abortController }) => {
      const [history, photos, direct] = await Promise.all([
        api(communityPath(context.community.id) + "/settings/chat-history", chatHistorySettingSchema, { signal: abortController.signal, cache: "no-store" }),
        api(communityPath(context.community.id) + "/settings/chat-photos", chatPhotosSettingSchema, { signal: abortController.signal, cache: "no-store" }),
        api(communityPath(context.community.id) + "/settings/direct-messages", directMessagesSettingSchema, { signal: abortController.signal, cache: "no-store" }),
      ]).catch(routeResourceError);
      return { chatHistory: history.chatHistory, chatPhotos: photos.chatPhotos, directMessages: direct.directMessages };
    },
    component: function Privacy() {
      const current = privacyAndAccess.useRouteContext().community;
      const { chatHistory, chatPhotos, directMessages } = privacyAndAccess.useLoaderData();
      return <AdminSection slug={current.slug}><PrivacyAndAccessPage community={current} chatHistory={chatHistory} chatPhotos={chatPhotos} directMessages={directMessages} /></AdminSection>;
    },
  });

  const automaticPosts = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/automatic-posts",
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/settings/chat-notices", chatNoticesSettingSchema, { signal: abortController.signal, cache: "no-store" },
    ).catch(routeResourceError),
    component: function AutomaticPostsRoute() {
      const current = automaticPosts.useRouteContext().community;
      return <AdminSection slug={current.slug}><AutomaticPostsPage community={current} notices={automaticPosts.useLoaderData()} /></AdminSection>;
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
      const current = membersAndInvitations.useRouteContext().community;
      const initial = membersAndInvitations.useLoaderData();
      const setNotice = useContext(NoticeContext);
      return <AdminSection slug={current.slug}>
        <PageHeader eyebrow={current.name} title="Members & Invitations" actions={
          <Button asChild variant="secondary">
            <Link to="/c/$slug/members" params={{ slug: current.slug }}>View member directory</Link>
          </Button>
        }>Invite people and manage member access.</PageHeader>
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
      const current = communityReports.useRouteContext().community;
      return <AdminSection slug={current.slug}><CommunityReportsPage community={current} initial={communityReports.useLoaderData()} /></AdminSection>;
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
      return <CommunityReportPage community={communityReport.useRouteContext().community} initial={communityReport.useLoaderData()} />;
    },
  });

  const profileDateSettings = createRoute({
    getParentRoute: () => communityAdmin,
    path: "/profile-fields",
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/profile-dates/settings", profileDateSettingsSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Settings() {
      const current = profileDateSettings.useRouteContext().community;
      const initial = profileDateSettings.useLoaderData();
      return <AdminSection slug={current.slug}>
        <Suspense fallback={<div className="loading-center"><Spinner size="lg" label="Loading profile fields" /></div>}>
          <ProfileDateSettingsPage community={current} initial={initial} />
        </Suspense>
      </AdminSection>;
    },
  });

  return [communityAdminHome, communityDetails, communityAppearance, automaticPosts, privacyAndAccess, membersAndInvitations, profileDateSettings, communityReports, communityReport] as const;
}
