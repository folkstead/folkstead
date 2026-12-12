import { Link, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ZodType } from "zod";
import { communitiesDashboardSchema, dashboardMeetupLimit, dashboardUnreadCommunitiesSchema } from "../../../../libs/contracts/src/communities-dashboard";
import type { CommunitiesDashboard, DashboardMeetup, DashboardUnreadCommunities } from "../../../../libs/contracts/src/communities-dashboard";
import { BackLink, Button, EmptyState, PageHeader, Skeleton, SkeletonList, SkeletonRegion, SkeletonRows } from "../../../../libs/ui/src/controls";
import { PanelHeading } from "../../../../libs/ui/src/icons";
import type { IconName } from "../../../../libs/ui/src/icons";
import { ApiError, api, sessionSchema } from "../api";
import { localZone } from "../features/meetups/meetup-time";
import { rememberCount, skeletonCount } from "../list-memory";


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

function MeetupSection({ id, icon, title, entries, empty, busy }: {
  id: string;
  icon: IconName;
  title: string;
  /** Undefined while the dashboard loads. */
  entries: DashboardMeetup[] | undefined;
  empty: string;
  busy: boolean;
}) {
  const format = new Intl.DateTimeFormat(undefined, {
    timeZone: localZone(), weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });
  return (
    <section className="stack-tight" aria-labelledby={id} aria-busy={busy || undefined}>
      <PanelHeading icon={icon}><h2 id={id}>{title}</h2></PanelHeading>
      {entries === undefined ? <SkeletonList label={`Loading ${title.toLowerCase()}`} count={skeletonCount(id, undefined, dashboardMeetupLimit)} className="item-rows dashboard-rows">
        {(index) => <>
          <a aria-hidden="true"><span className="item-title"><Skeleton shape="inline" width={index % 2 ? "45%" : "60%"} /></span></a>
          <p className="hint"><Skeleton shape="inline" width={index % 2 ? "55%" : "70%"} /></p>
        </>}
      </SkeletonList> : entries.length ? <ul className="item-rows dashboard-rows">
        {entries.map(({ id, title, startAt, communityName, communitySlug }) => (
          <li key={id}>
            <Link to="/c/$slug/meetups/$meetupId" params={{ slug: communitySlug, meetupId: id }}><span className="item-title">{title}</span></Link>
            <p className="hint"><span>{communityName}</span> · <time dateTime={startAt}>{format.format(new Date(startAt))}</time></p>
          </li>
        ))}
      </ul> : <p className="hint">{empty}</p>}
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
      <PanelHeading icon={icon}><h2 id={id}>Unread {feedName}</h2></PanelHeading>
      {load.status === "loading" && <SkeletonRows label={`Loading unread ${subject}`} count={skeletonCount(id, undefined)} lines={1} className="dashboard-rows" />}
      {(load.status === "error" || load.status === "retrying") && <div className="row">
        <p className="error" role="alert">We couldn’t load unread {subject}.</p>
        <Button variant="secondary" pending={load.status === "retrying"} onClick={retry}>Try again</Button>
      </div>}
      {unread !== undefined && (unread.length ? <ul className="item-rows dashboard-rows">
        {unread.map(({ communityName, communitySlug }) => (
          <li key={communitySlug}>
            <Link to={to} params={{ slug: communitySlug }} aria-label={`${communityName}, ${feedName}`}>
              <span className="item-title">{communityName}</span>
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
        <div className="panel stack panel-groups">
          {meetups.status === "error" && <div className="row">
            <p className="error" role="alert">We couldn’t load meetups.</p>
            <Button variant="secondary" onClick={() => void refresh()}>Try again</Button>
          </div>}
          {(holding || meetupData) && <>
            <MeetupSection id="upcoming-meetups" icon="calendar" title="Upcoming Meetups" entries={meetupData?.upcoming} empty="No upcoming meetups." busy={refreshing} />
            <MeetupSection id="needs-your-reply" icon="reply" title="Needs Your Reply" entries={meetupData?.needsReply} empty="No meetups need your reply." busy={refreshing} />
          </>}
        </div>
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
