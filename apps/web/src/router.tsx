import { Link, Outlet, createRootRoute, createRoute, createRouter, notFound, redirect, useMatch, useRouter, useRouterState } from "@tanstack/react-router";
import type { ParsedLocation } from "@tanstack/react-router";
import { cloneElement, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { communitiesSchema, communityViewSchema } from "@folkstead/contracts/community";
import type { Community, CommunityView } from "@folkstead/contracts/community";
import { communityHelpSchema } from "@folkstead/contracts/community-help";
import { communityPageIdSchema } from "@folkstead/contracts/community-pages";
import { hasFeature } from "@folkstead/contracts/features";
import { invitationPreviewSchema } from "#invitations/contracts";
import { staffSessionSchema } from "@folkstead/contracts/chat-reports";
import { Button, ChevronIcon, PageHeader, Toast } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { PageTitleContext, StickyHeightContext, createPageTitleStore, usePageTitleHandoff } from "@folkstead/ui/page-title";
import type { PageTitleHandoff, PageTitleStore } from "@folkstead/ui/page-title";
import { accessDenied, accountStorageKey, api, ApiError, communityPath, forgetAccount, launchSlug, onDemand, rememberedCommunityId, rememberLastCommunity, RouteFailure, setDisplayMode, useDisplayMode, NoticeContext, sessionSchema, useNotice, idSearch, routeResourceError } from "#platform/web";
import type { AccountSession } from "#platform/web";
import { communityAdminRoute, communityAdminRoutes, legacyCommunityAdminRoutes } from "#community-admin/web/shell";
import { attendancePrivacy, meetupRoutes } from "#meetups/web/shell";
import { chatRoutes, messageMemberAction } from "#chat/web/shell";
import { clearChatDrafts } from "#messaging/web/shell";
import { profileRoutes } from "#profile-dates/web/shell";
import { availableToCallSetting, usualTimesRoutes } from "#usual-times/web/shell";
import { communitiesRoutes, communityAboutRoutes } from "#communities/web";
import { accountWork, areaSignInReturns, homeDownloads, startAreaParts } from "./areas";
import type { SignInReturn } from "./areas";
import { ReleaseUpdate } from "./changelog";
import { AccountMenu } from "./routes/account-menu";
import { HelpPage } from "./routes/help";
import { NotificationsPage } from "./routes/notifications";
import { watchBrowserPush } from "./notifications/browser-push";
import { usePushFocus } from "./notifications/push-focus";
import { AuthPage, PasswordResetNotice } from "./routes/auth";
import { loadSignInSettings, SignInSettings, verifyEmailFragment } from "./routes/sign-in-settings";
import { CommunityFrame } from "./routes/community-frame";
import { SetupReturn } from "./setup/setup-return";
import { useCommunityActivity } from "./routes/community-activity";
import { CommunitySwitcher } from "./routes/community-switcher";
import { discussionRoutes } from "#discussions/web/shell";
import { DevDemoPage } from "./routes/dev-demo";
import { DevInboxPage } from "./routes/dev-inbox";
import { InvitationUnavailable, JoinPage } from "#invitations/web";
import { CommunityHomePage } from "./routes/community-home";
import { membersRoutes } from "#members/web/shell";
import { hostedBuild, hostedDemo } from "./hosted-demo";
import { DebugLinks, useDebugLinks } from "./debug-links";
import { useDisclosure } from "./menu";
import { useMediaQuery } from "./media-query";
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
  const shellRef = useRef<HTMLDivElement>(null);
  const { stickyHeight, tabsRef } = useStickyHeight(shellRef);
  const mainRef = useRef<HTMLElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const currentCommunity = useMatch({ from: community.id, shouldThrow: false, select: (match) => match.status === "success" ? match.context.community : undefined });
  const signedIn = session !== undefined;
  const accountId = session?.id;
  usePushFocus(pathname, accountId);
  useEffect(() => {
    if (accountId === undefined) return;
    const controller = new AbortController();
    watchBrowserPush(controller.signal);
    return () => controller.abort();
  }, [accountId]);
  const scrolled = useScrolled();
  const titleStore = useMemo(createPageTitleStore, [pathname, session?.id, currentCommunity?.id]);
  // A chat page lays out its own header and scrolls inside itself, so it never hands its title to the bar.
  const reportTitle = useCallback((handoff: PageTitleHandoff | undefined) => {
    if (handoff && mainRef.current?.querySelector(".chat-page")) return;
    titleStore.report(handoff);
  }, [titleStore]);
  useEffect(() => {
    if (!signedIn && pathname === "/sign-in") clearChatDrafts();
    // A tab that opens Sign in or Sign up while signed out acts as whoever signs in next.
    if (!signedIn && (pathname === "/sign-in" || pathname === "/sign-up")) forgetAccount();
  }, [pathname, signedIn]);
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
      if (!pathChanged || !interacted) return;
      const title = mainRef.current?.querySelector("h1");
      if (!title) return;
      if (document.activeElement === document.body) {
        // Focus on the title is announced by the screen reader itself.
        title.focus({ preventScroll: true });
        return;
      }
      // Clear first so a repeated title is announced again.
      const text = title.textContent ?? "";
      setAnnouncement("");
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
      <PageTitleContext.Provider value={reportTitle}>
        <div className="shell" ref={shellRef} data-scrolled={scrolled ? "" : undefined}>
          {accountWork.map(({ id, Work }) => <Work key={id} account={session && accountStorageKey(session)} />)}
          <a className="skip-link" href="#main" onClick={(event) => {
            event.preventDefault();
            // The page title, not <main>, so the next Tab reaches the page content and skips the community tabs.
            (mainRef.current?.querySelector("h1") ?? mainRef.current)?.focus();
          }}>Skip to content</a>
          <TopBar session={session} current={currentCommunity} titles={titleStore} />
          <RouteProgress />
          <main id="main" tabIndex={-1} ref={mainRef} aria-busy={pending || undefined}>
            {session?.passwordResetNotice && <PasswordResetNotice key={session.passwordResetNotice} noticeId={session.passwordResetNotice} />}
            <CommunityTabsRefContext.Provider value={tabsRef}>
              <StickyHeightContext.Provider value={stickyHeight}>
                {/* A community page shows it below the community tabs instead. */}
                {currentCommunity === undefined && signedIn && <SetupReturn />}
                <Outlet />
              </StickyHeightContext.Provider>
            </CommunityTabsRefContext.Provider>
          </main>
          <p className="sr-only" role="status">{announcement}</p>
          <Toast>{notice}</Toast>
          <ReleaseUpdate version={import.meta.env.VITE_FOLKSTEAD_APP_VERSION} />
        </div>
      </PageTitleContext.Provider>
    </NoticeContext.Provider>
  );
}

/**
 * The sticky top bar. Its slot keeps the bar's full height, so the bar can shrink on scroll without moving the page.
 * On a phone, once the page title has scrolled under the bar the bar shows it, with the page's opted-in action.
 */
function TopBar({ session, current, titles }: { session: AccountSession | undefined; current: Community | undefined; titles: PageTitleStore }) {
  const handoff = usePageTitleHandoff(titles);
  const phone = useMediaQuery("(max-width: 620px)");
  const shown = phone && handoff?.hidden ? handoff : undefined;
  const breadcrumb = current && handoff?.ancestors?.length ? handoff : undefined;
  const action = shown?.action ? (
    <button type="button" className="topbar-action" aria-label={shown.action.label} onClick={shown.action.activate}>
      <Icon name="plus" size={18} />
    </button>
  ) : null;
  return (
    <div className="topbar-slot">
      <header className="topbar" data-titled={shown ? "" : undefined} data-breadcrumb={breadcrumb ? "" : undefined}>
        <div className="header-brand">
          <Link to="/communities" activeOptions={{ exact: true }} className="brand">
            {/* The house from public/icons/folkstead.svg, drawn with theme tokens. */}
            <svg className="brand-mark" aria-hidden="true" viewBox="0 0 80 80" width="28" height="28">
              <rect className="brand-mark-tile" width="80" height="80" rx="20" />
              <path className="brand-mark-roof" d="M18 42 L40 22 L62 42 M24 37 V62 H56 V37" />
              <rect className="brand-mark-glyph" x="35" y="47" width="10" height="15" rx="3" />
              <circle className="brand-mark-glyph" cx="40" cy="36" r="3.5" />
            </svg>
            <span className="brand-name">folkstead</span>
          </Link>
          {/* The page's own heading stays the one page title; this copy is only a visual handoff. */}
          {shown && !breadcrumb && <span className="topbar-title" aria-hidden="true">{shown.title}</span>}
          {phone && breadcrumb && <Breadcrumb handoff={breadcrumb} phone />}
          {session && <CommunitySwitcher accountId={session.id} current={current} />}
          {!phone && breadcrumb && <Breadcrumb handoff={breadcrumb} phone={false} />}
        </div>
        <div className="topbar-actions">
          {session ? <>
            {action}
            <nav className="account-nav" aria-label="Account">
              <DisplayModeControl />
              <AccountMenu key={session.id} email={session.email} accountId={session.id} />
            </nav>
          </> : <>
            {action}
            <DebugMenu />
            <DisplayModeControl />
          </>}
        </div>
      </header>
    </div>
  );
}

function Breadcrumb({ handoff, phone }: { handoff: PageTitleHandoff; phone: boolean }) {
  const ancestors = phone ? handoff.ancestors?.slice(-1) : handoff.ancestors;
  return <nav className="breadcrumb" aria-label="Breadcrumb">
    <ol>
      {ancestors?.map(({ label, phoneLabel, link }, index) => <li key={index} data-resource={phoneLabel ? "" : undefined}>
        {!phone && <ChevronIcon />}
        {cloneElement(link, {
          className: "breadcrumb-parent",
          activeOptions: { exact: true },
          "aria-label": phone && phoneLabel ? phoneLabel + ": " + label : "Back to " + label,
          children: <>{phone && <ChevronIcon direction="back" />}<span>{phone && phoneLabel ? phoneLabel : label}</span></>,
        })}
      </li>)}
      {handoff.hidden && <li className="breadcrumb-current">
        {!phone && <ChevronIcon />}
        <span aria-current="page">{handoff.title}</span>
      </li>}
    </ol>
  </nav>;
}

function DisplayModeControl() {
  // The button names the mode it switches to; each choice is saved for this browser.
  const next = useDisplayMode() === "dark" ? "light" : "dark";
  return (
    <button type="button" className="display-mode" aria-label={next === "dark" ? "Switch to dark mode" : "Switch to light mode"}
      onClick={() => setDisplayMode(next)}>
      {next === "dark" ? (
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        </svg>
      ) : (
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </svg>
      )}
    </button>
  );
}

function DebugMenu() {
  const href = useRouterState({ select: (state) => state.location.href });
  const { open, setOpen, containerRef, triggerRef, onKeyDown, onBlur } = useDisclosure(href);
  const { shown, hasDemo } = useDebugLinks();

  if (!shown) return null;
  return (
    <div className="debug-menu" ref={containerRef} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        type="button"
        className="debug-trigger"
        aria-label="Debug"
        aria-expanded={open}
        aria-controls={open ? "debug-menu" : undefined}
        onClick={() => setOpen((current) => !current)}
        ref={triggerRef}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M9 8.5h6M12 5v2M8 11H4m16 0h-4M8 15H5m14 0h-3M9 18l-2 2m8-2 2 2" />
          <path d="M8 12.5a4 4 0 0 1 8 0v2a4 4 0 0 1-8 0v-2Z" />
          <path d="M12 12v6" />
        </svg>
      </button>
      {open && <div className="menu-popover debug-popover" id="debug-menu">
        <DebugLinks hasDemo={hasDemo} onSelect={() => setOpen(false)} />
      </div>}
    </div>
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
  { accepts: (destination) => /^\/(?:communities(?:\/(?:new|dashboard))?|invitations\/[\w-]+|c\/[\w-]+\/(?:home|welcome|invitations|setup)|account\/setup|staff\/(?:reports|communities))$/.test(destination) },
  { accepts: (destination) => {
    const report = /^\/staff\/(?:reports|communities)\/([\w-]+)$/.exec(destination);
    return report !== null && idSearch(report[1]);
  } },
];

/** Every page sign-in may return to: the core pages and each area's own, whatever any community has switched off. */
const signInReturns: readonly SignInReturn[] = [...coreReturns, { accepts: (destination) => destination === "/account/sign-in" }, ...areaSignInReturns];

function nextSearch(search: Record<string, unknown>): { next?: string } {
  const next = search.next;
  return typeof next === "string" && signInReturns.some((page) => page.accepts(next)) ? { next } : {};
}

/** The query a page keeps when the session expires on it, for the page that owns it. */
function keptQuery(pathname: string, query: URLSearchParams) {
  for (const page of signInReturns) {
    const kept = page.keepQuery?.(pathname, query);
    if (kept) return kept;
  }
  return "";
}

function RouteUnavailable() {
  return (
    <div className="status-page">
      <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>
      <div><Button asChild variant="secondary"><Link to="/communities">Your Communities</Link></Button></div>
    </div>
  );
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
    return <SetupPage key={accountSetup.useRouteContext().session.id} initial={accountSetup.useLoaderData()} />;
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
    const reused = context.verifiedCommunity.reuse(location, preload);
    if (reused) return { community: reused };
    const current = await api(communityPath(params.slug), communityViewSchema, { signal: abortController.signal, cache: "no-store" }).catch(routeResourceError);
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
    return <HelpPage communityName={current.name} questions={communityHelp.useLoaderData()} />;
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
  loader: async ({ context, abortController }) => (await setupPages.load()).loadSetup(context.community.id, abortController.signal),
  component: function CommunitySetup() {
    const { SetupPage } = setupPages.loaded();
    const { community: current, session } = communitySetup.useRouteContext();
    return <SetupPage key={session.id + "/" + current.id} community={current} initial={communitySetup.useLoaderData()} />;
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
  loader: async ({ params, abortController }) => {
    if (!/^[\w-]+$/.test(params.token)) return null;
    const path = "/api/invitations/" + encodeURIComponent(params.token);
    const options = { signal: abortController.signal };
    try {
      return { enrollment: false, preview: await api(path, invitationPreviewSchema, options) };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        try {
          return { enrollment: true, preview: await api(path + "/enrollment", invitationPreviewSchema, options) };
        } catch (previewError) {
          if (!(previewError instanceof ApiError) || previewError.status !== 404) throw previewError;
        }
        redirect({ to: "/sign-in", search: { next: "/invitations/" + params.token }, throw: true });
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
    signIn, signUp, forgotPassword, resetPassword, invitation,
    secure.addChildren([index, ...communitiesRoutes(secure), ...usualTimesRoutes(secure), notifications, signInSettings, accountSetup, help, community.addChildren([
      home, communitySetup, communityHelp, ...communityAboutRoutes(community), legacyWelcome, ...membersRoutes(community, { messageAction: { on: (current) => hasFeature(current, "direct-messages"), part: messageMemberAction } }),
      ...discussionRoutes(community), ...meetupRoutes(community, messageMemberAction), ...chatRoutes(community), ...profileRoutes(community, { settings: [availableToCallSetting], privacy: [attendancePrivacy] }),
      communityAdmin.addChildren(communityAdminRoutes(communityAdmin)), ...legacyCommunityAdminRoutes(community),
    ]), staffArea.addChildren([staffReports, staffReport, staffCommunities, staffCommunity])]),
    ...devRoutes(),
  ]),
  defaultErrorComponent: RouteFailure,
  defaultNotFoundComponent: RouteUnavailable,
  defaultGcTime: 0,
});

declare module "@tanstack/react-router" {
  interface Register { router: typeof router }
}
