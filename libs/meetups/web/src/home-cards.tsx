import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import type { z } from "zod";
import type { meetupPrioritiesSchema } from "@folkstead/contracts/meetup";
import { Button, InlineError, Skeleton, SkeletonRegion, SkeletonRows } from "@folkstead/ui/controls";
import { Icon, PanelHeading } from "@folkstead/ui/icons";
import { formatCountdown, formatNearStart, NearTime, rememberCount, skeletonCount } from "#platform/web";
import type { HomeCardProps } from "#platform/web";
import { MeetupUpdates } from "./meetup-updates";

/** What Home's Meetups entry holds: the next confirmed meetup, proposals that need a reply, and change notices. */
export type MeetupPriorities = z.infer<typeof meetupPrioritiesSchema>;

/** "Tuesday, 7:00 AM · in 3 days", with the countdown only while it adds something. */
const startWithCountdown = (...at: Parameters<typeof formatNearStart>) => [formatNearStart(...at), formatCountdown(...at)].filter(Boolean).join(" · ");

/** Home's Next Meetup panel. Its heading is where focus returns when the last update is dismissed. */
export function NextMeetupCard({ community, load, onRetry, focusFallback }: HomeCardProps<MeetupPriorities>) {
  const params = { slug: community.slug };
  const next = load.status === "ready" ? load.data.nextConfirmed : null;
  return (
    <section className="panel featured-surface community-home-next" aria-labelledby="community-home-next">
      <h2 className="featured-label community-home-next-label" id="community-home-next" tabIndex={-1} ref={focusFallback}>
        <Icon name="calendar" size={18} />Next Meetup
      </h2>
      {load.status === "loading" && <SkeletonRegion className="stack-tight" label="Loading meetups">
        <p className="featured-title" aria-hidden="true"><Skeleton shape="inline" width="60%" /></p>
        <p aria-hidden="true"><Skeleton shape="inline" width="12rem" /></p>
      </SkeletonRegion>}
      {load.status === "error" && <div className="row">
        <InlineError>We couldn’t load meetup priorities.</InlineError>
        <Button variant="secondary" pending={load.retrying} onClick={onRetry}>Try again</Button>
      </div>}
      {load.status === "ready" && !next && <p className="hint">No upcoming meetups are confirmed.</p>}
      {load.status === "ready" && next && <div className="stack-tight">
        <h3 className="featured-title">{next.title}</h3>
        <p><NearTime at={next.startAt} format={startWithCountdown} /></p>
      </div>}
      <div className="row community-home-actions">
        {load.status === "ready" && (next
          ? <Button asChild><Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: next.id }} aria-label={"View meetup, " + next.title}>View meetup</Link></Button>
          : <Button asChild><Link to="/c/$slug/meetups/new" params={params}>Propose a meetup</Link></Button>)}
        <Button asChild variant="quiet"><Link to="/c/$slug/meetups" params={params}>View all meetups</Link></Button>
      </div>
    </section>
  );
}

/** Home's Updates to Your Meetups section: nothing until the data is in, and nothing when there are no updates. */
export function MeetupUpdatesCard({ community, load, onChanged, onDenied, focusFallback }: HomeCardProps<MeetupPriorities>) {
  if (load.status !== "ready") return null;
  return <MeetupUpdates community={community} notices={load.data.changeNotices} focusFallback={focusFallback} onChanged={onChanged} onDenied={onDenied} />;
}

/** The Needs Your Reply section of Home's grouped panel. */
export function NeedsYourReplyCard({ community, load }: HomeCardProps<MeetupPriorities>) {
  const { id, slug } = community;
  const params = { slug };
  const count = load.status === "ready" ? load.data.needsReply.length : undefined;
  useEffect(() => {
    if (count !== undefined) rememberCount("needs-your-reply", id, count);
  }, [count, id]);
  return (
    <section aria-labelledby="community-home-replies">
      <PanelHeading icon="reply"><h2 id="community-home-replies">Needs Your Reply</h2></PanelHeading>
      {load.status === "loading" && <SkeletonRows label="Checking for replies you owe" count={skeletonCount("needs-your-reply", id)} />}
      {load.status === "error" && <p className="hint">Unavailable.</p>}
      {load.status === "ready" && (load.data.needsReply.length ? <ul className="item-rows">
        {load.data.needsReply.map(({ id: meetupId, title, startAt }) => (
          <li key={meetupId}>
            <Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId }}>
              <span className="item-title">{title}</span>
              <span className="meta"><NearTime at={startAt} format={startWithCountdown} /></span>
            </Link>
          </li>
        ))}
      </ul> : <p className="hint">No proposals need your reply.</p>)}
    </section>
  );
}

export function IdeasGainingInterestCard({ community, load }: HomeCardProps<MeetupPriorities>) {
  const ideas = load.status === "ready" ? load.data.gainingInterest : undefined;
  if (!ideas?.length) return null;
  const params = { slug: community.slug };
  return (
    <section aria-labelledby="community-home-activity-ideas">
      <PanelHeading icon="lightbulb"><h2 id="community-home-activity-ideas">Ideas Gaining Interest</h2></PanelHeading>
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
