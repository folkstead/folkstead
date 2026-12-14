import { Link, useLinkProps, useRouter, useRouterState } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { communitiesSchema } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { areaForPath, enabledAreas } from "@folkstead/contracts/areas";
import { communityUnreadTotalsSchema } from "#communities/contracts";
import { Button, ChevronIcon, InlineError, Skeleton, SkeletonList, UnreadCount } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { api, ApiError, communityLogo, CommunityMark, rememberCount, skeletonCount, useLoad } from "#platform/web";
import { areaWeb } from "../areas";
import type { TabRoute } from "../areas";
import { useDisclosure } from "../menu";

const menuId = "community-switcher-menu";
const headingId = "community-switcher-heading";

/**
 * Where choosing `target` goes from the page at `pathname`: the top of the same section, never an item inside it,
 * because items belong to one community. A section the target has no equivalent for, and every other page, opens Home.
 */
export function switchDestination(pathname: string, target: Pick<Community, "slug" | "membership" | "features">): { to: TabRoute; params: { slug: string } } {
  const params = { slug: target.slug };
  const area = areaForPath(/^\/c\/[^/]+\/([^/]+)/.exec(pathname)?.[1] ?? "");
  const same = area && enabledAreas(target).some(({ id }) => id === area.id);
  return { to: area && same ? areaWeb[area.id].tab.to : "/c/$slug/home", params };
}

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
      <span className="community-mark" data-theme={community.theme}>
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
  const retryRef = useRef<HTMLButtonElement>(null);
  // Preload on mount so the first open shows the list, counts, and logos without filling in; each open refreshes.
  const [opened, setOpened] = useState({ open, count: 0 });
  if (opened.open !== open) setOpened({ open, count: opened.count + (open ? 1 : 0) });
  // Closing the menu stops loading; before the first open only the preload runs.
  const enabled = open || opened.count === 0;
  const expired = (error: unknown) => {
    if (error instanceof ApiError && error.status === 401) void router.invalidate();
  };
  // The list and the counts are independent: each shows when it arrives, and a failed count shows no badge.
  const list = useLoad(async (signal) => {
    const communities = await api("/api/me/communities", communitiesSchema, { signal, cache: "no-store" });
    if (!signal.aborted) {
      rememberCount("switcher", undefined, communities.length);
      for (const community of communities) {
        const logo = communityLogo(community);
        if (logo) new Image().src = logo;
      }
      // The loaded list replaces the retry button. Move focus only if it is still on that button.
      if (retryRef.current && document.activeElement === retryRef.current) {
        triggerRef.current?.focus({ preventScroll: true });
      }
    }
    return communities;
  }, { key: "list", revision: opened.count, enabled, onError: expired });
  const totals = useLoad(
    (signal) => api("/api/me/communities/unread", communityUnreadTotalsSchema, { signal, cache: "no-store" }),
    { key: "totals", revision: opened.count, enabled, onError: expired },
  );

  const close = () => setOpen(false);
  const communities = list.data;
  const unread = new Map(totals.state.status === "ready" ? totals.state.data.map(({ communitySlug, unread: count }) => [communitySlug, count]) : []);
  const failed = communities === undefined && list.state.status === "error";
  const retrying = failed && list.reloading;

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
          {current && <span className="community-mark" data-theme={current.theme}>
            <CommunityMark name={current.name} logo={communityLogo(current)} />
          </span>}
          <span className="community-switcher-name">{current ? current.name : "Communities"}</span>
          <ChevronIcon />
        </button>
        {open && <div className="menu-popover community-switcher-menu" id={menuId}>
          <span className="community-switcher-grab" aria-hidden="true" />
          <nav className="community-switcher-nav" aria-labelledby={headingId}>
            <p className="caption community-switcher-heading" id={headingId}>Your communities</p>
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
                <span className="community-mark"><Skeleton width={28} height={28} /></span>
                <span className="community-switcher-row-name"><Skeleton shape="inline" width={row % 2 ? "7rem" : "9rem"} /></span>
              </a>}
            </SkeletonList>}
            {failed && <div className="community-switcher-failure">
              <InlineError>We couldn’t load your communities.</InlineError>
              <Button ref={retryRef} variant="secondary" pending={retrying} aria-disabled={retrying || undefined} onClick={() => {
                if (retrying) return;
                list.reload();
                totals.reload();
              }}>Try again</Button>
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
export function CommunitySwitcher({ accountId, current }: { accountId: string; current: Community | undefined }) {
  return <Switcher key={accountId} current={current} />;
}
