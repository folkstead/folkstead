import { meetupTimeOptions, meetupWallTime } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupSummary } from "@folkstead/contracts/meetup";
import { Chip } from "@folkstead/ui/controls";
import { localZone } from "#platform/web";

export const modeLabels = { "in-person": "In person", online: "Online", hybrid: "Hybrid" };
export const answerLabels = { yes: "Yes", maybe: "Maybe", no: "No" };
export const declineReasonLabels = { time: "The time doesn’t work", place: "The place doesn’t work", "not-this-time": "Not for me this time" };

const startOptions: Intl.DateTimeFormatOptions = {
  weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
};

/** A Meetup's start in the viewer's zone, with no zone name. */
export function formatMeetupStart(startAt: string): string {
  return new Intl.DateTimeFormat(undefined, { ...startOptions, timeZone: localZone() }).format(new Date(startAt));
}

type Times = Pick<MeetupSummary, "startAt" | "durationMinutes">;

function bounds(meetup: Times) {
  const start = new Date(meetup.startAt);
  return { start, end: new Date(start.getTime() + meetup.durationMinutes * 60_000) };
}

function crossesClockChange(start: Date, end: Date, timeZone: string) {
  const offset = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
  const offsetAt = (date: Date) => offset.formatToParts(date).find((part) => part.type === "timeZoneName")?.value;
  return offsetAt(start) !== offsetAt(end);
}

/** When a Meetup is, for its own page: the whole day, then the hours. The year shows only when it is not this one. */
export function meetupDayAndHours(meetup: Times, timeZone: string, now: number) {
  const { start, end } = bounds(meetup);
  const year = (date: Date | number) => new Intl.DateTimeFormat("en", { timeZone, year: "numeric" }).format(date);
  const day = new Intl.DateTimeFormat(undefined, {
    timeZone, weekday: "long", month: "long", day: "numeric", ...(year(start) !== year(now) && { year: "numeric" }),
  }).format(start);
  const clock: Intl.DateTimeFormatOptions = { timeZone, hour: "numeric", minute: "2-digit" };
  const date = new Intl.DateTimeFormat("en", { timeZone, dateStyle: "short" });
  const sameDay = date.format(start) === date.format(end);
  const zones = crossesClockChange(start, end, timeZone);
  if (sameDay && !zones) return { day, hours: new Intl.DateTimeFormat(undefined, clock).formatRange(start, end) };
  // Each endpoint names its zone across a clock change, and the end names its day after midnight.
  const named: Intl.DateTimeFormatOptions = { ...clock, ...(zones && { timeZoneName: "short" }) };
  const ending: Intl.DateTimeFormatOptions = { ...named, ...(!sameDay && { weekday: "short", month: "short", day: "numeric" }) };
  return { day, hours: new Intl.DateTimeFormat(undefined, named).format(start) + " – " + new Intl.DateTimeFormat(undefined, ending).format(end) };
}

export function timeRange(meetup: Times, timeZone: string) {
  const options: Intl.DateTimeFormatOptions = { ...startOptions, timeZone };
  const { start, end } = bounds(meetup);
  if (!crossesClockChange(start, end, timeZone)) return new Intl.DateTimeFormat(undefined, options).formatRange(start, end);
  // A range across a clock change names each endpoint's zone so the two times stay unambiguous.
  const labelled = new Intl.DateTimeFormat(undefined, { ...options, timeZoneName: "short" });
  return labelled.format(start) + " – " + labelled.format(end);
}

/**
 * What a form is about to save, as its planning zone reads it: "Sat, Jan 9" and "2:00 – 3:30 PM". The day is always a date, so a
 * wrong one is easy to notice, with the year only when it is not this one. Without a length there is only a start.
 */
export function plannedTime(startAt: string, durationMinutes: number | undefined, timeZone: string, now: number) {
  const start = new Date(startAt);
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { timeZone, ...options });
  const year = format({ year: "numeric" });
  const day = format({
    weekday: "short", month: "short", day: "numeric", ...(year.format(start) !== year.format(now) && { year: "numeric" }),
  }).format(start);
  const clock: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
  if (!durationMinutes) return { day, time: format(clock).format(start) };
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const zone = format({ timeZoneName: "longOffset" });
  const offsetAt = (date: Date) => zone.formatToParts(date).find((part) => part.type === "timeZoneName")?.value;
  const named: Intl.DateTimeFormatOptions = offsetAt(start) === offsetAt(end) ? clock : { ...clock, timeZoneName: "short" };
  const date = format({ dateStyle: "short" });
  const sameDay = date.format(start) === date.format(end);
  if (sameDay && named === clock) return { day, time: format(clock).formatRange(start, end) };
  return { day, time: format(named).format(start) + " – " + format(sameDay ? named : { weekday: "short", ...named }).format(end) };
}

export function MeetupTime({ meetup }: { meetup: Times }) {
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
  const next = new Date(meetupWallTime(startAt, planningZone) + ":00.000Z");
  next.setUTCDate(next.getUTCDate() + 7);
  const localStart = next.toISOString().slice(0, 16);
  const options = meetupTimeOptions(localStart, planningZone);
  // A skipped time has no instant. Keep the wall time for the form to flag if it is still ahead.
  const future = options.length
    ? options.some((option) => Date.parse(option.startAt) > now)
    : localStart > meetupWallTime(new Date(now), planningZone);
  return future ? { localStart, planningZone } : undefined;
}

type StatusSource = Times & Pick<MeetupSummary, "status" | "mode">;

function MeetupStatusChip({ meetup }: { meetup: StatusSource }) {
  const status = meetup.status === "cancelled" ? "Cancelled"
    : meetup.status === "confirmed" ? meetupCompleted(meetup) ? "Completed" : "Confirmed"
    : Date.parse(meetup.startAt) <= Date.now() ? "Unconfirmed" : "Proposed";
  const tone = status === "Confirmed" ? "success" : status === "Cancelled" ? "danger" : undefined;
  return <Chip tone={tone}>{status}</Chip>;
}

export function MeetupStatus({ meetup }: { meetup: StatusSource }) {
  return <div className="row"><MeetupStatusChip meetup={meetup} /><span className="meta">{modeLabels[meetup.mode]}</span></div>;
}

/** The status and the mode as two chips, above the title on a Meetup's own page. */
export function MeetupStatusChips({ meetup }: { meetup: StatusSource }) {
  return <div className="row"><MeetupStatusChip meetup={meetup} /><Chip>{modeLabels[meetup.mode]}</Chip></div>;
}
