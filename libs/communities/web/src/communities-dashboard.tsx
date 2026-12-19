import { Link, useRouter } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { communitiesDashboardSchema, dashboardMeetupLimit } from "#communities/contracts";
import type { CommunitiesDashboard, DashboardMeetup, DashboardUnreadCommunities } from "#communities/contracts";
import { BackLink, Button, ChevronIcon, Chip, EmptyState, InlineError, PageHeader, SectionHeading, Skeleton, SkeletonList, SkeletonRegion } from "@folkstead/ui/controls";
import { api, ApiError, CommunityMark, communityLogo, groupByDay, localZone, rememberCount, sessionSchema, skeletonCount, useNow } from "#platform/web";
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

function sectionCount(count: number | undefined, singular: string, plural: string) {
  return count ? { value: count, label: `${count} ${count === 1 ? singular : plural}` } : undefined;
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

function MeetupSection({ id, title, entries, empty, busy, reply }: {
  id: string;
  title: string;
  /** Undefined while the dashboard loads. */
  entries: DashboardMeetup[] | undefined;
  empty: string;
  busy: boolean;
  /** Marks each row as waiting for the member's answer. */
  reply?: boolean;
}) {
  const zone = localZone();
  const now = useNow();
  const time = new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: "numeric", minute: "2-digit" });
  return (
    <section className="stack-tight" aria-labelledby={id} aria-busy={busy || undefined}>
      <SectionHeading count={sectionCount(entries?.length, "meetup", "meetups")}><h2 id={id}>{title}</h2></SectionHeading>
      {entries === undefined ? <SkeletonList label={`Loading ${title.toLowerCase()}`} count={skeletonCount(id, undefined, dashboardMeetupLimit)} className="item-rows dashboard-rows">
        {(index) => <a aria-hidden="true" className="dashboard-row dashboard-row--meetup">
          <span className="community-mark"><Skeleton width={24} height={24} /></span>
          <span className="dashboard-row-body">
            <span className="item-title"><Skeleton shape="inline" width={index % 2 ? "45%" : "60%"} /></span>
            <span className="meta"><Skeleton shape="inline" width={index % 2 ? "30%" : "40%"} /></span>
          </span>
          <span className="dashboard-time meta"><Skeleton shape="inline" width="4em" /></span>
        </a>}
      </SkeletonList> : entries.length ? <div className="dashboard-agenda">
        {groupByDay(entries, zone, now).map(({ heading, rows }, index) => (
          <Fragment key={index}>
            <h3 className="dashboard-day caption">{heading}</h3>
            <ul className="item-rows dashboard-rows">
              {rows.map((row) => (
                <li key={row.id}>
                  <Link className="dashboard-row dashboard-row--meetup" to="/c/$slug/meetups/$meetupId" params={{ slug: row.communitySlug, meetupId: row.id }}>
                    <RowMark row={row} />
                    <span className="dashboard-row-body">
                      <span className="item-title">{row.title}</span>
                      <span className="meta">{row.communityName}</span>
                    </span>
                    <time className="dashboard-time meta" dateTime={row.startAt}>{time.format(new Date(row.startAt))}</time>
                    {reply && <Chip tone="accent">Reply</Chip>}
                  </Link>
                </li>
              ))}
            </ul>
          </Fragment>
        ))}
      </div> : <p className="hint">{empty}</p>}
    </section>
  );
}

function UnreadSection({ id, feedName, to, unread, busy }: {
  id: string;
  feedName: "Announcements" | "Community Chat";
  to: "/c/$slug/chat/announcements" | "/c/$slug/chat";
  /** Undefined while the dashboard loads. */
  unread: DashboardUnreadCommunities | undefined;
  busy: boolean;
}) {
  return (
    <section className="stack-tight" aria-labelledby={id} aria-busy={busy || undefined}>
      <SectionHeading count={sectionCount(unread?.length, "community", "communities")}><h2 id={id}>Unread {feedName}</h2></SectionHeading>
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
          <MeetupSection id="upcoming-meetups" title="Upcoming Meetups" entries={data?.upcoming} empty="No upcoming meetups." busy={refreshing} />
        </div>
        <div className="panel panel--accent-top dashboard-replies">
          <MeetupSection id="needs-your-reply" title="Needs Your Reply" entries={data?.needsReply} empty="No meetups need your reply." busy={refreshing} reply />
        </div>
        <div className="panel stack panel-groups dashboard-unread">
          <UnreadSection id="unread-announcements" feedName="Announcements" to="/c/$slug/chat/announcements" unread={data?.unreadAnnouncements} busy={refreshing} />
          <UnreadSection id="unread-community-chat" feedName="Community Chat" to="/c/$slug/chat" unread={data?.unreadCommunityChat} busy={refreshing} />
        </div>
      </div>}
    </>
  );
}
