import { Link } from "@tanstack/react-router";
import { hasFeature } from "@folkstead/contracts/features";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupDetail, MeetupReplyPriority } from "@folkstead/contracts/meetup";
import { SectionHeading } from "@folkstead/ui/controls";
import { SummaryPhrases } from "@folkstead/ui/summary-phrases";
import { formatCountdown, formatNearStart, localZone, NearTime, useNow } from "#platform/web";
import { newTimeLabel } from "./meetup-time";
import { ReplyControl } from "./reply-control";
import type { ReplyMeetup } from "./reply-control";

export function MeetupStartSummary({ at, durationMinutes, modeLabel, location }: {
  at: string;
  durationMinutes?: number | undefined;
  modeLabel?: string | undefined;
  location?: string | null | undefined;
}) {
  const countdown = formatCountdown(at, localZone(), useNow());
  return <SummaryPhrases parts={[
    <NearTime at={at} format={formatNearStart} />,
    countdown && <span className="meetup-start-countdown">{countdown}</span>,
    durationMinutes !== undefined && `${durationMinutes} min`,
    modeLabel,
    location,
  ]} />;
}

function replyTarget(entry: MeetupReplyPriority): ReplyMeetup | undefined {
  const { id, mode, proposalRevision, ownRsvp, ownAttendanceShown, viewerIsOrganizer } = entry;
  if (!mode || !proposalRevision || !ownRsvp) return undefined;
  return { id, mode, proposalRevision, ownRsvp, ownAttendanceShown: ownAttendanceShown ?? false, canRsvp: true, ...(viewerIsOrganizer ? { viewerIsOrganizer } : {}) };
}

export function MeetupDateTile({ at }: { at: string }) {
  const date = Date.parse(at);
  const timeZone = localZone();
  return <span aria-hidden="true" className="calendar-tile">
    <span className="calendar-tile-month">{new Intl.DateTimeFormat("en", { month: "short", timeZone }).format(date)}</span>
    <span className="calendar-tile-day">{new Intl.DateTimeFormat("en", { day: "numeric", timeZone }).format(date)}</span>
  </span>;
}

/** A parent's stable key identifies the date even after ReplyControl writes a new id. */
export function NeedsReplyFeature({ community, entry, saved, headingId, count, held, holdUnread, newTime = false, needsReplyAgain = false, onRead, onDenied, onBusy, onClosed }: {
  community: Community;
  entry: MeetupReplyPriority;
  saved?: MeetupDetail | undefined;
  headingId: string;
  count?: number | undefined;
  held?: boolean | undefined;
  holdUnread?: boolean | undefined;
  newTime?: boolean;
  needsReplyAgain?: boolean;
  onRead: (detail: MeetupDetail) => void;
  onDenied: () => void;
  onBusy: (busy: boolean) => void;
  onClosed: () => void;
}) {
  const meetup = saved ?? replyTarget(entry);
  const { id, startAt, title, location, mode, organizerDisplayName, durationMinutes } = saved ?? entry;
  const modeLabel = mode === "hybrid" ? "Hybrid" : mode === "online" ? "Online" : mode === "in-person" ? "In person" : undefined;
  return <article className="panel featured-surface stack-tight">
    <div className="home-meetup-lead">
      <MeetupDateTile at={startAt} />
      <div className="stack-tight">
        <SectionHeading count={count ? { value: count, label: `${count} ${count === 1 ? "proposal" : "proposals"}` } : undefined}><h2 id={headingId}>Needs Your Reply</h2></SectionHeading>
        <h3 className="featured-title"><Link to="/c/$slug/meetups/$meetupId" params={{ slug: community.slug, meetupId: id }}>{title}</Link></h3>
        <p className="hint">
          <MeetupStartSummary at={startAt} durationMinutes={durationMinutes} modeLabel={modeLabel} location={location} />
        </p>
        {organizerDisplayName && <p className="hint">Organized by {organizerDisplayName}</p>}
        {(newTime || needsReplyAgain) && <p className="hint">{[newTime && newTimeLabel, needsReplyAgain && "Reply again"].filter(Boolean).join(" · ")}</p>}
      </div>
    </div>
    {meetup && <ReplyControl meetup={meetup} community={community} held={held} holdUnread={holdUnread} namesOn={hasFeature(community, "attendee-names")}
      onBusy={onBusy} onClosed={onClosed} onDenied={() => {
        onDenied();
        return Promise.resolve();
      }} onRead={onRead} />}
  </article>;
}
