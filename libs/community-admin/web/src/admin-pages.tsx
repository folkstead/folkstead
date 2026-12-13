import { Link, notFound } from "@tanstack/react-router";
import { Suspense, useContext } from "react";
import { chatHistorySettingSchema, chatNoticesSettingSchema, chatPhotosSettingSchema, directMessagePhotosSettingSchema, directMessagesSettingSchema } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { areaOn } from "@folkstead/contracts/areas";
import { featureRecords, featureSettingsSchema } from "@folkstead/contracts/features";
import { chatReportDetailSchema, chatReportListSchema, chatReportSummarySchema } from "#chat/contracts";
import { celebrationSettingsSchema, profileDateSettingsSchema } from "#profile-dates/contracts";
import type { ProfileDateSettings } from "#profile-dates/contracts";
import { BackLink, Button, PageHeader, Spinner } from "@folkstead/ui/controls";
import { api, communityPath, NoticeContext, routeResourceError } from "#platform/web";
import { ProfileDateSettingsPage } from "#profile-dates/web";
import { InvitationsPage, requestInvitations } from "#invitations/web";
import { AdminSection } from "./community-admin";
import { FeaturePage, hiddenReason } from "./features";
import { MemberAccess, requestMemberAccess } from "./member-access";

/*
 * Community Admin's pages and what their routes load, downloaded when an owner first opens Admin. The routes in
 * `routes.tsx` stay in the app's first download and reach these only through `adminPages`.
 */

export { CommunityReportPage, CommunityReportsPage } from "./chat-reports-admin";
export { AdminSection, AutomaticPostsPage, CommunityAdminPage, PrivacyAndAccessPage } from "./community-admin";
export { FeaturesPage } from "./features";
export { NavigationPage } from "./navigation";
export { AppearancePage, CommunityDetailsPage } from "./community-settings";

/** A page that does not exist answers as one. `notFound` throws, but its type does not say so. */
function unavailable(): never {
  notFound({ throw: true });
  throw new Error("Unreachable: notFound throws.");
}

/** The number of open reports. The count is a hint on a menu entry; the page must open without it. */
export function loadOpenReports(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/chat/reports/summary", chatReportSummarySchema, { signal, cache: "no-store" })
    .then(({ open }) => open).catch(() => 0);
}

export function loadFeatures(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/features", featureSettingsSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

/** One feature's page: its record, the community's choice, and why it may be hidden or locked. */
export async function loadFeature(communityId: string, featureId: string, signal: AbortSignal) {
  const settings = await loadFeatures(communityId, signal);
  const record = featureRecords.find(({ id }) => id === featureId);
  const own = settings.features.find(({ id }) => id === featureId);
  if (!record || !own) return unavailable();
  const hidden = hiddenReason(settings, record);
  return {
    record, mode: own.mode, locked: own.locked, ancestorOff: hidden && !hidden.locked ? hidden.parent.title : undefined,
    ancestorLocked: hidden?.locked ? hidden.parent.title : undefined,
  };
}

export function SingleFeaturePage({ community, feature }: { community: Community; feature: Awaited<ReturnType<typeof loadFeature>> }) {
  const { record, mode, ancestorOff, ancestorLocked, locked } = feature;
  return <>
    <BackLink><Link to="/c/$slug/admin/features" params={{ slug: community.slug }}>Back to Features</Link></BackLink>
    <FeaturePage key={record.id} community={community} record={record} mode={mode} {...(ancestorOff ? { ancestorOff } : {})} {...(ancestorLocked ? { ancestorLocked } : {})} {...(locked ? { locked } : {})} />
  </>;
}

export async function loadPrivacyAndAccess(communityId: string, signal: AbortSignal) {
  const path = communityPath(communityId);
  const [history, photos, directPhotos, direct] = await Promise.all([
    api(path + "/settings/chat-history", chatHistorySettingSchema, { signal, cache: "no-store" }),
    api(path + "/settings/chat-photos", chatPhotosSettingSchema, { signal, cache: "no-store" }),
    api(path + "/settings/direct-message-photos", directMessagePhotosSettingSchema, { signal, cache: "no-store" }),
    api(path + "/settings/direct-messages", directMessagesSettingSchema, { signal, cache: "no-store" }),
  ]).catch(routeResourceError);
  return {
    chatHistory: history.chatHistory, directMessages: direct.directMessages,
    photos: { chat: photos.chatPhotos, direct: directPhotos.directMessagePhotos },
  };
}

export async function loadAutomaticPosts(communityId: string, signal: AbortSignal) {
  const [notices, celebrations] = await Promise.all([
    api(communityPath(communityId) + "/settings/chat-notices", chatNoticesSettingSchema, { signal, cache: "no-store" }),
    api(communityPath(communityId) + "/profile-dates/celebrations", celebrationSettingsSchema, { signal, cache: "no-store" }),
  ]).catch(routeResourceError);
  return { notices, celebrations };
}

export async function loadMembersAndInvitations(communityId: string, signal: AbortSignal) {
  const memberAccess = requestMemberAccess(communityId, { signal });
  const { sequence, response } = requestInvitations(communityPath(communityId) + "/invitations", { signal });
  const [access, rows] = await Promise.all([memberAccess, response]).catch(routeResourceError);
  return { access, invitations: { sequence, rows } };
}

export function MembersAndInvitationsPage({ community, initial }: { community: Community; initial: Awaited<ReturnType<typeof loadMembersAndInvitations>> }) {
  const setNotice = useContext(NoticeContext);
  return <AdminSection slug={community.slug}>
    <PageHeader eyebrow={community.name} title="Members & Invitations" actions={areaOn(community.features, "members") ? (
      <Button asChild variant="secondary">
        <Link to="/c/$slug/members" params={{ slug: community.slug }}>View member directory</Link>
      </Button>
    ) : undefined}>Invite people and manage member access.</PageHeader>
    <div className="stack">
      <MemberAccess key={community.id + "-access"} community={community} initial={initial.access} setNotice={setNotice} />
      <InvitationsPage key={community.id + "-invitations"} community={community} initial={initial.invitations} setNotice={setNotice} />
    </div>
  </AdminSection>;
}

export function loadReports(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/chat/reports", chatReportListSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

export function loadReport(communityId: string, reportId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/chat/reports/" + encodeURIComponent(reportId), chatReportDetailSchema, { signal, cache: "no-store" })
    .catch(routeResourceError);
}

export function loadProfileFields(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/profile-dates/settings", profileDateSettingsSchema, { signal }).catch(routeResourceError);
}

/** The owner's profile fields page, which downloads apart from the rest of Admin. */
export function ProfileFieldsPage({ community, initial }: { community: Community; initial: ProfileDateSettings }) {
  return <AdminSection slug={community.slug}>
    <Suspense fallback={<div className="loading-center"><Spinner size="lg" label="Loading profile fields" /></div>}>
      <ProfileDateSettingsPage community={community} initial={initial} />
    </Suspense>
  </AdminSection>;
}
