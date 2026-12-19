import { randomUUID } from "node:crypto";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, exists, gt, isNull, lte, or } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { canAdminister } from "#contracts/community";
import { isCommunityHomeNotificationPath } from "#contracts/notification-path";
import { effectiveNotificationDetail } from "#contracts/notifications";
import type { NotificationCategories } from "#contracts/notifications";
import { activeCommunityMember, activePlatformAccount, DATABASE, featureEnabled, MembershipGuard } from "#platform/api";
import type { Database, FeatureRow, MemberAccessStatusSource } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { dailyCheckIn, notificationLimit, notificationPreference, notificationPrompt, notificationTest, pushDevice, pushJob } from "../db/schema/notifications.js";
import { activePushSession, PushDevices } from "./push-devices.js";
import type { DeviceAccount } from "./push-devices.js";
import { timingSuppresses } from "./push-timing.js";

const weekMs = 7 * 24 * 60 * 60 * 1_000;
const testLifetimeMs = 60 * 60 * 1_000;
type Reader = Pick<Database, "select">;
type Device = typeof pushDevice.$inferSelect;
type Community = FeatureRow & { id: string };
const actor = alias(membership, "test_actor");
const actorAccount = alias(user, "test_actor_account");

const recipientSettings = {
  muted: notificationPreference.muted, chatMuted: notificationPreference.chatMuted,
  announcementsMuted: notificationPreference.announcementsMuted, checkInEnabledSince: dailyCheckIn.enabledSince,
};
const deviceCategories = {
  directMessages: pushDevice.directMessages, quickInvites: pushDevice.quickInvites, communityChat: pushDevice.communityChat,
  announcements: pushDevice.announcements, reactions: pushDevice.reactions, meetupInvitations: pushDevice.meetupInvitations,
  meetupChanges: pushDevice.meetupChanges, meetupReplies: pushDevice.meetupReplies, meetupReminders: pushDevice.meetupReminders,
  checkInFirst: pushDevice.checkInFirst, checkInSecond: pushDevice.checkInSecond, checkInSince: pushDevice.checkInSince,
};
type RecipientSettings = { muted: boolean | null; chatMuted: boolean | null; announcementsMuted: boolean | null; checkInEnabledSince: Date | null };
type CategoryDevice = Pick<Device, keyof typeof deviceCategories | "timeZone">;

function availableCategories(current: Community, settings: RecipientSettings, now: Date) {
  const categories: Array<keyof NotificationCategories | "checkIn"> = [];
  if (settings.muted) return categories;
  const direct = featureEnabled(current, "direct-messages");
  const chat = !settings.chatMuted && featureEnabled(current, "chat");
  const announcements = !settings.announcementsMuted && featureEnabled(current, "announcements");
  if (direct) categories.push("directMessages");
  if (chat) categories.push("communityChat");
  if (announcements) categories.push("announcements");
  if (direct || chat || announcements) categories.push("reactions");
  if (featureEnabled(current, "meetups")) categories.push("quickInvites", "meetupInvitations", "meetupChanges", "meetupReplies", "meetupReminders");
  if (settings.checkInEnabledSince && settings.checkInEnabledSince <= now) categories.push("checkIn");
  return categories;
}

function optedIn(device: CategoryDevice, current: Community, settings: RecipientSettings, now: Date) {
  return availableCategories(current, settings, now).some((category) => category === "checkIn"
    ? Boolean(device.timeZone && device.checkInFirst && device.checkInSecond && device.checkInSince && device.checkInSince <= now)
    : device[category]);
}

function reachableDevices(db: Reader, current: Community, now: Date, memberId?: string) {
  return db.select({
    member: { id: membership.id, displayName: membership.displayName, accessVersion: membership.accessVersion },
    device: { id: pushDevice.id, timeZone: pushDevice.timeZone, quietFrom: pushDevice.quietFrom, quietUntil: pushDevice.quietUntil,
      pausedUntil: pushDevice.pausedUntil, timingRevision: pushDevice.timingRevision, ...deviceCategories },
    ...recipientSettings,
  }).from(membership)
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(pushDevice, eq(pushDevice.accountId, membership.accountId))
    .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
    .leftJoin(dailyCheckIn, eq(dailyCheckIn.communityId, membership.communityId))
    .where(and(eq(membership.communityId, current.id), memberId === undefined ? undefined : eq(membership.id, memberId),
      activeCommunityMember(), exists(activePushSession(db, now)),
      or(isNull(notificationPreference.muted), eq(notificationPreference.muted, false))))
    .orderBy(asc(membership.displayName), asc(membership.id), asc(pushDevice.id)).all()
    .filter((row) => optedIn(row.device, current, row, now));
}

/**
 * Whether the community can notify each member, for Member Access. Unlike {@link NotificationTools.reachability}, it leaves out
 * quiet hours and pauses: an answer that changed with them would show admins a member's private timing. A suspended member gets no
 * notifications from the community, so they are not reachable.
 */
export function notificationsAccessStatus(devices: Pick<PushDevices, "availability">): MemberAccessStatusSource {
  return {
    statuses(db, { community: current, subjectIds, now }) {
      if (devices.availability() !== "available") return new Map();
      const reachable = new Set(reachableDevices(db, current, now).map(({ member }) => member.id));
      return new Map(subjectIds.map((id) => [id, { notificationsStatus: reachable.has(id) ? "reachable" : "not-reachable" }]));
    },
  };
}

export function eligibleNotificationTest(db: Reader, device: Device, id: string, now: Date) {
  const row = db.select({ event: notificationTest, current: community, actorRole: actor.role,
    detail: notificationPreference.detail, limit: notificationLimit.detail, ...recipientSettings })
    .from(notificationTest)
    .innerJoin(community, eq(community.id, notificationTest.communityId))
    .innerJoin(membership, and(eq(membership.communityId, community.id), eq(membership.id, notificationTest.recipientId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(actor, and(eq(actor.communityId, community.id), eq(actor.id, notificationTest.actorId)))
    .innerJoin(actorAccount, eq(actorAccount.id, actor.accountId))
    .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
    .leftJoin(notificationLimit, eq(notificationLimit.communityId, community.id))
    .leftJoin(dailyCheckIn, eq(dailyCheckIn.communityId, community.id))
    .where(and(eq(notificationTest.id, id), eq(notificationTest.deviceId, device.id), gt(notificationTest.expiresAt, now),
      eq(notificationTest.timingRevision, device.timingRevision), eq(membership.accountId, device.accountId), activeCommunityMember(),
      eq(membership.accessVersion, notificationTest.recipientVersion), eq(actor.accessVersion, notificationTest.actorVersion),
      eq(actor.status, "active"), activePlatformAccount(actorAccount),
      or(isNull(notificationPreference.muted), eq(notificationPreference.muted, false)))).get();
  if (!row || !canAdminister(row.actorRole)) return;
  const { current } = row;
  if (!optedIn(device, current, row, now)) return;
  const path = `/c/${current.slug}/home`;
  if (!isCommunityHomeNotificationPath(path)) return;
  const detail = effectiveNotificationDetail(row.detail ?? "full", row.limit ?? "full");
  return {
    displayed: row.event.displayedAt !== null,
    alert: detail === "private" ? { path, title: "Folkstead", body: "New activity" }
      : { path, title: current.name, body: "Test notification" },
  };
}

function missingTest() {
  return new NotFoundException({ code: "NOTIFICATION_NOT_FOUND" });
}

@Injectable()
export class NotificationTools {
  constructor(@Inject(DATABASE) private readonly db: Database, @Inject(MembershipGuard) private readonly access: MembershipGuard,
    @Inject(PushDevices) private readonly devices: PushDevices) {}

  claimPrompt(accountId: string, communityId: string) {
    return this.db.transaction((tx) => {
      const { community: current, membership: member } = this.access.require(accountId, communityId);
      const now = new Date();
      if (this.devices.availability() !== "available") return { show: false };
      const settings = tx.select(recipientSettings).from(membership)
        .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
        .leftJoin(dailyCheckIn, eq(dailyCheckIn.communityId, membership.communityId))
        .where(eq(membership.id, member.id)).get();
      if (!settings || !availableCategories(current, settings, now).length || reachableDevices(tx, current, now, member.id).length) return { show: false };
      const claimed = tx.insert(notificationPrompt).values({ memberId: member.id, claimedAt: now }).onConflictDoUpdate({
        target: notificationPrompt.memberId, set: { claimedAt: now }, setWhere: lte(notificationPrompt.claimedAt, new Date(now.getTime() - weekMs)),
      }).returning({ id: notificationPrompt.memberId }).get();
      return { show: Boolean(claimed) };
    }, { behavior: "immediate" });
  }

  /** Whether a member has chosen this community's notification settings, or already gets its alerts on one of their devices. */
  configured(db: Reader, current: Community, memberId: string) {
    const chosen = db.select({ id: notificationPreference.membershipId }).from(notificationPreference).where(eq(notificationPreference.membershipId, memberId)).get();
    return chosen !== undefined || (this.devices.availability() === "available" && reachableDevices(db, current, new Date(), memberId).length > 0);
  }

  reachability(accountId: string, communityId: string) {
    return this.db.transaction((tx) => {
      const { community: current } = this.access.require(accountId, communityId, "admin");
      const availability = this.devices.syntheticTests() ? "synthetic" : this.devices.availability();
      const now = new Date();
      const members = new Map<string, { id: string; name: string }>();
      if (availability === "synthetic" || availability === "available") {
        for (const { member, device } of reachableDevices(tx, current, now)) {
          if (!timingSuppresses(device, now)) members.set(member.id, { id: member.id, name: member.displayName });
        }
      }
      return { availability, members: [...members.values()] };
    });
  }

  queueTest(accountId: string, communityId: string, memberId: string) {
    return this.db.transaction((tx) => {
      const { community: current, membership: sender } = this.access.require(accountId, communityId, "admin");
      if (!this.devices.syntheticTests()) throw missingTest();
      const now = new Date();
      const recipient = tx.select({ id: membership.id }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
        .where(and(eq(membership.communityId, current.id), eq(membership.id, memberId), activeCommunityMember())).get();
      if (!recipient) throw missingTest();
      const selected = reachableDevices(tx, current, now, recipient.id).find(({ device }) => !timingSuppresses(device, now));
      if (!selected) return { status: "unreachable" };
      const { device, member } = selected;
      const expiresAt = new Date(now.getTime() + testLifetimeMs);
      const event = { id: randomUUID(), communityId, recipientId: member.id, actorId: sender.id, actorVersion: sender.accessVersion,
        recipientVersion: member.accessVersion, deviceId: device.id, timingRevision: device.timingRevision, expiresAt, displayedAt: null };
      const created = tx.insert(notificationTest).values(event).onConflictDoUpdate({ target: notificationTest.recipientId,
        set: event, setWhere: lte(notificationTest.expiresAt, now) }).returning({ id: notificationTest.id }).get();
      if (!created) return { status: "recent" };
      tx.insert(pushJob).values({ id: randomUUID(), category: "test", communityId, recipientId: member.id, actorId: sender.id,
        deviceId: device.id, messageId: created.id, expiresAt, availableAt: now }).run();
      return { status: "queued" };
    }, { behavior: "immediate" });
  }

  testAlert(account: DeviceAccount, deviceId: string, id: string, display: boolean, timingRevision?: number, timeZone?: string) {
    if (!this.devices.syntheticTests()) throw missingTest();
    return this.db.transaction((tx) => {
      const now = new Date();
      const device = this.devices.lookup(account, deviceId, now, timingRevision, timeZone);
      if (!device) throw missingTest();
      const source = eligibleNotificationTest(tx, device, id, now);
      if (!source || (display ? source.displayed : !source.displayed)) throw missingTest();
      if (display) {
        const claimed = tx.update(notificationTest).set({ displayedAt: now })
          .where(and(eq(notificationTest.id, id), isNull(notificationTest.displayedAt))).returning({ id: notificationTest.id }).get();
        if (!claimed) throw missingTest();
      }
      return source.alert;
    }, { behavior: "immediate" });
  }
}
