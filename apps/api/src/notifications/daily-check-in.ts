import { randomUUID } from "node:crypto";
import { and, eq, exists, gt, isNotNull, lt, lte } from "drizzle-orm";
import { isCommunityHomeNotificationPath } from "#contracts/notification-path";
import { effectiveNotificationDetail } from "#contracts/notifications";
import { activeCommunityMember } from "#platform/api";
import type { Database } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { dailyCheckIn, dailyCheckInOccurrence, notificationLimit, notificationPreference, pushDevice, pushJob } from "../db/schema/notifications.js";
import { activePushSession } from "./push-devices.js";
import { timingSuppresses } from "./push-timing.js";

const minuteMs = 60_000;
const hourMinutes = 60;
const dayMs = 24 * hourMinutes * minuteMs;
const windowMinutes = 10;
const retentionMs = 7 * dayMs;
type Device = typeof pushDevice.$inferSelect;
type Occurrence = typeof dailyCheckInOccurrence.$inferSelect;
type Writer = Pick<Database, "select" | "insert" | "delete">;

function wallMinute(format: Intl.DateTimeFormat, at: number) {
  const parts = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, value]));
  return Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}Z`);
}

function forecastLocalMinutes(timeZone: string, hour: number) {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const earliest = (hour * hourMinutes - (windowMinutes - 1)) * minuteMs;
  const end = (hour + 1) * hourMinutes * minuteMs;
  const minutes = [];
  let previous = wallMinute(format, earliest - minuteMs);
  for (let epoch = earliest; epoch < end; epoch += minuteMs) {
    const local = wallMinute(format, epoch);
    // A spring-forward gap becomes due at the first valid minute. A repeated hour
    // can match twice and uses the same civil-date key on both passes.
    minutes.push({ start: Math.min(previous + minuteMs, local), end: local, dueAt: new Date(epoch) });
    previous = local;
  }
  return minutes;
}

/** Forecast wall minutes per zone and UTC hour. Consent and suppression are read only when due. */
export function createCheckInForecast() {
  let hour: number | undefined;
  const zones = new Map<string, ReturnType<typeof forecastLocalMinutes>>();
  return (timeZone: string, now: Date) => {
    const minute = Math.floor(now.getTime() / minuteMs);
    const nextHour = Math.floor(minute / hourMinutes);
    if (hour !== nextHour) {
      hour = nextHour;
      zones.clear();
    }
    const forecast = zones.get(timeZone) ?? forecastLocalMinutes(timeZone, hour);
    zones.set(timeZone, forecast);
    const offset = minute - nextHour * hourMinutes;
    return forecast.slice(offset, offset + windowMinutes);
  };
}

function recentSlot(minutes: ReturnType<typeof forecastLocalMinutes>, clock: string) {
  const clockMs = (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))) * minuteMs;
  for (const minute of minutes) {
    const first = Math.floor(minute.start / dayMs) * dayMs + clockMs;
    const scheduled = first < minute.start ? first + dayMs : first;
    if (scheduled <= minute.end) {
      return { localDate: new Date(scheduled).toISOString().slice(0, 10), dueAt: minute.dueAt };
    }
  }
}

export function queueDailyCheckIns(tx: Writer, now: Date, dueMinutes: ReturnType<typeof createCheckInForecast>) {
  // The lookback is ten minutes and IANA offsets can only revisit recent civil dates.
  // Keep the deduplication record longer than either bound, even after a job completes.
  tx.delete(dailyCheckInOccurrence).where(lt(dailyCheckInOccurrence.dueAt, new Date(now.getTime() - retentionMs))).run();
  const subscriptions = tx.select({
    device: pushDevice, communityId: membership.communityId, recipientId: membership.id,
    enabledSince: dailyCheckIn.enabledSince, muted: notificationPreference.muted,
  }).from(pushDevice).innerJoin(membership, eq(membership.accountId, pushDevice.accountId))
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(dailyCheckIn, eq(dailyCheckIn.communityId, membership.communityId))
    .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
    .where(and(isNotNull(pushDevice.checkInSince), isNotNull(pushDevice.timeZone),
      isNotNull(dailyCheckIn.enabledSince), activeCommunityMember(), exists(activePushSession(tx, now))))
    .all();

  for (const { device, communityId, recipientId, enabledSince, muted } of subscriptions) {
    const { timeZone, checkInFirst, checkInSecond, checkInSince } = device;
    if (!timeZone || !checkInFirst || !checkInSecond || !checkInSince || !enabledSince) continue;
    const minutes = dueMinutes(timeZone, now);
    for (const [slot, clock] of [checkInFirst, checkInSecond].entries()) {
      const time = recentSlot(minutes, clock);
      if (!time || time.dueAt < enabledSince || time.dueAt < checkInSince) continue;
      const id = randomUUID();
      const recorded = tx.insert(dailyCheckInOccurrence).values({
        id, deviceId: device.id, sessionId: device.sessionId, communityId, recipientId, slot,
        timeZone, timingRevision: device.timingRevision, ...time,
      }).onConflictDoNothing().returning({ id: dailyCheckInOccurrence.id }).get();
      if (!recorded || muted || timingSuppresses(device, time.dueAt) || timingSuppresses(device, now)) continue;
      // This is a self-reminder. The common queue's actor and recipient refer to the same membership.
      tx.insert(pushJob).values({
        id, category: "daily-check-in", communityId, recipientId, actorId: recipientId, deviceId: device.id, messageId: id,
        availableAt: now, expiresAt: new Date(time.dueAt.getTime() + windowMinutes * minuteMs),
      }).run();
    }
  }
}

export function eligibleDailyCheckIn(db: Pick<Database, "select">, device: Device, id: string, now: Date) {
  const result = db.select({
    occurrence: dailyCheckInOccurrence, config: dailyCheckIn, slug: community.slug, name: community.name,
    muted: notificationPreference.muted, detail: notificationPreference.detail, limit: notificationLimit.detail,
  }).from(dailyCheckInOccurrence)
    .innerJoin(membership, and(eq(membership.id, dailyCheckInOccurrence.recipientId), eq(membership.communityId, dailyCheckInOccurrence.communityId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(community, eq(community.id, membership.communityId))
    .innerJoin(dailyCheckIn, eq(dailyCheckIn.communityId, community.id))
    .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
    .leftJoin(notificationLimit, eq(notificationLimit.communityId, community.id))
    .where(and(eq(dailyCheckInOccurrence.id, id), eq(dailyCheckInOccurrence.sessionId, device.sessionId),
      eq(dailyCheckInOccurrence.deviceId, device.id), eq(membership.accountId, device.accountId), activeCommunityMember(),
      lte(dailyCheckInOccurrence.dueAt, now), gt(dailyCheckInOccurrence.dueAt, new Date(now.getTime() - retentionMs))))
    .get();
  if (!result || device.checkInSince === null) return;
  const { occurrence, config, slug } = result;
  const path = `/c/${slug}/home`;
  if (result.muted || config.enabledSince === null || config.enabledSince > occurrence.dueAt || device.checkInSince > occurrence.dueAt
    || occurrence.timingRevision !== device.timingRevision || occurrence.timeZone !== device.timeZone
    || timingSuppresses(device, occurrence.dueAt) || timingSuppresses(device, now) || !isCommunityHomeNotificationPath(path)) return;
  return { ...result, path };
}

export function checkInCanDisplay(occurrence: Occurrence, now: Date) {
  return occurrence.issued && !occurrence.displayed && now.getTime() - occurrence.dueAt.getTime() < windowMinutes * minuteMs;
}

export function dailyCheckInAlert({ config, path, detail, limit, name }: NonNullable<ReturnType<typeof eligibleDailyCheckIn>>) {
  const level = effectiveNotificationDetail(detail ?? "full", limit ?? "full");
  if (level === "private") return { path, title: "Folkstead", body: "New activity" };
  if (level === "names") return { path, title: name, body: "Daily check-in" };
  return { path, title: config.title, body: config.message };
}
