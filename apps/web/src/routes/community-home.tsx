import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useReducer, useRef, useState } from "react";
import { communityAreas, homeCards } from "@folkstead/contracts/areas";
import type { ResolvedArea } from "@folkstead/contracts/areas";
import { canAdminister } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import type { CommunitySetup } from "@folkstead/contracts/setup";
import { Button, ChevronIcon, InlineError, PageHeader, Spinner } from "@folkstead/ui/controls";
import { communityHomeSchema } from "#communities/contracts";
import type { CommunityHome } from "#communities/contracts";
import { CommunityBasics } from "#communities/web";
import { accessDenied, api, communityLogo, communityPath, CommunityMark, useCommunityLiveTopic } from "#platform/web";
import type { HomeEntry, HomeLoad } from "#platform/web";
import { requiredProfileCard } from "#profile-dates/web/shell";
import { areaWeb, homeDownloads, homeParts } from "../areas";
import { HomeNotificationPrompts } from "../notifications/home-notification-prompts";
import { SetupCard } from "../setup/setup-card";
import { loadCommunitySetup } from "../setup/setup-state";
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
    failed: failed && missing.length > 0,
    retry: () => {
      setFailed(false);
      retry();
    },
  };
}

export function CommunityHomePage({ community, accountId, areas = communityAreas }: { community: Community; accountId: string; areas?: readonly ResolvedArea[] }) {
  const router = useRouter();
  const hasAreaData = homeParts(community, areas).some(({ data }) => data);
  const parts = useHomeParts(community, areas);
  const [load, setLoad] = useState<HomeRead>({ status: "loading" });
  // Undefined until the answer arrives. A failed read shows neither the setup card nor the prompts it stands in for.
  const [setup, setSetup] = useState<CommunitySetup | "failed">();
  const [retry, setRetry] = useState<{ recheckAccess: boolean }>();
  const nextHeading = useRef<HTMLHeadingElement>(null);
  const homeHeader = useRef<HTMLDivElement>(null);
  const [refreshError, setRefreshError] = useState(false);
  const loaded = useRef(false);
  const follow = useRef<() => void>();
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
      if (isCurrent()) setLoad({ status: "access-error" });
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
      const settingUp = live ? undefined : loadCommunitySetup(id, signal).then((current) => {
        if (isCurrent()) setSetup(current);
      }, () => {
        if (isCurrent()) setSetup((current) => current ?? "failed");
      });
      try {
        const data = await api(communityPath(id) + "/home", communityHomeSchema, { signal, cache: "no-store" });
        if (isCurrent()) {
          setRefreshError(false);
          setLoad({ status: "ready", data });
        }
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) {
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

  loaded.current = load.status === "ready";
  if (load.status === "checking-access") return <div className="loading-center"><Spinner size="lg" label="Checking community access" /></div>;
  if (load.status === "access-error") return <div className="panel row">
    <InlineError>We couldn’t verify community access.</InlineError>
    <Button variant="secondary" onClick={() => setRetry({ recheckAccess: true })}>Try again</Button>
  </div>;

  const pendingLoad: Exclude<HomeLoad<never>, { status: "ready" }> = load.status === "loading" ? { status: "loading" } : { status: "error", retrying: load.status === "retrying" };
  const cardLoad: HomeLoad<readonly HomeEntry[]> = load.status === "ready" ? { status: "ready", data: load.data.areas } : pendingLoad;
  const cards = (slot: "main" | "grouped" | "aside") => homeCards(community, slot, areas).map(({ area, id: card }) => {
    // Nothing stands in for an area's cards while they download.
    const home = areaWeb[area].home?.cards.peek();
    if (home === undefined) return null;
    return <home.Card key={area + "/" + card} area={area} id={card} community={community} load={cardLoad} focusFallback={nextHeading}
      onRetry={() => {
        setLoad({ status: "retrying" });
        setRetry({ recheckAccess: false });
      }}
      onChanged={() => setRetry({ recheckAccess: false })} onDenied={() => setRetry({ recheckAccess: true })} />;
  });
  const main = cards("main");
  const grouped = cards("grouped");
  const aside = cards("aside");
  const mayInvite = canAdminister(role);
  const RequiredProfileCard = requiredProfileCard.peek();
  const focusTitle = () => homeHeader.current?.querySelector("h1")?.focus();
  // Setup covers the member's usual times, required fields, and notifications, so Home asks for those only once it is finished.
  const openSetup = typeof setup === "object" && !setup.complete ? setup : undefined;
  const setupFinished = typeof setup === "object" && setup.complete;
  const reminders = (load.status === "ready" ? load.data.reminders ?? [] : [])
    .filter(({ kind }) => kind !== "usual-times" || setupFinished || setup === "failed");

  return (
    <>
      <div className="community-home-header" ref={homeHeader}>
        <CommunityMark name={community.name} logo={communityLogo(community)} />
        <PageHeader eyebrow={community.name} title="Home">Welcome, {community.membership.displayName}.</PageHeader>
      </div>
      <div className="layout community-home">
        <div className="stack">
          {(refreshError || (!hasAreaData && load.status === "error")) && <div className="row">
            <InlineError>We couldn’t refresh this page.</InlineError>
            <Button variant="quiet" onClick={() => {
              setRefreshError(false);
              setRetry({ recheckAccess: false });
            }}>Try again</Button>
          </div>}
          {openSetup && <SetupCard communityId={id} slug={slug} setup={openSetup} onDenied={() => setRetry({ recheckAccess: true })} onFinished={(finished) => {
            setSetup(finished);
            focusTitle();
          }} />}
          {load.status === "ready" && <MemberReminders communityId={id} slug={slug} reminders={reminders} fallback={homeHeader}
            onDenied={() => setRetry({ recheckAccess: true })} onDismissed={(dismissed) => {
              setLoad((current) => current.status === "ready" ? { status: "ready", data: {
                ...current.data, reminders: current.data.reminders?.filter(({ id: reminderId }) => reminderId !== dismissed),
              } } : current);
              setRetry({ recheckAccess: false });
            }} />}
          {parts.failed && <div className="row">
            <InlineError>We couldn’t load part of Home.</InlineError>
            <Button variant="quiet" onClick={parts.retry}>Try again</Button>
          </div>}
          {setupFinished && RequiredProfileCard && <RequiredProfileCard community={community} />}
          {setupFinished && <HomeNotificationPrompts communityId={id} restoreFocus={focusTitle} />}
          {main}
          {grouped.length > 0 && <div className="panel stack panel-groups">{grouped}</div>}
          <RecentActivity community={community} load={load.status === "ready" ? { status: "ready", data: load.data.recentActivity } : pendingLoad} />
        </div>
        <aside className="panel stack panel-groups">
          <CommunityBasics community={community} />
          <div>
            <Button asChild variant="quiet"><Link to="/c/$slug/about" params={params}>About <ChevronIcon /></Link></Button>
          </div>
          {(aside.length > 0 || mayInvite) && <div className="row">
            {aside}
            {mayInvite && <Button asChild variant="quiet"><Link to="/c/$slug/invitations" params={params}>Invite someone</Link></Button>}
          </div>}
        </aside>
      </div>
    </>
  );
}
