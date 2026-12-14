import { randomUUID } from "node:crypto";
import { and, eq, exists, gt, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { chatMessage, chatMessageReport, chatReaction, chatReadPosition } from "#chat/api";
import type { ChatPostPush } from "#chat/api";
import { messagePlainText } from "#contracts/message-markdown";
import { isFeedNotificationPath } from "#contracts/notification-path";
import { effectiveNotificationDetail, importedMessageFingerprint } from "#contracts/notifications";
import type { ChatPushCategory } from "#contracts/notifications";
import { blockedMemberIds } from "#direct-messages/api";
import type { ReactionPush } from "#messaging/api";
import { activeCommunityMember, activePlatformAccount, featureEnabled } from "#platform/api";
import type { Database } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { chatPushEvent, notificationLimit, notificationPreference, openChatWindow, pushDevice, pushJob } from "../db/schema/notifications.js";
import { chatDeviceCategory, deleteChatEvents } from "./chat-push-events.js";
import { eligibleDirectMessage } from "./direct-message-alert.js";
import { activePushSession } from "./push-devices.js";
import type { PushFocus } from "./push-focus.js";
import { timingSuppresses } from "./push-timing.js";

type Event = typeof chatPushEvent.$inferSelect;
type Reference = Pick<Event, "communityId" | "messageId" | "recipientId" | "actorId" | "place" | "category" | "emoji">;
type Transaction = Parameters<ChatPostPush>[0];
type Reader = Pick<Database, "select">;
const actor = alias(membership, "chat_push_actor");
const actorAccount = alias(user, "chat_push_actor_account");
const groupWindowMs = 10_000;
const lifetimeMs = 3_600_000;

function eligibleFeedMessage(db: Reader, accountId: string, source: Reference) {
  if (source.place === "direct") return;
  const { communityId, place, messageId, actorId, recipientId, emoji } = source;
  const reaction = source.category === "reaction";
  const muted = place === "community" ? notificationPreference.chatMuted : notificationPreference.announcementsMuted;
  const historyFloor = (memberId: string) => db.select({ floor: chatReadPosition.historyFloor }).from(chatReadPosition).where(and(
    eq(chatReadPosition.communityId, communityId), eq(chatReadPosition.feed, place), eq(chatReadPosition.memberId, memberId),
  ));
  const reported = db.select({ id: chatMessageReport.id }).from(chatMessageReport).where(and(
    eq(chatMessageReport.communityId, communityId), eq(chatMessageReport.feed, place),
    eq(chatMessageReport.messageId, messageId), eq(chatMessageReport.reporterId, recipientId),
  ));
  const reacted = emoji === null ? undefined : exists(db.select({ emoji: chatReaction.emoji }).from(chatReaction).where(and(
    eq(chatReaction.communityId, communityId), eq(chatReaction.feed, place),
    eq(chatReaction.messageId, messageId), eq(chatReaction.memberId, actorId), eq(chatReaction.emoji, emoji),
  )));
  if (reaction && !reacted) return;
  const row = db.select({
    community, from: actor.displayName, body: chatMessage.body, poll: chatMessage.poll,
    detail: notificationPreference.detail, limit: notificationLimit.detail,
  }).from(chatMessage)
    .innerJoin(community, eq(community.id, chatMessage.communityId))
    .innerJoin(membership, and(eq(membership.communityId, community.id), eq(membership.id, recipientId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(actor, and(eq(actor.communityId, community.id), eq(actor.id, actorId), ne(actor.id, membership.id)))
    .innerJoin(actorAccount, eq(actorAccount.id, actor.accountId))
    .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
    .leftJoin(notificationLimit, eq(notificationLimit.communityId, community.id))
    .where(and(eq(community.id, communityId), eq(membership.accountId, accountId), activeCommunityMember(),
      eq(actor.status, "active"), activePlatformAccount(actorAccount),
      eq(chatMessage.id, messageId), eq(chatMessage.feed, place), eq(chatMessage.authorId, reaction ? recipientId : actorId),
      isNull(chatMessage.removedAt), isNull(chatMessage.noticeKind), isNull(chatMessage.cardKind), isNull(chatMessage.dailyTipDay),
      isNull(chatMessage.dailyRoundupDay), isNull(chatMessage.meetupPhotoId), isNull(chatMessage.quickInviteId),
      ne(chatMessage.createFingerprint, importedMessageFingerprint),
      or(isNull(notificationPreference.muted), eq(notificationPreference.muted, false)),
      or(isNull(muted), eq(muted, false)), notExists(reported), reacted,
      gt(chatMessage.sequence, sql<number>`coalesce((${historyFloor(recipientId)}), 0)`),
      reaction ? gt(chatMessage.sequence, sql<number>`coalesce((${historyFloor(actorId)}), 0)`) : undefined,
    )).get();
  if (!row || !featureEnabled(row.community, "chat") || (place === "announcements" && !featureEnabled(row.community, "announcements"))) return;
  if (reaction && blockedMemberIds(db, communityId, recipientId).has(actorId)) return;
  const path = `/c/${row.community.slug}/chat${place === "announcements" ? "/announcements" : ""}`;
  if (isFeedNotificationPath(path)) return { row, path };
}

function eligibleChatSource(db: Reader, accountId: string, source: Reference) {
  if (source.place !== "direct") return eligibleFeedMessage(db, accountId, source);
  if (source.category !== "reaction" || source.emoji === null) return;
  return eligibleDirectMessage(db, accountId, source.messageId, source, source.emoji);
}

export function eligibleChatEvent(db: Reader, device: typeof pushDevice.$inferSelect, eventId: string, now: Date,
  job?: Pick<typeof pushJob.$inferSelect, "communityId" | "recipientId" | "actorId" | "category">) {
  const event = db.select().from(chatPushEvent).where(and(
    eq(chatPushEvent.id, eventId), eq(chatPushEvent.deviceId, device.id), gt(chatPushEvent.expiresAt, now),
    eq(chatPushEvent.timingRevision, device.timingRevision),
    job ? and(eq(chatPushEvent.communityId, job.communityId), eq(chatPushEvent.recipientId, job.recipientId),
      eq(chatPushEvent.actorId, job.actorId)) : undefined,
  )).get();
  if (!event || (job && job.category !== event.category) || !device[chatDeviceCategory[event.category]]) return;
  const source = eligibleChatSource(db, device.accountId, event);
  if (source) return { ...source, event };
}

export function chatAlert({ row, path, event }: NonNullable<ReturnType<typeof eligibleChatEvent>>) {
  const detail = effectiveNotificationDetail(row.detail ?? "full", row.limit ?? "full");
  if (detail === "private") return { path, title: "Folkstead", body: "New activity" };
  const title = row.community.name;
  if (event.category === "reaction") {
    const icons = { like: "👍", love: "❤️", laugh: "😂", celebrate: "🎉", surprised: "😮", "folded-hands": "🙏" };
    const emoji = detail === "full" && event.emoji ? ` ${icons[event.emoji]}` : "";
    return { path, title, body: `${row.from} reacted${emoji} to your message` };
  }
  const preview = detail === "full" && row.body && !("poll" in row && row.poll)
    ? Array.from(messagePlainText(row.body)).slice(0, 160).join("") : "";
  const label = event.category === "announcements" ? "announcement" : "message";
  return { path, title, body: preview ? `${row.from}: ${preview}` : `New ${label} from ${row.from}` };
}

function enqueue(
  tx: Transaction, source: Reference, device: typeof pushDevice.$inferSelect,
  focus: PushFocus, now: Date,
) {
  if (timingSuppresses(device, now)) return;
  const current = eligibleChatSource(tx, device.accountId, source);
  if (!current || focus.focused(device.id, current.path, now)) return;

  const availableAt = new Date(now.getTime() + (source.category === "community-chat" ? groupWindowMs : 0));
  const expiresAt = new Date(availableAt.getTime() + lifetimeMs);
  const job = tx.insert(pushJob).values({
    id: randomUUID(), category: source.category, communityId: source.communityId, actorId: source.actorId, recipientId: source.recipientId,
    deviceId: device.id, messageId: randomUUID(), availableAt, expiresAt,
  });
  // A new eligible post in an unclaimed window replaces the reference while keeping the first deadline.
  const currentWindow = exists(tx.select({ id: chatPushEvent.id }).from(chatPushEvent).where(and(
    eq(chatPushEvent.id, pushJob.messageId), eq(chatPushEvent.timingRevision, device.timingRevision), gt(chatPushEvent.expiresAt, now),
  )));
  const queued = (source.category === "community-chat" ? job.onConflictDoUpdate({
    target: [pushJob.deviceId, pushJob.communityId],
    targetWhere: openChatWindow,
    set: {
      actorId: source.actorId,
      availableAt: sql`case when ${currentWindow} then ${pushJob.availableAt} else excluded.available_at end`,
      expiresAt: sql`case when ${currentWindow} then ${pushJob.expiresAt} else excluded.expires_at end`,
    },
  }) : job).returning({ messageId: pushJob.messageId, expiresAt: pushJob.expiresAt }).get();
  const event = { ...source, deviceId: device.id, timingRevision: device.timingRevision, expiresAt: queued.expiresAt };
  tx.insert(chatPushEvent).values({ ...event, id: queued.messageId })
    .onConflictDoUpdate({ target: chatPushEvent.id, set: event }).run();
}

function recipients(tx: Transaction, communityId: string, category: ChatPushCategory, now: Date, actorId: string, recipientId?: string) {
  return tx.select({ device: pushDevice, recipientId: membership.id }).from(pushDevice)
    .innerJoin(membership, and(eq(membership.accountId, pushDevice.accountId), eq(membership.communityId, communityId)))
    .where(and(eq(pushDevice[chatDeviceCategory[category]], true), eq(membership.status, "active"), ne(membership.id, actorId),
      recipientId ? eq(membership.id, recipientId) : undefined, exists(activePushSession(tx, now)),
    )).all();
}

export function queueChatPostPush(focus: PushFocus): ChatPostPush {
  return (tx, { id, feed, authorId, communityId }, now) => {
    const category = feed === "announcements" ? "announcements" : "community-chat";
    for (const { device, recipientId } of recipients(tx, communityId, category, now, authorId)) {
      enqueue(tx, { communityId, place: feed, category, messageId: id, actorId: authorId, recipientId, emoji: null }, device, focus, now);
    }
  };
}

export function queueReactionPush(focus: PushFocus): ReactionPush {
  return (tx, source, active, now) => {
    if (!active) {
      deleteChatEvents(tx, eq(chatPushEvent.communityId, source.communityId), eq(chatPushEvent.place, source.place),
        eq(chatPushEvent.messageId, source.messageId), eq(chatPushEvent.actorId, source.actorId), eq(chatPushEvent.emoji, source.emoji));
      return;
    }
    for (const { device } of recipients(tx, source.communityId, "reaction", now, source.actorId, source.recipientId)) {
      enqueue(tx, { ...source, category: "reaction" }, device, focus, now);
    }
  };
}
