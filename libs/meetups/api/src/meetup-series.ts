import { and, eq, gte } from "drizzle-orm";
import { meetupSeriesStart, meetupWallTime } from "#contracts/meetup";
import type { Database } from "#platform/api";
import { meetup, meetupSeries, meetupSeriesCancellation, meetupSeriesRule } from "./schema.js";

type SeriesRule = Omit<typeof meetupSeriesRule.$inferSelect, "communityId" | "seriesId">;

interface SeriesSchedule {
  planningZone: string;
  nextOrdinal: number;
  stopBeforeOrdinal: number | null;
  rules: readonly SeriesRule[];
  savedOrdinals: ReadonlySet<number>;
  cancelledOrdinals: ReadonlySet<number>;
}

interface SeriesSlot {
  ordinal: number;
  localStart: string;
  startAt: Date;
  endAt: Date;
  adjusted: boolean;
}

const minute = 60_000;
const day = 24 * 60 * minute;
const horizon = 8 * 7 * day;

function wallDay(localStart: string) {
  return Date.parse(`${localStart.slice(0, 10)}T00:00Z`);
}

/** Projects unsaved future dates in an eight-week local calendar window. Rules are ordered by fromOrdinal. */
export function projectMeetupSeries(series: SeriesSchedule, now: Date): SeriesSlot[] {
  const { planningZone, rules, nextOrdinal, stopBeforeOrdinal, savedOrdinals, cancelledOrdinals } = series;
  const first = rules[0];
  if (!first) return [];

  const today = wallDay(meetupWallTime(now, planningZone));
  const limit = Math.max(today, wallDay(first.localStart)) + horizon;
  const slots: SeriesSlot[] = [];

  for (const [index, rule] of rules.entries()) {
    const anchor = Date.parse(`${rule.localStart}:00.000Z`);
    if (!Number.isFinite(anchor) || new Date(anchor).toISOString().slice(0, 16) !== rule.localStart) {
      throw new RangeError("Invalid Meetup series rule start");
    }
    const interval = rule.frequency === "daily" ? day : 7 * day;
    const before = Math.min(rules[index + 1]?.fromOrdinal ?? Infinity, stopBeforeOrdinal ?? Infinity);
    // Jump over the backlog, allowing a skipped time to move into today from yesterday.
    const firstOffset = Math.ceil((today - day - wallDay(rule.localStart)) / interval);
    const startOrdinal = Math.max(nextOrdinal, rule.fromOrdinal, rule.fromOrdinal + firstOffset);

    for (let ordinal = startOrdinal; ordinal < before; ordinal++) {
      const wall = anchor + (ordinal - rule.fromOrdinal) * interval;
      if (wall >= limit) break;
      const localStart = new Date(wall).toISOString().slice(0, 16);
      if (rule.endDate !== null && localStart.slice(0, 10) > rule.endDate) break;
      if (savedOrdinals.has(ordinal) || cancelledOrdinals.has(ordinal)) continue;
      const time = meetupSeriesStart(localStart, planningZone);
      if (!time || time.startAt <= now) continue;
      const endAt = new Date(time.startAt.getTime() + rule.durationMinutes * minute);
      slots.push({ ordinal, localStart, ...time, endAt });
    }
  }
  return slots.sort((a, b) => a.startAt.getTime() - b.startAt.getTime() || a.ordinal - b.ordinal);
}

export function loadMeetupSeriesSchedule(db: Pick<Database, "select">, communityId: string, seriesId: string): SeriesSchedule | undefined {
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
