import { Outlet, createRootRoute, createRoute, createRouter, lazyRouteComponent, notFound, redirect, useMatch, useRouter, useRouterState } from "@tanstack/react-router";
import type { ParsedLocation } from "@tanstack/react-router";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { communitiesSchema, communityViewSchema } from "@folkstead/contracts/community";
import type { CommunityView } from "@folkstead/contracts/community";
import { communityHelpSchema } from "@folkstead/contracts/community-help";
import { communityPageIdSchema } from "@folkstead/contracts/community-pages";
import { hasFeature } from "@folkstead/contracts/features";
import { legalPages } from "@folkstead/contracts/legal";
import { invitationPreviewSchema, type InvitationPreview } from "#invitations/contracts";
import { staffSessionSchema } from "@folkstead/contracts/chat-reports";
import { PageReturnContext, PageTitleContext, StickyHeightContext, createPageTitleStore } from "@folkstead/ui/page-title";
import { accessDenied, AccountSettingsOriginContext, accountStorageKey, api, ApiError, communityPath, forgetAccount, launchSlug, onDemand, rememberedCommunityId, rememberLastCommunity, PageUnavailable, RouteFailure, NoticeContext, sessionSchema, useNotice, idSearch, routeResourceError } from "#platform/web";
import type { AccountSession } from "#platform/web";
import { communityAdminRoute, communityAdminRoutes, legacyCommunityAdminRoutes } from "#community-admin/web/shell";
import { attendancePrivacy, dashboardReply, meetupRoutes } from "#meetups/web/shell";
import { chatRoutes, messageMemberAction } from "#chat/web/shell";
import { clearChatDrafts } from "#messaging/web/shell";
import { profileRoutes } from "#profile-dates/web/shell";
import { availableToCallSetting, usualTimesRoutes } from "#usual-times/web/shell";
import { communitiesRoutes, communityAboutRoutes } from "#communities/web";
import { accountWork, areaSignInReturns, homeDownloads, startAreaParts } from "./areas";
import type { SignInReturn } from "./areas";
import { ReleaseUpdate } from "./changelog";
import { HelpPage } from "./routes/help";
import { NotificationsPage } from "./routes/notifications";
import { watchBrowserPush } from "./notifications/browser-push";
import { usePushFocus } from "./notifications/push-focus";
import { AuthPage, invitationReturn, PasswordResetNotice } from "./routes/auth";
import { loadSignInSettings, SignInSettings, verifyEmailFragment } from "./routes/sign-in-settings";
import { CommunityFrame } from "./routes/community-frame";
import { CommunitySwitcherProvider } from "./routes/community-switcher";
import { useReturnAfterProposing, useSetupReturn } from "./setup/setup-return";
import { useAccountSettingsReturn } from "./routes/account-settings-return";
import { useCommunityActivity } from "./routes/community-activity";
import { discussionRoutes } from "#discussions/web/shell";
import { DevDemoPage } from "./routes/dev-demo";
import { DevInboxPage } from "./routes/dev-inbox";
import { checkSetupInvitations, clearOtherSetupInvitations, InvitationUnavailable, JoinPage } from "#invitations/web";
import { CommunityHomePage } from "./routes/community-home";
import type { StartReview } from "./setup/start-from-details";
import { accountDetailsRoute, loadSuggestedName, membersRoutes } from "#members/web/shell";
import { hostedBuild, hostedDemo } from "./hosted-demo";
import { TopBar } from "./top-bar";
import { CommunityNotice } from "./routes/switching-prompt";
import { useScrolled } from "./scroll-state";
import { CommunityTabsRefContext, useStickyHeight } from "./sticky-height";

/** Shows a thin progress line when a navigation is still pending after a short delay. */
function RouteProgress() {
  const pending = useRouterState({ select: (state) => state.status === "pending" });
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!pending) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), 150);
    return () => window.clearTimeout(timer);
  }, [pending]);
  return visible ? <div className="route-progress" aria-hidden="true" /> : null;
}

function Shell() {
  const { notice, setNotice } = useNotice();
  const router = useRouter();
  const session = useMatch({ from: secure.id, shouldThrow: false, select: (match) => match.status === "success" ? match.context.session : undefined });
  const pending = useRouterState({ select: (state) => state.status === "pending" });
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { stickyHeight, barRef, tabsRef } = useStickyHeight();
  const mainRef = useRef<HTMLElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const currentCommunity = useMatch({ from: community.id, shouldThrow: false, select: (match) => match.status === "success" ? match.context.community : undefined });
  const signedIn = session !== undefined;
  const accountId = session?.id;
  usePushFocus(pathname, accountId);
  const communityId = currentCommunity?.id;
  useEffect(() => {
    if (accountId !== undefined) clearOtherSetupInvitations(accountId, communityId);
  }, [accountId, communityId]);
  useEffect(() => {
    if (accountId === undefined) return;
    const controller = new AbortController();
    watchBrowserPush(controller.signal);
    return () => controller.abort();
  }, [accountId]);
  const scrolled = useScrolled();
  const titleStore = useMemo(createPageTitleStore, [pathname, session?.id, currentCommunity?.id]);
  const accountSettings = useAccountSettingsReturn(accountId, currentCommunity, titleStore);
  const setupReturn = useSetupReturn(accountSettings.settings);
  useReturnAfterProposing();
  const inSetupSteps = useMatch({ from: communitySetup.id, shouldThrow: false }) !== undefined;
  // The review of Your Details is part of the same walk into a community.
  const inCommunitySetup = useMatch({ from: communityStart.id, shouldThrow: false }) !== undefined || inSetupSteps;
  useEffect(() => {
    if (!signedIn && pathname === "/sign-in") clearChatDrafts();
    // A tab that opens Sign in or Sign up while signed out acts as whoever signs in next.
    if (!signedIn && (pathname === "/sign-in" || pathname === "/sign-up")) forgetAccount();
  }, [pathname, signedIn]);
  // Malformed invitation links and the public pages ask the server nothing, so another tab's sign-out goes unseen.
  const outsideAccount = useRouterState({
    select: (state) => state.status === "idle" && state.matches.length > 0 && !state.matches.some((match) => match.routeId.startsWith(secure.id)),
  });
  // Keep this effect below the one above: Sign in and Sign up must drop the link first, so nothing is asked as the
  // forgotten account, which the server would answer by reloading the page.
  useEffect(() => {
    if (!outsideAccount) return;
    const controller = new AbortController();
    void checkSetupInvitations(controller.signal);
    return () => controller.abort();
  }, [outsideAccount, pathname]);
  useEffect(() => {
    // Tell assistive technology about the new page. Move focus only when the control that had it is gone,
    // so a chosen tab keeps focus and a closed menu can return it to its button. Only a navigation the member
    // started counts: the first load, and a redirect during it, must leave the skip link as the first stop.
    let interacted = false;
    let announceTimer = 0;
    const markInteracted = () => {
      interacted = true;
    };
    document.addEventListener("pointerdown", markInteracted, true);
    document.addEventListener("keydown", markInteracted, true);
    const unsubscribe = router.subscribe("onRendered", ({ pathChanged }) => {
      if (!pathChanged) return;
      // A title can include a private community display name. Clear it even when focus announces the next page.
      window.clearTimeout(announceTimer);
      setAnnouncement("");
      if (!interacted) return;
      const title = mainRef.current?.querySelector("h1");
      if (!title) return;
      if (document.activeElement === document.body) {
        // Focus on the title is announced by the screen reader itself.
        title.focus({ preventScroll: true });
        return;
      }
      const text = title.textContent ?? "";
      announceTimer = window.setTimeout(() => setAnnouncement(text), 50);
    });
    return () => {
      document.removeEventListener("pointerdown", markInteracted, true);
      document.removeEventListener("keydown", markInteracted, true);
      window.clearTimeout(announceTimer);
      unsubscribe();
    };
  }, [router]);
  const activeCommunity = /^\/c\/([^/]+)/.exec(pathname)?.[1];
  useEffect(() => {
    // A confirmation belongs to the community and session that produced it.
    setNotice("");
  }, [activeCommunity, session?.id, setNotice]);
  return (
    <NoticeContext.Provider value={setNotice}>
      <PageTitleContext.Provider value={titleStore.report}>
        <AccountSettingsOriginContext.Provider value={accountSettings.launch}>
          <div className="shell" data-scrolled={scrolled ? "" : undefined}>
            {accountWork.map(({ id, Work }) => <Work key={id} account={session && accountStorageKey(session)} />)}
            <a className="skip-link" href="#main" onClick={(event) => {
              event.preventDefault();
              // The page title, not <main>, so the next Tab reaches the page content and skips the community tabs.
              (mainRef.current?.querySelector("h1") ?? mainRef.current)?.focus();
            }}>Skip to content</a>
            <CommunitySwitcherProvider accountId={session?.id} current={currentCommunity}>
              <TopBar session={session} current={currentCommunity} titles={titleStore} barRef={barRef} />
              <RouteProgress />
              <main id="main" tabIndex={-1} ref={mainRef} aria-busy={pending || undefined}>
                {session?.passwordResetNotice && <PasswordResetNotice key={session.passwordResetNotice} noticeId={session.passwordResetNotice} />}
                <CommunityTabsRefContext.Provider value={tabsRef}>
                  <StickyHeightContext.Provider value={stickyHeight}>
                    <PageReturnContext.Provider value={accountSettings.back ?? setupReturn}><Outlet /></PageReturnContext.Provider>
                  </StickyHeightContext.Provider>
                </CommunityTabsRefContext.Provider>
              </main>
            </CommunitySwitcherProvider>
            <p className="sr-only" role="status">{announcement}</p>
            <CommunityNotice key={pathname} accountId={accountId} current={currentCommunity} titles={titleStore} notice={notice}
              inSetup={inCommunitySetup || setupReturn !== undefined} />
            <ReleaseUpdate version={import.meta.env.VITE_FOLKSTEAD_APP_VERSION} />
          </div>
        </AccountSettingsOriginContext.Provider>
      </PageTitleContext.Provider>
    </NoticeContext.Provider>
  );
}

const helpReturn = /^(?:\/c\/[\w-]+)?\/help(?:#[a-z0-9-]+)?$/;

/** Pages outside any one area that sign-in may return to. */
const coreReturns: readonly SignInReturn[] = [
  { accepts: (destination) => helpReturn.test(destination) },
  { accepts: (destination) => {
    const about = /^\/c\/[\w-]+\/about(?:\/([a-f0-9-]+))?$/.exec(destination);
    return about !== null && (about[1] === undefined || communityPageIdSchema.safeParse(about[1]).success);
  } },
  { accepts: (destination) => invitationReturn.test(destination) },
  { accepts: (destination) => /^\/(?:communities(?:\/(?:new|dashboard))?|c\/[\w-]+\/(?:home|welcome|invitations|setup|start)|account\/(?:setup|notifications|sign-in|details)|staff\/(?:reports|communities))$/.test(destination) },
  { accepts: (destination) => {
    const report = /^\/staff\/(?:reports|communities)\/([\w-]+)$/.exec(destination);
    return report !== null && idSearch(report[1]);
  } },
];

/** Every page sign-in may return to: the core pages and each area's own, whatever any community has switched off. */
const signInReturns: readonly SignInReturn[] = [...coreReturns, ...areaSignInReturns];

function nextSearch(search: Record<string, unknown>): { next?: string | undefined } {
  const next = search.next;
  // An omitted key leaves the unvalidated value in the router's merged search.
  return { next: typeof next === "string" && signInReturns.some((page) => page.accepts(next)) ? next : undefined };
}

/** The query a page keeps when the session expires on it, for the page that owns it. */
function keptQuery(pathname: string, query: URLSearchParams) {
  for (const page of signInReturns) {
    const kept = page.keepQuery?.(pathname, query);
    if (kept) return kept;
  }
  return "";
}

/**
 * Remembers what a route verified before showing a page. A search-only change on that page, such as switching
 * Meetup views, reuses it; a new path, a retry, or reloading the same address checks again. Each router match
 * keeps its own record, so the record never outlives the router or crosses communities.
 */
function verifiedPage<T>() {
  let page: { pathname: string; searchStr: string; value: T } | undefined;
  return {
    reuse(location: ParsedLocation, preload: boolean): T | undefined {
      if (!page || page.pathname !== location.pathname || page.searchStr === location.searchStr) return undefined;
      if (!preload) page = { ...page, searchStr: location.searchStr };
      return page.value;
    },
    remember(location: ParsedLocation, preload: boolean, value: T) {
      if (!preload) page = { pathname: location.pathname, searchStr: location.searchStr, value };
    },
  };
}

export const root = createRootRoute({ component: Shell });
const terms = createRoute({
  getParentRoute: () => root,
  path: legalPages.terms.path,
  component: lazyRouteComponent(() => import("./routes/legal/pages"), "TermsPage"),
});
const privacy = createRoute({
  getParentRoute: () => root,
  path: legalPages.privacy.path,
  component: lazyRouteComponent(() => import("./routes/legal/pages"), "PrivacyPage"),
});
const accountDeletion = createRoute({
  getParentRoute: () => root,
  path: legalPages.deletion.path,
  component: lazyRouteComponent(() => import("./routes/legal/pages"), "DeletionPage"),
});
const signIn = createRoute({
  getParentRoute: () => root,
  path: "/sign-in",
  validateSearch: nextSearch,
  component: function SignIn() {
    return <AuthPage mode="signin" next={signIn.useSearch().next} />;
  },
});
const signUp = createRoute({
  getParentRoute: () => root,
  path: "/sign-up",
  validateSearch: nextSearch,
  component: function SignUp() {
    return <AuthPage mode="signup" next={signUp.useSearch().next} />;
  },
});
const forgotPassword = createRoute({
  getParentRoute: () => root,
  path: "/forgot-password",
  component: () => <AuthPage mode="recover" />,
});
const resetPassword = createRoute({
  getParentRoute: () => root,
  path: "/reset-password",
  validateSearch: (search: Record<string, unknown>): { token?: string } => typeof search.token === "string" ? { token: search.token } : {},
  component: function ResetPassword() {
    const hash = useRouterState({ select: (state) => state.location.hash });
    const communityToken = new URLSearchParams(hash).get("communityReset") ?? undefined;
    const { token } = resetPassword.useSearch();
    return <AuthPage key={communityToken ?? token ?? "reset"} mode="reset" token={token} communityToken={communityToken} />;
  },
});
const secure = createRoute({
  getParentRoute: () => root,
  id: "secure",
  context: () => ({ verifiedSession: verifiedPage<AccountSession>() }),
  beforeLoad: async ({ location, abortController, context, preload }) => {
    const reused = context.verifiedSession.reuse(location, preload);
    if (reused !== undefined) return { session: reused };
    try {
      const session = await api("/api/session", sessionSchema, { signal: abortController.signal, cache: "no-store" });
      context.verifiedSession.remember(location, preload, session);
      return { session };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        const helpDestination = location.pathname + (location.hash ? "#" + location.hash : "");
        const next = helpReturn.test(helpDestination) ? helpDestination
          : location.pathname + keptQuery(location.pathname, new URLSearchParams(location.searchStr));
        // Keep the verification proof in the fragment across sign-in, outside server request URLs.
        const hash = next === "/account/sign-in" && verifyEmailFragment.test(location.hash) ? location.hash : undefined;
        redirect({ to: "/sign-in", search: nextSearch({ next }), ...(hash ? { hash } : {}), throw: true });
      }
      throw error;
    }
  },
  component: () => <Outlet />,
});

/** The active communities for a launch, or undefined when they cannot be loaded. */
async function launchCommunities(signal: AbortSignal) {
  try {
    return await api("/api/me/communities", communitiesSchema, { signal, cache: "no-store" });
  } catch (error) {
    if (signal.aborted) throw error;
    return undefined;
  }
}

/** A launch opens the community the member last opened, when it is still among their active ones. */
const index = createRoute({
  getParentRoute: () => secure,
  path: "/",
  beforeLoad: async ({ context, abortController, preload }) => {
    // A preload must not read or forget anything. If the list cannot load, Your Communities shows its own retry and the record stays.
    const storageKey = accountStorageKey(context.session);
    const active = preload || rememberedCommunityId(storageKey) === undefined ? undefined : await launchCommunities(abortController.signal);
    const slug = active && launchSlug(storageKey, active);
    if (slug === undefined) redirect({ to: "/communities", replace: true, throw: true });
    else redirect({ to: "/c/$slug/home", params: { slug }, replace: true, throw: true });
  },
});

const notifications = createRoute({
  getParentRoute: () => secure,
  path: "/account/notifications",
  component: function Notifications() { return <NotificationsPage key={notifications.useRouteContext().session.id} />; },
});

const signInSettings = createRoute({
  getParentRoute: () => secure,
  path: "/account/sign-in",
  loader: ({ abortController }) => loadSignInSettings(abortController.signal),
  component: function SignInSettingsRoute() {
    const hash = useRouterState({ select: (state) => state.location.hash });
    const token = verifyEmailFragment.test(hash) ? new URLSearchParams(hash).get("verifyEmail") ?? undefined : undefined;
    return <SignInSettings key={signInSettings.useRouteContext().session.id} current={signInSettings.useLoaderData()} token={token} />;
  },
});

// Setup downloads when a member opens it.
const setupPages = onDemand(() => import("./routes/setup"));

const accountSetup = createRoute({
  getParentRoute: () => secure,
  path: "/account/setup",
  loader: async ({ abortController }) => (await setupPages.load()).loadAccountSetup(abortController.signal),
  component: function AccountSetup() {
    const { SetupPage } = setupPages.loaded();
    return <SetupPage accountId={accountSetup.useRouteContext().session.id} initial={accountSetup.useLoaderData()} />;
  },
});

const help = createRoute({
  getParentRoute: () => secure,
  path: "/help",
  component: HelpPage,
});

const community = createRoute({
  getParentRoute: () => secure,
  path: "/c/$slug",
  context: () => ({ verifiedCommunity: verifiedPage<CommunityView>() }),
  beforeLoad: async ({ params, location, abortController, context, preload }) => {
    const returning = location.state.returningToCommunity === true;
    const reused = returning ? undefined : context.verifiedCommunity.reuse(location, preload);
    if (reused) return { community: reused };
    const current = await api(communityPath(params.slug), communityViewSchema, { signal: abortController.signal, cache: "no-store" }).catch((error: unknown) => {
      if (returning && accessDenied(error)) redirect({ to: "/communities", replace: true, throw: true });
      return routeResourceError(error);
    });
    context.verifiedCommunity.remember(location, preload, current);
    // The frame's and Home's parts for the enabled areas start downloading while the page loads.
    startAreaParts(current);
    return { community: current };
  },
  component: function CurrentCommunity() {
    const { community: current, session } = community.useRouteContext();
    const storageKey = accountStorageKey(session);
    // Even when the page inside is unavailable, opening the community makes it the one a launch returns to.
    useEffect(() => rememberLastCommunity(storageKey, current.id), [storageKey, current.id]);
    useCommunityActivity(current.id, current.timeZone, current.activityClaim);
    return <CommunityFrame key={session.id + "/" + current.id} community={current} />;
  },
});

const communityHelp = createRoute({
  getParentRoute: () => community,
  path: "/help",
  loader: ({ context, abortController }) => api(communityPath(context.community.id) + "/help", communityHelpSchema, {
    signal: abortController.signal, cache: "no-store",
  }).then(({ questions }) => questions).catch((error: unknown) => {
    if (abortController.signal.aborted) throw error;
    if (accessDenied(error)) notFound({ throw: true });
    return null;
  }),
  component: function CommunityHelp() {
    const { community: current } = communityHelp.useRouteContext();
    return <HelpPage community={current} questions={communityHelp.useLoaderData()} />;
  },
});

const home = createRoute({
  getParentRoute: () => community,
  path: "/home",
  // Home's first render already has its cards, so nothing pops in. A failed download is Home's to show, with a retry.
  loader: async ({ context }) => {
    await Promise.allSettled(homeDownloads(context.community).map(({ part }) => part.load()));
  },
  component: function Home() {
    const { community: current, session } = home.useRouteContext();
    return <CommunityHomePage key={session.id + "/" + current.id + "/" + current.membership.role} community={current} accountId={session.id} />;
  },
});

const communitySetup = createRoute({
  getParentRoute: () => community,
  path: "/setup",
  // Reading setup records it as finished once every step is settled, and a new repeat request restarts the steps. So
  // only arriving here or invalidating this page reads it again, not a refresh of the community around it.
  shouldReload: false,
  loader: async ({ context, abortController }) => (await setupPages.load()).loadSetup(context.community.id, abortController.signal),
  component: function CommunitySetup() {
    const { SetupPage } = setupPages.loaded();
    const { community: current, session } = communitySetup.useRouteContext();
    return <SetupPage accountId={session.id} community={current} initial={communitySetup.useLoaderData()} />;
  },
});

// The optional review of Your Details, right after joining or creating a community.
const startPages = onDemand(() => import("./setup/start-from-details"));

const communityStart = createRoute({
  getParentRoute: () => community,
  path: "/start",
  shouldReload: false,
  loader: async ({ context, location, params, abortController }): Promise<StartReview | null> => {
    // Only admission offers it. A visit any other way, or with nothing saved, goes to setup.
    const review = location.state.detailsReview
      ? await (await startPages.load()).loadStartFromDetails(context.community.id, abortController.signal)
      : null;
    if (!review) {
      const created = location.state.createdCommunity;
      redirect({ to: "/c/$slug/setup", params, replace: true, throw: true, state: created ? { createdCommunity: created } : {} });
    }
    return review;
  },
  // The explicit return type keeps this component out of the router's own type, which it reads.
  component: function StartFromDetails(): ReactElement | null {
    const { StartFromDetailsPage } = startPages.loaded();
    const { community: current, session } = communityStart.useRouteContext();
    const review = communityStart.useLoaderData();
    return review ? <StartFromDetailsPage key={session.id + "/" + current.id} community={current} initial={review} /> : null;
  },
});

const legacyWelcome = createRoute({
  getParentRoute: () => community,
  path: "/welcome",
  beforeLoad: ({ params }) => { redirect({ to: "/c/$slug/home", params, replace: true, throw: true }); },
});

const staffArea = createRoute({
  getParentRoute: () => secure,
  path: "/staff",
  beforeLoad: async ({ abortController }) => {
    const { staff } = await api("/api/staff/session", staffSessionSchema, { signal: abortController.signal, cache: "no-store" }).catch(routeResourceError);
    if (!staff) notFound({ throw: true });
  },
});

// Staff pages download when staff first open them, so members never download them.
const staffReportPages = onDemand(() => import("./routes/staff-reports"));
const staffCommunityPages = onDemand(() => import("./routes/staff-communities"));

const staffReports = createRoute({
  getParentRoute: () => staffArea,
  path: "/reports",
  loader: async ({ abortController }) => (await staffReportPages.load()).loadStaffReports(abortController.signal),
  component: function StaffReports() {
    const { StaffReportsPage } = staffReportPages.loaded();
    return <StaffReportsPage initial={staffReports.useLoaderData()} />;
  },
});

const staffReport = createRoute({
  getParentRoute: () => staffArea,
  path: "/reports/$reportId",
  loader: async ({ params, abortController }) => {
    if (!idSearch(params.reportId)) notFound({ throw: true });
    return (await staffReportPages.load()).loadStaffReport(params.reportId, abortController.signal);
  },
  component: function StaffReportDetail() {
    const { StaffReportPage } = staffReportPages.loaded();
    return <StaffReportPage initial={staffReport.useLoaderData()} />;
  },
});

const staffCommunities = createRoute({
  getParentRoute: () => staffArea,
  path: "/communities",
  loader: async ({ abortController }) => (await staffCommunityPages.load()).loadStaffCommunities(abortController.signal),
  component: function StaffCommunities() {
    const { StaffCommunitiesPage } = staffCommunityPages.loaded();
    return <StaffCommunitiesPage initial={staffCommunities.useLoaderData()} />;
  },
});

const staffCommunity = createRoute({
  getParentRoute: () => staffArea,
  path: "/communities/$communityId",
  loader: async ({ params, abortController }) => {
    if (!idSearch(params.communityId)) notFound({ throw: true });
    return (await staffCommunityPages.load()).loadStaffCommunity(params.communityId, abortController.signal);
  },
  component: function StaffCommunityDetail() {
    const { StaffCommunityPage } = staffCommunityPages.loaded();
    return <StaffCommunityPage detail={staffCommunity.useLoaderData()} />;
  },
});

const invitation = createRoute({
  getParentRoute: () => root,
  path: "/invitations/$token",
  loader: async ({ params, abortController }): Promise<{ enrollment: boolean; preview: InvitationPreview; suggestedName?: string | undefined } | null> => {
    if (!/^[\w-]+$/.test(params.token)) return null;
    const path = "/api/invitations/" + encodeURIComponent(params.token);
    const options = { signal: abortController.signal };
    try {
      const preview = await api(path, invitationPreviewSchema, options);
      // An inviter's suggestion comes first, so Your Details is only read without one.
      const suggestedName = preview.proposedDisplayName === undefined ? await loadSuggestedName(abortController.signal) : undefined;
      return { enrollment: false, preview, suggestedName };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        try {
          return { enrollment: true, preview: await api(path + "/enrollment", invitationPreviewSchema, options) };
        } catch (previewError) {
          if (!(previewError instanceof ApiError) || previewError.status !== 404) throw previewError;
        }
        redirect({ to: "/sign-up", search: nextSearch({ next: "/invitations/" + params.token }), throw: true });
      }
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  component: function Invitation() {
    const { token } = invitation.useParams();
    const available = invitation.useLoaderData();
    const setNotice = useContext(NoticeContext);
    return available
      ? <JoinPage key={token} token={token} {...available} onJoined={() => setNotice("You joined the community.")} />
      : <InvitationUnavailable token={token} />;
  },
});

// Production builds keep the demo pages behind the API's hosted demo answer.
async function requireHostedDemo() {
  if (!await hostedDemo()) notFound({ throw: true });
}

function devRoutes() {
  if (hostedBuild) {
    return [
      createRoute({ getParentRoute: () => root, path: "/dev/demo", beforeLoad: requireHostedDemo, component: DevDemoPage }),
      createRoute({ getParentRoute: () => root, path: "/dev/inbox", beforeLoad: requireHostedDemo, component: DevInboxPage }),
    ];
  }
  return [
    ...(import.meta.env.VITE_FOLKSTEAD_DEMO === true ? [createRoute({ getParentRoute: () => root, path: "/dev/demo", component: DevDemoPage })] : []),
    createRoute({ getParentRoute: () => root, path: "/dev/inbox", component: DevInboxPage }),
  ];
}

const communityAdmin = communityAdminRoute(community);

export const router = createRouter({
  routeTree: root.addChildren([
    signIn, signUp, forgotPassword, resetPassword, invitation, terms, privacy, accountDeletion,
    secure.addChildren([index, ...communitiesRoutes(secure, dashboardReply, loadSuggestedName), accountDetailsRoute(secure), ...usualTimesRoutes(secure), notifications, signInSettings, accountSetup, help, community.addChildren([
      home, communitySetup, communityStart, communityHelp, ...communityAboutRoutes(community), legacyWelcome, ...membersRoutes(community, { messageAction: { on: (current) => hasFeature(current, "direct-messages"), part: messageMemberAction } }),
      ...discussionRoutes(community), ...meetupRoutes(community, messageMemberAction), ...chatRoutes(community), ...profileRoutes(community, { settings: [availableToCallSetting], privacy: [attendancePrivacy] }),
      communityAdmin.addChildren(communityAdminRoutes(communityAdmin)), ...legacyCommunityAdminRoutes(community),
    ]), staffArea.addChildren([staffReports, staffReport, staffCommunities, staffCommunity])]),
    ...devRoutes(),
  ]),
  defaultErrorComponent: RouteFailure,
  defaultNotFoundComponent: PageUnavailable,
  defaultGcTime: 0,
});

declare module "@tanstack/react-router" {
  interface Register { router: typeof router }
}
