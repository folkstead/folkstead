import { Link } from "@tanstack/react-router";
import type { Community } from "@folkstead/contracts/community";
import { meetupSeriesDatesSchema } from "@folkstead/contracts/meetup";
import type { MeetupSeriesDates as SeriesDates } from "@folkstead/contracts/meetup";
import { EmptyState, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { Agenda, PageUnavailable, ReplyChip, replyStateLabel } from "#platform/web";
import { meetupAncestors } from "./meetup-ancestors";
import { formatMeetupStart, meetupStatusLabel, MeetupStatusChip, modeLabels } from "./meetup-time";
import { meetupSeriesPath, useMeetupResource } from "./resource";

export function MeetupSeriesDates({ community, seriesId, initial }: {
  community: Community; seriesId: string; initial: SeriesDates;
}) {
  const { data, unavailable, refresh, refreshing, refreshError } = useMeetupResource(
    initial, meetupSeriesPath(community.id, seriesId), meetupSeriesDatesSchema,
  );
  if (unavailable) return <PageUnavailable />;
  return <>
    <PageHeader eyebrow={community.name} title={`${data.title} dates`} ancestors={meetupAncestors(community.slug)}
      actions={[{ label: "Refresh", icon: "refresh", variant: "quiet", pending: refreshing, onSelect: () => void refresh() }]} />
    <InlineError className="meetup-page-error">{refreshError}</InlineError>
    {data.dates.length ? <section className="stack" aria-label="Series dates">
      <SectionHeading><h2>Series Dates</h2></SectionHeading>
      <Agenda fullDates rows={data.dates.map((date) => {
        const status = meetupStatusLabel(date);
        const mode = modeLabels[date.mode];
        const answer = date.status === "cancelled" ? null : date.ownAnswer;
        const statusInDetail = answer !== null || date.status === "confirmed";
        const label = `${date.title}, ${formatMeetupStart(date.startAt)}, ${status}, ${mode}${answer ? ", " + replyStateLabel(answer) : ""}`;
        return {
          id: date.id, title: date.title, startAt: date.startAt,
          link: <Link to="/c/$slug/meetups/$meetupId" params={{ slug: community.slug, meetupId: date.id }} aria-label={label} />,
          detail: statusInDetail ? `${status} · ${mode}` : mode,
          chip: answer ? <ReplyChip state={answer} /> : statusInDetail ? undefined : <MeetupStatusChip meetup={date} />,
        };
      })} />
    </section> : <EmptyState title="No dates in this series" />}
  </>;
}
