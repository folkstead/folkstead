import { Link } from "@tanstack/react-router";
import { useCallback, useContext, useId, useRef, useState } from "react";
import type { z } from "zod";
import type { MeetupReplyPriority, meetupPrioritiesSchema } from "@folkstead/contracts/meetup";
import { Button, InlineError, SectionHeading, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { AgendaPreview, NearTime, ReplyChip } from "#platform/web";
import type { HomeCardProps } from "#platform/web";
import { MeetupUpdates } from "./meetup-updates";
import { HomeReplyVisitContext } from "./home-reply-visit";
import type { HomeReplyVisit } from "./home-reply-visit";
import { MeetupDateTile, NeedsReplyFeature, startWithCountdown } from "./needs-reply-feature";

export type MeetupPriorities = z.infer<typeof meetupPrioritiesSchema>;

export function NextMeetupCard({ community, load, onRetry, onChanged, onDenied, focusFallback }: HomeCardProps<MeetupPriorities>) {
  const params = { slug: community.slug };
  const replyHeading = useId();
  const next = load.status === "ready" ? load.data.nextConfirmed : null;
  const entries = load.status === "ready" ? load.data.needsReply : [];
  const [held, setHeld] = useState<MeetupReplyPriority>();
  const visit = useContext(HomeReplyVisitContext);
  const [kept, setKept] = useState<HomeReplyVisit | undefined>(() => visit?.current);
  const first = entries[0];
  const featured = kept?.entry ?? held ?? first;
  const currentFeature = useRef(featured);
  currentFeature.current = featured;
  const setBusy = useCallback((busy: boolean) => {
    setHeld(busy ? currentFeature.current : undefined);
  }, []);
  const otherReplies = entries.filter(({ id }) => id !== featured?.id && id !== kept?.detail.id);
  const nextState = next?.ownAnswer ?? (next?.viewerIsOrganizer ? "organizing" : undefined);
  return <>
    {featured && <section aria-labelledby={replyHeading} className="stack-tight">
      <NeedsReplyFeature key={featured.id} community={community} entry={featured} headingId={replyHeading} saved={kept?.detail} onBusy={setBusy}
        onDenied={onDenied} onClosed={() => focusFallback.current?.focus({ preventScroll: true })} onRead={(detail) => {
          if (kept || detail.ownRsvp.answer !== null || detail.id !== featured.id) {
            const current = { entry: featured, detail };
            if (visit) visit.current = current;
            setKept(current);
          }
          onChanged();
        }} />
      {otherReplies.length > 0 && <AgendaPreview label="More meetups that need your reply" rows={otherReplies.map((entry) => ({
        ...entry, link: <Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: entry.id }} />,
        detail: entry.location, chip: <ReplyChip state="needed" />,
      }))} />}
    </section>}
    <section className={featured ? "stack-tight community-home-next" : "panel featured-surface stack-tight community-home-next"}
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
      {next && <Link className={featured ? "panel home-next-link" : "home-next-link"} to="/c/$slug/meetups/$meetupId"
        params={{ ...params, meetupId: next.id }} aria-label={"View meetup, " + next.title}>
        <MeetupDateTile at={next.startAt} />
        <div>
          <h3 className={featured ? "item-title" : "featured-title"}>{next.title}</h3>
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
