import type { CelebrationMilestone } from "#contracts/chat";
import { meetupTimeOptions } from "#contracts/meetup";

const dayMs = 86_400_000;
/** The hour, in the community's zone, when a celebration day starts. */
export const celebrationHour = 9;

function parseDate(text: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const epoch = Date.UTC(year, month - 1, day);
  const date = new Date(epoch);
  // Rejects a day the month does not have, such as February 30, which the Date constructor rolls over.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return { year, month, day, epoch };
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The milestone that `day` is for a date counted from `start` (both YYYY-MM-DD), or undefined. A month milestone falls on the start's
 * day of the month, clamped to the shorter month and returning to the original day (January 31, February 28, March 31); a
 * multiple of twelve months is a year. Weeks one to four count whole 7-day steps. The month wins when both land on one day.
 * Ported from Virtue Crew's `milestone` in server/src/sobriety.ts.
 */
export function milestone(start: string, day: string): CelebrationMilestone | undefined {
  const from = parseDate(start);
  const to = parseDate(day);
  if (!from || !to || to.epoch <= from.epoch) return undefined;
  const months = (to.year - from.year) * 12 + (to.month - from.month);
  if (months > 0 && to.day === Math.min(from.day, daysInMonth(to.year, to.month))) {
    return months % 12 === 0 ? { unit: "year", count: months / 12 } : { unit: "month", count: months };
  }
  const days = (to.epoch - from.epoch) / dayMs;
  if (days % 7 === 0 && days <= 28) return { unit: "week", count: days / 7 };
  return undefined;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function formatDate(epoch: number) {
  const date = new Date(epoch);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function zoneFormatter(timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
    });
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

/** The local calendar date and hour of an instant in a zone, or undefined when the zone cannot be read. */
function localParts(now: Date, timeZone: string) {
  const formatter = zoneFormatter(timeZone);
  if (!formatter) return undefined;
  const parts = new Map(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
  const date = `${parts.get("year")}-${parts.get("month")}-${parts.get("day")}`;
  const hour = Number(parts.get("hour"));
  return parseDate(date) && Number.isInteger(hour) ? { date, hour } : undefined;
}

/**
 * The celebration day at `now` in a community's zone: its local calendar date, where a day runs from 09:00 to 09:00 the next
 * morning. Undefined when the zone cannot be read.
 */
export function celebrationDay(now: Date, timeZone: string) {
  const local = localParts(now, timeZone);
  if (!local) return undefined;
  if (local.hour >= celebrationHour) return local.date;
  const today = parseDate(local.date);
  return today ? formatDate(today.epoch - dayMs) : undefined;
}

function instantAt(date: string, hour: number, timeZone: string) {
  return meetupTimeOptions(`${date}T${pad(hour)}:00`, timeZone)[0]?.startAt;
}

/**
 * The next 09:00 strictly after `now` in a zone, or undefined when the zone cannot be read. A 09:00 that a clock change skips
 * is replaced by the first hour after it.
 */
export function nextCelebrationAt(now: Date, timeZone: string) {
  const local = localParts(now, timeZone);
  const today = local ? parseDate(local.date) : undefined;
  if (!local || !today) return undefined;
  for (let offset = 0; offset < 3; offset += 1) {
    const date = formatDate(today.epoch + offset * dayMs);
    for (const hour of [celebrationHour, celebrationHour + 1]) {
      const instant = instantAt(date, hour, timeZone);
      if (instant && new Date(instant).getTime() > now.getTime()) return new Date(instant);
      if (instant) break;
    }
  }
  return undefined;
}
