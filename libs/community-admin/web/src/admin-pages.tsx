import { Link, notFound } from "@tanstack/react-router";
import { Suspense, useContext, useState } from "react";
import { chatHistorySettingSchema } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { communityHelpSettingsSchema } from "@folkstead/contracts/community-help";
import { communityPagesSettingsSchema } from "@folkstead/contracts/community-pages";
import { areaOn } from "@folkstead/contracts/areas";
import { featureRecords, featureSettingsSchema } from "@folkstead/contracts/features";
import { chatReportDetailSchema, chatReportListSchema, chatReportSummarySchema } from "@folkstead/contracts/chat-reports";
import { dailyTipSettingsSchema } from "@folkstead/contracts/daily-tips";
import { dailyRoundupSettingsSchema } from "@folkstead/contracts/daily-roundup";
import { celebrationSettingsSchema, profileDateSettingsSchema } from "#profile-dates/contracts";
import type { ProfileDateSettings } from "#profile-dates/contracts";
import { Button, PageHeader, Spinner } from "@folkstead/ui/controls";
import { api, communityPath, NoticeContext, routeResourceError } from "#platform/web";
import { ProfileDateSettingsPage } from "#profile-dates/web";
import { InvitationsPage, requestInvitations } from "#invitations/web";
import { AdminSection } from "./community-admin";
import { FeaturePage, hiddenReason, needsOf } from "./features";
import { AdminPermissionsPanel } from "./admin-permissions";
import { DailyTipSettingsForm } from "./daily-tip-settings";
import { DailyRoundupSettingsForm } from "./daily-roundup-settings";
import { MemberAccess, requestMemberAccess } from "./member-access";
import { NotificationTools } from "./notification-tools";

/*
 * Community Admin's pages and what their routes load, downloaded when a reviewer first opens Admin. The routes in
 * `routes.tsx` stay in the app's first download and reach these only through `adminPages`.
 */

export { CommunityReportPage, CommunityReportsPage } from "./chat-reports-admin";
export { ActivityLogPage } from "./activity-log";
export { AdminSection, CelebrationsPage, CommunityAdminPage, PrivacyAndAccessPage } from "./community-admin";
export { FeaturesPage } from "./features";
export { NavigationPage } from "./navigation";
export { AppearancePage, CommunityDetailsPage } from "./community-settings";
export { HelpQuestionsPage } from "./help-questions";
export { CommunityPagesPage } from "./community-pages";

export function loadHelpQuestions(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/settings/help", communityHelpSettingsSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

export function loadCommunityPages(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/settings/pages", communityPagesSettingsSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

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
  const dailyTips = record.id === "daily-tip" && !own.locked
    ? await api(communityPath(communityId) + "/chat/daily-tips/settings", dailyTipSettingsSchema, { signal, cache: "no-store" }).catch(routeResourceError)
    : undefined;
  const dailyRoundup = record.id === "daily-roundup" && !own.locked
    ? await api(communityPath(communityId) + "/chat/daily-roundup/settings", dailyRoundupSettingsSchema, { signal, cache: "no-store" }).catch(routeResourceError)
    : undefined;
  return {
    record, mode: own.mode, locked: own.locked, ancestorOff: hidden && !hidden.locked ? hidden.parent.title : undefined,
    ancestorLocked: hidden?.locked ? hidden.parent.title : undefined, needs: needsOf(record), dailyTips, dailyRoundup,
  };
}

export function SingleFeaturePage({ community, feature }: { community: Community; feature: Awaited<ReturnType<typeof loadFeature>> }) {
  const { record, mode, ancestorOff, ancestorLocked, locked, needs, dailyTips, dailyRoundup } = feature;
  const page = <FeaturePage key={record.id} community={community} record={record} mode={mode} inlineSave={!!(dailyTips || dailyRoundup)} {...(ancestorOff ? { ancestorOff } : {})} {...(ancestorLocked ? { ancestorLocked } : {})} {...(locked ? { locked } : {})} {...(needs ? { needs } : {})} />;
  return <AdminSection slug={community.slug} parent={{ label: "Features", link: <Link to="/c/$slug/admin/features" params={{ slug: community.slug }} /> }}>
    {dailyTips || dailyRoundup ? <div className="stack">
      {page}
      {dailyTips && <DailyTipSettingsForm key={community.id} communityId={community.id} settings={dailyTips} />}
      {dailyRoundup && <DailyRoundupSettingsForm key={community.id} community={community} settings={dailyRoundup} />}
    </div> : page}
  </AdminSection>;
}

export async function loadPrivacyAndAccess(communityId: string, signal: AbortSignal) {
  const { chatHistory } = await api(communityPath(communityId) + "/settings/chat-history", chatHistorySettingSchema, { signal, cache: "no-store" }).catch(routeResourceError);
  return { chatHistory };
}

export function loadCelebrations(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/profile-dates/celebrations", celebrationSettingsSchema, { signal, cache: "no-store" }).catch(routeResourceError);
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
    <PageHeader plain eyebrow={community.name} title="Members & Invitations" actions={areaOn(community.features, "members") ? [{
      label: "View member directory", icon: "users", link: <Link to="/c/$slug/members" params={{ slug: community.slug }} />,
    }] : undefined}>Invite people and manage member access.</PageHeader>
    <div className="stack">
      <MembershipManagement key={community.id} community={community} initial={initial.access} setNotice={setNotice} />
      <InvitationsPage key={community.id + "-invitations"} community={community} initial={initial.invitations} setNotice={setNotice} />
      <NotificationTools key={community.id + "-notifications"} communityId={community.id} />
    </div>
  </AdminSection>;
}

function MembershipManagement({ community, initial, setNotice }: {
  community: Community; initial: Awaited<ReturnType<typeof requestMemberAccess>>; setNotice: (text: string) => void;
}) {
  const [permissionOpen, setPermissionOpen] = useState(false);
  const owner = community.membership.role === "owner";
  return <MemberAccess community={community} initial={initial} setNotice={setNotice}
    permissions={owner && permissionOpen ? <AdminPermissionsPanel community={community} setNotice={setNotice} /> : undefined}
    permissionsControl={owner ? (
      <Button type="button" variant="secondary" aria-expanded={permissionOpen}
        aria-controls={permissionOpen ? "admin-permissions-panel" : undefined}
        onClick={() => setPermissionOpen(!permissionOpen)}>
        {permissionOpen ? "Hide permissions" : "Admin permissions"}
      </Button>
    ) : undefined} />;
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

/** The profile fields page, which downloads apart from the rest of Admin. */
export function ProfileFieldsPage({ community, initial }: { community: Community; initial: ProfileDateSettings }) {
  return <AdminSection slug={community.slug}>
    <Suspense fallback={<div className="loading-center"><Spinner size="lg" label="Loading profile fields" /></div>}>
      <ProfileDateSettingsPage community={community} initial={initial} />
    </Suspense>
  </AdminSection>;
}
