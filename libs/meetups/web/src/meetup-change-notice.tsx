import { Link } from "@tanstack/react-router";
import { useContext } from "react";
import type { MouseEvent } from "react";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupChangeField, MeetupChangeNotice, MeetupDetail } from "@folkstead/contracts/meetup";
import { Button, InlineError, Notice } from "@folkstead/ui/controls";
import { accessDenied, apiAction, jsonPost, NoticeContext, useAction } from "#platform/web";
import { formatMeetupStart, newTimeLabel } from "./meetup-time";
import { meetupPath } from "./resource";

const fieldLabels: Partial<Record<MeetupChangeField, string>> = {
  "planning-zone": "planning time zone", participation: "participation mode", location: "location",
  "meeting-link": "meeting link", "arrival-note": "arrival note",
};
const minutes = new Intl.NumberFormat("en", { style: "unit", unit: "minute", unitDisplay: "long" });

function ComparisonRow({ label, time, duration }: { label: string; time: MeetupChangeNotice["currentTime"]; duration: number | undefined }) {
  return <div>
    <dt>{label}</dt>
    <dd className="stack-tight">
      {time && <time className="meetup-time" dateTime={time.startAt}>{formatMeetupStart(time.startAt)}</time>}
      {duration !== undefined && <span className="meetup-time">{minutes.format(duration)}</span>}
    </dd>
  </div>;
}

type OwnNotice = NonNullable<MeetupDetail["ownChangeNotice"]>;

function NoticeComparison({ notice }: { notice: OwnNotice }) {
  const { change, currentTime, currentDurationMinutes } = notice;
  if (change.kind !== "updated") return null;
  const hasNewStart = change.fields.includes("start");
  const previous = hasNewStart ? change.previousTime : null;
  const current = hasNewStart ? currentTime : null;
  const hasComparison = (previous && current) ||
    (change.previousDurationMinutes !== undefined && currentDurationMinutes !== undefined);
  const otherChanges = change.fields.flatMap((field) => fieldLabels[field] ?? []);
  return <>
    {hasComparison && <dl className="meetup-comparison">
      <ComparisonRow label="Previously" time={previous} duration={change.previousDurationMinutes} />
      <ComparisonRow label="Now" time={current} duration={currentDurationMinutes} />
    </dl>}
    {otherChanges.length > 0 && <p className="hint">Changed {new Intl.ListFormat("en").format(otherChanges)}.</p>}
  </>;
}

export function MeetupDetailChangeNotice({ notice, answer }: { notice: OwnNotice; answer: MeetupDetail["ownRsvp"]["answer"] }) {
  const { change, needsReply } = notice;
  const label = change.kind === "cancelled" ? "Meetup cancelled"
    : change.fields.includes("start") ? newTimeLabel : "Meetup updated";
  return <Notice role="region" aria-label="Change to this meetup" label={label} tone={change.kind === "cancelled" ? "danger" : "info"}>
    <NoticeComparison notice={notice} />
    <p className="hint">{change.kind === "cancelled" ? "This meetup no longer takes replies."
      : needsReply ? "Reply again for the updated meetup."
      : change.replyCarried ? "Your Yes still stands."
      : answer ? "Your reply is current." : "No new reply is needed."}</p>
  </Notice>;
}

export function MeetupNoticeCard({ notice, community, stale, compact = false, onDismissed, onDenied }: {
  notice: MeetupChangeNotice;
  community: Community;
  stale: boolean;
  compact?: boolean;
  onDismissed: (restoreFocus: boolean) => Promise<void>;
  onDenied: () => Promise<void>;
}) {
  const action = useAction();
  const announce = useContext(NoticeContext);
  const { change } = notice;
  const params = { slug: community.slug, meetupId: notice.meetupId };
  const scheduleUpdated = change.kind === "updated" && change.fields.some((field) =>
    field === "start" || field === "planning-zone" || field === "duration");
  const status = change.kind === "cancelled" ? "Cancelled" :
    compact ? (change.fields.includes("start") ? newTimeLabel : "Updated") :
    scheduleUpdated ? "Schedule updated" : "Meetup updated";
  function dismiss(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    void action.run(async (isCurrent) => {
      try {
        await apiAction(meetupPath(community.id, notice.meetupId) + "/change-notice/dismiss", {
          ...jsonPost({ version: notice.version }), method: "PUT",
        });
      } catch (error) {
        if (isCurrent() && accessDenied(error)) await onDenied();
        else throw error;
        return;
      }
      if (isCurrent()) {
        const focused = document.activeElement;
        announce("Meetup change dismissed.");
        await onDismissed(focused === button || focused === document.body);
      }
    }, "We couldn’t dismiss this meetup change. Try again.");
  }

  return (
    <Notice asChild tone={change.kind === "cancelled" ? "danger" : "info"} label={status}>
      <article className="meetup-notice">
        <div className="meetup-notice-heading">
          <h3><Link to="/c/$slug/meetups/$meetupId" params={params}>{notice.title}</Link></h3>
          <Button variant="quiet" type="button" className="meetup-notice-dismiss" aria-label={`Dismiss change for ${notice.title}`}
            pending={action.pending} disabled={stale} onClick={dismiss}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
          </Button>
        </div>
        {change.kind === "updated" && <>
          <NoticeComparison notice={notice} />
          {notice.needsReply ? <Link className="meetup-notice-rsvp" to="/c/$slug/meetups/$meetupId" params={params}>
            {compact ? "Reply again" : "RSVP again"} <span aria-hidden="true">→</span>
          </Link> : <p className="hint">{change.replyCarried ? "Your Yes still stands." : "No new RSVP is needed."}</p>}
        </>}
        <InlineError>{action.status.message}</InlineError>
      </article>
    </Notice>
  );
}
