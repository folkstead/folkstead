import { randomUUID } from "node:crypto";
import { and, eq, exists, gt, isNull, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { isQuickInviteNotificationPath } from "#contracts/notification-path";
import { effectiveNotificationDetail } from "#contracts/notifications";
import { blockedMemberIds } from "#direct-messages/api";
import { quickInvite, quickInviteInterest, attendanceShown } from "#meetups/api";
import type { QuickInviteAlerts } from "#meetups/api";
import { activeCommunityMember, activePlatformAccount, featureEnabled } from "#platform/api";
import type { Database } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { notificationLimit, notificationPreference, pushDevice, pushJob, quickInvitePushEvent } from "../db/schema/notifications.js";
import { activePushSession } from "./push-devices.js";
import type { PushFocus } from "./push-focus.js";
import { timingSuppresses } from "./push-timing.js";

type Reader = Pick<Database, "select">;
const actor = alias(membership, "invite_push_actor");
const actorAccount = alias(user, "invite_push_actor_account");
const oneHour = 60 * 60 * 1_000;

function interested(db: Reader, communityId: string, inviteId: string, memberId: string) {
  return db.select({ id: quickInviteInterest.memberId }).from(quickInviteInterest)
    .where(and(eq(quickInviteInterest.communityId, communityId), eq(quickInviteInterest.inviteId, inviteId),
      eq(quickInviteInterest.memberId, memberId))).get() !== undefined;
}

export function eligibleQuickInvite(db: Reader, accountId: string, eventId: string, deviceId: string, now: Date) {
  const row = db.select({
    event: quickInvitePushEvent, invite: quickInvite, community, name: actor.displayName,
    detail: notificationPreference.detail, limit: notificationLimit.detail,
  }).from(quickInvitePushEvent)
    .innerJoin(quickInvite, and(eq(quickInvite.communityId, quickInvitePushEvent.communityId), eq(quickInvite.id, quickInvitePushEvent.inviteId)))
    .innerJoin(community, eq(community.id, quickInvite.communityId))
    .innerJoin(membership, and(eq(membership.communityId, community.id), eq(membership.id, quickInvitePushEvent.recipientId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(actor, and(eq(actor.communityId, community.id), eq(actor.id, quickInvitePushEvent.actorId)))
    .innerJoin(actorAccount, eq(actorAccount.id, actor.accountId))
    .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
    .leftJoin(notificationLimit, eq(notificationLimit.communityId, community.id))
    .where(and(eq(quickInvitePushEvent.id, eventId), eq(quickInvitePushEvent.deviceId, deviceId), gt(quickInvitePushEvent.expiresAt, now),
      eq(membership.accountId, accountId), activeCommunityMember(),
      eq(actor.status, "active"), activePlatformAccount(actorAccount),
      or(isNull(notificationPreference.muted), eq(notificationPreference.muted, false)))).get();
  if (!row || !featureEnabled(row.community, "meetups")) return;
  const { event, invite } = row;
  const { communityId, actorId, recipientId, kind } = event;
  if (blockedMemberIds(db, communityId, recipientId).has(actorId)) return;
  if (kind === "cancelled" ? invite.cancelledAt === null : invite.cancelledAt !== null || invite.startAt <= now) return;
  if (kind === "updated" && invite.version !== event.inviteVersion) return;
  if ((kind === "updated" || kind === "cancelled") && !interested(db, communityId, invite.id, recipientId)) return;
  const interestEvent = kind === "interested" || kind === "withdrawn";
  if (interestEvent && interested(db, communityId, invite.id, actorId) !== (kind === "interested")) return;
  const anonymous = interestEvent && (!featureEnabled(row.community, "attendee-names") || !attendanceShown(db, communityId, actorId));
  const path = `/c/${row.community.slug}/meetups/quick-invites/${invite.id}`;
  if (!isQuickInviteNotificationPath(path)) return;
  return { row, path, anonymous };
}

export function quickInviteAlert({ row, path, anonymous }: NonNullable<ReturnType<typeof eligibleQuickInvite>>) {
  const detail = effectiveNotificationDetail(row.detail ?? "full", row.limit ?? "full");
  if (detail === "private") return { path, title: "Folkstead", body: "New activity" };
  const name = anonymous ? "A member" : row.name;
  const phrases = {
    posted: `${name} posted a quick invite`,
    interested: `${name} is interested in your quick invite`,
    withdrawn: `${name} withdrew interest in your quick invite`,
    updated: `${name} updated a quick invite`,
    cancelled: `${name} cancelled a quick invite`,
  };
  const phrase = phrases[row.event.kind];
  return { path, title: row.community.name, body: detail === "full" ? phrase + " · " + row.invite.title : phrase };
}

/** Enqueue references only, in the same transaction as the invite change. Opt-in and community eligibility remain per device/member. */
export function queueQuickInvitePush(focus: PushFocus): QuickInviteAlerts {
  return (tx, { communityId, inviteId, actorId, kind, now }) => {
    const invite = tx.select().from(quickInvite).where(and(eq(quickInvite.communityId, communityId), eq(quickInvite.id, inviteId))).get();
    if (!invite) return;
    const interestEvent = kind === "interested" || kind === "withdrawn";
    if (interestEvent) {
      tx.delete(quickInvitePushEvent).where(and(eq(quickInvitePushEvent.communityId, communityId),
        eq(quickInvitePushEvent.inviteId, inviteId), eq(quickInvitePushEvent.actorId, actorId),
        or(eq(quickInvitePushEvent.kind, "interested"), eq(quickInvitePushEvent.kind, "withdrawn")))).run();
    }
    const expiresAt = new Date(Math.min(now.getTime() + oneHour, kind === "cancelled" ? Infinity : invite.startAt.getTime()));
    const relevant = interestEvent ? eq(membership.id, invite.organizerId) : kind === "posted" ? undefined : exists(
      tx.select({ id: quickInviteInterest.memberId }).from(quickInviteInterest)
        .where(and(eq(quickInviteInterest.communityId, communityId), eq(quickInviteInterest.inviteId, inviteId),
          eq(quickInviteInterest.memberId, membership.id))),
    );
    const recipients = tx.select({
      id: membership.id, accountId: membership.accountId, deviceId: pushDevice.id, timeZone: pushDevice.timeZone,
      quietFrom: pushDevice.quietFrom, quietUntil: pushDevice.quietUntil, pausedUntil: pushDevice.pausedUntil,
    })
      .from(pushDevice)
      .innerJoin(membership, eq(membership.accountId, pushDevice.accountId))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(eq(membership.communityId, communityId), ne(membership.id, actorId), relevant,
        activeCommunityMember(), eq(pushDevice.quickInvites, true), exists(activePushSession(tx, now)))).all();
    for (const recipient of recipients) {
      if (timingSuppresses(recipient, now)) continue;
      const id = randomUUID();
      const event = { id, communityId, inviteId, actorId, recipientId: recipient.id, deviceId: recipient.deviceId, kind, expiresAt, inviteVersion: invite.version };
      tx.insert(quickInvitePushEvent).values(event).run();
      const source = eligibleQuickInvite(tx, recipient.accountId, id, recipient.deviceId, now);
      if (!source || focus.focused(recipient.deviceId, source.path, now)) {
        tx.delete(quickInvitePushEvent).where(eq(quickInvitePushEvent.id, id)).run();
        continue;
      }
      tx.insert(pushJob).values({ id: randomUUID(), category: "quick-invite", communityId, recipientId: recipient.id, actorId,
        messageId: id, deviceId: recipient.deviceId, expiresAt, availableAt: now }).run();
    }
  };
}
