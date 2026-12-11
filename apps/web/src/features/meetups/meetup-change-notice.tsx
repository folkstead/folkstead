import { Link } from "@tanstack/react-router";
import { useContext } from "react";
import type { MouseEvent } from "react";
import type { Community } from "../../../../../libs/contracts/src/community";
import type { MeetupChangeField, MeetupChangeNotice } from "../../../../../libs/contracts/src/meetup";
import { Button, Notice } from "../../../../../libs/ui/src/controls";
import { apiAction, jsonPost } from "../../api";
import { NoticeContext, useAction } from "../../state";
import { meetupAccessDenied, meetupPath } from "./resource";

const fieldLabels: Partial<Record<MeetupChangeField, string>> = {
  participation: "participation mode", location: "location", "meeting-link": "meeting link",
};
const minutes = new Intl.NumberFormat("en", { style: "unit", unit: "minute", unitDisplay: "long" });

function ComparisonRow({ label, time, duration }: { label: string; time: MeetupChangeNotice["currentTime"]; duration: number | undefined }) {
  const formatted = time && new Intl.DateTimeFormat(undefined, {
    timeZone: time.planningZone, weekday: "short", year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "shortOffset",
  }).format(new Date(time.startAt));
  return <div>
    <dt>{label}</dt>
    <dd>
      {time && <time dateTime={time.startAt}>{formatted}</time>}
      <div className={time ? "meetup-comparison-meta hint" : "meetup-comparison-meta"}>
        {time && <span>{time.planningZone}</span>}
        {duration !== undefined && <span>{minutes.format(duration)}</span>}
      </div>
    </dd>
  </div>;
}

export function MeetupNoticeCard({ notice, community, stale, onDismissed, onDenied }: {
  notice: MeetupChangeNotice;
  community: Community;
  stale: boolean;
  onDismissed: (restoreFocus: boolean) => Promise<void>;
  onDenied: () => Promise<void>;
}) {
  const action = useAction();
  const announce = useContext(NoticeContext);
  const { change, currentTime, currentDurationMinutes } = notice;
  const params = { slug: community.slug, meetupId: notice.meetupId };
  const scheduleUpdated = change.kind === "updated" && change.fields.some((field) =>
    field === "start" || field === "planning-zone" || field === "duration");
  const status = change.kind === "cancelled" ? "Cancelled" : scheduleUpdated ? "Schedule updated" : "Meetup updated";
  const otherChanges = change.kind === "updated" ? change.fields.flatMap((field) => fieldLabels[field] ?? []) : [];
  const hasComparison = change.kind === "updated" && ((change.previousTime && currentTime) ||
    (change.previousDurationMinutes !== undefined && currentDurationMinutes !== undefined));
  function dismiss(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    void action.run(async (isCurrent) => {
      try {
        await apiAction(meetupPath(community.id, notice.meetupId) + "/change-notice/dismiss", {
          ...jsonPost({ version: notice.version }), method: "PUT",
        });
      } catch (error) {
        if (isCurrent() && meetupAccessDenied(error)) await onDenied();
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
    <Notice asChild tone={change.kind === "cancelled" ? "danger" : "info"}>
      <article className="meetup-notice">
        <div className="meetup-notice-heading">
          <div>
            <p className="notice-status">{status}</p>
            <h3><Link to="/c/$slug/meetups/$meetupId" params={params}>{notice.title}</Link></h3>
          </div>
          <Button variant="quiet" type="button" className="meetup-notice-dismiss" aria-label={`Dismiss change for ${notice.title}`}
            disabled={stale || action.pending} aria-busy={action.pending} onClick={dismiss}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
          </Button>
        </div>
        {change.kind === "updated" && <>
          {hasComparison && <dl className="meetup-comparison">
            <ComparisonRow label="Previously" time={change.previousTime} duration={change.previousDurationMinutes} />
            <ComparisonRow label="Now" time={currentTime} duration={currentDurationMinutes} />
          </dl>}
          {otherChanges.length > 0 && <p className="hint">Changed {new Intl.ListFormat("en").format(otherChanges)}.</p>}
          {notice.needsReply ? <Link className="meetup-notice-rsvp" to="/c/$slug/meetups/$meetupId" params={params}>
            RSVP again <span aria-hidden="true">→</span>
          </Link> : <p className="hint">No new RSVP is needed.</p>}
        </>}
        {action.status.message && <p className="error" role="alert">{action.status.message}</p>}
      </article>
    </Notice>
  );
}
