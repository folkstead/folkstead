import { and, eq, exists, isNull, ne, notExists, or } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { messagePlainText } from "#contracts/message-markdown";
import { effectiveNotificationDetail, importedMessageFingerprint } from "#contracts/notifications";
import type { ChatEmoji } from "#contracts/chat";
import { isDirectNotificationPath } from "#contracts/notification-path";
import { directBlock, directConversation, directMessage, directMessageReaction, directMessageReport, directMute } from "#direct-messages/api";
import type { DirectMessagePushReference } from "#direct-messages/api";
import { activeCommunityMember, activePlatformAccount, featureEnabled } from "#platform/api";
import type { Database } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { notificationLimit, notificationPreference } from "../db/schema/notifications.js";

const actor = alias(membership, "push_actor");
const actorAccount = alias(user, "push_actor_account");

/** Reads current eligibility for an existing message. The account is always the recipient's account. */
export function eligibleDirectMessage(
  db: Pick<Database, "select">,
  accountId: string,
  messageId: string,
  reference?: DirectMessagePushReference,
  reaction?: ChatEmoji,
) {
  const blocked = db.select({ one: directBlock.blockerId }).from(directBlock).where(and(
    eq(directBlock.communityId, community.id), eq(directBlock.conversationId, directConversation.id),
  ));
  const muted = db.select({ one: directMute.memberId }).from(directMute).where(and(
    eq(directMute.communityId, community.id), eq(directMute.conversationId, directConversation.id), eq(directMute.memberId, membership.id),
  ));
  const reported = db.select({ one: directMessageReport.id }).from(directMessageReport).where(and(
    eq(directMessageReport.communityId, community.id), eq(directMessageReport.messageId, directMessage.id), eq(directMessageReport.reporterId, membership.id),
  ));
  const reacted = reaction === undefined ? undefined : db.select({ one: directMessageReaction.memberId }).from(directMessageReaction).where(and(
    eq(directMessageReaction.communityId, community.id), eq(directMessageReaction.conversationId, directConversation.id),
    eq(directMessageReaction.messageId, directMessage.id), eq(directMessageReaction.memberId, actor.id), eq(directMessageReaction.emoji, reaction),
  ));
  const row = db.select({
    community, conversationId: directConversation.id, from: actor.displayName, body: directMessage.body,
    detail: notificationPreference.detail, limit: notificationLimit.detail,
  }).from(directMessage)
    .innerJoin(community, eq(community.id, directMessage.communityId))
    .innerJoin(directConversation, and(eq(directConversation.communityId, community.id), eq(directConversation.id, directMessage.conversationId)))
    .innerJoin(membership, and(eq(membership.communityId, community.id),
      reaction ? eq(membership.id, directMessage.authorId) : ne(membership.id, directMessage.authorId),
      or(eq(membership.id, directConversation.lowMemberId), eq(membership.id, directConversation.highMemberId))))
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(actor, and(eq(actor.communityId, community.id), ne(actor.id, membership.id),
      reaction ? undefined : eq(actor.id, directMessage.authorId),
      or(eq(actor.id, directConversation.lowMemberId), eq(actor.id, directConversation.highMemberId))))
    .innerJoin(actorAccount, eq(actorAccount.id, actor.accountId))
    .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
    .leftJoin(notificationLimit, eq(notificationLimit.communityId, community.id))
    .where(and(eq(membership.accountId, accountId), eq(directMessage.id, messageId), activeCommunityMember(),
      eq(actor.status, "active"), activePlatformAccount(actorAccount), isNull(directMessage.removedAt),
      or(isNull(notificationPreference.muted), eq(notificationPreference.muted, false)), notExists(blocked), notExists(muted), notExists(reported),
      reacted ? and(exists(reacted), ne(directMessage.createFingerprint, importedMessageFingerprint)) : undefined,
      reference ? and(eq(community.id, reference.communityId), eq(membership.id, reference.recipientId), eq(actor.id, reference.actorId)) : undefined,
    )).get();
  if (!row || !featureEnabled(row.community, "direct-messages")) return undefined;
  const path = `/c/${row.community.slug}/chat/messages/${row.conversationId}`;
  if (!isDirectNotificationPath(path)) return undefined;
  return { row, path };
}

export function directMessageAlert({ row, path }: NonNullable<ReturnType<typeof eligibleDirectMessage>>) {
  const detail = effectiveNotificationDetail(row.detail ?? "full", row.limit ?? "full");
  if (detail === "private") return { path, title: "Folkstead", body: "New activity" };
  const preview = detail === "full" && row.body ? Array.from(messagePlainText(row.body)).slice(0, 160).join("") : "";
  return { path, title: row.community.name, body: preview ? `${row.from}: ${preview}` : `New message from ${row.from}` };
}
