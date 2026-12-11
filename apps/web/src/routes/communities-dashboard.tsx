import { Link, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ZodType } from "zod";
import { communitiesDashboardSchema, dashboardAnnouncementsSchema } from "../../../../libs/contracts/src/communities-dashboard";
import type { CommunitiesDashboard, DashboardAnnouncements, DashboardMeetup } from "../../../../libs/contracts/src/communities-dashboard";
import { Button } from "../../../../libs/ui/src/controls";
import { ApiError, api, sessionSchema } from "../api";
import { localZone } from "../features/meetups/meetup-time";
import { Intro } from "./communities";

type SectionLoad<T> = { status: "loading" | "error" | "retrying" } | { status: "ready"; data: T };
const dashboardPath = "/api/me/communities/dashboard";

function MeetupSection({ id, title, entries, empty }: {
  id: string;
  title: string;
  entries: DashboardMeetup[];
  empty: string;
}) {
  const format = new Intl.DateTimeFormat(undefined, {
    timeZone: localZone(), weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
  return (
    <section className="panel stack-tight" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {entries.length ? <ul className="stack">
        {entries.map(({ id, title, startAt, communityName, communitySlug }) => (
          <li key={id} className="community-card">
            <div className="stack-tight">
              <Link to="/c/$slug/meetups/$meetupId" params={{ slug: communitySlug, meetupId: id }}>{title}</Link>
              <p className="hint"><span>{communityName}</span> · <time dateTime={startAt}>{format.format(new Date(startAt))}</time></p>
            </div>
          </li>
        ))}
      </ul> : <p className="hint">{empty}</p>}
    </section>
  );
}

function AnnouncementsSection({ load, retry }: { load: SectionLoad<DashboardAnnouncements>; retry: () => void }) {
  return (
    <section className="panel stack-tight" aria-labelledby="unread-announcements">
      <h2 id="unread-announcements">Unread Announcements</h2>
      {load.status === "loading" && <p className="hint" role="status">Loading announcements…</p>}
      {(load.status === "error" || load.status === "retrying") && <div className="row">
        <p className="error" role="alert">We couldn’t load unread announcements.</p>
        <Button variant="secondary" disabled={load.status === "retrying"} aria-busy={load.status === "retrying"} onClick={retry}>Try again</Button>
      </div>}
      {load.status === "ready" && (load.data.length ? <ul className="stack">
        {load.data.map(({ communityName, communitySlug }) => (
          <li key={communitySlug} className="community-card">
            <Link to="/c/$slug/chat/announcements" params={{ slug: communitySlug }}>{communityName}</Link>
          </li>
        ))}
      </ul> : <p className="hint">You’re caught up.</p>)}
    </section>
  );
}

export function CommunitiesDashboardPage({ email }: { email: string }) {
  const router = useRouter();
  const [meetups, setMeetups] = useState<SectionLoad<CommunitiesDashboard>>({ status: "loading" });
  const [announcements, setAnnouncements] = useState<SectionLoad<DashboardAnnouncements>>({ status: "loading" });
  const request = useRef<AbortController>();
  const refresh = useCallback(async (scope: "initial" | "dashboard" | "announcements" = "dashboard") => {
    const announcementsOnly = scope === "announcements";
    request.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    const pathname = router.latestLocation.pathname;
    const isCurrent = () => !signal.aborted && router.latestLocation.pathname === pathname;
    setAnnouncements({ status: announcementsOnly ? "retrying" : "loading" });
    if (!announcementsOnly) setMeetups({ status: "loading" });

    async function invalidateSession() {
      controller.abort();
      setMeetups({ status: "error" });
      setAnnouncements({ status: "error" });
      await router.invalidate();
    }

    async function readSection<T>(path: string, schema: ZodType<T>, setLoad: (load: SectionLoad<T>) => void) {
      try {
        const data = await api(path, schema, { signal, cache: "no-store" });
        if (isCurrent()) setLoad({ status: "ready", data });
      } catch (error) {
        if (!isCurrent()) return;
        if (error instanceof ApiError && error.status === 401) await invalidateSession();
        else setLoad({ status: "error" });
      }
    }

    try {
      if (scope !== "initial") {
        const session = await api("/api/session", sessionSchema, { signal });
        if (!isCurrent()) return;
        if (session.email !== email) {
          await invalidateSession();
          return;
        }
      }
      await Promise.all([
        readSection(dashboardPath + "/announcements", dashboardAnnouncementsSchema, setAnnouncements),
        announcementsOnly ? undefined : readSection(dashboardPath, communitiesDashboardSchema, setMeetups),
      ]);
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof ApiError && error.status === 401) {
        await invalidateSession();
      } else {
        setAnnouncements({ status: "error" });
        if (!announcementsOnly) setMeetups({ status: "error" });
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
        request.current?.abort();
        setMeetups({ status: "loading" });
        setAnnouncements({ status: "loading" });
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

  return (
    <>
      <div className="row spread">
        <Intro title="Communities Dashboard" />
        <Button variant="secondary" disabled={meetups.status === "loading"} aria-busy={meetups.status === "loading"} onClick={() => void refresh()}>Refresh</Button>
      </div>
      {meetups.status === "loading" && <p className="hint" role="status">Loading dashboard…</p>}
      {meetups.status === "ready" && !meetups.data.hasCommunities && <section className="empty">
        <h2>No communities yet</h2>
        <Link to="/communities">Your Communities</Link>
      </section>}
      {(meetups.status === "error" || (meetups.status === "ready" && meetups.data.hasCommunities)) && <div className="stack">
        {meetups.status === "error" && <div className="panel row">
          <p className="error" role="alert">We couldn’t load meetups.</p>
          <Button variant="secondary" onClick={() => void refresh()}>Try again</Button>
        </div>}
        {meetups.status === "ready" && <>
          <MeetupSection id="upcoming-meetups" title="Upcoming Meetups" entries={meetups.data.upcoming} empty="No upcoming meetups." />
          <MeetupSection id="needs-your-reply" title="Needs Your Reply" entries={meetups.data.needsReply} empty="No meetups need your reply." />
        </>}
        <AnnouncementsSection load={announcements} retry={() => void refresh("announcements")} />
      </div>}
    </>
  );
}
