import { Link } from "@tanstack/react-router";
import type { Community } from "@folkstead/contracts/community";
import { meetupSeriesDatesSchema } from "@folkstead/contracts/meetup";
import type { MeetupSeriesDates as SeriesDates } from "@folkstead/contracts/meetup";
import { Button, EmptyState, InlineError, PageHeader } from "@folkstead/ui/controls";
import { meetupAncestors } from "./meetup-ancestors";
import { answerLabels, formatMeetupStart, MeetupStatus, MeetupTime } from "./meetup-time";
import { meetupSeriesPath, useMeetupResource } from "./resource";

export function MeetupSeriesDates({ community, seriesId, initial }: {
  community: Community; seriesId: string; initial: SeriesDates;
}) {
  const { data, unavailable, refresh, refreshing, refreshError } = useMeetupResource(
    initial, meetupSeriesPath(community.id, seriesId), meetupSeriesDatesSchema,
  );
  if (unavailable) return <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>;
  return <>
    <div className="page-toolbar">
      <Button variant="quiet" pending={refreshing} onClick={() => void refresh()}>Refresh</Button>
    </div>
    <PageHeader eyebrow={community.name} title={`${data.title} dates`} ancestors={meetupAncestors(community.slug)} />
    <InlineError className="meetup-page-error">{refreshError}</InlineError>
    {data.dates.length ? <ul className="stack" aria-label="Series dates">
      {data.dates.map((date) => <li key={date.id} className="panel linked-card meetup-card">
        <div className="meetup-card-heading">
          <div className="stack-tight">
            <h2><Link to="/c/$slug/meetups/$meetupId" params={{ slug: community.slug, meetupId: date.id }}
              aria-label={`${date.title}, ${formatMeetupStart(date.startAt)}`}>{date.title}</Link></h2>
            <MeetupTime meetup={date} />
          </div>
          <MeetupStatus meetup={date} />
        </div>
        {date.ownAnswer && <p className="meetup-saved-reply">Your reply: <strong>{answerLabels[date.ownAnswer]}</strong></p>}
      </li>)}
    </ul> : <EmptyState title="No dates in this series" />}
  </>;
}
