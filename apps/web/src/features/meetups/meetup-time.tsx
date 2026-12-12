import type { MeetupSummary } from "../../../../../libs/contracts/src/meetup";
import { Chip } from "../../../../../libs/ui/src/controls";

export const modeLabels = { "in-person": "In person", online: "Online", hybrid: "Hybrid" };
export const answerLabels = { yes: "Yes", maybe: "Maybe", no: "No" };

export function localZone() {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function wallTime(startAt: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, calendar: "iso8601", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(startAt));
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}T${value("hour")}:${value("minute")}`;
}

export function timeRange(meetup: Pick<MeetupSummary, "startAt" | "durationMinutes">, timeZone: string) {
  const format = new Intl.DateTimeFormat(undefined, {
    timeZone, weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
  const start = new Date(meetup.startAt);
  const end = new Date(start.getTime() + meetup.durationMinutes * 60_000);
  const offset = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
  const offsetAt = (date: Date) => offset.formatToParts(date).find((part) => part.type === "timeZoneName")?.value;
  return offsetAt(start) === offsetAt(end) ? format.formatRange(start, end) : format.format(start) + " – " + format.format(end);
}

export function MeetupTime({ meetup, showPlanningTime = true }: {
  meetup: Pick<MeetupSummary, "startAt" | "durationMinutes" | "planningZone">;
  showPlanningTime?: boolean;
}) {
  const viewerZone = localZone();
  return (
    <div className="stack-tight">
      <p><time dateTime={meetup.startAt}>{timeRange(meetup, viewerZone)}</time> <span className="meta">({viewerZone})</span></p>
      {showPlanningTime && <p className="meta">Planning time in {meetup.planningZone}
        {meetup.planningZone === viewerZone ? " is the same." : <> · {timeRange(meetup, meetup.planningZone)}</>}
      </p>}
    </div>
  );
}

export function meetupCompleted(meetup: Pick<MeetupSummary, "startAt" | "durationMinutes" | "status">) {
  return meetup.status === "confirmed" && Date.parse(meetup.startAt) + meetup.durationMinutes * 60_000 <= Date.now();
}

export function MeetupStatus({ meetup }: { meetup: Pick<MeetupSummary, "startAt" | "durationMinutes" | "status" | "mode"> }) {
  const status = meetup.status === "cancelled" ? "Cancelled"
    : meetup.status === "confirmed" ? meetupCompleted(meetup) ? "Completed" : "Confirmed"
    : Date.parse(meetup.startAt) <= Date.now() ? "Unconfirmed" : "Proposed";
  const tone = status === "Confirmed" ? "success" : status === "Cancelled" ? "danger" : undefined;
  return <div className="row"><Chip tone={tone}>{status}</Chip><span className="meta">{modeLabels[meetup.mode]}</span></div>;
}
