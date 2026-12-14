import { randomUUID } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { durationSchema } from "#contracts/meetup";
import { formatSeriesLocalStart } from "#meetups/api";
import { meetupSeries, meetupSeriesCancellation, meetupSeriesRule } from "#meetups/api/schema";
import type { MeetupSeriesTemplate } from "#meetups/api/schema";
import type { Database } from "#platform/api";
import { virtueCrewMeetupSeries } from "../db/schema/virtue-crew-meetups.js";
import type { ImportIssue } from "./import-reconciliation.js";
import type { SyntheticMeetup, SyntheticMeetupSeries, SyntheticMeetupSeriesTemplate } from "./synthetic-meetups.js";

type ReadDatabase = Pick<Database, "select">;
type WriteDatabase = Pick<Database, "select" | "insert">;
type SeriesRule = Omit<typeof meetupSeriesRule.$inferInsert, "communityId" | "seriesId">;

export const validOrdinal = (ordinal: number) => Number.isSafeInteger(ordinal) && ordinal >= 0;
export const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
export const validInstant = (value: number) => Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());

export function validZone(zone: string) {
  if (!/^[A-Za-z][A-Za-z0-9_+/-]{0,99}$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

export function meetupTemplate(row: Pick<SyntheticMeetup | SyntheticMeetupSeries, "meetupType"> & Pick<SyntheticMeetupSeriesTemplate,
  "title" | "description" | "meetingSpot" | "meetingAddress"> & { welcomeNote?: string | null }): MeetupSeriesTemplate {
  const online = row.meetupType === "virtual";
  return {
    title: row.title, description: row.description ?? "", mode: online ? "online" : "in-person",
    location: online ? "" : [row.meetingSpot, row.meetingAddress].filter(Boolean).join(", "),
    arrivalNote: row.welcomeNote ?? "", meetingUrl: "",
  };
}

export const missingJoiningDetails = (template: MeetupSeriesTemplate) => template.mode === "online" || !template.location.trim();

function validDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && validInstant(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}

function prepareRules(series: SyntheticMeetupSeries) {
  const frequency = series.frequency ?? "weekly";
  if (frequency !== "daily" && frequency !== "weekly") return;
  const day = 86_400_000;
  const interval = frequency === "daily" ? day : 7 * day;
  const ranges = [...series.rules].sort((a, b) => a.beforeOrdinal - b.beforeOrdinal);
  const rules: SeriesRule[] = [];
  let fromOrdinal = 0;
  for (const { beforeOrdinal, template } of [...ranges, { beforeOrdinal: null, template: series }]) {
    if (beforeOrdinal !== null && (!validOrdinal(beforeOrdinal) || beforeOrdinal <= fromOrdinal)) return;
    if (!validInstant(template.anchorWall) || !validOrdinal(template.anchorOrdinal) || !template.title.trim()
      || !durationSchema.safeParse(template.durationMinutes).success || (template.endDate !== null && !validDate(template.endDate))) return;

    // Legacy templates are anchored independently of the cutoff. Re-anchor each rule at the
    // start of its range without changing the calendar instant at any eligible ordinal.
    const wall = template.anchorWall + (fromOrdinal - template.anchorOrdinal) * interval;
    if (!validInstant(wall)) return;
    const localStart = formatSeriesLocalStart(wall);
    if (!/^\d{4}-/.test(localStart)) return;
    rules.push({
      fromOrdinal, localStart, frequency, durationMinutes: template.durationMinutes, endDate: template.endDate,
      template: meetupTemplate({ ...template, meetupType: series.meetupType }),
    });
    if (beforeOrdinal !== null) fromOrdinal = beforeOrdinal;
  }
  return rules;
}

export function prepareMeetupSeries(source: readonly SyntheticMeetupSeries[], memberIds: ReadonlySet<number>, issues: ImportIssue[]) {
  const series = new Map<number, { source: SyntheticMeetupSeries; rules: SeriesRule[]; cancellations: ReadonlySet<number> }>();
  const seen = new Set<number>();
  let invalid = false;
  for (const row of source) {
    const key = validId(row.id) ? { kind: "meetupSeries" as const, id: row.id } : undefined;
    const cancellations = new Set(row.cancellations);
    const rules = prepareRules(row);
    if (!key || !rules || !validZone(row.planningTimeZone) || !validDate(row.firstDate) || !validOrdinal(row.nextOrdinal)
      || (row.stopBeforeOrdinal !== null && !validOrdinal(row.stopBeforeOrdinal))
      || cancellations.size !== row.cancellations.length || row.cancellations.some((ordinal) => !validOrdinal(ordinal))) {
      issues.push({ reason: "invalid-meetup-series", ...(key && { source: key }) });
      invalid = true;
    } else if (seen.has(row.id)) {
      issues.push({ reason: "duplicate-meetup-series", source: key });
      invalid = true;
    } else if (!memberIds.has(row.organizerId)) {
      issues.push({ reason: "unmapped-meetup-organizer", source: key });
      invalid = true;
    } else {
      series.set(row.id, { source: row, rules, cancellations });
      if (rules.some(({ template }) => template && missingJoiningDetails(template))) {
        issues.push({ reason: "unresolved-joining-details", source: key });
      }
    }
    seen.add(row.id);
  }
  return { series, invalid };
}

/** Resolves the legacy numeric series ID within the imported community. */
export function resolveImportedMeetupSeriesId(db: ReadDatabase, communityId: string, sourceId: number) {
  return db.select({ id: virtueCrewMeetupSeries.seriesId }).from(virtueCrewMeetupSeries).where(and(
    eq(virtueCrewMeetupSeries.communityId, communityId), eq(virtueCrewMeetupSeries.sourceId, sourceId),
  )).get()?.id;
}

export function writeMeetupSeries(tx: WriteDatabase, communityId: string, members: ReadonlyMap<number, string>,
  prepared: ReturnType<typeof prepareMeetupSeries>["series"]) {
  const ids = new Map<number, string>();
  for (const { source, rules, cancellations } of prepared.values()) {
    const organizerId = members.get(source.organizerId);
    if (!organizerId) continue;
    const id = randomUUID();
    tx.insert(meetupSeries).values({
      id, communityId, organizerId, planningZone: source.planningTimeZone,
      firstDate: source.firstDate, nextOrdinal: source.nextOrdinal, stopBeforeOrdinal: source.stopBeforeOrdinal,
    }).run();
    tx.insert(virtueCrewMeetupSeries).values({ communityId, sourceId: source.id, seriesId: id }).run();
    tx.insert(meetupSeriesRule).values(rules.map((rule) => ({ ...rule, communityId, seriesId: id }))).run();
    for (const ordinal of cancellations) {
      tx.insert(meetupSeriesCancellation).values({ communityId, seriesId: id, ordinal }).run();
    }
    ids.set(source.id, id);
  }
  return ids;
}

export function reconcileMeetupSeries(tx: ReadDatabase, communityId: string, prepared: ReturnType<typeof prepareMeetupSeries>["series"],
  ids: ReadonlyMap<number, string>) {
  const counts = {
    meetupSeries: tx.select({ total: count() }).from(meetupSeries).where(eq(meetupSeries.communityId, communityId)).get()?.total ?? 0,
    meetupSeriesMappings: tx.select({ total: count() }).from(virtueCrewMeetupSeries)
      .where(eq(virtueCrewMeetupSeries.communityId, communityId)).get()?.total ?? 0,
    meetupSeriesRules: tx.select({ total: count() }).from(meetupSeriesRule).where(eq(meetupSeriesRule.communityId, communityId)).get()?.total ?? 0,
    meetupSeriesCancellations: tx.select({ total: count() }).from(meetupSeriesCancellation)
      .where(eq(meetupSeriesCancellation.communityId, communityId)).get()?.total ?? 0,
  };
  const totals = { rules: 0, cancellations: 0 };
  for (const { rules, cancellations } of prepared.values()) {
    totals.rules += rules.length;
    totals.cancellations += cancellations.size;
  }
  return { counts, matches: ids.size === prepared.size && counts.meetupSeries === prepared.size && counts.meetupSeriesMappings === prepared.size
    && counts.meetupSeriesRules === totals.rules && counts.meetupSeriesCancellations === totals.cancellations
    && [...ids].every(([sourceId, id]) => resolveImportedMeetupSeriesId(tx, communityId, sourceId) === id) };
}
