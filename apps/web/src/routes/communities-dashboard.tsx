import { Link, useRouter } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { ZodType } from "zod";
import { communitiesDashboardSchema, dashboardMeetupLimit, dashboardUnreadCommunitiesSchema } from "@folkstead/contracts/communities-dashboard";
import type { CommunitiesDashboard, DashboardMeetup, DashboardUnreadCommunities } from "@folkstead/contracts/communities-dashboard";
import { BackLink, Button, ChevronIcon, Chip, EmptyState, PageHeader, Skeleton, SkeletonList, SkeletonRegion } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import type { IconName } from "@folkstead/ui/icons";
import { ApiError, api, sessionSchema } from "../api";
import { localZone } from "../features/meetups/meetup-time";
import { rememberCount, skeletonCount } from "../list-memory";
import { CommunityMark, communityLogo } from "./communities";
import { groupByDay } from "./dashboard-days";


/** `refreshing` keeps the last data on screen while a newer copy loads; a skeleton shows only when there is none. */
type SectionLoad<T> = { status: "loading" | "error" | "retrying" } | { status: "ready" | "refreshing"; data: T };

function sectionData<T>(load: SectionLoad<T>): T | undefined {
  return load.status === "ready" || load.status === "refreshing" ? load.data : undefined;
}

function keepData<T>(load: SectionLoad<T>): SectionLoad<T> {
  return load.status === "ready" || load.status === "refreshing" ? { status: "refreshing", data: load.data } : { status: "loading" };
}
const loadingSection: SectionLoad<never> = { status: "loading" };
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
  return (
    <section className="stack-tight" aria-labelledby={id} aria-busy={busy || undefined}>
      <PanelHeading icon={icon}>
        <h2 id={id}>{title}</h2>
        {entries?.length ? <SectionCount count={entries.length} singular="meetup" plural="meetups" /> : undefined}
      </PanelHeading>
      {entries === undefined ? <SkeletonList label={`Loading ${title.toLowerCase()}`} count={skeletonCount(id, undefined, dashboardMeetupLimit)} className="item-rows dashboard-rows">
        {(index) => <a aria-hidden="true" className="dashboard-row">
          <span className="dashboard-time"><Skeleton shape="inline" width="80%" /></span>
          <span className="community-mark"><Skeleton width={28} height={28} /></span>
          <span className="dashboard-row-body">
            <span className="dashboard-row-title"><Skeleton shape="inline" width={index % 2 ? "45%" : "60%"} /></span>
            <span className="hint"><Skeleton shape="inline" width={index % 2 ? "30%" : "40%"} /></span>
          </span>
        </a>}
      </SkeletonList> : entries.length ? <div className="dashboard-agenda">
        {groupByDay(entries, zone, new Date()).map(({ heading, rows }, index) => (
          <Fragment key={index}>
            <h3 className="dashboard-day">{heading}</h3>
            <ul className="item-rows dashboard-rows">
              {rows.map((row) => (
                <li key={row.id}>
                  <Link className="dashboard-row" to="/c/$slug/meetups/$meetupId" params={{ slug: row.communitySlug, meetupId: row.id }}>
                    <time className="dashboard-time" dateTime={row.startAt}>{time.format(new Date(row.startAt))}</time>
                    <RowMark row={row} />
                    <span className="dashboard-row-body">
                      <span className="dashboard-row-title">{row.title}</span>
                      <span className="hint">{row.communityName}</span>
                    </span>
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

function UnreadSection({ id, icon, feedName, to, load, retry }: {
  id: string;
  icon: IconName;
  feedName: "Announcements" | "Community Chat";
  to: "/c/$slug/chat/announcements" | "/c/$slug/chat";
  load: SectionLoad<DashboardUnreadCommunities>;
  retry: () => void;
}) {
  const subject = feedName.toLowerCase();
  const unread = sectionData(load);
  return (
    <section className="stack-tight" aria-labelledby={id} aria-busy={load.status === "refreshing" || undefined}>
      <PanelHeading icon={icon}>
        <h2 id={id}>Unread {feedName}</h2>
        {unread?.length ? <SectionCount count={unread.length} singular="community" plural="communities" /> : undefined}
      </PanelHeading>
      {load.status === "loading" && <SkeletonList label={`Loading unread ${subject}`} count={skeletonCount(id, undefined)} className="item-rows dashboard-rows">
        {(index) => <a aria-hidden="true" className="dashboard-row">
          <span className="community-mark"><Skeleton width={28} height={28} /></span>
          <span className="dashboard-row-body"><span className="dashboard-row-title"><Skeleton shape="inline" width={index % 2 ? "48%" : "62%"} /></span></span>
        </a>}
      </SkeletonList>}
      {(load.status === "error" || load.status === "retrying") && <div className="row">
        <p className="error" role="alert">We couldn’t load unread {subject}.</p>
        <Button variant="secondary" pending={load.status === "retrying"} onClick={retry}>Try again</Button>
      </div>}
      {unread !== undefined && (unread.length ? <ul className="item-rows dashboard-rows">
        {unread.map((row) => (
          <li key={row.communitySlug}>
            <Link className="dashboard-row" to={to} params={{ slug: row.communitySlug }} aria-label={`${row.communityName}, ${feedName}`}>
              <RowMark row={row} />
              <span className="dashboard-row-body"><span className="dashboard-row-title">{row.communityName}</span></span>
              <ChevronIcon />
            </Link>
          </li>
        ))}
      </ul> : <p className="hint">You’re caught up.</p>)}
    </section>
  );
}

export function CommunitiesDashboardPage({ email }: { email: string }) {
  const router = useRouter();
  const [meetups, setMeetups] = useState<SectionLoad<CommunitiesDashboard>>({ status: "loading" });
  const [announcements, setAnnouncements] = useState<SectionLoad<DashboardUnreadCommunities>>({ status: "loading" });
  const [chat, setChat] = useState<SectionLoad<DashboardUnreadCommunities>>({ status: "loading" });
  type RequestKey = "meetups" | "announcements" | "chat";
  const requests = useRef<Partial<Record<RequestKey, AbortController>>>({});
  const refresh = useCallback(async (scope: "initial" | "dashboard" | "announcements" | "chat" = "dashboard") => {
    const keys: RequestKey[] = scope === "announcements" || scope === "chat" ? [scope] : ["meetups", "announcements", "chat"];
    const controllers: Partial<Record<RequestKey, AbortController>> = {};
    for (const key of keys) {
      requests.current[key]?.abort();
      const controller = new AbortController();
      requests.current[key] = controller;
      controllers[key] = controller;
    }
    const pathname = router.latestLocation.pathname;
    const isCurrent = (key: RequestKey) => {
      const controller = controllers[key];
      return controller !== undefined && !controller.signal.aborted && requests.current[key] === controller
        && router.latestLocation.pathname === pathname;
    };
    if (scope === "announcements") setAnnouncements({ status: "retrying" });
    else if (scope === "chat") setChat({ status: "retrying" });
    else {
      // A refresh keeps what is on screen; only sections with nothing to show fall back to a skeleton.
      setMeetups(keepData);
      setAnnouncements(keepData);
      setChat(keepData);
    }

    function abortAll() {
      for (const controller of Object.values(requests.current)) controller?.abort();
    }

    function failAffected() {
      if (keys.includes("meetups")) setMeetups({ status: "error" });
      if (keys.includes("announcements")) setAnnouncements({ status: "error" });
      if (keys.includes("chat")) setChat({ status: "error" });
    }

    async function invalidateSession() {
      abortAll();
      setMeetups({ status: "error" });
      setAnnouncements({ status: "error" });
      setChat({ status: "error" });
      await router.invalidate();
    }

    async function readSection<T>(key: RequestKey, path: string, schema: ZodType<T>, setLoad: (load: SectionLoad<T>) => void, remember: (data: T) => void) {
      const controller = controllers[key];
      if (!controller) return;
      try {
        const data = await api(path, schema, { signal: controller.signal, cache: "no-store" });
        if (isCurrent(key)) {
          remember(data);
          setLoad({ status: "ready", data });
        }
      } catch (error) {
        if (!isCurrent(key)) return;
        if (error instanceof ApiError && error.status === 401) await invalidateSession();
        else setLoad({ status: "error" });
      }
    }

    try {
      if (scope !== "initial") {
        const sessionKey = keys[0];
        if (sessionKey === undefined) return;
        const controller = controllers[sessionKey];
        if (!controller) return;
        const session = await api("/api/session", sessionSchema, { signal: controller.signal });
        if (!isCurrent(sessionKey)) return;
        if (session.email !== email) {
          await invalidateSession();
          return;
        }
      }
      await Promise.all([
        readSection("announcements", dashboardPath + "/announcements", dashboardUnreadCommunitiesSchema, setAnnouncements,
          (data) => rememberCount("unread-announcements", undefined, data.length)),
        readSection("chat", dashboardPath + "/chat", dashboardUnreadCommunitiesSchema, setChat,
          (data) => rememberCount("unread-community-chat", undefined, data.length)),
        readSection("meetups", dashboardPath, communitiesDashboardSchema, setMeetups, (data) => {
          rememberCount("upcoming-meetups", undefined, data.upcoming.length);
          rememberCount("needs-your-reply", undefined, data.needsReply.length);
        }),
      ]);
    } catch (error) {
      const current = keys.some(isCurrent);
      if (!current) return;
      if (error instanceof ApiError && error.status === 401) {
        await invalidateSession();
      } else {
        failAffected();
      }
    }
  }, [email, router]);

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
        for (const controller of Object.values(requests.current)) controller?.abort();
        setMeetups({ status: "loading" });
        setAnnouncements({ status: "loading" });
        setChat({ status: "loading" });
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
      for (const controller of Object.values(requests.current)) controller?.abort();
    };
  }, [refresh]);

  // The sections below wait for the meetups, so a dashboard with no communities never flashes unread rows.
  const holding = meetups.status === "loading";
  const meetupData = sectionData(meetups);
  const refreshing = meetups.status === "refreshing";
  return (
    <>
      <div className="page-toolbar">
        <BackLink><Link to="/communities">Back to Your Communities</Link></BackLink>
        <Button variant="quiet" pending={holding || refreshing} onClick={() => void refresh()}>Refresh</Button>
      </div>
      <PageHeader title="Communities Dashboard">What’s coming up and what’s new across your communities.</PageHeader>
      {holding && <SkeletonRegion label="Loading dashboard" />}
      {meetupData && !meetupData.hasCommunities && (
        <EmptyState title="No communities yet" action={<Button asChild variant="secondary"><Link to="/communities">Your Communities</Link></Button>}>
          Join or create a community to see its meetups and messages here.
        </EmptyState>
      )}
      {(holding || meetups.status === "error" || (meetupData?.hasCommunities)) && <div className="stack" aria-hidden={holding || undefined}>
        {meetups.status === "error" && <div className="panel">
          <div className="row">
            <p className="error" role="alert">We couldn’t load meetups.</p>
            <Button variant="secondary" onClick={() => void refresh()}>Try again</Button>
          </div>
        </div>}
        {(holding || meetupData) && <>
          <div className="panel">
            <MeetupSection id="upcoming-meetups" icon="calendar" title="Upcoming Meetups" entries={meetupData?.upcoming} empty="No upcoming meetups." busy={refreshing} />
          </div>
          <div className="panel">
            <MeetupSection id="needs-your-reply" icon="reply" title="Needs Your Reply" entries={meetupData?.needsReply} empty="No meetups need your reply." busy={refreshing} reply />
          </div>
        </>}
        <div className="panel stack panel-groups">
          <UnreadSection id="unread-announcements" icon="megaphone" feedName="Announcements" to="/c/$slug/chat/announcements"
            load={holding ? loadingSection : announcements} retry={() => void refresh("announcements")} />
          <UnreadSection id="unread-community-chat" icon="chat" feedName="Community Chat" to="/c/$slug/chat"
            load={holding ? loadingSection : chat} retry={() => void refresh("chat")} />
        </div>
      </div>}
    </>
  );
}
