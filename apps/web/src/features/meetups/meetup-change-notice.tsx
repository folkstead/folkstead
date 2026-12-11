import { Link } from "@tanstack/react-router";
import { useContext } from "react";
import type { MouseEvent } from "react";
import type { Community } from "../../../../../libs/contracts/src/community";
import type { MeetupChangeField, MeetupChangeNotice } from "../../../../../libs/contracts/src/meetup";
import { Button } from "../../../../../libs/ui/src/controls";
import { apiAction, jsonPost } from "../../api";
import { NoticeContext, useAction } from "../../state";
import { meetupAccessDenied, meetupPath } from "./resource";

const fieldLabels: Record<MeetupChangeField, string> = {
  start: "start time", "planning-zone": "planning zone", duration: "duration",
  participation: "participation mode", location: "location", "meeting-link": "meeting link",
};
const minutes = new Intl.NumberFormat("en", { style: "unit", unit: "minute", unitDisplay: "long" });

function NoticeTime({ startAt, planningZone }: NonNullable<MeetupChangeNotice["currentTime"]>) {
  const format = new Intl.DateTimeFormat(undefined, {
    timeZone: planningZone, weekday: "short", year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "shortOffset",
  });
  return <><time dateTime={startAt}>{format.format(new Date(startAt))}</time> <span className="hint">({planningZone})</span></>;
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
    <article className="panel post">
      <div className="row spread">
        <h3><Link to="/c/$slug/meetups/$meetupId" params={{ slug: community.slug, meetupId: notice.meetupId }}>{notice.title}</Link></h3>
        <Button variant="secondary" aria-label={`Dismiss change for ${notice.title}`}
          disabled={stale || action.pending} aria-busy={action.pending} onClick={dismiss}>Dismiss</Button>
      </div>
      {change.kind === "cancelled" ? <p>This meetup was cancelled.</p> : <>
        <p>Changed {new Intl.ListFormat().format(change.fields.map((field) => fieldLabels[field]))}.</p>
        {change.previousTime && currentTime && <dl className="stack-tight meetup-change-times">
          <div><dt>Previously</dt><dd><NoticeTime {...change.previousTime} /></dd></div>
          <div><dt>Now</dt><dd><NoticeTime {...currentTime} /></dd></div>
        </dl>}
        {change.previousDurationMinutes !== undefined && currentDurationMinutes !== undefined &&
          <p>Duration changed from {minutes.format(change.previousDurationMinutes)} to {minutes.format(currentDurationMinutes)}.</p>}
        <p>{notice.needsReply ? "Open the meetup to RSVP again." : "No new RSVP is needed."}</p>
      </>}
      {action.status.message && <p className="error" role="alert">{action.status.message}</p>}
    </article>
  );
}
