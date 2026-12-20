import { Link } from "@tanstack/react-router";
import type { z } from "zod";
import type { meetupPrioritiesSchema } from "@folkstead/contracts/meetup";
import { Button, InlineError, SectionHeading, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { NearTime, ReplyChip } from "#platform/web";
import type { HomeCardProps } from "#platform/web";
import { MeetupUpdates } from "./meetup-updates";
import { MeetupDateTile, startWithCountdown } from "./needs-reply-feature";
import { useReplyPriorities } from "./reply-priorities";

export type MeetupPriorities = z.infer<typeof meetupPrioritiesSchema>;

export function NextMeetupCard({ community, load, onRetry, onChanged, onDenied, focusFallback }: HomeCardProps<MeetupPriorities>) {
  const params = { slug: community.slug };
  const data = load.status === "ready" ? load.data : undefined;
  const next = data?.nextConfirmed;
  const { content, showing } = useReplyPriorities({ community, data, onChanged, onDenied, focusFallback });
  const nextState = next?.ownAnswer ?? (next?.viewerIsOrganizer ? "organizing" : undefined);
  return <>
    {content}
    <section className={showing ? "stack-tight community-home-next" : "panel featured-surface stack-tight community-home-next"}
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
      {next && <Link className={showing ? "panel home-next-link" : "home-next-link"} to="/c/$slug/meetups/$meetupId"
        params={{ ...params, meetupId: next.id }}>
        <MeetupDateTile at={next.startAt} />
        <div>
          <h3 className={showing ? "item-title" : "featured-title"}>{next.title}</h3>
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
