import { Link, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { communityAreas, homeCards } from "@folkstead/contracts/areas";
import type { ResolvedArea } from "@folkstead/contracts/areas";
import { canAdminister } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { meetupPrioritiesSchema } from "@folkstead/contracts/meetup";
import type { CommunitySetup } from "@folkstead/contracts/setup";
import { Button, ChevronIcon, InlineError, PageHeader, SectionHeading, Spinner } from "@folkstead/ui/controls";
import { chatUnreadSummarySchema } from "#chat/contracts";
import { communityHomeSchema } from "#communities/contracts";
import type { CommunityHome } from "#communities/contracts";
import { HomeReplyVisitContext } from "#meetups/web/shell";
import type { HomeReplyMemory } from "#meetups/web/shell";
import { accessDenied, api, communityPath, formatNearDay, greeting, localZone, UnsavedContext, useCommunityLiveTopic, useNow } from "#platform/web";
import type { HomeEntry, HomeLoad } from "#platform/web";
import { clearSetupInvitation } from "#invitations/web";
import { requiredProfileCard } from "#profile-dates/web/shell";
import { areaWeb, homeDownloads, homeParts } from "../areas";
import { HomeNotificationPrompts } from "../notifications/home-notification-prompts";
import { SetupCard } from "../setup/setup-card";
import { loadHomeSetup } from "../setup/setup-state";
import { readProgress, saveProgress, setupProgressKey } from "../setup/setup-progress";
import { MemberReminders } from "./member-reminders";
import { RecentActivity } from "./recent-activity";

type HomeRead = { status: "loading" | "retrying" | "error" | "checking-access" | "access-error" } | { status: "ready"; data: CommunityHome };

/**
 * Home's own card and the card components of the enabled areas. The route's loader has usually downloaded them already;
 * when it has not, such as after a failed download, Home downloads them itself. `failed` is true when one could not download.
 */
function useHomeParts(community: Community, areas: readonly ResolvedArea[]) {
  const missing = homeDownloads(community, areas).filter(({ part }) => part.peek() === undefined);
  // The same parts give the same key, so a render does not start the downloads again.
  const missingKey = missing.map(({ key }) => key).join();
  const [attempt, retry] = useReducer((count: number) => count + 1, 0);
  const [failed, setFailed] = useState(false);
  const [, arrived] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (missing.length === 0) return;
    let current = true;
    void Promise.allSettled(missing.map(({ part }) => part.load())).then((results) => {
      if (!current) return;
      setFailed(results.some(({ status }) => status === "rejected"));
      arrived();
    });
    return () => {
      current = false;
    };
    // `missing` is read when its key changes or a retry asks.
  }, [missingKey, attempt]);
  return {
    pending: missing.length > 0 && !failed,
    failed: failed && missing.length > 0,
    retry: () => {
      setFailed(false);
      retry();
    },
  };
}

function homeSummary(replies: number, next: string | undefined, unread: number) {
  const day = next === "Today" || next === "Tomorrow" ? next.toLowerCase() : next;
  if (replies > 0) {
    const waiting = replies === 1 ? "1 proposal needs your reply." : `${replies} proposals need your reply.`;
    return day ? `${waiting} The next one is ${day}.` : waiting;
  }
  if (day) return `The next meetup is ${day}.`;
  if (unread > 0) return unread === 1 ? "You have 1 unread message." : `You have ${unread} unread messages.`;
  return "You’re all caught up.";
}

export function CommunityHomePage({ community, accountId, areas = communityAreas }: { community: Community; accountId: string; areas?: readonly ResolvedArea[] }) {
  const router = useRouter();
  const zone = localZone();
  const now = useNow();
  const hasAreaData = homeParts(community, areas).some(({ data }) => data);
  const parts = useHomeParts(community, areas);
  const [load, setLoad] = useState<HomeRead>({ status: "loading" });
  // Undefined until the answer arrives. A failed read shows neither the setup card nor the prompts it stands in for.
  const [setup, setSetup] = useState<CommunitySetup | "failed">();
  const [previousSetup, setPreviousSetup] = useState<CommunitySetup>();
  const [profileSettled, setProfileSettled] = useState(false);
  const [promptsSettled, setPromptsSettled] = useState(false);
  const [cardsShown, setCardsShown] = useState(false);
  const [belowPromptsShown, setBelowPromptsShown] = useState(false);
  const settleProfile = useCallback(() => setProfileSettled(true), []);
  const settlePrompts = useCallback(() => setPromptsSettled(true), []);
  const [retry, setRetry] = useState<{ recheckAccess: boolean }>();
  const nextHeading = useRef<HTMLHeadingElement>(null);
  const replyVisit = useRef<HomeReplyMemory>({ current: undefined, excluded: new Set() });
  const homeHeader = useRef<HTMLDivElement>(null);
  const [refreshError, setRefreshError] = useState(false);
  const loaded = useRef(false);
  const follow = useRef<() => void>();
  const unsaved = useRef(new Set<string>());
  const deferred = useRef(false);
  const reportUnsaved = useCallback((place: string, state: "draft" | "saving" | undefined) => {
    if (state) unsaved.current.add(place);
    else unsaved.current.delete(place);
    if (!unsaved.current.size && deferred.current) queueMicrotask(() => {
      if (unsaved.current.size || !deferred.current) return;
      deferred.current = false;
      follow.current?.();
    });
  }, []);
  const { id, slug } = community;
  const { role } = community.membership;
  const params = { slug };

  useEffect(() => {
    const pathname = router.latestLocation.pathname;
    let request: AbortController | undefined;
    let reading = false;
    // A change arrived during a read that may have started before it.
    let missed = false;
    let focused = document.hasFocus() && document.visibilityState === "visible";

    async function checkAccess(signal: AbortSignal) {
      setLoad({ status: "checking-access" });
      const isCurrent = () => !signal.aborted && router.latestLocation.pathname === pathname;
      try {
        await router.invalidate({ sync: true });
        if (!isCurrent()) return false;
        const { matches } = router.state;
        const match = matches.find((item) => item.routeId === "/secure/c/$slug/home");
        if (match && matches.every((item) => item.status === "success")) {
          return match.context.session.id === accountId && match.context.community.id === id && match.context.community.membership.role === role;
        }
      } catch {
        // Keep private content hidden if revalidation fails before the router can report it.
      }
      if (isCurrent()) {
        replyVisit.current.current = undefined;
        setLoad({ status: "access-error" });
      }
      return false;
    }

    /** A `live` read follows a change made elsewhere: it never shows as loading, and a failure leaves Home as it is. */
    async function read(recheck: boolean, live = false) {
      request?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      request = controller;
      reading = true;
      missed = false;
      await load(recheck, live, signal);
      if (signal.aborted) return;
      reading = false;
      if (missed) followHome();
    }

    async function load(recheck: boolean, live: boolean, signal: AbortSignal) {
      const isCurrent = () => !signal.aborted && router.latestLocation.pathname === pathname;
      if (recheck) {
        if (!await checkAccess(signal)) return;
        setLoad({ status: "loading" });
      }
      // Setup is the member's own, so a change in the community never alters it.
      const settingUp = live ? undefined : loadHomeSetup(accountId, id, signal).then((current) => {
        if (!isCurrent()) return;
        // Only the owner’s first setup has a use for the invitation link this tab may hold.
        if (current.complete || current.repeat || role !== "owner") clearSetupInvitation(accountId, id);
        setSetup(current);
      }, () => {
        if (isCurrent()) setSetup((current) => current ?? "failed");
      });
      try {
        const data = await api(communityPath(id) + "/home", communityHomeSchema, { signal, cache: "no-store" });
        await settingUp;
        if (isCurrent()) {
          if (live && unsaved.current.size) {
            deferred.current = true;
            return;
          }
          setRefreshError(false);
          setLoad({ status: "ready", data });
        }
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) {
          replyVisit.current.current = undefined;
          if (await checkAccess(signal)) setLoad({ status: "error" });
        } else if (live) {
          // The next change, or coming back to the window, reads again.
        } else if (loaded.current && !recheck) {
          setRefreshError(true);
        } else {
          setLoad({ status: "error" });
        }
      }
      // A live read takes over this one's signal, so it waits for both answers.
      await settingUp;
    }
    function followHome() {
      if (reading) missed = true;
      // While Home hides its content, returning to it reads everything again.
      else if (loaded.current) void read(false, true);
    }
    function onFocus() {
      if (focused || document.visibilityState !== "visible") return;
      focused = true;
      void read(true);
    }
    function onBlur() {
      focused = false;
      request?.abort();
      reading = false;
      // Setup may be finished elsewhere before the member comes back.
      setSetup(undefined);
      setPreviousSetup(undefined);
      setProfileSettled(false);
      setPromptsSettled(false);
      setCardsShown(false);
      setBelowPromptsShown(false);
      setLoad({ status: "checking-access" });
    }
    function onVisibilityChange() {
      if (document.visibilityState === "hidden") onBlur();
      else if (document.hasFocus()) onFocus();
    }
    if (document.visibilityState === "hidden") onBlur();
    else void read(retry?.recheckAccess ?? false);
    follow.current = followHome;
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      follow.current = undefined;
      request?.abort();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [accountId, id, retry, role, router]);
  useCommunityLiveTopic("home", () => follow.current?.());

  const RequiredProfileCard = requiredProfileCard.peek();
  // Setup covers the member's usual times, required fields, and notifications, so Home asks for those only once it is finished.
  const openSetup = typeof setup === "object" && !setup.complete ? setup : undefined;
  const setupFinished = typeof setup === "object" && setup.complete;
  const profileReady = !RequiredProfileCard || profileSettled;
  const extrasReady = profileReady && promptsSettled;
  const finishingSetup = setupFinished && !extrasReady ? previousSetup : undefined;
  const visibleSetup = openSetup ?? finishingSetup;
  const initialCardsReady = load.status === "ready" && !parts.pending &&
    (!setupFinished || profileReady);
  const initialBelowPromptsReady = initialCardsReady && (!setupFinished || promptsSettled);
  useEffect(() => {
    if (initialCardsReady) setCardsShown(true);
    if (initialBelowPromptsReady) setBelowPromptsShown(true);
  }, [initialBelowPromptsReady, initialCardsReady]);
  const showCards = cardsShown || initialCardsReady;
  const showBelowPrompts = belowPromptsShown || initialBelowPromptsReady;
  loaded.current = load.status === "ready";
  if (load.status === "checking-access") return <div className="loading-center"><Spinner size="lg" label="Checking community access" /></div>;
  if (load.status === "access-error") return <div className="panel row">
    <InlineError>We couldn’t verify community access.</InlineError>
    <Button variant="secondary" onClick={() => setRetry({ recheckAccess: true })}>Try again</Button>
  </div>;

  const pendingLoad: Exclude<HomeLoad<never>, { status: "ready" }> = load.status === "loading" || load.status === "ready"
    ? { status: "loading" } : { status: "error", retrying: load.status === "retrying" };
  const cardLoad: HomeLoad<readonly HomeEntry[]> = load.status === "ready" && showCards ? { status: "ready", data: load.data.areas } : pendingLoad;
  const cards = (slot: "main" | "grouped" | "aside", ids?: readonly string[]) => homeCards(community, slot, areas)
    .filter(({ id }) => !ids || ids.includes(id)).map(({ area, id: card }) => {
    // Nothing stands in for an area's cards while they download.
    const home = areaWeb[area].home?.cards.peek();
    if (home === undefined) return null;
    return <home.Card key={area + "/" + card} area={area} id={card} community={community} load={cardLoad} focusFallback={nextHeading}
      onRetry={() => {
        setLoad({ status: "retrying" });
        setRetry({ recheckAccess: false });
      }}
      onChanged={() => {
        if (unsaved.current.size) deferred.current = true;
        else setRetry({ recheckAccess: false });
      }} onDenied={() => {
        replyVisit.current.current = undefined;
        setRetry({ recheckAccess: true });
      }} />;
  });
  const hasMeetups = hasFeature(community, "meetups");
  const hasChat = hasFeature(community, "chat");
  const areaEntries = load.status === "ready" ? load.data.areas : [];
  const meetups = hasMeetups ? meetupPrioritiesSchema.safeParse(areaEntries.find(({ id }) => id === "meetups")?.data).data : undefined;
  const unread = hasChat ? chatUnreadSummarySchema.safeParse(areaEntries.find(({ id }) => id === "chat")?.data).data : undefined;
  const start = meetups?.nextConfirmed?.startAt;
  const summary = load.status === "ready" && (!hasMeetups || meetups) && (!hasChat || unread)
    ? homeSummary(meetups?.needsReplyTotal ?? meetups?.needsReply.length ?? 0, start ? formatNearDay(start, zone, now) : undefined,
      (unread?.community ?? 0) + (unread?.announcements ?? 0))
    : undefined;
  const mayInvite = canAdminister(role);
  const focusTitle = () => homeHeader.current?.querySelector<HTMLElement>(".home-greeting")?.focus();
  const showLinks = showCards || load.status === "error" || load.status === "retrying";
  const reminders = (load.status === "ready" ? load.data.reminders ?? [] : [])
    .filter(({ kind }) => kind !== "usual-times" || setupFinished || setup === "failed");

  return (
    <>
      <div className="community-home-header" ref={homeHeader}>
        <PageHeader eyebrow={community.name} title="Home"
          headline={<p className="display home-greeting" tabIndex={-1}>{greeting(zone, now)}, {community.membership.displayName}</p>}>
          <span className="home-summary">{summary}</span>
        </PageHeader>
      </div>
      <div className="layout community-home">
        <div className="stack home-priorities" aria-busy={cardLoad.status === "loading" || parts.pending}>
          {(refreshError || (!hasAreaData && load.status === "error")) && <div className="row">
            <InlineError>We couldn’t refresh this page.</InlineError>
            <Button variant="quiet" onClick={() => {
              setRefreshError(false);
              setRetry({ recheckAccess: false });
            }}>Try again</Button>
          </div>}
          {parts.failed && <div className="row">
            <InlineError>We couldn’t load part of Home.</InlineError>
            <Button variant="quiet" onClick={parts.retry}>Try again</Button>
          </div>}
          {setupFinished && RequiredProfileCard && <div className="home-profile-slot" hidden={!showCards || !!finishingSetup}>
            <RequiredProfileCard community={community} onSettled={settleProfile} onDismissed={() => {
              if (nextHeading.current) nextHeading.current.focus();
              else focusTitle();
            }} />
          </div>}
          <HomeReplyVisitContext.Provider value={replyVisit.current}>
            <UnsavedContext.Provider value={reportUnsaved}>
              {cards("main", ["next-meetup", "meetup-updates"])}
            </UnsavedContext.Provider>
          </HomeReplyVisitContext.Provider>
        </div>
        <div className="stack home-supplement">
          {visibleSetup && <div aria-busy={!!finishingSetup} ref={(node) => {
            if (node) node.inert = !!finishingSetup;
          }}>
            <SetupCard communityId={id} slug={slug} setup={visibleSetup} onDenied={() => setRetry({ recheckAccess: true })}
              onStale={() => setRetry({ recheckAccess: false })} onFinished={(finished) => {
              const key = setupProgressKey(accountId, id, visibleSetup);
              saveProgress(key, { ...readProgress(key), active: false });
              clearSetupInvitation(accountId, id);
              setPreviousSetup(openSetup);
              setSetup(finished);
              focusTitle();
            }} />
          </div>}
          {load.status === "ready" && <MemberReminders communityId={id} slug={slug} reminders={reminders} fallback={homeHeader}
            onDenied={() => setRetry({ recheckAccess: true })} onDismissed={(dismissed) => {
              setLoad((current) => current.status === "ready" ? { status: "ready", data: {
                ...current.data, reminders: current.data.reminders?.filter(({ id: reminderId }) => reminderId !== dismissed),
              } } : current);
              setRetry({ recheckAccess: false });
            }} />}
          {cards("main", ["quick-invites"])}
          {(hasMeetups || mayInvite) && <section aria-labelledby="home-start" hidden={!showLinks}>
            <SectionHeading><h2 id="home-start">Start Something</h2></SectionHeading>
            <div className="row">
              {hasMeetups && <>
                <Button asChild variant="secondary"><Link to="/c/$slug/meetups/quick-invites/new" params={params}>New quick invite</Link></Button>
                <Button asChild variant="secondary"><Link to="/c/$slug/meetups/quick-invites" params={params}>Quick Invites</Link></Button>
              </>}
              {hasMeetups && <Button asChild variant="secondary">
                <Link to="/c/$slug/meetups/new" params={params}>Propose a meetup</Link>
              </Button>}
              {mayInvite && <Button asChild variant="secondary"><Link to="/c/$slug/invitations" params={params}>Invite someone</Link></Button>}
            </div>
          </section>}
          {cards("grouped", ["unread-feeds"])}
          {setupFinished && <div className="home-prompt-slot" hidden={!showCards || !!finishingSetup}>
            <HomeNotificationPrompts communityId={id} restoreFocus={focusTitle} onInitialCheck={settlePrompts} />
          </div>}
          <div className="home-ideas-slot" hidden={!showBelowPrompts}>{cards("grouped", ["ideas-gaining-interest"])}</div>
        </div>
        <div className="home-activity">
          <RecentActivity community={community} load={load.status === "ready" && showBelowPrompts ? { status: "ready", data: load.data.recentActivity } : pendingLoad} />
        </div>
        <Link className="panel home-about" hidden={!showBelowPrompts && load.status !== "error" && load.status !== "retrying"} to="/c/$slug/about" params={params}>
          <span className="item-title">About {community.name}</span><ChevronIcon />
        </Link>
      </div>
    </>
  );
}
