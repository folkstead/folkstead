import { Link } from "@tanstack/react-router";
import { useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import type { z } from "zod";
import { meetupDetailSchema } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupReplyPriority, meetupPrioritiesSchema } from "@folkstead/contracts/meetup";
import { Button, InlineError, SectionHeading, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { accessDenied, AgendaPreview, api, NearTime, ReplyChip } from "#platform/web";
import type { HomeCardProps } from "#platform/web";
import { MeetupUpdates } from "./meetup-updates";
import { HomeReplyVisitContext } from "./home-reply-visit";
import type { HomeReplyVisit } from "./home-reply-visit";
import { MeetupDateTile, NeedsReplyFeature, startWithCountdown } from "./needs-reply-feature";
import { meetupPath } from "./resource";

export type MeetupPriorities = z.infer<typeof meetupPrioritiesSchema>;

function newerReply(incoming: { proposalRevision?: number | undefined; ownRsvp?: { version: number } | undefined }, shown: MeetupDetail) {
  return (incoming.proposalRevision ?? 0) > shown.proposalRevision ||
    (incoming.proposalRevision === shown.proposalRevision && (incoming.ownRsvp?.version ?? 0) > shown.ownRsvp.version);
}

export function NextMeetupCard({ community, load, onRetry, onChanged, onDenied, focusFallback }: HomeCardProps<MeetupPriorities>) {
  const params = { slug: community.slug };
  const replyHeading = useId();
  const data = load.status === "ready" ? load.data : undefined;
  const next = data?.nextConfirmed;
  const [held, setHeld] = useState<MeetupReplyPriority>();
  const visit = useContext(HomeReplyVisitContext);
  const [restoring, setRestoring] = useState(() => !!visit?.current);
  const restoringRef = useRef(restoring);
  restoringRef.current = restoring;
  const [read, setRead] = useState<HomeReplyVisit | undefined>(() => visit?.current);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set(visit?.excluded));
  const section = useRef<HTMLElement>(null);
  const entries = (data?.needsReply ?? []).filter(({ id }) => !excluded.has(id));
  const fresh = read && entries.find(({ id }) => id === read.entry.id || id === read.detail.id);
  const notice = read && data?.changeNotices.find(({ meetupId }) => meetupId === read.detail.id);
  const closed = notice?.change.kind === "cancelled" && notice.version >= (read?.detail.version ?? 0);
  const awaitingDetails = notice && notice.version > (read?.detail.version ?? 0) && !fresh;
  const pinned = read?.pinned && !closed && !awaitingDetails ? read : undefined;
  const waitingForRetained = !!data && (restoring || !!awaitingDetails) && !closed && !held;
  const featured = data && !waitingForRetained ? held ?? pinned?.entry ?? entries[0] : undefined;
  const saved = read && featured?.id === read.entry.id && !closed && (!fresh || !newerReply(fresh, read.detail))
    ? read.detail : undefined;
  const currentFeature = useRef(featured);
  currentFeature.current = featured;
  const setBusy = useCallback((busy: boolean) => {
    setHeld(busy ? currentFeature.current : undefined);
  }, []);
  const currentRead = useRef(read);
  currentRead.current = read;
  const denied = useRef(onDenied);
  denied.current = onDenied;
  const forget = useCallback((...ids: string[]) => {
    if (document.activeElement === document.body || section.current?.contains(document.activeElement)) {
      focusFallback.current?.focus({ preventScroll: true });
    }
    if (visit) {
      visit.current = undefined;
      ids.forEach((id) => visit.excluded.add(id));
    }
    setExcluded((previous) => new Set([...previous, ...ids]));
    setRead(undefined);
    setHeld(undefined);
    setRestoring(false);
  }, [focusFallback, visit]);
  const retainedId = read?.pinned ? read.detail.id : undefined;
  useEffect(() => {
    if (!data || !retainedId || held) return;
    const snapshot = currentRead.current;
    if (!snapshot) return;
    if (closed) {
      forget(snapshot.entry.id, retainedId);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void api(meetupPath(community.id, retainedId), meetupDetailSchema, { signal, cache: "no-store" }).then((detail) => {
      if (signal.aborted || currentRead.current !== snapshot) return;
      if (!detail.canRsvp) {
        forget(snapshot.entry.id, retainedId);
        return;
      }
      if (!newerReply(snapshot.detail, detail) && detail.version >= snapshot.detail.version) {
        const current = { ...snapshot, detail };
        if (visit) visit.current = current;
        setRead(current);
      }
      setRestoring(false);
    }, (error: unknown) => {
      if (signal.aborted || currentRead.current !== snapshot) return;
      if (accessDenied(error)) {
        forget(snapshot.entry.id, retainedId);
        denied.current();
      } else if (restoringRef.current) {
        if (visit) visit.current = undefined;
        setRead(undefined);
        setRestoring(false);
      }
    });
    return () => controller.abort();
  }, [closed, community.id, data, forget, held, retainedId, visit]);
  const otherReplies = entries.filter(({ id }) =>
    id !== featured?.id && id !== saved?.id && !(featured?.id === read?.entry.id && id === fresh?.id));
  const nextState = next?.ownAnswer ?? (next?.viewerIsOrganizer ? "organizing" : undefined);
  return <>
    {waitingForRetained && <SkeletonRegion className="panel featured-surface stack-tight" label="Refreshing reply">
      <p aria-hidden="true"><Skeleton shape="inline" width="60%" /></p>
      <p aria-hidden="true"><Skeleton shape="inline" width="12rem" /></p>
    </SkeletonRegion>}
    {featured && <section ref={section} aria-labelledby={replyHeading} className="stack-tight">
      <NeedsReplyFeature key={featured.id} community={community} entry={fresh && featured.id === read?.entry.id ? fresh : featured}
        headingId={replyHeading} saved={saved} onBusy={setBusy} onDenied={() => {
          forget(featured.id, saved?.id ?? featured.id);
          onDenied();
        }} onClosed={() => focusFallback.current?.focus({ preventScroll: true })} onRead={(detail) => {
          if (!detail.canRsvp) forget(featured.id, detail.id);
          else {
            const current = { entry: featured, detail, pinned: !!pinned || detail.ownRsvp.answer !== null || detail.id !== featured.id };
            if (visit && current.pinned) visit.current = current;
            setRead(current);
          }
          onChanged();
        }} />
      {otherReplies.length > 0 && <AgendaPreview label="More meetups that need your reply" rows={otherReplies.map((entry) => ({
        ...entry, link: <Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: entry.id }} />,
        detail: entry.location, chip: <ReplyChip state="needed" />,
      }))} />}
    </section>}
    <section className={featured || waitingForRetained ? "stack-tight community-home-next" : "panel featured-surface stack-tight community-home-next"}
      aria-labelledby="community-home-next">
      <SectionHeading link={<Link to="/c/$slug/meetups" params={params}>All meetups</Link>}>
        <h2 id="community-home-next" tabIndex={-1} ref={focusFallback}>Next Meetup</h2>
      </SectionHeading>
      {load.status === "loading" && <SkeletonRegion className="stack-tight" label="Loading meetups">
        <p aria-hidden="true"><Skeleton shape="inline" width="60%" /></p>
        <p aria-hidden="true"><Skeleton shape="inline" width="12rem" /></p>
      </SkeletonRegion>}
      {load.status === "error" && <div className="row">
        <InlineError>We couldn’t load meetup priorities.</InlineError>
        <Button variant="secondary" pending={load.retrying} onClick={onRetry}>Try again</Button>
      </div>}
      {load.status === "ready" && !next && <>
        <p className="hint">No upcoming meetups are confirmed.</p>
        <div><Button asChild><Link to="/c/$slug/meetups/new" params={params}>Propose a meetup</Link></Button></div>
      </>}
      {next && <Link className={featured || waitingForRetained ? "panel home-next-link" : "home-next-link"} to="/c/$slug/meetups/$meetupId"
        params={{ ...params, meetupId: next.id }}>
        <MeetupDateTile at={next.startAt} />
        <div>
          <h3 className={featured || waitingForRetained ? "item-title" : "featured-title"}>{next.title}</h3>
          <span className="hint"><NearTime at={next.startAt} format={startWithCountdown} />
            {next.durationMinutes !== undefined && ` · ${next.durationMinutes} min`}</span>
        </div>
        {nextState && <ReplyChip state={nextState} />}
      </Link>}
    </section>
  </>;
}

export function MeetupUpdatesCard({ community, load, onChanged, onDenied, focusFallback }: HomeCardProps<MeetupPriorities>) {
  if (load.status !== "ready") return null;
  return <MeetupUpdates community={community} notices={load.data.changeNotices} focusFallback={focusFallback} onChanged={onChanged} onDenied={onDenied} />;
}
export function IdeasGainingInterestCard({ community, load }: HomeCardProps<MeetupPriorities>) {
  const ideas = load.status === "ready" ? load.data.gainingInterest : undefined;
  if (!ideas?.length) return null;
  const params = { slug: community.slug };
  return (
    <section aria-labelledby="community-home-activity-ideas">
      <SectionHeading><h2 id="community-home-activity-ideas">Ideas Gaining Interest</h2></SectionHeading>
      <ul className="item-rows">
        {ideas.map(({ id, title, interestCount }) => (
          <li key={id}>
            <Link to="/c/$slug/meetups/ideas/$ideaId" params={{ ...params, ideaId: id }}>
              <span className="item-title">{title}</span>
              <span className="meta">{interestCount} interested</span>
            </Link>
          </li>
        ))}
      </ul>
      <Button asChild variant="quiet"><Link to="/c/$slug/meetups/ideas" params={params}>Browse activity ideas</Link></Button>
    </section>
  );
}
