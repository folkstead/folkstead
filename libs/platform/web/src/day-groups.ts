import { daysFromToday } from "./near-time";

export interface DayGroup<T> {
  /** "Today", "Tomorrow", or the weekday. */
  heading: string;
  /** The date beside it: "Dec 21" after a weekday, "Sat, Dec 19" after "Today", with the year only when it is not the current one. */
  date: string;
  rows: T[];
}

/**
 * Splits rows already ordered by start, either way, into one group per calendar day in `timeZone`, with the words for its
 * heading.
 */
export function groupByDay<T extends { startAt: string }>(rows: T[], timeZone: string, now: number): DayGroup<T>[] {
  const weekday = new Intl.DateTimeFormat(undefined, { timeZone, weekday: "long" });
  const groups: (DayGroup<T> & { days: number })[] = [];
  for (const row of rows) {
    const instant = Date.parse(row.startAt);
    const { days, sameYear } = daysFromToday(instant, timeZone, now);
    const last = groups.at(-1);
    if (last?.days === days) {
      last.rows.push(row);
      continue;
    }
    const named = days === 0 ? "Today" : days === 1 ? "Tomorrow" : undefined;
    const date = new Intl.DateTimeFormat(undefined, {
      timeZone, month: "short", day: "numeric", ...(named && { weekday: "short" }), ...(!sameYear && { year: "numeric" }),
    }).format(instant);
    groups.push({ days, heading: named ?? weekday.format(instant), date, rows: [row] });
  }
  return groups.map(({ heading, date, rows: grouped }) => ({ heading, date, rows: grouped }));
}
