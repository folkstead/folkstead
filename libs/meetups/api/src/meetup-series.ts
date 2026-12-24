import { and, eq, gte } from "drizzle-orm";
import { meetupSeriesStart, meetupTimeOptions, meetupWallTime } from "#contracts/meetup";
import type { MeetupSeriesProposalPreview } from "#contracts/meetup";
import type { Database } from "#platform/api";
import { meetup, meetupSeries, meetupSeriesCancellation, meetupSeriesRule } from "./schema.js";

export type SeriesRule = Pick<typeof meetupSeriesRule.$inferSelect, "fromOrdinal" | "localStart" | "frequency" | "durationMinutes" | "endDate">
  & Pick<typeof meetupSeriesRule.$inferInsert, "monthlyWeekday" | "monthlyPosition">;

interface SeriesSchedule {
  planningZone: string;
  firstDate?: string | null;
  nextOrdinal: number;
  stopBeforeOrdinal: number | null;
  rules: readonly SeriesRule[];
  savedOrdinals: ReadonlySet<number>;
  cancelledOrdinals: ReadonlySet<number>;
}

export interface SeriesSlot {
  ordinal: number;
  localStart: string;
  startAt: Date;
  endAt: Date;
  adjusted: boolean;
}

const minute = 60_000;
const day = 24 * 60 * minute;
const horizon = 8 * 7 * day;
const firstWallDate = Date.parse("0000-01-01T00:00Z");
const afterLastWallDate = Date.UTC(10000, 0, 1);

function wallDay(localStart: string) {
  return Date.parse(`${localStart.slice(0, 10)}T00:00Z`);
}

function calendarMonth(wall: number) {
  const date = new Date(wall);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

// Jump to the candidate period, then check its actual start in the planning zone.
function ordinalAtDay(rule: SeriesRule, date: number) {
  const anchor = wallDay(rule.localStart);
  const offset = rule.frequency === "monthly" ? calendarMonth(date) - calendarMonth(anchor)
    : (date - anchor) / (rule.frequency === "daily" ? day : 7 * day);
  return rule.fromOrdinal + offset;
}

function monthlyWallStart(rule: SeriesRule, offset: number) {
  const { monthlyWeekday: weekday, monthlyPosition: position } = rule;
  if (weekday == null || position == null || !Number.isInteger(weekday) || weekday < 0 || weekday > 6
    || ![1, 2, 3, 4, -1].includes(position)) throw new RangeError("Invalid monthly Meetup rule");
  // Use UTC fields as a wall calendar. Set the day in the same operation so a
  // 31st never overflows a short month. Resolve the time zone only afterwards.
  const date = new Date(seriesLocalEpoch(rule.localStart));
  const month = date.getUTCMonth() + offset;
  if (position === -1) {
    date.setUTCMonth(month + 1, 0);
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() - weekday + 7) % 7);
  } else {
    date.setUTCMonth(month, 1);
    date.setUTCDate(1 + (weekday - date.getUTCDay() + 7) % 7 + (position - 1) * 7);
  }
  return date.getTime();
}

export function seriesLocalEpoch(localStart: string) {
  return Date.parse(localStart.length === 16 ? localStart + ":00.000Z" : localStart + "Z");
}

export function formatSeriesLocalStart(wall: number) {
  const iso = new Date(wall).toISOString();
  return wall % minute === 0 ? iso.slice(0, -8) : iso.slice(0, -1);
}

// Legacy rules can specify seconds and milliseconds; the clock-gap resolution uses the local minute.
export function seriesStartAt(localStart: string, planningZone: string) {
  const time = meetupSeriesStart(localStart.slice(0, 16), planningZone);
  if (!time || localStart.length === 16) return time;
  const fraction = ((seriesLocalEpoch(localStart) % minute) + minute) % minute;
  return { ...time, startAt: new Date(time.startAt.getTime() + fraction) };
}

export function seriesWallStart(rule: SeriesRule, ordinal: number) {
  const offset = ordinal - rule.fromOrdinal;
  const wall = rule.frequency === "monthly" ? monthlyWallStart(rule, offset)
    : seriesLocalEpoch(rule.localStart) + offset * (rule.frequency === "daily" ? day : 7 * day);
  return Number.isFinite(wall) && wall >= firstWallDate && wall < afterLastWallDate
    ? formatSeriesLocalStart(wall) : undefined;
}

export function firstFutureSeriesOrdinal(rule: SeriesRule, planningZone: string, now: Date) {
  const today = wallDay(meetupWallTime(now, planningZone));
  let ordinal = Math.max(rule.fromOrdinal, Math.ceil(ordinalAtDay(rule, today - day)));
  for (let local = seriesWallStart(rule, ordinal); local; local = seriesWallStart(rule, ++ordinal)) {
    const start = seriesStartAt(local, planningZone)?.startAt;
    if (start && start > now) return ordinal;
  }
  return Infinity;
}

/** An exact start check also finds unmaterialized slots outside the browse window. */
export function projectedSeriesOrdinalAt(series: SeriesSchedule, startAt: Date, include: (ordinal: number) => boolean = () => true) {
  const dayAt = wallDay(meetupWallTime(startAt, series.planningZone));
  for (const [index, rule] of series.rules.entries()) {
    const before = Math.min(series.rules[index + 1]?.fromOrdinal ?? Infinity, series.stopBeforeOrdinal ?? Infinity);
    // A generated wall time may move forward by a clock gap.
    for (const ordinal of new Set([ordinalAtDay(rule, dayAt), ordinalAtDay(rule, dayAt - day)])) {
      if (!Number.isInteger(ordinal) || ordinal < Math.max(rule.fromOrdinal, series.nextOrdinal) || ordinal >= before
        || series.savedOrdinals.has(ordinal) || series.cancelledOrdinals.has(ordinal) || !include(ordinal)) continue;
      const local = seriesWallStart(rule, ordinal);
      if (!local || (rule.endDate !== null && local.slice(0, 10) > rule.endDate)) continue;
      if (seriesStartAt(local, series.planningZone)?.startAt.getTime() === startAt.getTime()) return ordinal;
    }
  }
}

/** Projects unsaved future dates in an eight-week local calendar window. Rules are ordered by fromOrdinal. */
export function projectMeetupSeries(series: SeriesSchedule, now: Date): SeriesSlot[] {
  return seriesSlots(series, now, false);
}

/** The first date uses the organizer's explicit offset. Later dates use the standing rule. */
export function previewNewMeetupSeries(rule: SeriesRule, planningZone: string, firstStart: Date, now: Date): MeetupSeriesProposalPreview["dates"] {
  const first = { ordinal: 0, localStart: rule.localStart, startAt: firstStart, adjusted: false };
  const following = projectMeetupSeries({
    planningZone, rules: [rule], nextOrdinal: 1, stopBeforeOrdinal: null,
    savedOrdinals: new Set(), cancelledOrdinals: new Set(),
  }, now);
  return [first, ...following].map(({ ordinal, localStart, startAt, adjusted }) => {
    const start = startAt.toISOString();
    const options = meetupTimeOptions(localStart, planningZone);
    const clockChange = adjusted ? "adjusted" : options.length < 2 ? null : options[0]?.startAt === start ? "earlier" : "later";
    return { ordinal, localStart, startAt: start, clockChange };
  });
}

/** Rollover can pick up a date still underway or a rule beyond the browse window. */
export function nextMeetupSeriesSlot(series: SeriesSchedule, now: Date): SeriesSlot | undefined {
  return seriesSlots(series, now, true)[0];
}

function seriesSlots(series: SeriesSchedule, now: Date, refill: boolean): SeriesSlot[] {
  const { planningZone, rules, nextOrdinal, stopBeforeOrdinal, savedOrdinals, cancelledOrdinals } = series;
  const first = rules[0];
  if (!first) return [];

  const today = wallDay(meetupWallTime(now, planningZone));
  const limit = refill ? Infinity : Math.max(today, wallDay(series.firstDate ?? first.localStart)) + horizon;
  const slots: SeriesSlot[] = [];

  for (const [index, rule] of rules.entries()) {
    const anchor = seriesLocalEpoch(rule.localStart);
    if (!Number.isFinite(anchor) || formatSeriesLocalStart(anchor) !== rule.localStart) {
      throw new RangeError("Invalid Meetup series rule start");
    }
    const before = Math.min(rules[index + 1]?.fromOrdinal ?? Infinity, stopBeforeOrdinal ?? Infinity);
    // Allow for a clock gap and, during refill, an occurrence still in progress.
    const earliest = refill ? wallDay(meetupWallTime(new Date(now.getTime() - rule.durationMinutes * minute), planningZone)) : today;
    const startOrdinal = Math.max(nextOrdinal, rule.fromOrdinal, Math.ceil(ordinalAtDay(rule, earliest - day)));

    for (let ordinal = startOrdinal; ordinal < before; ordinal++) {
      const localStart = seriesWallStart(rule, ordinal);
      if (!localStart || wallDay(localStart) >= limit) break;
      if (rule.endDate !== null && localStart.slice(0, 10) > rule.endDate) break;
      if (savedOrdinals.has(ordinal) || cancelledOrdinals.has(ordinal)) continue;
      const time = seriesStartAt(localStart, planningZone);
      if (!time) continue;
      const endAt = new Date(time.startAt.getTime() + rule.durationMinutes * minute);
      if ((refill ? endAt : time.startAt) <= now) continue;
      slots.push({ ordinal, localStart, ...time, endAt });
      if (refill) break;
    }
  }
  return slots.sort((a, b) => a.startAt.getTime() - b.startAt.getTime() || a.ordinal - b.ordinal);
}

export function loadMeetupSeriesSchedule(db: Pick<Database, "select">, communityId: string, seriesId: string) {
  const series = db.select().from(meetupSeries)
    .where(and(eq(meetupSeries.communityId, communityId), eq(meetupSeries.id, seriesId))).get();
  if (!series) return undefined;

  const rules = db.select().from(meetupSeriesRule)
    .where(and(eq(meetupSeriesRule.communityId, communityId), eq(meetupSeriesRule.seriesId, seriesId)))
    .orderBy(meetupSeriesRule.fromOrdinal).all();
  const cancellations = db.select({ ordinal: meetupSeriesCancellation.ordinal }).from(meetupSeriesCancellation)
    .where(and(eq(meetupSeriesCancellation.communityId, communityId), eq(meetupSeriesCancellation.seriesId, seriesId),
      gte(meetupSeriesCancellation.ordinal, series.nextOrdinal))).all();
  const saved = db.select({ ordinal: meetup.seriesOrdinal }).from(meetup)
    .where(and(eq(meetup.communityId, communityId), eq(meetup.seriesId, seriesId), gte(meetup.seriesOrdinal, series.nextOrdinal))).all();
  const savedOrdinals = new Set(saved.flatMap(({ ordinal }) => ordinal === null ? [] : [ordinal]));
  const cancelledOrdinals = new Set(cancellations.map(({ ordinal }) => ordinal));
  return { ...series, rules, savedOrdinals, cancelledOrdinals };
}
