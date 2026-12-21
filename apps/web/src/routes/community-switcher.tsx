import { Link, useLinkProps, useRouter, useRouterState } from "@tanstack/react-router";
import { createContext, useContext, useId, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { communitiesSchema } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { areaForPath, enabledAreas } from "@folkstead/contracts/areas";
import { readCommunitiesOverview, repliesNeeded } from "#communities/web";
import { Button, ChevronIcon, InlineError, Skeleton, SkeletonList, UnreadCount } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { usePhone } from "@folkstead/ui/media-query";
import { Sheet } from "@folkstead/ui/sheet";
import { api, ApiError, communityLogo, CommunityMark, rememberCount, skeletonCount, useLoad } from "#platform/web";
import { areaWeb } from "../areas";
import type { TabRoute } from "../areas";
import { useDisclosure } from "../menu";

const menuId = "community-switcher-menu";
const headingId = "community-switcher-heading";

type Opener = RefObject<HTMLButtonElement>;

const SwitcherContext = createContext<{
  disclosure: ReturnType<typeof useDisclosure>;
  phone: boolean;
  sheetOpener: Opener | undefined;
  openSheet: (opener: Opener) => void;
  hasOtherUnread: boolean;
  choices: ReactNode;
} | undefined>(undefined);

/**
 * Where choosing `target` goes from the page at `pathname`: the top of the same section, never an item inside it,
 * because items belong to one community. A section the target has no equivalent for, and every other page, opens Home.
 */
export function switchDestination(pathname: string, target: Pick<Community, "slug" | "membership" | "features">): { to: TabRoute; params: { slug: string } } {
  const params = { slug: target.slug };
  const [, , , section = "", ...subpath] = pathname.startsWith("/c/") ? pathname.split("/") : [];
  const page = [section, ...subpath].join("/");
  const area = areaForPath(page === "profile" ? "profile/view" : page) ?? areaForPath(section);
  const same = area && enabledAreas(target).some(({ id }) => id === area.id);
  return { to: area && same ? areaWeb[area.id].tab.to : "/c/$slug/home", params };
}

/** One community in the list. The current one is marked for assistive technology even when its link is not the open page. */
function CommunityRow({ community, destination, current, count, detail, onChoose }: {
  community: Community;
  destination: ReturnType<typeof switchDestination>;
  current: boolean;
  count: number;
  /** More about the community, on the line under its name. */
  detail?: string | undefined;
  onChoose: () => void;
}) {
  const lineId = useId();
  const line = [current && "Current community", detail].filter(Boolean).join(" · ");
  const link = useLinkProps({ to: destination.to, params: destination.params, onClick: onChoose });
  return (
    <a {...link} className="community-switcher-row" aria-current={current ? "true" : undefined}
      aria-label={count > 0 ? `${community.name}, ${count} unread` : community.name} aria-describedby={line ? lineId : undefined}>
      <span className="community-mark" data-theme={community.theme}>
        <CommunityMark name={community.name} logo={communityLogo(community)} />
      </span>
      <span className="community-switcher-row-text">
        <span className="community-switcher-row-name">{community.name}</span>
        {line && <span className="meta" id={lineId}>{line}</span>}
      </span>
      {count > 0 ? <UnreadCount>{count > 99 ? "99+" : count}</UnreadCount> : current && (
        <svg className="community-switcher-check" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3.5 8.5 3 3 6-7" />
        </svg>
      )}
    </a>
  );
}

interface SwitcherProps {
  accountId: string;
  current: Community | undefined;
  children: ReactNode;
}

function Switcher({ accountId, current, children }: SwitcherProps) {
  const router = useRouter();
  const { href, pathname } = useRouterState({ select: (state) => state.location });
  const phone = usePhone();
  const repliesId = useId();
  const closeKey = `${phone} ${href} ${current?.id ?? ""}`;
  const disclosure = useDisclosure(closeKey);
  const [sheet, setSheet] = useState<{ key: string; opener: Opener }>();
  if (sheet && sheet.key !== closeKey) setSheet(undefined);
  const sheetOpener = phone && sheet?.key === closeKey ? sheet.opener : undefined;
  const openSheet = (opener: Opener) => setSheet({ key: closeKey, opener });
  const open = disclosure.open || sheetOpener !== undefined;
  const retryRef = useRef<HTMLButtonElement>(null);
  // Preload on mount so the first open shows the list, counts, and logos without filling in; each open refreshes.
  const [opened, setOpened] = useState({ open, count: 0 });
  if (opened.open !== open) setOpened({ open, count: opened.count + (open ? 1 : 0) });
  // Closing the menu stops loading; before the first open only the preload runs.
  const showUnreadCue = phone && current !== undefined;
  const enabled = open || (opened.count === 0 && (!phone || showUnreadCue));
  const expired = (error: unknown) => {
    if (error instanceof ApiError && error.status === 401) void router.invalidate();
  };
  // The list and the counts are independent: each shows when it arrives, and a failed overview shows no badges and no lines.
  const list = useLoad(async (signal) => {
    const communities = await api("/api/me/communities", communitiesSchema, { signal, cache: "no-store" });
    if (!signal.aborted) {
      rememberCount("switcher", accountId, communities.length);
      for (const community of communities) {
        const logo = communityLogo(community);
        if (logo) new Image().src = logo;
      }
      // The loaded list replaces the retry button. Move focus only if it is still on that button. Behind a sheet the trigger is inert.
      if (retryRef.current && document.activeElement === retryRef.current) {
        (retryRef.current.closest("dialog")?.querySelector("button") ?? disclosure.triggerRef.current)?.focus({ preventScroll: true });
      }
    }
    return communities;
  }, { key: "list", revision: opened.count, enabled, onError: expired });
  const overview = useLoad(readCommunitiesOverview, {
    key: "overview",
    revision: showUnreadCue ? `${current.id} ${pathname} ${opened.count}` : opened.count,
    enabled: enabled || showUnreadCue,
    refreshOnFocus: showUnreadCue,
    onError: expired,
  });

  const close = () => {
    if (phone) setSheet(undefined);
    else disclosure.setOpen(false);
  };
  const communities = list.data;
  const rowsWaiting = overview.state.status === "ready" ? overview.state.data : [];
  const hasOtherUnread = showUnreadCue
    && rowsWaiting.some(({ communityId, unread }) => communityId !== current.id && unread > 0);
  const waiting = new Map(rowsWaiting.map((row) => [row.communityId, row]));
  const replies = rowsWaiting.reduce((sum, { needsReply }) => sum + needsReply, 0);
  const failed = communities === undefined && list.state.status === "error";
  const retrying = failed && list.reloading;

  const rows = phone ? " sheet-rows" : "";
  const mark = phone ? 30 : 28;
  const choices = <>
    {communities !== undefined && (communities.length ? <ul className={"community-switcher-list" + rows}>
      {communities.map((community) => {
        const { unread = 0, needsReply = 0 } = waiting.get(community.id) ?? {};
        return <li key={community.id}>
          <CommunityRow community={community} destination={switchDestination(pathname, community)} current={community.id === current?.id}
            count={unread} detail={needsReply > 0 ? repliesNeeded(needsReply) : undefined} onChoose={close} />
        </li>;
      })}
    </ul> : <p className="hint community-switcher-hint">No communities yet.</p>)}
    {communities === undefined && !failed && <SkeletonList label="Loading communities" count={skeletonCount("switcher", accountId)} className={"community-switcher-list" + rows}>
      {(row) => <a className="community-switcher-row" aria-hidden="true">
        <span className="community-mark"><Skeleton width={mark} height={mark} /></span>
        <span className="community-switcher-row-name"><Skeleton shape="inline" width={row % 2 ? "7rem" : "9rem"} /></span>
      </a>}
    </SkeletonList>}
    {failed && <div className="community-switcher-failure">
      <InlineError>We couldn’t load your communities.</InlineError>
      <Button ref={retryRef} variant="secondary" pending={retrying} aria-disabled={retrying || undefined} onClick={() => {
        if (retrying) return;
        list.reload();
        overview.reload();
      }}>Try again</Button>
    </div>}
    <hr />
    <div className={"community-switcher-links" + rows}>
      <Link to="/communities/dashboard" onClick={close} aria-label="Your Week" aria-describedby={replies > 0 ? repliesId : undefined}>
        <Icon name="dashboard" />
        <span className="community-switcher-row-text">
          <span>Your Week</span>
          {replies > 0 && <span className="meta" id={repliesId}>{repliesNeeded(replies)} across communities</span>}
        </span>
      </Link>
      <Link to="/communities" activeOptions={{ exact: true }} onClick={close}><Icon name="communities" />Your Communities</Link>
      <Link to="/communities/new" onClick={close}><Icon name="plus" />Create a community</Link>
    </div>
  </>;

  return <SwitcherContext.Provider value={{ disclosure, phone, sheetOpener, openSheet, hasOtherUnread, choices }}>
    {children}
    {sheetOpener && <div className="contents" data-theme="grove">
      <Sheet title="Your Communities" id={menuId} opener={sheetOpener} onClose={close}>
        <nav aria-label="Your Communities">{choices}</nav>
      </Sheet>
    </div>}
  </SwitcherContext.Provider>;
}

/** The place bar and More share the same choices. Changing accounts starts with fresh state. */
export function CommunitySwitcherProvider({ accountId, current, children }: Omit<SwitcherProps, "accountId"> & { accountId: string | undefined }) {
  return accountId === undefined ? children : <Switcher key={accountId} accountId={accountId} current={current}>{children}</Switcher>;
}

export function CommunitySwitcher({ current }: { current: Community | undefined }) {
  const switcher = useContext(SwitcherContext);
  const unreadId = useId();
  if (!switcher) return null;
  const { disclosure, phone, sheetOpener, openSheet, hasOtherUnread, choices } = switcher;
  const { containerRef, triggerRef, onKeyDown, onBlur, setOpen } = disclosure;
  const open = phone ? sheetOpener === triggerRef : disclosure.open;
  return (
    <div className="community-switcher" data-current-community={current ? "true" : undefined} ref={containerRef}
      onKeyDown={phone ? undefined : onKeyDown} onBlur={phone ? undefined : onBlur}>
      <button
        type="button"
        className="community-switcher-trigger"
        aria-label={current ? `${current.name}, switch community` : undefined}
        aria-describedby={hasOtherUnread ? unreadId : undefined}
        aria-haspopup={phone ? "dialog" : undefined}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (phone) openSheet(triggerRef);
          else setOpen((value) => !value);
        }}
        ref={triggerRef}
      >
        {current && <span className="community-mark" data-theme={current.theme}>
          <CommunityMark name={current.name} logo={communityLogo(current)} />
        </span>}
        <span className="community-switcher-name">{current ? current.name : "Communities"}</span>
        {phone ? <>
          <span className="community-switcher-unread-slot" aria-hidden="true">
            {hasOtherUnread && <span className="community-switcher-unread" />}
          </span>
          <Icon name="switch" size={19} className="community-switcher-chevron" />
        </> : <ChevronIcon />}
      </button>
      {hasOtherUnread && <span className="sr-only" id={unreadId}>Unread items in another community</span>}
      {open && !phone && <div className="menu-popover community-switcher-menu" id={menuId}>
        <nav className="community-switcher-nav" aria-labelledby={headingId}>
          <p className="caption community-switcher-heading" id={headingId}>Your communities</p>
          {choices}
        </nav>
      </div>}
    </div>
  );
}

/** More's row closes its own sheet and gives the switcher the bottom-bar button as a live focus target. */
export function CommunitySwitcherFromMore({ community, opener, closeMore }: {
  community: Community;
  opener: Opener;
  closeMore: () => void;
}) {
  const switcher = useContext(SwitcherContext);
  const nameId = useId();
  if (!switcher) return null;
  return <li className="community-switcher-more">
    <button type="button" className="community-switcher-row" aria-label="Switch Community" aria-describedby={nameId}
      aria-haspopup="dialog" onClick={() => {
        closeMore();
        switcher.openSheet(opener);
      }}>
      <span className="community-mark"><CommunityMark name={community.name} logo={communityLogo(community)} /></span>
      <span className="community-switcher-row-text">
        <span className="community-switcher-row-name meta" id={nameId}>{community.name}</span>
        <span>Switch Community</span>
      </span>
      <Icon name="switch" />
    </button>
  </li>;
}
