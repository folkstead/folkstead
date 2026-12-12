export interface DayGroup<T> {
  heading: string;
  rows: T[];
}

function calendarDay(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day") };
}

function dayKey({ year, month, day }: { year: number; month: number; day: number }) {
  return `${year}-${month}-${day}`;
}

/**
 * Splits rows already ordered by start into one group per calendar day in `timeZone`, headed "Today", "Tomorrow", or a
 * weekday and date (with the year only when it is not the current one).
 */
export function groupByDay<T extends { startAt: string }>(rows: T[], timeZone: string, now: Date): DayGroup<T>[] {
  const today = calendarDay(now, timeZone);
  const next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
  const tomorrow = { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
  const dated = new Intl.DateTimeFormat(undefined, { timeZone, weekday: "long", month: "short", day: "numeric" });
  const datedWithYear = new Intl.DateTimeFormat(undefined, { timeZone, weekday: "long", month: "short", day: "numeric", year: "numeric" });
  const groups: (DayGroup<T> & { key: string })[] = [];
  for (const row of rows) {
    const date = new Date(row.startAt);
    const day = calendarDay(date, timeZone);
    const key = dayKey(day);
    const last = groups.at(-1);
    if (last?.key === key) {
      last.rows.push(row);
      continue;
    }
    const heading = key === dayKey(today) ? "Today"
      : key === dayKey(tomorrow) ? "Tomorrow"
        : (day.year === today.year ? dated : datedWithYear).format(date);
    groups.push({ key, heading, rows: [row] });
  }
  return groups.map(({ heading, rows: grouped }) => ({ heading, rows: grouped }));
}
