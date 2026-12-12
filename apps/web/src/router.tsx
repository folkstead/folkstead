import { Link, Outlet, createRootRoute, createRoute, createRouter, lazyRouteComponent, notFound, redirect, useMatch, useRouter, useRouterState } from "@tanstack/react-router";
import type { ErrorComponentProps, ParsedLocation } from "@tanstack/react-router";
import { Suspense, useCallback, useContext, useEffect, useRef, useState } from "react";
import { chatHistorySettingSchema, chatNoticesSettingSchema, chatPhotosSettingSchema, communitiesSchema, communitySchema, directMessagesSettingSchema } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { invitationPreviewSchema } from "@folkstead/contracts/invitation";
import { replyPageSchema, threadDetailSchema, threadPageSchema } from "@folkstead/contracts/conversation";
import { meetupDetailSchema, meetupPageSchema } from "@folkstead/contracts/meetup";
import { meetupBallotDetailSchema, meetupBallotListSchema } from "@folkstead/contracts/meetup-ballot";
import { chatPageSchema } from "@folkstead/contracts/chat";
import { directConversationSchema, directMessagePageSchema } from "@folkstead/contracts/direct-message";
import { chatReportDetailSchema, chatReportListSchema, chatReportMineSchema, chatReportSummarySchema, staffChatReportItemSchema, staffChatReportListSchema, staffSessionSchema } from "@folkstead/contracts/chat-report";
import { selfUsualTimesSchema } from "@folkstead/contracts/usual-times";
import { profileDateSettingsSchema, selfProfileDatesSchema, sharedMemberProfileSchema } from "@folkstead/contracts/profile-dates";
import { memberDirectorySchema } from "@folkstead/contracts/members";
import { BackLink, Button, PageHeader, Spinner, Toast } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { PageTitleContext, createPageTitleStore, usePageTitleHandoff } from "@folkstead/ui/page-title";
import type { PageTitleHandoff, PageTitleStore } from "@folkstead/ui/page-title";
import { ApiError, api, communityPath, sessionSchema } from "./api";
import { AdminSection, AutomaticPostsPage, CommunityAdminPage, PrivacyAndAccessPage } from "./features/community-admin/community-admin";
import { CommunityReportPage, CommunityReportsPage } from "./features/community-admin/chat-reports-admin";
import { MemberAccess, requestMemberAccess } from "./features/community-admin/member-access";
import { AppearancePage, CommunityDetailsPage } from "./features/community-admin/community-settings";
import { BallotDetails } from "./features/meetups/ballot-details";
import { BallotForm } from "./features/meetups/ballot-form";
import { useCalendarSyncOnOpen } from "./features/meetups/device-calendar/use-device-calendar";
import { MeetupDetails } from "./features/meetups/meetup-details";
import { EditMeetup, MeetupForm } from "./features/meetups/meetup-form";
import { MeetupList, MeetupListFailure } from "./features/meetups/meetup-list";
import { meetupCompleted } from "./features/meetups/meetup-time";
import { ballotPath, meetupListPath, meetupPath } from "./features/meetups/resource";
import type { MeetupView } from "./features/meetups/resource";
import { ChatPageView, chatPath } from "./features/chat/chat";
import { DirectConversationPage, DirectMessagesPage, MessageMemberAction, NewMessagePage, directMessagesPath, directPage } from "./features/chat/direct-messages";
import { useLiveDirectInbox } from "./features/chat/direct-inbox";
import { MyReportsPage } from "./features/chat/chat-reports";
import { ChatSearchPage } from "./features/chat/chat-search";
import { forgetAccount } from "./account";
import { listenForChatSoundUnlock } from "./features/chat/chat-sounds";
import { clearChatDrafts } from "./features/chat/draft-store";
import { ProfileDateEditor } from "./features/profile-dates/profile-date-editor";
import { OwnProfileRequiredPrompt } from "./features/profile-dates/required-profile";
import { SharedProfile } from "./features/profile-dates/shared-profile";
import { UsualTimesPage } from "./features/usual-times/usual-times-page";
import { ReleaseUpdate } from "./changelog";
import { AccountMenu } from "./routes/account-menu";
import { NotificationsPage } from "./routes/notifications";
import { AuthPage } from "./routes/auth";
import { CommunitiesPage, CommunityFrame } from "./routes/communities";
import { CommunitiesDashboardPage } from "./routes/communities-dashboard";
import { CommunitySwitcher } from "./routes/community-switcher";
import { ConversationsPage, ThreadPage } from "./features/discussions/discussions";
import { threadPath, threadsPath } from "./features/discussions/resource";
import { CreateCommunityPage } from "./routes/create-community";
import { DevDemoPage } from "./routes/dev-demo";
import { DevInboxPage } from "./routes/dev-inbox";
import { InvitationsPage, requestInvitations } from "./routes/invitations";
import { InvitationUnavailable, JoinPage } from "./routes/join";
import { CommunityHomePage } from "./routes/community-home";
import { MembersPage } from "./routes/members";
import { StaffReportPage, StaffReportsPage } from "./routes/staff-reports";
import { NoticeContext, useNotice } from "./state";
import { setDisplayMode, useDisplayMode } from "./display-mode";
import { hostedBuild, hostedDemo, useHostedDemo } from "./hosted-demo";
import { useDisclosure } from "./menu";
import { launchSlug, rememberLastCommunity, rememberedCommunityId } from "./last-community";
import { useMediaQuery } from "./media-query";
import { useScrolled } from "./scroll-state";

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
  const email = useMatch({ from: secure.id, shouldThrow: false, select: (match) => match.status === "success" ? match.context.email : undefined });
  const pending = useRouterState({ select: (state) => state.status === "pending" });
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const mainRef = useRef<HTMLElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const currentCommunity = useMatch({ from: community.id, shouldThrow: false, select: (match) => match.status === "success" ? match.context.community : undefined });
  const signedIn = email !== undefined;
  const scrolled = useScrolled();
  const [titleStore] = useState(createPageTitleStore);
  // A chat page lays out its own header and scrolls inside itself, so it never hands its title to the bar.
  const reportTitle = useCallback((handoff: PageTitleHandoff | undefined) => {
    if (handoff && mainRef.current?.querySelector(".chat-page")) return;
    titleStore.report(handoff);
  }, [titleStore]);
  useCalendarSyncOnOpen(email);
  useEffect(listenForChatSoundUnlock, []);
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
  }, [activeCommunity, signedIn, setNotice]);
  return (
    <NoticeContext.Provider value={setNotice}>
      <PageTitleContext.Provider value={reportTitle}>
        <div className="shell" data-scrolled={scrolled ? "" : undefined}>
          <a className="skip-link" href="#main" onClick={(event) => {
            event.preventDefault();
            // The page title, not <main>, so the next Tab reaches the page content and skips the community tabs.
            (mainRef.current?.querySelector("h1") ?? mainRef.current)?.focus();
          }}>Skip to content</a>
          <TopBar email={email} current={currentCommunity} titles={titleStore} />
          <RouteProgress />
          <main id="main" tabIndex={-1} ref={mainRef} aria-busy={pending || undefined}><Outlet /></main>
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
function TopBar({ email, current, titles }: { email: string | undefined; current: Community | undefined; titles: PageTitleStore }) {
  const handoff = usePageTitleHandoff(titles);
  const phone = useMediaQuery("(max-width: 620px)");
  const shown = phone && handoff?.hidden ? handoff : undefined;
  const action = shown?.action ? (
    <button type="button" className="topbar-action" aria-label={shown.action.label} onClick={shown.action.activate}>
      <Icon name="plus" size={18} />
    </button>
  ) : null;
  return (
    <div className="topbar-slot">
      <header className="topbar" data-titled={shown ? "" : undefined}>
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
          {shown && <span className="topbar-title" aria-hidden="true">{shown.title}</span>}
          {email !== undefined && <CommunitySwitcher email={email} current={current} />}
        </div>
        <div className="topbar-actions">
          {email !== undefined ? <>
            {action}
            <nav className="account-nav" aria-label="Account">
              <DebugMenu />
              <DisplayModeControl />
              <AccountMenu email={email} />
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
  const hosted = useHostedDemo();
  const hasDemo = (import.meta.env.DEV && import.meta.env.VITE_FOLKSTEAD_DEMO === true) || hosted;

  if (!import.meta.env.DEV && !hosted) return null;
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
        {hasDemo && <a href="/dev/demo" onClick={() => setOpen(false)}>Local Demo</a>}
        <a href="/dev/inbox" target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>Local Test Inbox</a>
      </div>}
    </div>
  );
}

function nextSearch(search: Record<string, unknown>): { next?: string } {
  const next = search.next;
  if (typeof next !== "string") return {};
  const chatDestination = /^\/c\/[\w-]+\/chat(?:\/announcements)?(?:\?message=([a-fA-F\d-]+))?$/.exec(next);
  if (chatDestination && (chatDestination[1] === undefined || chatSearch({ message: chatDestination[1] }).message)) return { next };
  const direct = /^\/c\/[\w-]+\/chat\/messages(?:\/(new)|\/([\w-]+)(?:\?message=([a-fA-F\d-]+))?)?$/.exec(next);
  if (direct) {
    const [, isNew, conversation, message] = direct;
    if (!conversation) return { next };
    return idSearch(conversation) && (message === undefined || chatSearch({ message }).message) && !isNew ? { next } : {};
  }
  const meetAgain = /^\/c\/[\w-]+\/meetups\/new\?from=([\w-]+)$/.exec(next);
  if (meetAgain && idSearch(meetAgain[1])) return { next };
  const ballotLink = /^\/c\/[\w-]+\/meetups\/ballots\/([\w-]+)$/.exec(next);
  if (ballotLink) return idSearch(ballotLink[1]) ? { next } : {};
  if (/^\/c\/[\w-]+\/chat\/search$/.test(next)) return { next };
  if (/^\/c\/[\w-]+\/chat\/reports\/mine$/.test(next) || /^\/(?:c\/[\w-]+\/admin|staff)\/reports$/.test(next)) return { next };
  const reportLink = /^\/(?:c\/[\w-]+\/admin|staff)\/reports\/([\w-]+)$/.exec(next);
  if (reportLink) return idSearch(reportLink[1]) ? { next } : {};
  if (/^\/c\/[\w-]+\/chat\/search\?q=[^&#]+$/.test(next)
    && chatSearchQuery({ q: new URLSearchParams(next.slice(next.indexOf("?") + 1)).get("q") }).q) return { next };
  return /^\/(?:communities(?:\/(?:new|dashboard))?|invitations\/[\w-]+|c\/[\w-]+\/(?:home|welcome|invitations|profile|members(?:\/[\w-]+)?|admin(?:\/(?:community-details|appearance|automatic-posts|privacy-and-access|members-and-invitations|profile-fields))?|settings\/profile-dates|conversations(?:\/[\w-]+)?|meetups(?:\/(?:new|[\w-]+(?:\/edit)?)|\?view=(?:upcoming|past))?))$/.test(next)
    ? { next }
    : {};
}

function routeResourceError(error: unknown): never {
  if (error instanceof ApiError && error.status === 404) notFound({ throw: true });
  throw error;
}

function RouteUnavailable() {
  return (
    <div className="status-page">
      <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>
      <div><Button asChild variant="secondary"><Link to="/communities">Your Communities</Link></Button></div>
    </div>
  );
}

function RouteFailure({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="status-page">
      <PageHeader title="We couldn’t load this page.">Check your connection and try again.</PageHeader>
      <div className="row">
        <Button onClick={() => {
          reset();
          void router.invalidate();
        }}>Try again</Button>
        <Button asChild variant="secondary"><Link to="/communities">Your Communities</Link></Button>
      </div>
    </div>
  );
}

const meetupViewStaleMs = 30_000;
const meetupViewCacheMs = 5 * 60_000;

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
    return <AuthPage mode="reset" token={resetPassword.useSearch().token} />;
  },
});
const secure = createRoute({
  getParentRoute: () => root,
  id: "secure",
  context: () => ({ verifiedSession: verifiedPage<string>() }),
  beforeLoad: async ({ location, abortController, context, preload }) => {
    const reused = context.verifiedSession.reuse(location, preload);
    if (reused !== undefined) return { email: reused };
    try {
      const { email } = await api("/api/session", sessionSchema, { signal: abortController.signal, cache: "no-store" });
      context.verifiedSession.remember(location, preload, email);
      return { email };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        const query = new URLSearchParams(location.searchStr);
        const view = /^\/c\/[\w-]+\/meetups$/.test(location.pathname) && query.get("view");
        const message = /^\/c\/[\w-]+\/chat(?:\/announcements|\/messages\/[\w-]+)?$/.test(location.pathname) && chatSearch({ message: query.get("message") }).message;
        const search = /^\/c\/[\w-]+\/chat\/search$/.test(location.pathname) && chatSearchQuery({ q: query.get("q") }).q;
        const from = /^\/c\/[\w-]+\/meetups\/new$/.test(location.pathname) && query.get("from");
        const next = location.pathname + (from && idSearch(from) ? "?from=" + from : view === "upcoming" || view === "past" ? "?view=" + view : message ? "?message=" + message : search ? "?q=" + encodeURIComponent(search) : "");
        redirect({ to: "/sign-in", search: nextSearch({ next }), throw: true });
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
    const active = preload || rememberedCommunityId(context.email) === undefined ? undefined : await launchCommunities(abortController.signal);
    const slug = active && launchSlug(context.email, active);
    if (slug === undefined) redirect({ to: "/communities", replace: true, throw: true });
    else redirect({ to: "/c/$slug/home", params: { slug }, replace: true, throw: true });
  },
});

const communities = createRoute({
  getParentRoute: () => secure,
  path: "/communities",
  loader: ({ abortController }) => api("/api/me/communities", communitiesSchema, { signal: abortController.signal }),
  component: function Communities() {
    return <CommunitiesPage communities={communities.useLoaderData()} />;
  },
});

const usualTimes = createRoute({
  getParentRoute: () => secure,
  path: "/account/usual-times",
  loader: ({ abortController }) => api("/api/account/usual-times", selfUsualTimesSchema, { signal: abortController.signal, cache: "no-store" }),
  component: function UsualTimes() {
    const router = useRouter();
    return <UsualTimesPage initial={usualTimes.useLoaderData()} onSignedOut={() => router.invalidate()} />;
  },
});

const notifications = createRoute({
  getParentRoute: () => secure,
  path: "/account/notifications",
  component: NotificationsPage,
});

const communitiesDashboard = createRoute({
  getParentRoute: () => secure,
  path: "/communities/dashboard",
  component: function Dashboard() {
    const { email } = communitiesDashboard.useRouteContext();
    return <CommunitiesDashboardPage key={email} email={email} />;
  },
});

const createCommunity = createRoute({
  getParentRoute: () => secure,
  path: "/communities/new",
  component: function CreateCommunity() {
    const setNotice = useContext(NoticeContext);
    return <CreateCommunityPage onCreated={() => setNotice("Community created.")} />;
  },
});

const community = createRoute({
  getParentRoute: () => secure,
  path: "/c/$slug",
  context: () => ({ verifiedCommunity: verifiedPage<Community>() }),
  beforeLoad: async ({ params, location, abortController, context, preload }) => {
    const reused = context.verifiedCommunity.reuse(location, preload);
    if (reused) return { community: reused };
    const current = await api(communityPath(params.slug), communitySchema, { signal: abortController.signal, cache: "no-store" }).catch(routeResourceError);
    context.verifiedCommunity.remember(location, preload, current);
    return { community: current };
  },
  component: function CurrentCommunity() {
    const { community: current, email } = community.useRouteContext();
    // Even when the page inside is unavailable, opening the community makes it the one a launch returns to.
    useEffect(() => rememberLastCommunity(email, current.id), [email, current.id]);
    return <CommunityFrame key={current.id} community={current} />;
  },
});

const home = createRoute({
  getParentRoute: () => community,
  path: "/home",
  component: function Home() {
    const { community: current, email } = home.useRouteContext();
    return <CommunityHomePage key={email + "/" + current.id + "/" + current.membership.role} community={current} email={email} />;
  },
});

const legacyWelcome = createRoute({
  getParentRoute: () => community,
  path: "/welcome",
  beforeLoad: ({ params }) => { redirect({ to: "/c/$slug/home", params, replace: true, throw: true }); },
});

const legacyInvitations = createRoute({
  getParentRoute: () => community,
  path: "/invitations",
  beforeLoad: ({ context, params }) => {
    requireCommunityOwner(context.community);
    redirect({ to: "/c/$slug/admin/members-and-invitations", params, replace: true, throw: true });
  },
});

const conversations = createRoute({
  getParentRoute: () => community,
  path: "/conversations",
  loader: ({ context, abortController }) => api(
    threadsPath(context.community.id), threadPageSchema, { signal: abortController.signal },
  ).catch(routeResourceError),
  component: function Conversations() {
    return <ConversationsPage community={conversations.useRouteContext().community} initial={conversations.useLoaderData()} />;
  },
});

const thread = createRoute({
  getParentRoute: () => community,
  path: "/conversations/$threadId",
  loader: async ({ context, params, abortController }) => {
    const path = threadPath(context.community.id, params.threadId);
    const [topic, replies] = await Promise.all([
      api(path, threadDetailSchema, { signal: abortController.signal }),
      api(path + "/replies", replyPageSchema, { signal: abortController.signal }),
    ]).catch(routeResourceError);
    return { topic, replies };
  },
  component: function Thread() {
    const { topic, replies } = thread.useLoaderData();
    return <ThreadPage key={topic.id} community={thread.useRouteContext().community} thread={topic} initial={replies} />;
  },
});

const meetups = createRoute({
  getParentRoute: () => community,
  path: "/meetups",
  validateSearch: (search: Record<string, unknown>): { view?: MeetupView } =>
    search.view === "past" || search.view === "upcoming" ? { view: search.view } : {},
  loaderDeps: ({ search }) => ({ view: search.view ?? "upcoming" }),
  // Views seen or preloaded recently show at once when switching between them. The cache lasts only while
  // the page stays open: leaving it (to a Meetup, another page or community, or signing out) clears it.
  staleTime: meetupViewStaleMs,
  preloadStaleTime: meetupViewStaleMs,
  gcTime: meetupViewCacheMs,
  preloadGcTime: meetupViewCacheMs,
  loader: async ({ context, deps, abortController }) => {
    // Open ballots load beside the list, but a failed ballot load must not blank the Meetups.
    const [page, ballots] = await Promise.all([
      api(meetupListPath(context.community.id, deps.view), meetupPageSchema, { signal: abortController.signal }).catch(routeResourceError),
      deps.view === "upcoming"
        ? api(ballotPath(context.community.id), meetupBallotListSchema, { signal: abortController.signal }).catch(() => null)
        : null,
    ]);
    return { page, ballots };
  },
  component: function Meetups() {
    const router = useRouter();
    useEffect(() => () => router.clearCache({ filter: (match) => match.routeId === meetups.id }), [router]);
    const view = meetups.useSearch().view ?? "upcoming";
    const { page, ballots } = meetups.useLoaderData();
    return <MeetupList community={meetups.useRouteContext().community} initial={page} ballots={ballots} view={view} />;
  },
  errorComponent: function MeetupsFailure({ reset }: ErrorComponentProps) {
    const router = useRouter();
    return <MeetupListFailure community={meetups.useRouteContext().community} view={meetups.useSearch().view ?? "upcoming"} retry={() => {
      reset();
      void router.invalidate();
    }} />;
  },
});

function idSearch(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function chatSearch(search: Record<string, unknown>): { message?: string } {
  return idSearch(search.message) ? { message: search.message } : {};
}

function chatSearchQuery(search: Record<string, unknown>): { q?: string; cursor?: string } {
  const q = typeof search.q === "string" ? search.q.trim() : "";
  return q.length >= 1 && q.length <= 200
    ? { q, ...(typeof search.cursor === "string" && search.cursor.length <= 2_000 ? { cursor: search.cursor } : {}) }
    : {};
}

const chat = createRoute({
  getParentRoute: () => community,
  path: "/chat",
  validateSearch: chatSearch,
  loaderDeps: ({ search }) => ({ message: search.message }),
  loader: ({ context, deps, abortController }) => api(
    chatPath(context.community.id, "community") + "/messages" + (deps.message ? "?around=" + encodeURIComponent(deps.message) : ""),
    chatPageSchema, { signal: abortController.signal },
  ).catch(routeResourceError),
  component: function Chat() {
    const appRouter = useRouter();
    const current = chat.useRouteContext().community;
    const message = chat.useSearch().message;
    const initial = chat.useLoaderData();
    useLiveDirectInbox(current.id);
    return <ChatPageView key={initial.viewerMembershipId + ":community:" + (message ?? "live")} community={current} feed="community" initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
  },
});

const announcements = createRoute({
  getParentRoute: () => community,
  path: "/chat/announcements",
  validateSearch: chatSearch,
  loaderDeps: ({ search }) => ({ message: search.message }),
  loader: ({ context, deps, abortController }) => api(
    chatPath(context.community.id, "announcements") + "/messages" + (deps.message ? "?around=" + encodeURIComponent(deps.message) : ""),
    chatPageSchema, { signal: abortController.signal },
  ).catch(routeResourceError),
  component: function Announcements() {
    const appRouter = useRouter();
    const current = announcements.useRouteContext().community;
    const message = announcements.useSearch().message;
    const initial = announcements.useLoaderData();
    useLiveDirectInbox(current.id);
    return <ChatPageView key={initial.viewerMembershipId + ":announcements:" + (message ?? "live")} community={current} feed="announcements" initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
  },
});

const directMessages = createRoute({
  getParentRoute: () => community,
  path: "/chat/messages",
  component: function DirectMessages() {
    const appRouter = useRouter();
    return <DirectMessagesPage community={directMessages.useRouteContext().community} navigate={(url) => appRouter.history.push(url)} />;
  },
});

const newDirectMessage = createRoute({
  getParentRoute: () => community,
  path: "/chat/messages/new",
  loader: ({ context, abortController }) => api(
    communityPath(context.community.id) + "/members", memberDirectorySchema, { signal: abortController.signal, cache: "no-store" },
  ).catch(routeResourceError),
  component: function NewDirectMessage() {
    const appRouter = useRouter();
    return <NewMessagePage community={newDirectMessage.useRouteContext().community} directory={newDirectMessage.useLoaderData()} navigate={(url) => appRouter.history.push(url)} />;
  },
});

const directConversation = createRoute({
  getParentRoute: () => community,
  path: "/chat/messages/$conversationId",
  validateSearch: chatSearch,
  loaderDeps: ({ search }) => ({ message: search.message }),
  loader: async ({ context, deps, params, abortController }) => {
    if (!idSearch(params.conversationId)) notFound({ throw: true });
    const base = directMessagesPath(context.community.id) + "/" + encodeURIComponent(params.conversationId);
    const [conversation, page] = await Promise.all([
      api(base, directConversationSchema, { signal: abortController.signal, cache: "no-store" }),
      api(base + "/messages" + (deps.message ? "?around=" + encodeURIComponent(deps.message) : ""), directMessagePageSchema, { signal: abortController.signal, cache: "no-store" }),
    ]).catch(routeResourceError);
    return { conversation, page: directPage(page, context.community, conversation) };
  },
  component: function DirectConversation() {
    const appRouter = useRouter();
    const current = directConversation.useRouteContext().community;
    const message = directConversation.useSearch().message;
    const initial = directConversation.useLoaderData();
    return <DirectConversationPage key={initial.page.viewerMembershipId + ":direct:" + initial.conversation.id + ":" + (message ?? "live")} community={current}
      initial={initial} contextMessageId={message} navigate={(url) => appRouter.history.push(url)} />;
  },
});

const searchMessages = createRoute({
  getParentRoute: () => community,
  path: "/chat/search",
  validateSearch: chatSearchQuery,
  component: function SearchMessages() {
    const appRouter = useRouter();
    const current = searchMessages.useRouteContext().community;
    const raw = useRouterState({ select: (state) => state.location.searchStr });
    const parsed = new URLSearchParams(raw);
    const { q, cursor } = chatSearchQuery({ q: parsed.get("q"), cursor: parsed.get("cursor") });
    return <ChatSearchPage key={current.id + ":" + (q ?? "") + ":" + (cursor ?? "")} community={current} q={q ?? ""} {...(cursor ? { cursor } : {})} navigate={(url) => appRouter.history.push(url)} />;
  },
});

const myReports = createRoute({
  getParentRoute: () => community,
  path: "/chat/reports/mine",
  loader: ({ context, abortController }) => api(
    communityPath(context.community.id) + "/chat/reports/mine", chatReportMineSchema, { signal: abortController.signal, cache: "no-store" },
  ).catch(routeResourceError),
  component: function MyChatReports() {
    const appRouter = useRouter();
    return <MyReportsPage community={myReports.useRouteContext().community} initial={myReports.useLoaderData()} navigate={(url) => appRouter.history.push(url)} />;
  },
});

const newMeetup = createRoute({
  getParentRoute: () => community,
  path: "/meetups/new",
  validateSearch: (search: Record<string, unknown>): { from?: string } =>
    idSearch(search.from) ? { from: search.from } : {},
  loaderDeps: ({ search }) => ({ from: idSearch(search.from) ? search.from : undefined }),
  loader: async ({ context, deps, abortController }) => {
    if (!deps.from) return undefined;
    const source = await api(
      meetupPath(context.community.id, deps.from), meetupDetailSchema, { signal: abortController.signal },
    ).catch(routeResourceError);
    if (!meetupCompleted(source)) notFound({ throw: true });
    return source;
  },
  component: function NewMeetup() {
    const source = newMeetup.useLoaderData();
    return <MeetupForm key={source?.id ?? "new"} community={newMeetup.useRouteContext().community} {...(source ? { source } : {})} />;
  },
});

const findATime = createRoute({
  getParentRoute: () => community,
  path: "/meetups/find-a-time",
  component: function FindATime() {
    return <BallotForm community={findATime.useRouteContext().community} />;
  },
});

const ballot = createRoute({
  getParentRoute: () => community,
  path: "/meetups/ballots/$ballotId",
  loader: ({ context, params, abortController }) => {
    if (!idSearch(params.ballotId)) notFound({ throw: true });
    return api(ballotPath(context.community.id, params.ballotId), meetupBallotDetailSchema, { signal: abortController.signal }).catch(routeResourceError);
  },
  component: function Ballot() {
    const initial = ballot.useLoaderData();
    return <BallotDetails key={initial.id} community={ballot.useRouteContext().community} initial={initial} />;
  },
});

const meetup = createRoute({
  getParentRoute: () => community,
  path: "/meetups/$meetupId",
  loader: ({ context, params, abortController }) => api(
    meetupPath(context.community.id, params.meetupId), meetupDetailSchema, { signal: abortController.signal },
  ).catch(routeResourceError),
  component: function Meetup() {
    const initial = meetup.useLoaderData();
    const { community: current, email } = meetup.useRouteContext();
    return <MeetupDetails key={initial.id} community={current} initial={initial} account={email} />;
  },
});

const editMeetup = createRoute({
  getParentRoute: () => community,
  path: "/meetups/$meetupId/edit",
  loader: ({ context, params, abortController }) => api(
    meetupPath(context.community.id, params.meetupId), meetupDetailSchema, { signal: abortController.signal },
  ).catch(routeResourceError),
  component: function Edit() {
    const initial = editMeetup.useLoaderData();
    return <EditMeetup key={initial.id} community={editMeetup.useRouteContext().community} initial={initial} />;
  },
});

function requireCommunityOwner(current: Community) {
  if (current.membership.role !== "owner") notFound({ throw: true });
}

const communityAdmin = createRoute({
  getParentRoute: () => community,
  path: "/admin",
  beforeLoad: ({ context }) => requireCommunityOwner(context.community),
});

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

const ProfileDateSettingsPage = lazyRouteComponent(
  () => import("./features/profile-dates/profile-date-settings"), "ProfileDateSettingsPage",
);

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

const legacyProfileDateSettings = createRoute({
  getParentRoute: () => community,
  path: "/settings/profile-dates",
  beforeLoad: ({ context, params }) => {
    requireCommunityOwner(context.community);
    redirect({ to: "/c/$slug/admin/profile-fields", params, replace: true, throw: true });
  },
});

const profile = createRoute({
  getParentRoute: () => community,
  path: "/profile",
  loader: ({ context, abortController }) => api(
    communityPath(context.community.id) + "/profile-dates/me", selfProfileDatesSchema, { signal: abortController.signal },
  ).catch(routeResourceError),
  component: function Profile() {
    const router = useRouter();
    return <ProfileDateEditor community={profile.useRouteContext().community} initial={profile.useLoaderData()}
      onAccessDenied={() => router.invalidate()} />;
  },
});

const memberProfile = createRoute({
  getParentRoute: () => community,
  path: "/members/$membershipId",
  loader: ({ context, params, abortController }) => api(
    communityPath(context.community.id) + "/members/" + encodeURIComponent(params.membershipId) + "/profile",
    sharedMemberProfileSchema, { signal: abortController.signal },
  ).catch(routeResourceError),
  component: function MemberProfile() {
    const appRouter = useRouter();
    const current = memberProfile.useRouteContext().community;
    const { membershipId } = memberProfile.useParams();
    const profile = memberProfile.useLoaderData();
    return <><BackLink><Link to="/c/$slug/members" params={{ slug: current.slug }}>Back to Members</Link></BackLink>
      <OwnProfileRequiredPrompt community={current} isViewer={profile.isViewer} />
      <SharedProfile profile={profile} communityName={current.name} actions={profile.isViewer
        ? <Button asChild variant="secondary"><Link to="/c/$slug/profile" params={{ slug: current.slug }}>Edit Profile</Link></Button>
        : <MessageMemberAction community={current} membershipId={membershipId} navigate={(url) => appRouter.history.push(url)} />} /></>;
  },
});

const members = createRoute({
  getParentRoute: () => community,
  path: "/members",
  loader: ({ context, abortController }) => api(
    communityPath(context.community.id) + "/members", memberDirectorySchema, { signal: abortController.signal },
  ).catch(routeResourceError),
  component: function Members() {
    return <MembersPage community={members.useRouteContext().community} directory={members.useLoaderData()} />;
  },
});

const staffArea = createRoute({
  getParentRoute: () => secure,
  path: "/staff",
  beforeLoad: async ({ abortController }) => {
    const { staff } = await api("/api/staff/session", staffSessionSchema, { signal: abortController.signal, cache: "no-store" }).catch(routeResourceError);
    if (!staff) notFound({ throw: true });
  },
});

const staffReports = createRoute({
  getParentRoute: () => staffArea,
  path: "/reports",
  loader: ({ abortController }) => api("/api/staff/chat-reports", staffChatReportListSchema, { signal: abortController.signal, cache: "no-store" }).catch(routeResourceError),
  component: function StaffReports() {
    return <StaffReportsPage initial={staffReports.useLoaderData()} />;
  },
});

const staffReport = createRoute({
  getParentRoute: () => staffArea,
  path: "/reports/$reportId",
  loader: ({ params, abortController }) => {
    if (!idSearch(params.reportId)) notFound({ throw: true });
    return api("/api/staff/chat-reports/" + encodeURIComponent(params.reportId), staffChatReportItemSchema, { signal: abortController.signal, cache: "no-store" }).catch(routeResourceError);
  },
  component: function StaffReportDetail() {
    return <StaffReportPage initial={staffReport.useLoaderData()} />;
  },
});

const invitation = createRoute({
  getParentRoute: () => root,
  path: "/invitations/$token",
  loader: async ({ params, abortController }) => {
    if (!/^[\w-]+$/.test(params.token)) return null;
    try {
      return await api("/api/invitations/" + encodeURIComponent(params.token), invitationPreviewSchema, { signal: abortController.signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        redirect({ to: "/sign-in", search: { next: "/invitations/" + params.token }, throw: true });
      }
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  component: function Invitation() {
    const { token } = invitation.useParams();
    const preview = invitation.useLoaderData();
    const setNotice = useContext(NoticeContext);
    return preview
      ? <JoinPage key={token} token={token} preview={preview} onJoined={() => setNotice("You joined the community.")} />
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

export const router = createRouter({
  routeTree: root.addChildren([
    signIn, signUp, forgotPassword, resetPassword, invitation,
    secure.addChildren([index, communities, communitiesDashboard, usualTimes, notifications, createCommunity, community.addChildren([
      home, legacyWelcome, legacyInvitations, conversations, thread, meetups, newMeetup, findATime, ballot, meetup, editMeetup, chat, announcements, directMessages, newDirectMessage, directConversation, searchMessages, myReports, profile, members, memberProfile,
      communityAdmin.addChildren([communityAdminHome, communityDetails, communityAppearance, automaticPosts, privacyAndAccess, membersAndInvitations, profileDateSettings, communityReports, communityReport]), legacyProfileDateSettings,
    ]), staffArea.addChildren([staffReports, staffReport])]),
    ...devRoutes(),
  ]),
  defaultErrorComponent: RouteFailure,
  defaultNotFoundComponent: RouteUnavailable,
  defaultGcTime: 0,
});

declare module "@tanstack/react-router" {
  interface Register { router: typeof router }
}
