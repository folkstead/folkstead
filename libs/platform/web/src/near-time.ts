// How dates read when the exact date is not the point. Each function takes the viewer's zone and the current time, so
// an open page can read `useNow` and a test can pass a clock.

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/** The calendar day an instant falls on in `timeZone`. */
function calendarDay(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day") };
}

/** Calendar days from today to an instant, negative once its day has passed, and whether it falls in this year. */
export function daysFromToday(instant: number, timeZone: string, now: number) {
  const then = calendarDay(instant, timeZone);
  const today = calendarDay(now, timeZone);
  // Both days are read as UTC midnights, so a 23-hour or 25-hour local day still counts as one.
  const days = (Date.UTC(then.year, then.month - 1, then.day) - Date.UTC(today.year, today.month - 1, today.day)) / day;
  return { days, sameYear: then.year === today.year };
}

/** The words for a nearby day, or undefined when it reads as a date. */
function nearDayName(instant: number, timeZone: string, days: number) {
  if (days === -1) return "Yesterday";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days > 1 && days <= 6) return new Intl.DateTimeFormat(undefined, { timeZone, weekday: "long" }).format(instant);
  return undefined;
}

function nearDate(value: string, timeZone: string, now: number, clock: Intl.DateTimeFormatOptions) {
  const instant = Date.parse(value);
  const { days, sameYear } = daysFromToday(instant, timeZone, now);
  const name = nearDayName(instant, timeZone, days);
  const time = clock.hour ? ", " + new Intl.DateTimeFormat(undefined, { timeZone, ...clock }).format(instant) : "";
  if (name) return name + time;
  return new Intl.DateTimeFormat(undefined, {
    timeZone, weekday: "short", month: "short", day: "numeric", ...(!sameYear && { year: "numeric" }), ...clock,
  }).format(instant);
}

/** A day: "Today", "Tomorrow", a weekday through 6 days ahead, then "Mon, Dec 28", with the year only when it differs. */
export function formatNearDay(value: string, timeZone: string, now: number): string {
  return nearDate(value, timeZone, now, {});
}

/** When something starts: the near day and the time, such as "Tomorrow, 7:00 PM". */
export function formatNearStart(value: string, timeZone: string, now: number): string {
  return nearDate(value, timeZone, now, { hour: "numeric", minute: "2-digit" });
}

/**
 * "in 3 days", from 2 days ahead through `days`: 6 in a list, 14 on a Meetup's own page. Undefined outside that, since
 * "Today" and "Tomorrow" already say it.
 */
export function formatCountdown(value: string, timeZone: string, now: number, days = 6): string | undefined {
  const ahead = daysFromToday(Date.parse(value), timeZone, now).days;
  return ahead >= 2 && ahead <= days ? `in ${ahead} days` : undefined;
}

/** When something was posted: "Just now", "5 min ago", "3 hr ago", "Yesterday", "3 days ago", then "Dec 3" after 6 days. */
export function formatNearPosted(value: string, timeZone: string, now: number): string {
  const instant = Date.parse(value);
  const age = now - instant;
  // A device clock slightly behind the server's also reads as now.
  if (age < minute) return "Just now";
  if (age < hour) return `${Math.floor(age / minute)} min ago`;
  const { days, sameYear } = daysFromToday(instant, timeZone, now);
  if (days === 0) return `${Math.floor(age / hour)} hr ago`;
  if (days === -1) return "Yesterday";
  if (days >= -6) return `${-days} days ago`;
  return new Intl.DateTimeFormat(undefined, { timeZone, month: "short", day: "numeric", ...(!sameYear && { year: "numeric" }) }).format(instant);
}

/** `formatNearPosted` after other words, such as "Last reply yesterday". */
export function formatNearPostedInline(value: string, timeZone: string, now: number): string {
  return formatNearPosted(value, timeZone, now).replace(/^(?:Just now|Yesterday)$/, (words) => words.toLowerCase());
}

/** The whole date and time, with no zone name: what a near time's title spells out. */
export function formatFullTime(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat(undefined, { timeZone, dateStyle: "full", timeStyle: "short" }).format(Date.parse(value));
}
