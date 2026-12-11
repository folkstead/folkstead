import { Link, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { communitiesDashboardSchema } from "../../../../libs/contracts/src/communities-dashboard";
import type { CommunitiesDashboard, DashboardMeetup } from "../../../../libs/contracts/src/communities-dashboard";
import { Button } from "../../../../libs/ui/src/controls";
import { ApiError, api, sessionSchema } from "../api";
import { localZone } from "../features/meetups/meetup-time";
import { Intro } from "./communities";

type DashboardLoad = { status: "loading" | "error" } | { status: "ready"; data: CommunitiesDashboard };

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

export function CommunitiesDashboardPage({ email }: { email: string }) {
  const router = useRouter();
  const [load, setLoad] = useState<DashboardLoad>({ status: "loading" });
  const request = useRef<AbortController>();
  const refresh = useCallback(async (checkSession = false) => {
    request.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    const pathname = router.latestLocation.pathname;
    const isCurrent = () => !signal.aborted && router.latestLocation.pathname === pathname;
    setLoad({ status: "loading" });
    try {
      if (checkSession) {
        const session = await api("/api/session", sessionSchema, { signal });
        if (!isCurrent()) return;
        if (session.email !== email) {
          await router.invalidate();
          return;
        }
      }
      const data = await api("/api/me/communities/dashboard", communitiesDashboardSchema, { signal, cache: "no-store" });
      if (isCurrent()) setLoad({ status: "ready", data });
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof ApiError && error.status === 401) {
        await router.invalidate();
      } else {
        setLoad({ status: "error" });
      }
    }
  }, [email, router]);

  useEffect(() => {
    let focused = document.hasFocus() && document.visibilityState === "visible";
    function onFocus() {
      if (focused || document.visibilityState !== "visible") return;
      focused = true;
      void refresh(true);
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
    void refresh();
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
        <Button variant="secondary" disabled={load.status === "loading"} aria-busy={load.status === "loading"} onClick={() => void refresh(true)}>Refresh</Button>
      </div>
      {load.status === "loading" && <p className="hint" role="status">Loading dashboard…</p>}
      {load.status === "error" && <div className="panel row">
        <p className="error" role="alert">We couldn’t load the dashboard.</p>
        <Button variant="secondary" onClick={() => void refresh(true)}>Try again</Button>
      </div>}
      {load.status === "ready" && (load.data.hasCommunities ? <div className="stack">
        <MeetupSection id="upcoming-meetups" title="Upcoming Meetups" entries={load.data.upcoming} empty="No upcoming meetups." />
        <MeetupSection id="needs-your-reply" title="Needs Your Reply" entries={load.data.needsReply} empty="No meetups need your reply." />
      </div> : <section className="empty">
        <h2>No communities yet</h2>
        <Link to="/communities">Your Communities</Link>
      </section>)}
    </>
  );
}
