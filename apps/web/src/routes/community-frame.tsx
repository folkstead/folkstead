import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { areaForPath, communityAreas, communityTabs, enabledAreas, phoneBarTabs } from "@folkstead/contracts/areas";
import type { AreaId, CommunityTab, ResolvedArea } from "@folkstead/contracts/areas";
import type { Community } from "@folkstead/contracts/community";
import { UnreadCount } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { shareHeight } from "@folkstead/ui/measured-height";
import { usePhone } from "@folkstead/ui/media-query";
import { Sheet } from "@folkstead/ui/sheet";
import { CommunityLiveProvider, useOnDemand, WayOutContext } from "#platform/web";
import { ChatCommunityScope } from "#messaging/web/shell";
import { areaWeb } from "../areas";
import { useOpen } from "../menu";
import { CommunityTabsRefContext } from "../sticky-height";
import { CommunitySwitcherFromMore } from "./community-switcher";

const moreId = "community-more";
const countLimit = 99;
const shownCount = (count: number) => count > countLimit ? countLimit + "+" : String(count);

type UnreadCounts = Partial<Record<AreaId, number>>;

/** Runs an area's unread watcher, which reports into the frame's counts. Mounted, and so downloaded, only while the area is on. */
function UnreadWatcher({ area, community, pathname, onCount }: { area: AreaId; community: Community; pathname: string; onCount: (area: AreaId, count: number) => void }) {
  // A failed download is tried again on the next page.
  const Unread = useOnDemand(areaWeb[area].frame, pathname)?.Unread;
  const report = useCallback((count: number) => onCount(area, count), [area, onCount]);
  return Unread === undefined ? null : <Unread communityId={community.id} community={community} pathname={pathname} onCount={report} />;
}

/** Runs an area's work for the open community. Mounted, and so downloaded, only while the area is on. */
function AreaWork({ area, community, pathname }: { area: AreaId; community: Community; pathname: string }) {
  const Work = useOnDemand(areaWeb[area].frame, pathname)?.Work;
  return Work === undefined ? null : <Work community={community} />;
}

/** The tabs come from the areas that are on for this community; the first few fill the phone bar and the rest go under More. */
export function CommunityFrame({ community, areas = communityAreas }: { community: Community; areas?: readonly ResolvedArea[] }) {
  const params = { slug: community.slug };
  const { href, pathname } = useRouterState({ select: (state) => state.location });
  const [moreOpen, setMoreOpen] = useOpen([community.id, href, usePhone()].join(" "));
  const [counts, setCounts] = useState<UnreadCounts>({});
  // State, not a ref: the frame can commit before its bar does, and the bar must be measured whenever it arrives.
  const [bar, barRef] = useState<HTMLElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const tabsRef = useContext(CommunityTabsRefContext);
  const [, , , section = "", ...subpath] = pathname.split("/");
  const page = [section, ...subpath].join("/");
  const unreadId = useId();
  // Home itself leads out of the community, so a Home that fails never links to itself.
  const onHome = section === "home";
  const wayOut = useMemo(() => onHome
    ? { label: "Your Communities", link: <Link to="/communities" /> }
    : { label: "Home", link: <Link to="/c/$slug/home" params={{ slug: community.slug }} /> }, [community.slug, onHome]);
  const enabled = enabledAreas(community, areas);
  const tabs = communityTabs(community, areas);
  const barTabs = tabs.slice(0, phoneBarTabs);
  const moreTabs = tabs.slice(phoneBarTabs);
  const sectionArea = areaForPath(page, areas) ?? areaForPath(section, areas);
  // More is marked for Help, Invitations, secondary tabs, and area pages without a tab.
  const secondaryActive = section === "help" || section === "invitations" || moreTabs.some(({ area, path }) =>
    path === page || (!areaWeb[area].tab.exact && path === section))
    || (sectionArea !== undefined && !tabs.some(({ area }) => area === sectionArea.id));
  const onCount = useCallback((area: AreaId, count: number) => {
    setCounts((current) => current[area] === count ? current : { ...current, [area]: count });
  }, []);

  // Enlarged text makes the bar taller; the page, the tray and the toast keep clear of its real height.
  useLayoutEffect(() => bar ? shareHeight(bar, "--tab-bar-height") : undefined, [bar]);

  const closeMore = () => setMoreOpen(false);

  const count = (tab: CommunityTab) => counts[tab.area] ?? 0;
  const describedBy = (tab: CommunityTab) => count(tab) > 0 ? `${unreadId}-${tab.area}` : undefined;
  const badge = (tab: CommunityTab) => count(tab) > 0 ? <UnreadCount>{shownCount(count(tab))}</UnreadCount> : null;

  return (
    <ChatCommunityScope communityId={community.id}><CommunityLiveProvider communityId={community.id}><div className="community-view" data-theme={community.theme}>
      {tabs.map((tab) => count(tab) > 0 && <span key={tab.area} className="sr-only" id={`${unreadId}-${tab.area}`}>{count(tab)} unread in {tab.label}</span>)}
      <nav className="community-nav" aria-label="Community" ref={tabsRef}>
        {tabs.map((tab) => <TabLink key={tab.area} tab={tab} params={params} describedBy={describedBy(tab)}>{tab.label}{badge(tab)}</TabLink>)}
        <Link to="/c/$slug/help" params={params}>Help</Link>
      </nav>
      <WayOutContext.Provider value={wayOut}><Outlet key={community.id} /></WayOutContext.Provider>
      {/* At the bottom of the screen, so after the page: from the top bar, Tab goes on to the page itself. */}
      <nav className="community-mobile-nav" aria-label="Community mobile" ref={barRef}>
        {barTabs.map((tab) => <TabLink key={tab.area} tab={tab} params={params} describedBy={describedBy(tab)}>
          <TabIcon tab={tab} /><span>{tab.label}</span>{badge(tab)}
        </TabLink>)}
        <button type="button" ref={moreButtonRef} aria-haspopup="dialog" aria-expanded={moreOpen} aria-controls={moreOpen ? moreId : undefined}
          data-status={secondaryActive ? "active" : undefined} onClick={() => setMoreOpen(true)}>
          <Icon name="more" size={19} /> <span>More</span>
        </button>
        {moreOpen && <Sheet title="More" id={moreId} opener={moreButtonRef} onClose={closeMore}>
          <ul className="sheet-rows">
            <CommunitySwitcherFromMore community={community} opener={moreButtonRef} closeMore={closeMore} />
            {moreTabs.map((tab) => <li key={tab.area}><TabLink tab={tab} params={params} onClick={closeMore}><TabIcon tab={tab} /><span>{tab.label}</span></TabLink></li>)}
            <li><Link to="/c/$slug/help" params={params} onClick={closeMore}><Icon name="help" size={19} /> <span>Help</span></Link></li>
          </ul>
        </Sheet>}
      </nav>
      {/* After the page, so the page's own requests and streams start first, as they did when this work was in the frame itself. */}
      {enabled.map(({ id }) => <UnreadWatcher key={id} area={id} community={community} pathname={pathname} onCount={onCount} />)}
      {enabled.map(({ id }) => <AreaWork key={id} area={id} community={community} pathname={pathname} />)}
    </div></CommunityLiveProvider></ChatCommunityScope>
  );
}

/** A tab's area icon in the phone bar and the More sheet, followed by a space so the link's text reads cleanly. */
function TabIcon({ tab }: { tab: CommunityTab }) {
  const { icon } = areaWeb[tab.area].tab;
  return icon === undefined ? null : <><Icon name={icon} size={19} /> </>;
}

/** One tab as a link to its area's route, in either bar. */
function TabLink({ tab, params, describedBy, onClick, children }: {
  tab: CommunityTab;
  params: { slug: string };
  describedBy?: string | undefined;
  onClick?: () => void;
  children: ReactNode;
}) {
  const { tab: { to, exact }, preload } = areaWeb[tab.area];
  // Pointing at a tab starts downloading its area's code, never its data, so the page opens sooner.
  return <Link to={to} params={params} aria-describedby={describedBy} {...(exact ? { activeOptions: { exact: true } } : {})} {...(onClick ? { onClick } : {})}
    {...(preload ? { onPointerEnter: preload, onFocus: preload, onTouchStart: preload } : {})}>{children}</Link>;
}
