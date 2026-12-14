import { randomUUID } from "node:crypto";
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { and, eq, exists, gt, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { parseProjectedMeetupDate } from "#contracts/meetup";
import { activeCommunityMember, DATABASE, featureEnabled } from "#platform/api";
import type { Database } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { loadMeetupSeriesSchedule, nextMeetupSeriesSlot, projectMeetupSeries } from "./meetup-series.js";
import type { SeriesSlot } from "./meetup-series.js";
import type { Transaction } from "./meetups.service.js";
import { meetup, meetupSeries, meetupSeriesRule } from "./schema.js";

type Target = NonNullable<ReturnType<typeof parseProjectedMeetupDate>>;
type Schedule = NonNullable<ReturnType<typeof loadMeetupSeriesSchedule>>;
type MeetupRow = typeof meetup.$inferSelect;
const minute = 60_000;

export function activeSeries(tx: Transaction, communityId: string, seriesId: string) {
  const features = tx.select({
    featureSwitches: community.featureSwitches, featureAvailability: community.featureAvailability, plan: community.plan,
  }).from(meetupSeries)
    .innerJoin(membership, and(eq(membership.communityId, meetupSeries.communityId), eq(membership.id, meetupSeries.organizerId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(community, eq(community.id, meetupSeries.communityId))
    .where(and(eq(meetupSeries.communityId, communityId), eq(meetupSeries.id, seriesId), activeCommunityMember())).get();
  return features && featureEnabled(features, "meetups");
}

function missingDate() {
  return new NotFoundException({ code: "MEETUP_NOT_FOUND" });
}

function staleDate() {
  return new ConflictException({ code: "MEETUP_STALE", message: "Refresh the meetup and review the changes before trying again." });
}

function slotDetails(schedule: Schedule, slot: SeriesSlot) {
  const rule = schedule.rules.findLast(({ fromOrdinal }) => fromOrdinal <= slot.ordinal);
  if (!rule?.template) return undefined;
  return {
    ...rule.template,
    communityId: schedule.communityId, organizerId: schedule.organizerId,
    seriesId: schedule.id, seriesOrdinal: slot.ordinal, startAt: slot.startAt,
    planningZone: schedule.planningZone, durationMinutes: rule.durationMinutes,
  };
}

function saveSlot(tx: Transaction, details: NonNullable<ReturnType<typeof slotDetails>>, now: Date) {
  const { seriesId, seriesOrdinal } = details;
  const operationKey = `series:${seriesId}:${seriesOrdinal}`;
  return tx.insert(meetup).values({ ...details, id: randomUUID(), createOperationKey: operationKey,
    createFingerprint: operationKey, createdAt: now, updatedAt: now }).returning().get();
}

function projectedDate(schedule: Schedule, slot: SeriesSlot) {
  const details = slotDetails(schedule, slot);
  if (!details) return undefined;
  const id = `series:${schedule.id}:${slot.ordinal}:${slot.startAt.getTime()}:${details.durationMinutes}`;
  return { ...details, id, status: "proposed" as const, version: 1, proposalRevision: 1 };
}

export function projectedMeetupSeriesDates(schedule: Schedule, now: Date) {
  return projectMeetupSeries(schedule, now).map((slot) => projectedDate(schedule, slot)).filter((date) => date !== undefined);
}

export function savedMeetupSeriesDate(tx: Transaction, communityId: string, target: Target) {
  return tx.select().from(meetup).where(and(
    eq(meetup.communityId, communityId), eq(meetup.seriesId, target.seriesId), eq(meetup.seriesOrdinal, target.ordinal),
  )).get();
}

/** Recheck the projected time after entering the write transaction, including when another action already saved it. */
export function useMeetupSeriesDate(tx: Transaction, communityId: string, target: Target, now: Date, saved?: MeetupRow) {
  if (saved) {
    if (!activeSeries(tx, communityId, target.seriesId)) throw missingDate();
    if (target.startAt <= now || saved.status === "cancelled" || saved.startAt.getTime() !== target.startAt.getTime()
      || saved.durationMinutes !== target.durationMinutes) throw staleDate();
    return saved;
  }
  const details = projectedMeetupSeriesDate(tx, communityId, target, now);
  if (!details) throw staleDate();
  return saveSlot(tx, details, now);
}

export function projectedMeetupSeriesDate(tx: Transaction, communityId: string, target: Target, now: Date) {
  if (!activeSeries(tx, communityId, target.seriesId)) throw missingDate();
  const schedule = loadMeetupSeriesSchedule(tx, communityId, target.seriesId);
  if (!schedule) throw missingDate();
  const slot = projectMeetupSeries(schedule, now).find(({ ordinal }) => ordinal === target.ordinal);
  if (!slot || slot.startAt.getTime() !== target.startAt.getTime()
    || slot.endAt.getTime() - slot.startAt.getTime() !== target.durationMinutes * minute) return undefined;
  const details = projectedDate(schedule, slot);
  if (!details) throw missingDate();
  return details;
}

/** Keep the earliest outstanding date saved, even if an action has already saved a later one. */
export function refillMeetupSeries(tx: Transaction, communityId: string, seriesId: string, now: Date) {
  if (!activeSeries(tx, communityId, seriesId)) return;
  const schedule = loadMeetupSeriesSchedule(tx, communityId, seriesId);
  if (!schedule) return;
  const earliestSaved = tx.select({ startAt: meetup.startAt }).from(meetup).where(and(
    eq(meetup.communityId, communityId), eq(meetup.seriesId, seriesId), ne(meetup.status, "cancelled"),
    sql`${meetup.startAt} + ${meetup.durationMinutes} * ${minute} > ${now.getTime()}`,
  )).orderBy(meetup.startAt).get();
  const slot = nextMeetupSeriesSlot(schedule, now);
  if (slot && (!earliestSaved || slot.startAt < earliestSaved.startAt)) {
    const details = slotDetails(schedule, slot);
    if (details) saveSlot(tx, details, now);
  }
}

@Injectable()
export class MeetupSeriesRefill implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  onApplicationBootstrap() {
    this.refill();
    this.timer = setInterval(() => this.refill(), minute).unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private refill() {
    try {
      const withTemplate = this.db.select({ ordinal: meetupSeriesRule.fromOrdinal }).from(meetupSeriesRule)
        .where(and(eq(meetupSeriesRule.communityId, meetupSeries.communityId), eq(meetupSeriesRule.seriesId, meetupSeries.id),
          isNotNull(meetupSeriesRule.template)));
      const candidates = this.db.select({ communityId: meetupSeries.communityId, id: meetupSeries.id }).from(meetupSeries)
        .where(and(or(isNull(meetupSeries.stopBeforeOrdinal), gt(meetupSeries.stopBeforeOrdinal, meetupSeries.nextOrdinal)),
          exists(withTemplate))).all();
      for (const { communityId, id } of candidates) {
        try {
          this.db.transaction((tx) => refillMeetupSeries(tx, communityId, id, new Date()), { behavior: "immediate" });
        } catch (error) {
          console.error("A Meetup series could not refill.", error);
        }
      }
    } catch (error) {
      console.error("Meetup series refill could not start.", error);
    }
  }
}
