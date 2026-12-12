import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import { meetupPrioritiesSchema } from "@folkstead/contracts/meetup";
import { Button, PageHeader, Skeleton, SkeletonRegion, SkeletonRows, Spinner } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { api } from "../api";
import { accessDenied } from "../state";
import { UnreadFeeds } from "../features/chat/unread-feeds";
import { RequiredProfileCard } from "../features/profile-dates/required-profile";
import { MeetupUpdates } from "../features/meetups/meetup-updates";
import { meetupPath } from "../features/meetups/resource";
import { CommunityMark, communityLogo } from "./communities";
import { rememberCount, skeletonCount } from "../list-memory";

type Priorities = z.infer<typeof meetupPrioritiesSchema>;
type PrioritiesLoad = { status: "loading" | "retrying" | "error" | "checking-access" | "access-error" } | { status: "ready"; data: Priorities };

function StartTime({ startAt }: { startAt: string }) {
  const format = new Intl.DateTimeFormat(undefined, {
    weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });
  return <time dateTime={startAt}>{format.format(new Date(startAt))}</time>;
}

export function CommunityHomePage({ community, email }: { community: Community; email: string }) {
  const router = useRouter();
  const [load, setLoad] = useState<PrioritiesLoad>({ status: "loading" });
  const [retry, setRetry] = useState<{ recheckAccess: boolean }>();
  const nextHeading = useRef<HTMLHeadingElement>(null);
  const [refreshError, setRefreshError] = useState(false);
  const loaded = useRef(false);
  const { id, slug } = community;
  const { role } = community.membership;
  const params = { slug };

  useEffect(() => {
    const pathname = router.latestLocation.pathname;
    let request: AbortController | undefined;
    let focused = document.hasFocus() && document.visibilityState === "visible";

    async function checkAccess(signal: AbortSignal) {
      setLoad({ status: "checking-access" });
      const isCurrent = () => !signal.aborted && router.latestLocation.pathname === pathname;
      try {
        await router.invalidate({ sync: true });
        if (!isCurrent()) return false;
        const { matches } = router.state;
        const match = matches.find((item) => item.routeId === "/secure/c/$slug/home");
        if (match && matches.every((item) => item.status === "success")) {
          return match.context.email === email && match.context.community.id === id && match.context.community.membership.role === role;
        }
      } catch {
        // Keep private content hidden if revalidation fails before the router can report it.
      }
      if (isCurrent()) setLoad({ status: "access-error" });
      return false;
    }

    async function read(recheck: boolean) {
      request?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      request = controller;
      const isCurrent = () => !signal.aborted && router.latestLocation.pathname === pathname;
      if (recheck) {
        if (!await checkAccess(signal)) return;
        setLoad({ status: "loading" });
      }
      try {
        const data = await api(meetupPath(id) + "/priorities", meetupPrioritiesSchema, { signal, cache: "no-store" });
        if (isCurrent()) {
          setRefreshError(false);
          rememberCount("needs-your-reply", id, data.needsReply.length);
          setLoad({ status: "ready", data });
        }
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) {
          if (await checkAccess(signal)) setLoad({ status: "error" });
        } else if (loaded.current && !recheck) {
          setRefreshError(true);
        } else {
          setLoad({ status: "error" });
        }
      }
    }
    function onFocus() {
      if (focused || document.visibilityState !== "visible") return;
      focused = true;
      void read(true);
    }
    function onBlur() {
      focused = false;
      request?.abort();
      setLoad({ status: "checking-access" });
    }
    function onVisibilityChange() {
      if (document.visibilityState === "hidden") onBlur();
      else if (document.hasFocus()) onFocus();
    }
    if (document.visibilityState === "hidden") onBlur();
    else void read(retry?.recheckAccess ?? false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      request?.abort();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [email, id, retry, role, router]);

  loaded.current = load.status === "ready";
  if (load.status === "checking-access") return <div className="loading-center"><Spinner size="lg" label="Checking community access" /></div>;
  if (load.status === "access-error") return <div className="panel row">
    <p className="error" role="alert">We couldn’t verify community access.</p>
    <Button variant="secondary" onClick={() => setRetry({ recheckAccess: true })}>Try again</Button>
  </div>;

  const next = load.status === "ready" ? load.data.nextConfirmed : null;
  return (
    <>
      <div className="community-home-header">
        <CommunityMark name={community.name} logo={communityLogo(community)} />
        <PageHeader eyebrow={community.name} title="Home">Welcome, {community.membership.displayName}.</PageHeader>
      </div>
      <div className="layout community-home">
        <div className="stack">
          {refreshError && <div className="row">
            <p className="error" role="alert">We couldn’t refresh your meetups.</p>
            <Button variant="quiet" onClick={() => {
              setRefreshError(false);
              setRetry({ recheckAccess: false });
            }}>Try again</Button>
          </div>}
          <RequiredProfileCard community={community} />
          <section className="panel community-home-next" aria-labelledby="community-home-next">
            <PanelHeading icon="calendar"><h2 id="community-home-next" tabIndex={-1} ref={nextHeading}>Next Meetup</h2></PanelHeading>
            {load.status === "loading" && <SkeletonRegion label="Loading meetups">
              <p className="community-home-event-title" aria-hidden="true"><Skeleton shape="inline" width="60%" /></p>
              <p className="hint" aria-hidden="true"><Skeleton shape="inline" width="12rem" /></p>
            </SkeletonRegion>}
            {(load.status === "error" || load.status === "retrying") && <div className="row">
              <p className="error" role="alert">We couldn’t load meetup priorities.</p>
              <Button variant="secondary" pending={load.status === "retrying"} onClick={() => {
                setLoad({ status: "retrying" });
                setRetry({ recheckAccess: false });
              }}>Try again</Button>
            </div>}
            {load.status === "ready" && !next && <p className="hint">No upcoming meetups are confirmed.</p>}
            {load.status === "ready" && next && <>
              <p className="community-home-event-title">{next.title}</p>
              <p className="hint"><StartTime startAt={next.startAt} /></p>
            </>}
            <div className="row community-home-actions">
              {load.status === "ready" && (next
                ? <Button asChild><Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: next.id }} aria-label={"View meetup, " + next.title}>View meetup</Link></Button>
                : <Button asChild><Link to="/c/$slug/meetups/new" params={params}>Propose a meetup</Link></Button>)}
              <Button asChild variant="quiet"><Link to="/c/$slug/meetups" params={params}>View all meetups</Link></Button>
            </div>
          </section>
          {load.status === "ready" && <MeetupUpdates community={community} notices={load.data.changeNotices} focusFallback={nextHeading}
            onChanged={() => setRetry({ recheckAccess: false })} onDenied={() => setRetry({ recheckAccess: true })} />}
          <div className="panel stack panel-groups">
            <section aria-labelledby="community-home-replies">
              <PanelHeading icon="reply"><h2 id="community-home-replies">Needs Your Reply</h2></PanelHeading>
              {load.status === "loading" && <SkeletonRows label="Checking for replies you owe" count={skeletonCount("needs-your-reply", id)} />}
              {(load.status === "error" || load.status === "retrying") && <p className="hint">Unavailable.</p>}
              {load.status === "ready" && (load.data.needsReply.length ? <ul className="item-rows">
                {load.data.needsReply.map(({ id: meetupId, title, startAt }) => (
                  <li key={meetupId}>
                    <Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId }}>
                      <span className="item-title">{title}</span>
                      <span className="meta"><StartTime startAt={startAt} /></span>
                    </Link>
                  </li>
                ))}
              </ul> : <p className="hint">No proposals need your reply.</p>)}
            </section>
            <UnreadFeeds communityId={id} slug={slug} />
          </div>
        </div>
        <aside className="panel stack panel-groups">
          <section>
            <PanelHeading icon="compass"><h2>Our Purpose</h2></PanelHeading>
            <p className="reading-text">{community.purpose}</p>
          </section>
          <section>
            <PanelHeading icon="scroll"><h2>Our Guidelines</h2></PanelHeading>
            <p className="reading-text">{community.guidelines}</p>
          </section>
          <div className="row">
            <Button asChild variant="secondary"><Link to="/c/$slug/conversations" params={params}>Go to Discussions</Link></Button>
            {community.membership.role === "owner" && <Button asChild variant="quiet"><Link to="/c/$slug/invitations" params={params}>Invite someone</Link></Button>}
          </div>
        </aside>
      </div>
    </>
  );
}
