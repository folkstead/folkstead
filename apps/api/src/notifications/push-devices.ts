import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { and, eq, exists, gt, inArray, isNull, lte, notExists, or } from "drizzle-orm";
import { chatPushCategories, defaultMeetupReminderMinutes, noNotificationCategories } from "#contracts/notifications";
import type { NotificationDeviceStatus, NotificationSubscription, NotificationTimingUpdate } from "#contracts/notifications";
import { activePlatformAccount } from "#platform/api";
import type { Database } from "#platform/api";
import { user } from "#platform/api/schema";
import type { AppConfig } from "../config.js";
import { session } from "../db/schema/auth.js";
import { chatPushEvent, pushDevice, pushIdentity, pushJob, quickInvitePushEvent } from "../db/schema/notifications.js";
import { chatDeviceCategory, deleteChatEvents } from "./chat-push-events.js";
import { generatePushIdentity, validSubscription } from "./push-provider.js";
import { deviceTiming, quietHoursAt, timingSuppresses } from "./push-timing.js";
import { updateMeetupDeviceEvents } from "./meetup-push.js";

export interface DeviceAccount { id: string; sessionId: string }
type Device = typeof pushDevice.$inferSelect;
type Timing = Pick<Device, "timeZone" | "quietFrom" | "quietUntil" | "pausedUntil" | "timingRevision">;
type CheckInSchedule = Pick<Device, "checkInFirst" | "checkInSecond" | "checkInSince">;
type DeviceIdentity = { endpoint: string } | { id: string };
const hourMs = 3_600_000;

export function activePushSession(db: Pick<Database, "select">, now: Date) {
  return db.select({ id: session.id }).from(session).innerJoin(user, eq(user.id, session.userId))
    .where(and(eq(session.id, pushDevice.sessionId), eq(session.userId, pushDevice.accountId),
      gt(session.expiresAt, now), activePlatformAccount(),
      or(isNull(pushDevice.expiresAt), gt(pushDevice.expiresAt, now))));
}

export function prunePushDevices(db: Pick<Database, "delete" | "select">, now: Date) {
  db.delete(pushDevice).where(notExists(activePushSession(db, now))).run();
}

export function readPushIdentity(db: Pick<Database, "insert" | "select">) {
  const read = () => db.select({ publicKey: pushIdentity.publicKey, privateKey: pushIdentity.privateKey })
    .from(pushIdentity).where(eq(pushIdentity.id, 1)).get();
  const saved = read();
  if (saved) return saved;
  const keys = generatePushIdentity();
  db.insert(pushIdentity).values({ id: 1, ...keys }).onConflictDoNothing().run();
  const current = read();
  if (!current) throw new Error("Web Push identity could not be saved");
  return current;
}

function findDevice(db: Pick<Database, "select">, account: DeviceAccount, identity: DeviceIdentity, now: Date) {
  return db.select().from(pushDevice).where(and(
    eq(pushDevice.accountId, account.id), eq(pushDevice.sessionId, account.sessionId),
    "endpoint" in identity ? eq(pushDevice.endpoint, identity.endpoint) : eq(pushDevice.id, identity.id),
    exists(activePushSession(db, now)),
  )).get();
}

function updateTiming(db: Pick<Database, "select" | "update" | "delete">, device: Device, change: Partial<Timing>, now: Date) {
  const next = { ...device, ...change };
  const quietChanged = device.quietFrom !== next.quietFrom || device.quietUntil !== next.quietUntil
    || (next.quietFrom !== null && device.timeZone !== next.timeZone);
  if (quietChanged || device.pausedUntil?.getTime() !== next.pausedUntil?.getTime()) {
    next.timingRevision++;
    // Due jobs and leases use both schedules. A timing change must not revive a discarded alert.
    const pending = db.select({ id: pushJob.id, due: pushJob.availableAt }).from(pushJob).where(and(
      eq(pushJob.deviceId, device.id), or(lte(pushJob.availableAt, now), gt(pushJob.attempts, 0)),
    )).all();
    const quietNow = timingSuppresses(device, now) || timingSuppresses(next, now);
    const suppressed = quietNow ? pending : pending.filter(({ due }) => due <= now && (timingSuppresses(device, due) || timingSuppresses(next, due)));
    if (suppressed.length) db.delete(pushJob).where(inArray(pushJob.id, suppressed.map(({ id }) => id))).run();
  }
  if (next.checkInSince && (next.timingRevision !== device.timingRevision || next.timeZone !== device.timeZone)) next.checkInSince = now;
  db.update(pushDevice).set({ ...change, timingRevision: next.timingRevision, checkInSince: next.checkInSince }).where(eq(pushDevice.id, device.id)).run();
  return next;
}

function deviceStatus(device: Device, now: Date): NotificationDeviceStatus {
  const { checkInFirst, checkInSecond } = device;
  return { on: true, timing: deviceTiming(device, now), checkInTimes: checkInFirst && checkInSecond ? [checkInFirst, checkInSecond] : null };
}

function checkInSchedule(subscription: NotificationSubscription, before: Device | undefined, now: Date): CheckInSchedule {
  const { checkInTimes } = subscription;
  const timeZone = subscription.timeZone ?? before?.timeZone;
  if (checkInTimes === undefined) return {
    checkInFirst: before?.checkInFirst ?? null, checkInSecond: before?.checkInSecond ?? null,
    checkInSince: before?.checkInSince && before.timeZone !== timeZone ? now : before?.checkInSince ?? null,
  };
  if (!checkInTimes) return { checkInFirst: null, checkInSecond: null, checkInSince: null };
  const [checkInFirst, checkInSecond] = checkInTimes;
  if (!timeZone) throw new BadRequestException({ code: "CHECK_IN_TIME_ZONE_REQUIRED" });
  const same = checkInFirst === before?.checkInFirst && checkInSecond === before?.checkInSecond && timeZone === before.timeZone;
  return { checkInFirst, checkInSecond, checkInSince: same ? before.checkInSince : now };
}

export class PushDevices {
  constructor(private readonly db: Database, private readonly config: AppConfig) {}

  availability() {
    return this.config.demo && !this.config.local ? "hosted-demo" : this.config.webPush ? "available" : "unavailable";
  }

  syntheticTests() {
    return this.config.local && this.config.webPush === "synthetic";
  }

  key() {
    this.requireAvailable();
    return { publicKey: readPushIdentity(this.db).publicKey };
  }

  status(account: DeviceAccount, endpoint: string, timeZone?: string): NotificationDeviceStatus {
    this.requireAvailable();
    const device = findDevice(this.db, account, { endpoint }, new Date());
    if (!device) return { on: false };
    if (!timeZone || device.timeZone === timeZone) return deviceStatus(device, new Date());
    return this.db.transaction<NotificationDeviceStatus>((tx) => {
      const now = new Date();
      const current = findDevice(tx, account, { endpoint }, now);
      if (!current) return { on: false };
      return deviceStatus(updateTiming(tx, current, { timeZone }, now), now);
    }, { behavior: "immediate" });
  }

  setTiming(account: DeviceAccount, { endpoint, timeZone, quietHours, pauseHours }: NotificationTimingUpdate) {
    this.requireAvailable();
    return this.db.transaction((tx) => {
      const now = new Date();
      const device = findDevice(tx, account, { endpoint }, now);
      if (!device) throw new NotFoundException({ code: "PUSH_DEVICE_NOT_FOUND" });
      const change: Partial<Timing> = { timeZone };
      if (quietHours !== undefined) {
        change.quietFrom = quietHours?.from ?? null;
        change.quietUntil = quietHours?.until ?? null;
      }
      if (pauseHours !== undefined) change.pausedUntil = pauseHours === null ? null : new Date(now.getTime() + pauseHours * hourMs);
      return deviceTiming(updateTiming(tx, device, change, now), now);
    }, { behavior: "immediate" });
  }

  categories(account: DeviceAccount) {
    this.requireAvailable();
    const row = this.db.select({ directMessages: pushDevice.directMessages, quickInvites: pushDevice.quickInvites,
      communityChat: pushDevice.communityChat, announcements: pushDevice.announcements, reactions: pushDevice.reactions,
      meetupInvitations: pushDevice.meetupInvitations, meetupChanges: pushDevice.meetupChanges,
      meetupReplies: pushDevice.meetupReplies, meetupReminders: pushDevice.meetupReminders, meetupReminderMinutes: pushDevice.meetupReminderMinutes })
      .from(pushDevice).where(and(eq(pushDevice.accountId, account.id), eq(pushDevice.sessionId, account.sessionId),
        exists(activePushSession(this.db, new Date())))).get();
    return row ?? { ...noNotificationCategories, meetupReminderMinutes: defaultMeetupReminderMinutes };
  }

  save(account: DeviceAccount, subscription: NotificationSubscription) {
    this.requireAvailable();
    if (!validSubscription(subscription)) throw new BadRequestException({ code: "INVALID_PUSH_SUBSCRIPTION" });
    return this.db.transaction((tx) => {
      const now = new Date();
      const active = tx.select({ id: session.id }).from(session).innerJoin(user, eq(user.id, session.userId))
        .where(and(eq(session.id, account.sessionId), eq(session.userId, account.id), gt(session.expiresAt, now), activePlatformAccount())).get();
      if (!active) throw new UnauthorizedException({ code: "SIGN_IN_REQUIRED" });
      const matchingEndpoint = eq(pushDevice.endpoint, subscription.endpoint);
      tx.delete(pushDevice).where(and(matchingEndpoint, notExists(activePushSession(tx, now)))).run();
      const previous = tx.select().from(pushDevice).where(matchingEndpoint).get();
      if (previous && (previous.accountId !== account.id || previous.sessionId !== account.sessionId)) {
        throw new ConflictException({ code: "PUSH_SUBSCRIPTION_IN_USE" });
      }
      const keys = subscription.keys;
      const categories = subscription.categories;
      const { meetupReminderMinutes } = subscription;
      const expiresAt = subscription.expirationTime == null ? null : new Date(subscription.expirationTime);
      if (previous && previous.accountId === account.id && previous.sessionId === account.sessionId
        && previous.p256dh === keys.p256dh && previous.auth === keys.auth) {
        const current = subscription.timeZone && subscription.timeZone !== previous.timeZone
          ? updateTiming(tx, previous, { timeZone: subscription.timeZone }, now) : previous;
        const next = tx.update(pushDevice).set({ expiresAt, ...categories, meetupReminderMinutes, ...checkInSchedule(subscription, current, now) })
          .where(eq(pushDevice.id, previous.id)).returning().get();
        if (!next) throw new NotFoundException({ code: "PUSH_DEVICE_NOT_FOUND" });
        updateMeetupDeviceEvents(tx, next, previous, now);
        if (categories?.directMessages === false) tx.delete(pushJob).where(and(eq(pushJob.deviceId, previous.id), eq(pushJob.category, "direct-message"))).run();
        if (categories?.quickInvites === false) {
          tx.delete(pushJob).where(and(eq(pushJob.deviceId, previous.id), eq(pushJob.category, "quick-invite"))).run();
          tx.delete(quickInvitePushEvent).where(eq(quickInvitePushEvent.deviceId, previous.id)).run();
        }
        const disabledChat = chatPushCategories.filter((category) => categories?.[chatDeviceCategory[category]] === false);
        if (disabledChat.length) deleteChatEvents(tx, eq(chatPushEvent.deviceId, previous.id), inArray(chatPushEvent.category, disabledChat));
      } else {
        // The same session can replace its endpoint or encryption keys. Cascading deletion drops its old queued jobs.
        const sameSession = and(eq(pushDevice.sessionId, account.sessionId), eq(pushDevice.accountId, account.id));
        const replaced = tx.select().from(pushDevice).where(sameSession).get();
        tx.delete(pushDevice).where(sameSession).run();
        tx.insert(pushDevice).values({
          id: randomUUID(), accountId: account.id, sessionId: account.sessionId, endpoint: subscription.endpoint, ...keys, expiresAt,
          directMessages: categories?.directMessages ?? replaced?.directMessages ?? true,
          quickInvites: categories?.quickInvites ?? replaced?.quickInvites ?? false,
          communityChat: categories?.communityChat ?? replaced?.communityChat ?? false,
          announcements: categories?.announcements ?? replaced?.announcements ?? false,
          reactions: categories?.reactions ?? replaced?.reactions ?? false,
          meetupInvitations: categories?.meetupInvitations ?? replaced?.meetupInvitations ?? false,
          meetupChanges: categories?.meetupChanges ?? replaced?.meetupChanges ?? false,
          meetupReplies: categories?.meetupReplies ?? replaced?.meetupReplies ?? false,
          meetupReminders: categories?.meetupReminders ?? replaced?.meetupReminders ?? false,
          meetupReminderMinutes: meetupReminderMinutes ?? replaced?.meetupReminderMinutes ?? defaultMeetupReminderMinutes,
          timeZone: subscription.timeZone ?? replaced?.timeZone ?? null,
          quietFrom: replaced?.quietFrom ?? null, quietUntil: replaced?.quietUntil ?? null, pausedUntil: replaced?.pausedUntil ?? null,
          ...checkInSchedule(subscription, replaced, now),
        }).run();
      }
      return { on: true };
    }, { behavior: "immediate" });
  }

  off(account: DeviceAccount, endpoint: string) {
    this.requireAvailable();
    this.db.delete(pushDevice).where(and(eq(pushDevice.accountId, account.id), eq(pushDevice.sessionId, account.sessionId), eq(pushDevice.endpoint, endpoint))).run();
    return { on: false };
  }

  /** Whether this sign-in gets alerts on its device. */
  sessionReachable(db: Pick<Database, "select">, account: DeviceAccount) {
    return this.availability() === "available" && db.select({ id: pushDevice.id }).from(pushDevice).where(and(
      eq(pushDevice.accountId, account.id), eq(pushDevice.sessionId, account.sessionId), exists(activePushSession(db, new Date())),
    )).get() !== undefined;
  }

  activeDevice(account: DeviceAccount, identity: DeviceIdentity, now = new Date()) {
    this.requireAvailable();
    return findDevice(this.db, account, identity, now);
  }

  lookup(account: DeviceAccount, id: string, now: Date, timingRevision?: number, timeZone?: string) {
    const device = this.activeDevice(account, { id }, now);
    if (!device || device.timingRevision !== timingRevision || timingSuppresses(device, now)) return;
    if (timeZone && timeZone !== device.timeZone && quietHoursAt(device, now, timeZone)) return;
    return device;
  }

  private requireAvailable() {
    if (this.availability() !== "available") throw new NotFoundException({ code: "PUSH_UNAVAILABLE" });
  }
}
