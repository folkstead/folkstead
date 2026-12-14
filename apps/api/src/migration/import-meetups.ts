import { randomUUID } from "node:crypto";
import { and, count, eq, isNotNull } from "drizzle-orm";
import { durationSchema, meetupAnswerSchema } from "#contracts/meetup";
import { meetup, meetupRsvp } from "#meetups/api/schema";
import type { AppDatabase } from "../db/database.js";
import { virtueCrewIdentity } from "../db/schema/virtue-crew-import.js";
import { virtueCrewMeetup } from "../db/schema/virtue-crew-meetups.js";
import type { ImportIssue } from "./import-reconciliation.js";
import { fixtureInstant } from "./synthetic-fixtures.js";
import type { SyntheticMeetup, SyntheticMeetupHistory, SyntheticMeetupReply } from "./synthetic-meetups.js";

type ReadDatabase = Pick<AppDatabase, "select">;
type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
type TimedMeetup = Pick<typeof meetup.$inferInsert, "status" | "startAt" | "createdAt"> & { mode: "online" | "in-person" };

export interface MeetupDestinationCounts {
  meetups: number;
  meetupMappings: number;
  meetupReplies: number;
  meetupAttendanceNoticesDue: number;
}

const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
// Leave room for +1 on both the Meetup and the reply. The legacy source accepts zero.
const validRevision = (value: number) => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
const validInstant = (value: number) => Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());

function validZone(zone: string) {
  if (!/^[A-Za-z]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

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
  const deferredSeries = new Set<number>();
  const meetups = new Map<number, { source: SyntheticMeetup; details: TimedMeetup }>();
  const replies: SyntheticMeetupReply[] = [];
  let omittedReplies = 0;
  let duplicate = false;

  for (const row of source.meetups) {
    if (!validId(row.id)) {
      issues.push({ reason: "incomplete-meetup" });
      continue;
    }
    const key = { kind: "meetups" as const, id: row.id };
    if (seenMeetups.has(row.id)) {
      issues.push({ reason: "duplicate-meetup-id", source: key });
      duplicate = true;
      continue;
    }
    seenMeetups.add(row.id);
    if (row.seriesId !== null) {
      deferredSeries.add(row.id);
      continue;
    }
    const start = row.confirmedStart ?? row.proposedStart;
    const details = start === null ? undefined : timedMeetup(row, start);
    if (start === null) issues.push({ reason: "undated-meetup", source: key });
    else if (!memberIds.has(row.organizerId)) issues.push({ reason: "unmapped-meetup-organizer", source: key });
    else if (!details) issues.push({ reason: "incomplete-meetup", source: key });
    else meetups.set(row.id, { source: row, details });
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
      duplicate = true;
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

  return { meetups, replies, issues, duplicate, omittedMeetups: deferredSeries.size, omittedReplies };
}

/** Looks up the old numeric part of a Meetup link for a known destination community. */
export function resolveImportedMeetupId(db: ReadDatabase, communityId: string, sourceId: number) {
  return db.select({ id: virtueCrewMeetup.meetupId }).from(virtueCrewMeetup)
    .where(and(eq(virtueCrewMeetup.communityId, communityId), eq(virtueCrewMeetup.sourceId, sourceId))).get()?.id;
}

export function writeMeetupHistory(tx: Transaction, communityId: string, prepared: ReturnType<typeof prepareMeetupHistory>) {
  const members = new Map(tx.select({ sourceId: virtueCrewIdentity.sourceId, id: virtueCrewIdentity.membershipId })
    .from(virtueCrewIdentity).where(and(eq(virtueCrewIdentity.communityId, communityId), eq(virtueCrewIdentity.sourceKind, "member")))
    .all().map(({ sourceId, id }) => [sourceId, id]));

  for (const { source, details } of prepared.meetups.values()) {
    const organizerId = members.get(source.organizerId);
    if (!organizerId) continue;
    const id = randomUUID();
    tx.insert(meetup).values({
      ...details, id, communityId, organizerId,
      createOperationKey: `virtue-crew:${source.id}`, createFingerprint: "virtue-crew-import",
      title: source.title, description: source.description ?? "", durationMinutes: source.durationMinutes,
      planningZone: source.planningTimeZone, proposalRevision: source.proposalVersion + 1,
      location: details.mode === "online" ? "" : [source.meetingSpot, source.meetingAddress].filter(Boolean).join(", "),
      meetingUrl: "", updatedAt: fixtureInstant,
    }).run();
    tx.insert(virtueCrewMeetup).values({ communityId, sourceId: source.id, meetupId: id }).run();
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

  const counts: MeetupDestinationCounts = {
    meetups: tx.select({ total: count() }).from(meetup).where(eq(meetup.communityId, communityId)).get()?.total ?? 0,
    meetupMappings: tx.select({ total: count() }).from(virtueCrewMeetup).where(eq(virtueCrewMeetup.communityId, communityId)).get()?.total ?? 0,
    meetupReplies: tx.select({ total: count() }).from(meetupRsvp).where(eq(meetupRsvp.communityId, communityId)).get()?.total ?? 0,
    meetupAttendanceNoticesDue: tx.select({ total: count() }).from(meetupRsvp)
      .where(and(eq(meetupRsvp.communityId, communityId), isNotNull(meetupRsvp.chatNoticeDueAt))).get()?.total ?? 0,
  };
  const matches = counts.meetups === prepared.meetups.size && counts.meetupMappings === prepared.meetups.size
    && counts.meetupReplies === prepared.replies.length && counts.meetupAttendanceNoticesDue === 0;
  return { counts, matches };
}
