import { Link, useLinkProps, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { communitiesSchema } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { communityUnreadTotalsSchema } from "@folkstead/contracts/communities-dashboard";
import type { CommunityUnreadTotals } from "@folkstead/contracts/communities-dashboard";
import { Button, ChevronIcon, Skeleton, SkeletonList, UnreadCount } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { ApiError, api } from "../api";
import { useDisclosure } from "../menu";
import { CommunityMark, communityLogo } from "./communities";
import { rememberCount, skeletonCount } from "../list-memory";

const menuId = "community-switcher-menu";
const headingId = "community-switcher-heading";

type SwitchTo = "/c/$slug/home" | "/c/$slug/meetups" | "/c/$slug/chat" | "/c/$slug/conversations"
  | "/c/$slug/members" | "/c/$slug/profile" | "/c/$slug/admin";

/**
 * Where choosing `target` goes from the page at `pathname`: the top of the same section, never an item inside it,
 * because items belong to one community. A section the target has no equivalent for, and every other page, opens Home.
 */
export function switchDestination(pathname: string, target: Pick<Community, "slug" | "membership">): { to: SwitchTo; params: { slug: string } } {
  const params = { slug: target.slug };
  switch (/^\/c\/[^/]+\/([^/]+)/.exec(pathname)?.[1]) {
    case "meetups": return { to: "/c/$slug/meetups", params };
    case "chat": return { to: "/c/$slug/chat", params };
    case "conversations": return { to: "/c/$slug/conversations", params };
    case "members": return { to: "/c/$slug/members", params };
    case "profile": return { to: "/c/$slug/profile", params };
    case "admin": return { to: target.membership.role === "owner" ? "/c/$slug/admin" : "/c/$slug/home", params };
    default: return { to: "/c/$slug/home", params };
  }
}

type ListStatus = "idle" | "loading" | "failed" | "retrying";

/** One community in the list. The current one is marked for assistive technology even when its link is not the open page. */
function CommunityRow({ community, destination, current, count, onChoose }: {
  community: Community;
  destination: ReturnType<typeof switchDestination>;
  current: boolean;
  count: number | undefined;
  onChoose: () => void;
}) {
  const link = useLinkProps({ to: destination.to, params: destination.params, onClick: onChoose });
  return (
    <a {...link} className="community-switcher-row" aria-current={current ? "true" : undefined}
      aria-label={count === undefined ? undefined : `${community.name}, ${count} unread`}>
      <span className="community-switcher-mark" data-theme={community.theme}>
        <CommunityMark name={community.name} logo={communityLogo(community)} />
      </span>
      <span className="community-switcher-row-name">{community.name}</span>
      {count !== undefined ? <UnreadCount>{count > 99 ? "99+" : count}</UnreadCount> : current && (
        <svg className="community-switcher-check" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3.5 8.5 3 3 6-7" />
        </svg>
      )}
    </a>
  );
}

function Switcher({ current }: { current: Community | undefined }) {
  const router = useRouter();
  const { href, pathname } = useRouterState({ select: (state) => state.location });
  const { open, setOpen, containerRef, triggerRef, onKeyDown, onBlur } = useDisclosure(href);
  const [communities, setCommunities] = useState<Community[]>();
  const [totals, setTotals] = useState<CommunityUnreadTotals>();
  const [status, setStatus] = useState<ListStatus>("idle");
  const [attempt, setAttempt] = useState(0);
  const preloaded = useRef(false);

  useEffect(() => {
    // Preload once so the first open shows the list, counts, and logos without filling in; each open refreshes.
    // The preload counts only once it settles, so an aborted one (StrictMode's remount) runs again.
    if (!open && preloaded.current) return;
    if (open) preloaded.current = true;
    // The list and the counts are independent: each shows when it arrives, and a failed count shows no badge.
    const controller = new AbortController();
    const init: RequestInit = { signal: controller.signal, cache: "no-store" };
    const expired = (error: unknown) => {
      if (controller.signal.aborted) return true;
      if (error instanceof ApiError && error.status === 401) void router.invalidate();
      return false;
    };
    setStatus((previous) => previous === "failed" || previous === "retrying" ? "retrying" : "loading");
    api("/api/me/communities", communitiesSchema, init).then((list) => {
      if (controller.signal.aborted) return;
      preloaded.current = true;
      rememberCount("switcher", undefined, list.length);
      for (const community of list) {
        const logo = communityLogo(community);
        if (logo) new Image().src = logo;
      }
      setCommunities(list);
      setStatus("idle");
    }).catch((error: unknown) => {
      if (expired(error)) return;
      preloaded.current = true;
      setStatus("failed");
    });
    api("/api/me/communities/unread", communityUnreadTotalsSchema, init).then((counts) => {
      if (!controller.signal.aborted) setTotals(counts);
    }).catch((error: unknown) => {
      if (!expired(error)) setTotals(undefined);
    });
    return () => controller.abort();
  }, [open, attempt, router]);

  const close = () => setOpen(false);
  const unread = new Map(totals?.map(({ communitySlug, unread: count }) => [communitySlug, count]));
  const failed = communities === undefined && (status === "failed" || status === "retrying");
  const retrying = status === "retrying";

  return (
    <>
      <div className="community-switcher" data-current-community={current ? "true" : undefined} ref={containerRef} onKeyDown={onKeyDown} onBlur={onBlur}>
        <button
          type="button"
          className="community-switcher-trigger"
          aria-label={current ? `${current.name}, switch community` : undefined}
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => setOpen((value) => !value)}
          ref={triggerRef}
        >
          {current && <span className="community-switcher-mark" data-theme={current.theme}>
            <CommunityMark name={current.name} logo={communityLogo(current)} />
          </span>}
          <span className="community-switcher-name">{current ? current.name : "Communities"}</span>
          <ChevronIcon />
        </button>
        {open && <div className="menu-popover community-switcher-menu" id={menuId}>
          <span className="community-switcher-grab" aria-hidden="true" />
          <nav className="community-switcher-nav" aria-labelledby={headingId}>
            <p className="meta community-switcher-heading" id={headingId}>Your communities</p>
            {communities !== undefined && (communities.length ? <ul className="community-switcher-list">
              {communities.map((community) => (
                <li key={community.id}>
                  <CommunityRow community={community} destination={switchDestination(pathname, community)} current={community.id === current?.id}
                    count={unread.get(community.slug)} onChoose={close} />
                </li>
              ))}
            </ul> : <p className="hint community-switcher-hint">No communities yet.</p>)}
            {communities === undefined && !failed && <SkeletonList label="Loading communities" count={skeletonCount("switcher", undefined)} className="community-switcher-list">
              {(row) => <a className="community-switcher-row" aria-hidden="true">
                <span className="community-switcher-mark"><Skeleton width={28} height={28} /></span>
                <span className="community-switcher-row-name"><Skeleton shape="inline" width={row % 2 ? "7rem" : "9rem"} /></span>
              </a>}
            </SkeletonList>}
            {failed && <div className="community-switcher-failure">
              <p className="error" role="alert">We couldn’t load your communities.</p>
              <Button variant="secondary" pending={retrying} onClick={() => setAttempt((count) => count + 1)}>Try again</Button>
            </div>}
            <hr />
            <div className="community-switcher-links">
              <Link to="/communities/dashboard" onClick={close}><Icon name="dashboard" />Communities Dashboard</Link>
              <Link to="/communities" activeOptions={{ exact: true }} onClick={close}><Icon name="communities" />Your Communities</Link>
              <Link to="/communities/new" onClick={close}><Icon name="plus" />Create a community</Link>
            </div>
          </nav>
        </div>}
      </div>
      {/* The scrim owns the tap, including over the pill it covers: its pointerdown must not reach useDisclosure's outside-press listener, or the sheet would close on pointerdown and the click would reopen it through the pill. */}
      {open && <div className="community-switcher-scrim" aria-hidden="true" onPointerDown={(event) => event.stopPropagation()} onClick={close} />}
    </>
  );
}

/**
 * Moves between the signed-in member's communities from any page. Inside a community the button shows that community
 * from the route; the list and unread counts preload on mount and refresh each time the menu opens. Everything it
 * holds belongs to one account, so a different account starts it afresh.
 */
export function CommunitySwitcher({ email, current }: { email: string; current: Community | undefined }) {
  return <Switcher key={email} current={current} />;
}
