import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { and, eq, exists, gt, isNull, notExists, or } from "drizzle-orm";
import type { NotificationSubscription } from "#contracts/notifications";
import type { Database } from "#platform/api";
import { user } from "#platform/api/schema";
import type { AppConfig } from "../config.js";
import { session } from "../db/schema/auth.js";
import { pushDevice, pushIdentity } from "../db/schema/notifications.js";
import { generatePushIdentity, validSubscription } from "./push-provider.js";

export interface DeviceAccount { id: string; sessionId: string }

export function activePushSession(db: Pick<Database, "select">, now: Date) {
  return db.select({ id: session.id }).from(session).innerJoin(user, eq(user.id, session.userId))
    .where(and(eq(session.id, pushDevice.sessionId), eq(session.userId, pushDevice.accountId),
      gt(session.expiresAt, now), eq(user.status, "active"), eq(user.emailVerified, true),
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

export class PushDevices {
  constructor(private readonly db: Database, private readonly config: AppConfig) {}

  availability() {
    return this.config.demo && !this.config.local ? "hosted-demo" : this.config.webPush ? "available" : "unavailable";
  }

  key() {
    this.requireAvailable();
    return { publicKey: readPushIdentity(this.db).publicKey };
  }

  status(account: DeviceAccount, endpoint: string) {
    this.requireAvailable();
    return { on: this.activeDevice(account, { endpoint }) !== undefined };
  }

  save(account: DeviceAccount, subscription: NotificationSubscription) {
    this.requireAvailable();
    if (!validSubscription(subscription)) throw new BadRequestException({ code: "INVALID_PUSH_SUBSCRIPTION" });
    return this.db.transaction((tx) => {
      const now = new Date();
      const active = tx.select({ id: session.id }).from(session).innerJoin(user, eq(user.id, session.userId))
        .where(and(eq(session.id, account.sessionId), eq(session.userId, account.id), gt(session.expiresAt, now), eq(user.status, "active"), eq(user.emailVerified, true))).get();
      if (!active) throw new UnauthorizedException({ code: "SIGN_IN_REQUIRED" });
      const matchingEndpoint = eq(pushDevice.endpoint, subscription.endpoint);
      tx.delete(pushDevice).where(and(matchingEndpoint, notExists(activePushSession(tx, now)))).run();
      const previous = tx.select().from(pushDevice).where(matchingEndpoint).get();
      if (previous && (previous.accountId !== account.id || previous.sessionId !== account.sessionId)) {
        throw new ConflictException({ code: "PUSH_SUBSCRIPTION_IN_USE" });
      }
      const keys = subscription.keys;
      const expiresAt = subscription.expirationTime == null ? null : new Date(subscription.expirationTime);
      if (previous && previous.accountId === account.id && previous.sessionId === account.sessionId
        && previous.p256dh === keys.p256dh && previous.auth === keys.auth) {
        tx.update(pushDevice).set({ expiresAt }).where(eq(pushDevice.id, previous.id)).run();
      } else {
        // The same session can replace its endpoint or encryption keys. Cascading deletion drops its old queued jobs.
        tx.delete(pushDevice).where(eq(pushDevice.sessionId, account.sessionId)).run();
        tx.insert(pushDevice).values({ id: randomUUID(), accountId: account.id, sessionId: account.sessionId, endpoint: subscription.endpoint, ...keys, expiresAt }).run();
      }
      return { on: true };
    }, { behavior: "immediate" });
  }

  off(account: DeviceAccount, endpoint: string) {
    this.requireAvailable();
    this.db.delete(pushDevice).where(and(eq(pushDevice.accountId, account.id), eq(pushDevice.sessionId, account.sessionId), eq(pushDevice.endpoint, endpoint))).run();
    return { on: false };
  }

  activeDevice(account: DeviceAccount, identity: { endpoint: string } | { id: string }) {
    this.requireAvailable();
    return this.db.select().from(pushDevice).where(and(
      eq(pushDevice.accountId, account.id), eq(pushDevice.sessionId, account.sessionId),
      "endpoint" in identity ? eq(pushDevice.endpoint, identity.endpoint) : eq(pushDevice.id, identity.id),
      exists(activePushSession(this.db, new Date())),
    )).get();
  }

  private requireAvailable() {
    if (this.availability() !== "available") throw new NotFoundException({ code: "PUSH_UNAVAILABLE" });
  }
}
