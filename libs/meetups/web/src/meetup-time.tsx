import { meetupTimeOptions } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupSummary } from "@folkstead/contracts/meetup";
import { Chip } from "@folkstead/ui/controls";
import { localZone } from "#platform/web";

export const modeLabels = { "in-person": "In person", online: "Online", hybrid: "Hybrid" };
export const answerLabels = { yes: "Yes", maybe: "Maybe", no: "No" };
export const declineReasonLabels = { time: "The time doesn’t work", place: "The place doesn’t work", "not-this-time": "Not for me this time" };

export function wallTime(startAt: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, calendar: "iso8601", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(startAt));
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}T${value("hour")}:${value("minute")}`;
}

const startOptions: Intl.DateTimeFormatOptions = {
  weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
};

/** A Meetup's start in the viewer's zone, with no zone name. */
export function formatMeetupStart(startAt: string): string {
  return new Intl.DateTimeFormat(undefined, { ...startOptions, timeZone: localZone() }).format(new Date(startAt));
}

export function timeRange(meetup: Pick<MeetupSummary, "startAt" | "durationMinutes">, timeZone: string) {
  const options: Intl.DateTimeFormatOptions = { ...startOptions, timeZone };
  const start = new Date(meetup.startAt);
  const end = new Date(start.getTime() + meetup.durationMinutes * 60_000);
  const offset = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
  const offsetAt = (date: Date) => offset.formatToParts(date).find((part) => part.type === "timeZoneName")?.value;
  if (offsetAt(start) === offsetAt(end)) return new Intl.DateTimeFormat(undefined, options).formatRange(start, end);
  // A range across a clock change names each endpoint's zone so the two times stay unambiguous.
  const labelled = new Intl.DateTimeFormat(undefined, { ...options, timeZoneName: "short" });
  return labelled.format(start) + " – " + labelled.format(end);
}

export function MeetupTime({ meetup }: { meetup: Pick<MeetupSummary, "startAt" | "durationMinutes"> }) {
  return <p><time dateTime={meetup.startAt}>{timeRange(meetup, localZone())}</time></p>;
}

export function meetupCompleted(meetup: Pick<MeetupSummary, "startAt" | "durationMinutes" | "status">, now = Date.now()) {
  return meetup.status === "confirmed" && Date.parse(meetup.startAt) + meetup.durationMinutes * 60_000 <= now;
}

type NextMeetupSource = Pick<MeetupDetail, "startAt" | "durationMinutes" | "status" | "planningZone" | "viewerIsOrganizer">;

/** Suggest the same wall time a week later, leaving any offset choice to the form. */
export function nextMeetupTime(source: NextMeetupSource, now = Date.now()) {
  if (!source.viewerIsOrganizer || !meetupCompleted(source, now)) return undefined;

  const { startAt, planningZone } = source;
  // Read the local fields as UTC temporarily to do calendar arithmetic without applying an offset.
  const next = new Date(wallTime(startAt, planningZone) + ":00.000Z");
  next.setUTCDate(next.getUTCDate() + 7);
  const localStart = next.toISOString().slice(0, 16);
  const options = meetupTimeOptions(localStart, planningZone);
  // A skipped time has no instant. Keep the wall time for the form to flag if it is still ahead.
  const future = options.length
    ? options.some((option) => Date.parse(option.startAt) > now)
    : localStart > wallTime(new Date(now).toISOString(), planningZone);
  return future ? { localStart, planningZone } : undefined;
}

export function MeetupStatus({ meetup }: { meetup: Pick<MeetupSummary, "startAt" | "durationMinutes" | "status" | "mode"> }) {
  const status = meetup.status === "cancelled" ? "Cancelled"
    : meetup.status === "confirmed" ? meetupCompleted(meetup) ? "Completed" : "Confirmed"
    : Date.parse(meetup.startAt) <= Date.now() ? "Unconfirmed" : "Proposed";
  const tone = status === "Confirmed" ? "success" : status === "Cancelled" ? "danger" : undefined;
  return <div className="row"><Chip tone={tone}>{status}</Chip><span className="meta">{modeLabels[meetup.mode]}</span></div>;
}
