import { randomUUID } from "node:crypto";
import { and, count, eq, isNotNull } from "drizzle-orm";
import { durationSchema, meetupAnswerSchema } from "#contracts/meetup";
import { meetup, meetupRsvp } from "#meetups/api/schema";
import type { Database } from "#platform/api";
import { virtueCrewIdentity } from "../db/schema/virtue-crew-import.js";
import { virtueCrewMeetup } from "../db/schema/virtue-crew-meetups.js";
import {
  meetupTemplate, missingJoiningDetails, prepareMeetupSeries, reconcileMeetupSeries, validId, validInstant, validOrdinal,
  validZone, writeMeetupSeries,
} from "./import-meetup-series.js";
import type { ImportIssue } from "./import-reconciliation.js";
import { fixtureInstant } from "./synthetic-fixtures.js";
import type { SyntheticMeetup, SyntheticMeetupHistory, SyntheticMeetupReply } from "./synthetic-meetups.js";

type ReadDatabase = Pick<Database, "select">;
type WriteDatabase = Pick<Database, "select" | "insert">;
type TimedMeetup = Pick<typeof meetup.$inferInsert, "status" | "startAt" | "createdAt"> & { mode: "online" | "in-person" };

export interface MeetupDestinationCounts {
  meetups: number;
  meetupMappings: number;
  meetupReplies: number;
  meetupAttendanceNoticesDue: number;
  meetupSeries?: number;
  meetupSeriesMappings?: number;
  meetupSeriesRules?: number;
  meetupSeriesCancellations?: number;
}

// Leave room for +1 on both the Meetup and the reply. The legacy source accepts zero.
const validRevision = (value: number) => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;

function timedMeetup(row: SyntheticMeetup, start: number): TimedMeetup | undefined {
  if (!row.title.trim() || !validInstant(start) || !durationSchema.safeParse(row.durationMinutes).success
    || !validRevision(row.proposalVersion) || !validZone(row.planningTimeZone)
    || (row.createdAt !== null && !validInstant(row.createdAt))) return undefined;
  return {
    startAt: new Date(start), status: row.confirmedStart === null ? "proposed" : "confirmed",
    mode: row.meetupType === "virtual" ? "online" : "in-person",
    createdAt: row.createdAt === null ? fixtureInstant : new Date(row.createdAt),
  };
}

export function prepareMeetupHistory(source: SyntheticMeetupHistory, memberIds: ReadonlySet<number>) {
  const issues: ImportIssue[] = [];
  const seenMeetups = new Set<number>();
  const seenReplies = new Set<string>();
  const seenOrdinals = new Set<string>();
  const deferredSeries = new Set<number>();
  const series = source.series && prepareMeetupSeries(source.series, memberIds, issues);
  const meetups = new Map<number, { source: SyntheticMeetup; details: TimedMeetup; ordinal: number | null }>();
  const replies: SyntheticMeetupReply[] = [];
  let omittedReplies = 0;
  let invalid = series?.invalid ?? false;

  for (const row of source.meetups) {
    if (!validId(row.id)) {
      issues.push({ reason: "incomplete-meetup" });
      if (series && row.seriesId !== null) invalid = true;
      continue;
    }
    const key = { kind: "meetups" as const, id: row.id };
    if (seenMeetups.has(row.id)) {
      issues.push({ reason: "duplicate-meetup-id", source: key });
      invalid = true;
      continue;
    }
    seenMeetups.add(row.id);
    if (row.seriesId !== null && !series) {
      deferredSeries.add(row.id);
      continue;
    }
    const start = row.confirmedStart ?? row.proposedStart;
    const details = start === null ? undefined : timedMeetup(row, start);
    const reason = start === null ? "undated-meetup" : !memberIds.has(row.organizerId) ? "unmapped-meetup-organizer" : "incomplete-meetup";
    if (!details || !memberIds.has(row.organizerId)) {
      issues.push({ reason, source: key });
      // An unresolved saved occurrence would make its ordinal eligible for generation again.
      if (row.seriesId !== null) invalid = true;
      continue;
    }
    let ordinal = null;
    if (row.seriesId !== null) {
      const parent = series?.series.get(row.seriesId);
      const slot = `${row.seriesId}:${row.seriesOrdinal}`;
      if (!parent || row.seriesOrdinal === undefined || !validOrdinal(row.seriesOrdinal) || seenOrdinals.has(slot)) {
        issues.push({ reason: "invalid-series-occurrence", source: key });
        invalid = true;
        continue;
      }
      ordinal = row.seriesOrdinal;
      seenOrdinals.add(slot);
      if (parent.cancellations.has(ordinal)) details.status = "cancelled";
      if (missingJoiningDetails(meetupTemplate(row))) issues.push({ reason: "unresolved-joining-details", source: key });
    }
    meetups.set(row.id, { source: row, details, ordinal });
  }

  for (const row of source.replies) {
    if (!validId(row.meetupId) || !validId(row.memberId)) {
      issues.push({ reason: "invalid-meetup-reply" });
      continue;
    }
    const key = { kind: "meetupReplies" as const, id: row.meetupId, memberId: row.memberId };
    const pair = `${row.meetupId}:${row.memberId}`;
    const parent = meetups.get(row.meetupId);
    if (seenReplies.has(pair)) {
      issues.push({ reason: "duplicate-meetup-reply", source: key });
      invalid = true;
    } else if (deferredSeries.has(row.meetupId)) {
      omittedReplies++;
    } else if (!parent) {
      issues.push({ reason: "unmapped-reply-meetup", source: key });
    } else if (!memberIds.has(row.memberId)) {
      issues.push({ reason: "unmapped-reply-member", source: key });
    } else if (!validRevision(row.proposalVersion) || row.proposalVersion > parent.source.proposalVersion
      || !meetupAnswerSchema.safeParse(row.answer).success) {
      issues.push({ reason: "invalid-meetup-reply", source: key });
    } else {
      replies.push(row);
    }
    seenReplies.add(pair);
  }

  return { meetups, replies, issues, invalid, series: series?.series, omittedMeetups: deferredSeries.size, omittedReplies };
}

/** Looks up the old numeric part of a Meetup link for a known destination community. */
export function resolveImportedMeetupId(db: ReadDatabase, communityId: string, sourceId: number) {
  return db.select({ id: virtueCrewMeetup.meetupId }).from(virtueCrewMeetup)
    .where(and(eq(virtueCrewMeetup.communityId, communityId), eq(virtueCrewMeetup.sourceId, sourceId))).get()?.id;
}

export function writeMeetupHistory(tx: WriteDatabase, communityId: string, prepared: ReturnType<typeof prepareMeetupHistory>) {
  const members = new Map(tx.select({ sourceId: virtueCrewIdentity.sourceId, id: virtueCrewIdentity.membershipId })
    .from(virtueCrewIdentity).where(and(eq(virtueCrewIdentity.communityId, communityId), eq(virtueCrewIdentity.sourceKind, "member")))
    .all().map(({ sourceId, id }) => [sourceId, id]));

  const seriesIds = prepared.series && writeMeetupSeries(tx, communityId, members, prepared.series);
  const meetupIds = new Map<number, string>();
  for (const { source, details, ordinal } of prepared.meetups.values()) {
    const organizerId = members.get(source.organizerId);
    const seriesId = source.seriesId === null ? null : seriesIds?.get(source.seriesId);
    if (!organizerId || seriesId === undefined) continue;
    const id = randomUUID();
    tx.insert(meetup).values({
      ...meetupTemplate(source), ...details, id, communityId, organizerId, seriesId, seriesOrdinal: ordinal,
      createOperationKey: `virtue-crew:${source.id}`, createFingerprint: "virtue-crew-import",
      durationMinutes: source.durationMinutes, planningZone: source.planningTimeZone,
      proposalRevision: source.proposalVersion + 1, updatedAt: fixtureInstant,
    }).run();
    tx.insert(virtueCrewMeetup).values({
      communityId, sourceId: source.id, meetupId: id, seriesAdjusted: seriesId === null ? null : source.seriesAdjusted ?? false,
    }).run();
    meetupIds.set(source.id, id);
  }

  for (const reply of prepared.replies) {
    const memberId = members.get(reply.memberId);
    const meetupId = resolveImportedMeetupId(tx, communityId, reply.meetupId);
    if (!memberId || !meetupId) continue;
    const participationMode = prepared.meetups.get(reply.meetupId)?.details.mode;
    tx.insert(meetupRsvp).values({
      communityId, meetupId, memberId, answer: reply.answer, proposalRevision: reply.proposalVersion + 1,
      participationMode: reply.answer === "no" ? null : participationMode ?? null,
      version: 1, chatNoticeDueAt: null,
    }).run();
  }

  const seriesReport = prepared.series && seriesIds && reconcileMeetupSeries(tx, communityId, prepared.series, seriesIds);
  const counts: MeetupDestinationCounts = {
    meetups: tx.select({ total: count() }).from(meetup).where(eq(meetup.communityId, communityId)).get()?.total ?? 0,
    meetupMappings: tx.select({ total: count() }).from(virtueCrewMeetup).where(eq(virtueCrewMeetup.communityId, communityId)).get()?.total ?? 0,
    meetupReplies: tx.select({ total: count() }).from(meetupRsvp).where(eq(meetupRsvp.communityId, communityId)).get()?.total ?? 0,
    meetupAttendanceNoticesDue: tx.select({ total: count() }).from(meetupRsvp)
      .where(and(eq(meetupRsvp.communityId, communityId), isNotNull(meetupRsvp.chatNoticeDueAt))).get()?.total ?? 0,
    ...seriesReport?.counts,
  };
  const linksMatch = [...prepared.meetups.values()].every(({ source, ordinal }) => {
    const id = meetupIds.get(source.id);
    if (!id || resolveImportedMeetupId(tx, communityId, source.id) !== id) return false;
    if (source.seriesId === null) return true;
    const saved = tx.select({ seriesId: meetup.seriesId, ordinal: meetup.seriesOrdinal }).from(meetup)
      .where(and(eq(meetup.communityId, communityId), eq(meetup.id, id))).get();
    return saved?.seriesId === seriesIds?.get(source.seriesId) && saved?.ordinal === ordinal;
  });
  const matches = counts.meetups === prepared.meetups.size && counts.meetupMappings === prepared.meetups.size
    && counts.meetupReplies === prepared.replies.length && counts.meetupAttendanceNoticesDue === 0
    && linksMatch && seriesReport?.matches !== false;
  return { counts, matches };
}
