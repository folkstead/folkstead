import { Link, useRouter } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { communitiesDashboardSchema, dashboardMeetupLimit } from "#communities/contracts";
import type { CommunitiesDashboard, DashboardMeetup, DashboardUnreadCommunities } from "#communities/contracts";
import { BackLink, Button, ChevronIcon, Chip, EmptyState, InlineError, PageHeader, Skeleton, SkeletonList, SkeletonRegion } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import type { IconName } from "@folkstead/ui/icons";
import { api, ApiError, CommunityMark, communityLogo, localZone, rememberCount, sessionSchema, skeletonCount } from "#platform/web";
import { groupByDay } from "./dashboard-days";
/**
 * `refreshing` keeps the last data on screen while a newer copy loads; a skeleton shows only when there is none.
 * `outdated` is a failed refresh: the data stays on screen, with a way to try again.
 */
type DashboardLoad = { status: "loading" | "error" | "retrying" } | { status: "ready" | "refreshing" | "outdated"; data: CommunitiesDashboard };

function loadedData(load: DashboardLoad): CommunitiesDashboard | undefined {
  return "data" in load ? load.data : undefined;
}

function keepData(load: DashboardLoad): DashboardLoad {
  return "data" in load ? { status: "refreshing", data: load.data } : { status: "loading" };
}
const dashboardPath = "/api/me/communities/dashboard";

function SectionCount({ count, singular, plural }: { count: number; singular: string; plural: string }) {
  return (
    <Chip className="dashboard-count">
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{count} {count === 1 ? singular : plural}</span>
    </Chip>
  );
}

/** The community's own mark in its palette, as in the community switcher. */
function RowMark({ row }: { row: DashboardUnreadCommunities[number] }) {
  const logo = communityLogo({ id: row.communityId, hasLogo: row.communityHasLogo, logoVersion: row.communityLogoVersion });
  return (
    <span className="community-mark" data-theme={row.communityTheme}>
      <CommunityMark name={row.communityName} logo={logo} />
    </span>
  );
}

function MeetupSection({ id, icon, title, entries, empty, busy, reply }: {
  id: string;
  icon: IconName;
  title: string;
  /** Undefined while the dashboard loads. */
  entries: DashboardMeetup[] | undefined;
  empty: string;
  busy: boolean;
  /** Marks each row as waiting for the member's answer. */
  reply?: boolean;
}) {
  const zone = localZone();
  const time = new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: "numeric", minute: "2-digit" });
  const month = new Intl.DateTimeFormat(undefined, { timeZone: zone, month: "short" });
  const day = new Intl.DateTimeFormat(undefined, { timeZone: zone, day: "numeric" });
  return (
    <section className="stack-tight" aria-labelledby={id} aria-busy={busy || undefined}>
      <PanelHeading icon={icon}>
        <h2 id={id}>{title}</h2>
        {entries?.length ? <SectionCount count={entries.length} singular="meetup" plural="meetups" /> : undefined}
      </PanelHeading>
      {entries === undefined ? <SkeletonList label={`Loading ${title.toLowerCase()}`} count={skeletonCount(id, undefined, dashboardMeetupLimit)} className="item-rows dashboard-rows">
        {(index) => <a aria-hidden="true" className="dashboard-row dashboard-row--meetup">
          <span className="dashboard-date"><Skeleton width={42} height={46} /></span>
          <span className="community-mark"><Skeleton width={24} height={24} /></span>
          <span className="dashboard-row-body">
            <span className="item-title"><Skeleton shape="inline" width={index % 2 ? "45%" : "60%"} /></span>
            <span className="meta"><Skeleton shape="inline" width={index % 2 ? "30%" : "40%"} /></span>
          </span>
          <span className="dashboard-time meta"><Skeleton shape="inline" width="4em" /></span>
        </a>}
      </SkeletonList> : entries.length ? <div className="dashboard-agenda">
        {groupByDay(entries, zone, new Date()).map(({ heading, rows }, index) => (
          <Fragment key={index}>
            <h3 className="dashboard-day caption">{heading}</h3>
            <ul className="item-rows dashboard-rows">
              {rows.map((row) => {
                const start = new Date(row.startAt);
                return (
                  <li key={row.id}>
                    <Link className="dashboard-row dashboard-row--meetup" to="/c/$slug/meetups/$meetupId" params={{ slug: row.communitySlug, meetupId: row.id }}>
                      <span className="dashboard-date" data-theme={row.communityTheme} aria-hidden="true">
                        <span className="calendar-tile">
                          <span className="calendar-tile-month">{month.format(start)}</span>
                          <span className="calendar-tile-day">{day.format(start)}</span>
                        </span>
                      </span>
                      <RowMark row={row} />
                      <span className="dashboard-row-body">
                        <span className="item-title">{row.title}</span>
                        <span className="meta">{row.communityName}</span>
                      </span>
                      <time className="dashboard-time meta" dateTime={row.startAt}>{time.format(start)}</time>
                      {reply && <Chip tone="accent">Reply</Chip>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Fragment>
        ))}
      </div> : <p className="hint">{empty}</p>}
    </section>
  );
}

function UnreadSection({ id, icon, feedName, to, unread, busy }: {
  id: string;
  icon: IconName;
  feedName: "Announcements" | "Community Chat";
  to: "/c/$slug/chat/announcements" | "/c/$slug/chat";
  /** Undefined while the dashboard loads. */
  unread: DashboardUnreadCommunities | undefined;
  busy: boolean;
}) {
  return (
    <section className="stack-tight" aria-labelledby={id} aria-busy={busy || undefined}>
      <PanelHeading icon={icon}>
        <h2 id={id}>Unread {feedName}</h2>
        {unread?.length ? <SectionCount count={unread.length} singular="community" plural="communities" /> : undefined}
      </PanelHeading>
      {unread === undefined ? <SkeletonList label={`Loading unread ${feedName.toLowerCase()}`} count={skeletonCount(id, undefined)} className="item-rows dashboard-rows">
        {(index) => <a aria-hidden="true" className="dashboard-row">
          <span className="community-mark"><Skeleton width={28} height={28} /></span>
          <span className="dashboard-row-body"><span className="item-title"><Skeleton shape="inline" width={index % 2 ? "48%" : "62%"} /></span></span>
        </a>}
      </SkeletonList> : unread.length ? <ul className="item-rows dashboard-rows">
        {unread.map((row) => (
          <li key={row.communitySlug}>
            <Link className="dashboard-row" to={to} params={{ slug: row.communitySlug }} aria-label={`${row.communityName}, ${feedName}`}>
              <RowMark row={row} />
              <span className="dashboard-row-body"><span className="item-title">{row.communityName}</span></span>
              <ChevronIcon />
            </Link>
          </li>
        ))}
      </ul> : <p className="hint">You’re caught up.</p>}
    </section>
  );
}

export function CommunitiesDashboardPage({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [load, setLoad] = useState<DashboardLoad>({ status: "loading" });
  const request = useRef<AbortController | undefined>(undefined);
  const refresh = useCallback(async (scope: "initial" | "refresh" | "retry" = "refresh") => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const pathname = router.latestLocation.pathname;
    const isCurrent = () => !controller.signal.aborted && request.current === controller && router.latestLocation.pathname === pathname;
    // A refresh keeps what is on screen; with nothing to show it falls back to a skeleton.
    setLoad(scope === "retry" ? { status: "retrying" } : keepData);

    async function invalidateSession() {
      controller.abort();
      setLoad({ status: "error" });
      await router.invalidate();
    }

    try {
      if (scope !== "initial") {
        const session = await api("/api/session", sessionSchema, { signal: controller.signal });
        if (!isCurrent()) return;
        if (session.id !== accountId) {
          await invalidateSession();
          return;
        }
      }
      const data = await api(dashboardPath, communitiesDashboardSchema, { signal: controller.signal, cache: "no-store" });
      if (!isCurrent()) return;
      rememberCount("upcoming-meetups", undefined, data.upcoming.length);
      rememberCount("needs-your-reply", undefined, data.needsReply.length);
      rememberCount("unread-announcements", undefined, data.unreadAnnouncements.length);
      rememberCount("unread-community-chat", undefined, data.unreadCommunityChat.length);
      setLoad({ status: "ready", data });
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof ApiError && error.status === 401) {
        await invalidateSession();
      } else {
        setLoad((previous) => "data" in previous ? { status: "outdated", data: previous.data } : { status: "error" });
      }
    }
  }, [accountId, router]);

  useEffect(() => {
    let focused = document.hasFocus() && document.visibilityState === "visible";
    function onFocus() {
      if (focused || document.visibilityState !== "visible") return;
      focused = true;
      void refresh();
    }
    function onBlur() {
      focused = false;
    }
    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        if (document.hasFocus()) onFocus();
      } else {
        onBlur();
        request.current?.abort();
        setLoad({ status: "loading" });
      }
    }
    void refresh("initial");
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      request.current?.abort();
    };
  }, [refresh]);

  const holding = load.status === "loading";
  const data = loadedData(load);
  const refreshing = load.status === "refreshing";
  return (
    <>
      <div className="page-toolbar">
        <BackLink><Link to="/communities">Back to Your Communities</Link></BackLink>
        <Button variant="quiet" pending={holding || refreshing} onClick={() => void refresh()}>Refresh</Button>
      </div>
      <PageHeader title="Communities Dashboard">What’s coming up and what’s new across your communities.</PageHeader>
      {holding && <SkeletonRegion label="Loading dashboard" />}
      {(load.status === "error" || load.status === "retrying") && <div className="panel">
        <div className="row">
          <InlineError>We couldn’t load your dashboard.</InlineError>
          <Button variant="secondary" pending={load.status === "retrying"} onClick={() => void refresh("retry")}>Try again</Button>
        </div>
      </div>}
      {load.status === "outdated" && <div className="row">
        <InlineError>We couldn’t refresh this page.</InlineError>
        <Button variant="quiet" onClick={() => void refresh()}>Try again</Button>
      </div>}
      {data && !data.hasCommunities && (
        <EmptyState title="No communities yet" action={<Button asChild variant="secondary"><Link to="/communities">Your Communities</Link></Button>}>
          Join or create a community to see its meetups and messages here.
        </EmptyState>
      )}
      {(holding || data?.hasCommunities) && <div className="stack dashboard-grid" aria-hidden={holding || undefined}>
        <div className="panel dashboard-upcoming">
          <MeetupSection id="upcoming-meetups" icon="calendar" title="Upcoming Meetups" entries={data?.upcoming} empty="No upcoming meetups." busy={refreshing} />
        </div>
        <div className="panel panel--accent-top dashboard-replies">
          <MeetupSection id="needs-your-reply" icon="reply" title="Needs Your Reply" entries={data?.needsReply} empty="No meetups need your reply." busy={refreshing} reply />
        </div>
        <div className="panel stack panel-groups dashboard-unread">
          <UnreadSection id="unread-announcements" icon="megaphone" feedName="Announcements" to="/c/$slug/chat/announcements" unread={data?.unreadAnnouncements} busy={refreshing} />
          <UnreadSection id="unread-community-chat" icon="chat" feedName="Community Chat" to="/c/$slug/chat" unread={data?.unreadCommunityChat} busy={refreshing} />
        </div>
      </div>}
    </>
  );
}
