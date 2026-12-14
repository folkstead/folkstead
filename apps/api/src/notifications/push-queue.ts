import { randomUUID } from "node:crypto";
import type { OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { and, asc, eq, exists, gt, lt, lte, or } from "drizzle-orm";
import type { DirectMessagePush } from "#direct-messages/api";
import type { Database } from "#platform/api";
import { membership } from "#platform/api/schema";
import { chatPushEvent, dailyCheckInOccurrence, meetupPushEvent, notificationTest, pushDevice, pushJob, quickInvitePushEvent } from "../db/schema/notifications.js";
import { eligibleChatEvent } from "./chat-alert.js";
import { createCheckInForecast, eligibleDailyCheckIn, queueDailyCheckIns } from "./daily-check-in.js";
import { findMeetupAlert } from "./meetup-alert-source.js";
import { eligibleNotificationTest } from "./notification-tools.js";
import { eligibleQuickInvite } from "./quick-invite-alert.js";
import { eligibleDirectMessage } from "./direct-message-alert.js";
import { activePushSession, prunePushDevices, readPushIdentity } from "./push-devices.js";
import type { PushFocus } from "./push-focus.js";
import type { PushDelivery, PushProvider, PushResult } from "./push-provider.js";
import { timingSuppresses } from "./push-timing.js";

const maxAttempts = 4;
const leaseMs = 30_000;
const jobLifetimeMs = 3_600_000;
type Job = typeof pushJob.$inferSelect;
type Claim = { kind: "discarded" } | { kind: "claimed"; job: Job; delivery: PushDelivery };

export function queueDirectMessagePush(focus: PushFocus): DirectMessagePush {
  return (tx, reference, now) => {
    const recipient = tx.select({ accountId: membership.accountId }).from(membership)
      .where(and(eq(membership.id, reference.recipientId), eq(membership.communityId, reference.communityId))).get();
    if (!recipient?.accountId) return;
    const devices = tx.select({ id: pushDevice.id, timeZone: pushDevice.timeZone, quietFrom: pushDevice.quietFrom,
      quietUntil: pushDevice.quietUntil, pausedUntil: pushDevice.pausedUntil }).from(pushDevice)
      .where(and(eq(pushDevice.accountId, recipient.accountId), eq(pushDevice.directMessages, true), exists(activePushSession(tx, now)))).all();
    if (!devices.length) return;
    const message = eligibleDirectMessage(tx, recipient.accountId, reference.messageId, reference);
    if (!message) return;
    for (const device of devices) {
      if (timingSuppresses(device, now) || focus.focused(device.id, message.path, now)) continue;
      tx.insert(pushJob).values({ id: randomUUID(), category: "direct-message", ...reference, deviceId: device.id,
        expiresAt: new Date(now.getTime() + jobLifetimeMs), availableAt: now }).onConflictDoNothing().run();
    }
  };
}

function retryDelay(value: string | undefined, now: Date) {
  if (!value) return 0;
  return /^\d+$/.test(value) ? Number(value) * 1_000 : Math.max(0, Date.parse(value) - now.getTime()) || 0;
}

export class PushQueue implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private closed = false;
  private readonly checkInForecast = createCheckInForecast();
  private lastCheckInMinute: number | undefined;

  constructor(
    private readonly db: Database,
    private readonly focus: PushFocus,
    private readonly provider: PushProvider | undefined,
    private readonly automatic = true,
    private readonly syntheticTests = false,
  ) {}

  onApplicationBootstrap() {
    if (!this.automatic || !this.provider) return;
    const tick = () => {
      if (this.running) return;
      this.running = this.drain().catch(() => console.error("Folkstead notification delivery could not run."))
        .finally(() => { this.running = undefined; });
    };
    tick();
    this.timer = setInterval(tick, 2_000).unref();
  }

  async onModuleDestroy() {
    this.closed = true;
    clearInterval(this.timer);
    await this.running;
  }

  async drain(at?: Date) {
    if (!this.provider || this.closed) return;
    const started = at ?? new Date();
    const minute = Math.floor(started.getTime() / 60_000);
    this.focus.prune(started);
    this.db.transaction((tx) => {
      prunePushDevices(tx, started);
      tx.delete(quickInvitePushEvent).where(lte(quickInvitePushEvent.expiresAt, started)).run();
      tx.delete(chatPushEvent).where(lte(chatPushEvent.expiresAt, started)).run();
      tx.delete(meetupPushEvent).where(lte(meetupPushEvent.expiresAt, started)).run();
      tx.delete(notificationTest).where(lte(notificationTest.expiresAt, started)).run();
      tx.delete(pushJob).where(or(lte(pushJob.expiresAt, started), and(eq(pushJob.attempts, maxAttempts), lte(pushJob.availableAt, started)))).run();
      if (minute !== this.lastCheckInMinute) queueDailyCheckIns(tx, started, this.checkInForecast);
    }, { behavior: "immediate" });
    this.lastCheckInMinute = minute;
    // Use a bounded batch. A busy inbox or slow provider should leave time for other API work.
    const provider = this.provider;
    for (let count = 0; count < 20 && !this.closed; count++) {
      const next = this.claimOne(at);
      if (!next) return;
      if (next.kind === "discarded") continue;
      let result: PushResult;
      try {
        // The lease has committed. Start the provider immediately, without yielding after the eligibility check.
        result = await provider(next.delivery);
      } catch {
        result = { status: 0 };
      }
      this.finish(next.job, result, at ?? new Date());
    }
  }

  private claimOne(at?: Date): Claim | undefined {
    return this.db.transaction<Claim | undefined>((tx) => {
      const now = at ?? new Date();
      const pending = tx.select().from(pushJob).where(and(
        lte(pushJob.availableAt, now), gt(pushJob.expiresAt, now), lt(pushJob.attempts, maxAttempts),
      )).orderBy(asc(pushJob.availableAt), asc(pushJob.id)).limit(1).get();
      if (!pending) return;
      const device = tx.select().from(pushDevice).where(and(eq(pushDevice.id, pending.deviceId), exists(activePushSession(tx, now)))).get();
      const category = pending.category;
      const kind = category === "direct-message" ? undefined
        : category === "daily-check-in" || category === "quick-invite" || category === "meetup" || category === "test" ? category : "chat";
      const source = device && this.source(tx, device, pending, now);
      if (!device || !source || timingSuppresses(device, now) || timingSuppresses(device, pending.availableAt)
        || (kind !== "daily-check-in" && kind !== "test" && this.focus.focused(device.id, source.path, now))) {
        tx.delete(pushJob).where(eq(pushJob.id, pending.id)).run();
        if (kind === "chat") tx.delete(chatPushEvent).where(and(eq(chatPushEvent.id, pending.messageId), eq(chatPushEvent.deviceId, pending.deviceId))).run();
        return { kind: "discarded" };
      }
      const job = tx.update(pushJob).set({
        attempts: pending.attempts + 1, version: pending.version + 1, availableAt: new Date(now.getTime() + leaseMs),
      }).where(and(eq(pushJob.id, pending.id), eq(pushJob.version, pending.version))).returning().get();
      if (!job) return { kind: "discarded" };
      if (kind === "daily-check-in") tx.update(dailyCheckInOccurrence).set({ issued: true })
        .where(eq(dailyCheckInOccurrence.id, job.messageId)).run();
      const identity = readPushIdentity(tx);
      const ttl = Math.ceil((job.expiresAt.getTime() - now.getTime()) / 1_000);
      const { endpoint, p256dh, auth } = device;
      return { kind: "claimed", job, delivery: {
        device: { endpoint, p256dh, auth }, identity, id: job.id,
        payload: { deviceId: device.id, messageId: job.messageId, tag: job.id, timingRevision: device.timingRevision, ...(kind ? { kind } : {}) }, ttl,
      } };
    }, { behavior: "immediate" });
  }

  private source(db: Pick<Database, "select">, device: typeof pushDevice.$inferSelect, job: Job, now: Date) {
    switch (job.category) {
      case "direct-message":
        return device.directMessages && eligibleDirectMessage(db, device.accountId, job.messageId, job);
      case "quick-invite":
        return device.quickInvites && eligibleQuickInvite(db, device.accountId, job.messageId, device.id, now);
      case "meetup":
        return findMeetupAlert(db, device, job.messageId, now);
      case "daily-check-in": {
        const source = eligibleDailyCheckIn(db, device, job.messageId, now);
        return source && !source.occurrence.displayed && source.occurrence.communityId === job.communityId
          && source.occurrence.recipientId === job.recipientId && source;
      }
      case "test": {
        const source = this.syntheticTests && eligibleNotificationTest(db, device, job.messageId, now);
        return source && !source.displayed && source.alert;
      }
      default:
        return eligibleChatEvent(db, device, job.messageId, now, job);
    }
  }

  private finish(job: Job, { status, retryAfter }: PushResult, now: Date) {
    const lease = and(eq(pushJob.id, job.id), eq(pushJob.version, job.version));
    this.db.transaction((tx) => {
      if (status === 404 || status === 410) {
        const claimed = tx.delete(pushJob).where(lease).returning({ deviceId: pushJob.deviceId }).get();
        if (claimed) tx.delete(pushDevice).where(eq(pushDevice.id, claimed.deviceId)).run();
        return;
      }
      const delay = Math.max(15_000 * 2 ** (job.attempts - 1), retryDelay(retryAfter, now));
      const next = new Date(now.getTime() + delay);
      if ((status === 0 || status === 408 || status === 429 || status >= 500) && job.attempts < maxAttempts && next < job.expiresAt) {
        tx.update(pushJob).set({ availableAt: next }).where(lease).run();
        return;
      }
      tx.delete(pushJob).where(lease).run();
    }, { behavior: "immediate" });
  }
}
