import { daysFromToday } from "./near-time";

export interface DayGroup<T> {
  heading: string;
  rows: T[];
}

/**
 * Splits rows already ordered by start into one group per calendar day in `timeZone`, headed "Today", "Tomorrow", or a
 * weekday and date (with the year only when it is not the current one).
 */
export function groupByDay<T extends { startAt: string }>(rows: T[], timeZone: string, now: number): DayGroup<T>[] {
  const dated = new Intl.DateTimeFormat(undefined, { timeZone, weekday: "long", month: "short", day: "numeric" });
  const datedWithYear = new Intl.DateTimeFormat(undefined, { timeZone, weekday: "long", month: "short", day: "numeric", year: "numeric" });
  const groups: (DayGroup<T> & { days: number })[] = [];
  for (const row of rows) {
    const instant = Date.parse(row.startAt);
    const { days, sameYear } = daysFromToday(instant, timeZone, now);
    const last = groups.at(-1);
    if (last?.days === days) {
      last.rows.push(row);
      continue;
    }
    const heading = days === 0 ? "Today" : days === 1 ? "Tomorrow" : (sameYear ? dated : datedWithYear).format(instant);
    groups.push({ days, heading, rows: [row] });
  }
  return groups.map(({ heading, rows: grouped }) => ({ heading, rows: grouped }));
}
