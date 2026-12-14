import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useReducer, useRef, useState } from "react";
import { communityAreas, homeCards } from "@folkstead/contracts/areas";
import type { ResolvedArea } from "@folkstead/contracts/areas";
import { canAdminister } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { Button, InlineError, PageHeader, Spinner } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { communityHomeSchema } from "#communities/contracts";
import { accessDenied, api, communityLogo, communityPath, CommunityMark } from "#platform/web";
import type { HomeEntry, HomeLoad } from "#platform/web";
import { requiredProfileCard } from "#profile-dates/web/shell";
import { areaWeb, homeDownloads, homeParts } from "../areas";
import { HomeNotificationPrompts } from "../notifications/home-notification-prompts";

type HomeRead = { status: "loading" | "retrying" | "error" | "checking-access" | "access-error" } | { status: "ready"; entries: readonly HomeEntry[] };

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
  // Home reads its one response only when an enabled area draws a card from it.
  const needsData = homeParts(community, areas).some(({ data }) => data);
  const parts = useHomeParts(community, areas);
  const [load, setLoad] = useState<HomeRead>(needsData ? { status: "loading" } : { status: "ready", entries: [] });
  const [retry, setRetry] = useState<{ recheckAccess: boolean }>();
  const nextHeading = useRef<HTMLHeadingElement>(null);
  const homeHeader = useRef<HTMLDivElement>(null);
  const [refreshError, setRefreshError] = useState(false);
  const loaded = useRef(false);
  const { id, slug } = community;
  const { role } = community.membership;
  const params = { slug };

  useEffect(() => {
    const pathname = router.latestLocation.pathname;
    let request: AbortController | undefined;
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

    async function read(recheck: boolean) {
      request?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      request = controller;
      const isCurrent = () => !signal.aborted && router.latestLocation.pathname === pathname;
      if (recheck) {
        if (!await checkAccess(signal)) return;
        setLoad({ status: "loading" });
      }
      try {
        // One request for every area that has data to show; with none, Home asks for nothing.
        const entries = needsData ? (await api(communityPath(id) + "/home", communityHomeSchema, { signal, cache: "no-store" })).areas : [];
        if (isCurrent()) {
          setRefreshError(false);
          setLoad({ status: "ready", entries });
        }
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) {
          if (await checkAccess(signal)) setLoad({ status: "error" });
        } else if (loaded.current && !recheck) {
          setRefreshError(true);
        } else {
          setLoad({ status: "error" });
        }
      }
    }
    function onFocus() {
      if (focused || document.visibilityState !== "visible") return;
      focused = true;
      void read(true);
    }
    function onBlur() {
      focused = false;
      request?.abort();
      setLoad({ status: "checking-access" });
    }
    function onVisibilityChange() {
      if (document.visibilityState === "hidden") onBlur();
      else if (document.hasFocus()) onFocus();
    }
    if (document.visibilityState === "hidden") onBlur();
    else void read(retry?.recheckAccess ?? false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      request?.abort();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [accountId, id, needsData, retry, role, router]);

  loaded.current = load.status === "ready";
  if (load.status === "checking-access") return <div className="loading-center"><Spinner size="lg" label="Checking community access" /></div>;
  if (load.status === "access-error") return <div className="panel row">
    <InlineError>We couldn’t verify community access.</InlineError>
    <Button variant="secondary" onClick={() => setRetry({ recheckAccess: true })}>Try again</Button>
  </div>;

  const cardLoad: HomeLoad<readonly HomeEntry[]> = load.status === "ready" ? { status: "ready", data: load.entries }
    : load.status === "loading" ? { status: "loading" } : { status: "error", retrying: load.status === "retrying" };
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

  return (
    <>
      <div className="community-home-header" ref={homeHeader}>
        <CommunityMark name={community.name} logo={communityLogo(community)} />
        <PageHeader eyebrow={community.name} title="Home">Welcome, {community.membership.displayName}.</PageHeader>
      </div>
      <div className="layout community-home">
        <div className="stack">
          {refreshError && <div className="row">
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
          {RequiredProfileCard && <RequiredProfileCard community={community} />}
          <HomeNotificationPrompts communityId={id} restoreFocus={() => homeHeader.current?.querySelector("h1")?.focus()} />
          {main}
          {grouped.length > 0 && <div className="panel stack panel-groups">{grouped}</div>}
        </div>
        <aside className="panel stack panel-groups">
          <section>
            <PanelHeading icon="compass"><h2>Our Purpose</h2></PanelHeading>
            <p className="reading-text">{community.purpose}</p>
          </section>
          <section>
            <PanelHeading icon="scroll"><h2>Our Guidelines</h2></PanelHeading>
            <p className="reading-text">{community.guidelines}</p>
          </section>
          {(aside.length > 0 || mayInvite) && <div className="row">
            {aside}
            {mayInvite && <Button asChild variant="quiet"><Link to="/c/$slug/invitations" params={params}>Invite someone</Link></Button>}
          </div>}
        </aside>
      </div>
    </>
  );
}
