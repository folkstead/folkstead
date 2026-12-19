import { and, desc, eq, gte, isNull, notInArray } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { newestActivity } from "#communities/api";
import type { AreaMember, AreaTransaction } from "#communities/api";
import { announcementExcerptLength } from "#communities/contracts";
import type { CommunityActivityItem } from "#communities/contracts";
import { messageExcerpt } from "#contracts/message-markdown";
import { activeCommunityMember, featureEnabled } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { profileCelebrationConsent, profileDateField } from "#profile-dates/api";
import { historyFloors, visible } from "./chat.service.js";
import { chatCelebration, chatMessage } from "./schema.js";

/**
 * Chat's part of Home's Recent Activity: announcements, join notices, and celebrations, each behind its own switch. A post shows
 * only where the viewer could read it in Chat: it is not removed and is above their history floor. Posts by or about a member
 * who is inactive or has a block with the viewer are left out.
 */
export function chatActivity(tx: AreaTransaction, viewer: AreaMember, blocked: ReadonlySet<string>, since: Date, limit: number): CommunityActivityItem[] {
  const { communityId, community } = viewer;
  const floors = historyFloors(tx, communityId, viewer.id);
  const shown = (kind?: SQL) => and(
    eq(chatMessage.communityId, communityId), kind, gte(chatMessage.createdAt, since), isNull(chatMessage.removedAt), visible(floors),
    activeCommunityMember(), blocked.size ? notInArray(chatMessage.authorId, [...blocked]) : undefined,
  );
  const author = and(eq(membership.communityId, chatMessage.communityId), eq(membership.id, chatMessage.authorId));
  const newest = [desc(chatMessage.createdAt), desc(chatMessage.id)] as const;
  const posts = (kind: SQL) => tx.select({
    id: chatMessage.id, body: chatMessage.body, createdAt: chatMessage.createdAt, authorId: membership.id, authorName: membership.displayName,
  }).from(chatMessage).innerJoin(membership, author).innerJoin(user, eq(user.id, membership.accountId))
    .where(shown(kind)).orderBy(...newest).limit(limit).all()
    .map(({ id, createdAt, ...post }) => ({ ...post, messageId: id, key: "chat-" + id, createdAt: createdAt.toISOString() }));

  const items: CommunityActivityItem[] = [];
  if (featureEnabled(community, "announcements")) {
    items.push(...posts(eq(chatMessage.feed, "announcements")).map(({ key, createdAt, messageId, authorName, body }) => ({
      kind: "announcement" as const, key, createdAt, messageId, authorName, excerpt: body === null ? null : messageExcerpt(body, announcementExcerptLength),
    })));
  }
  if (featureEnabled(community, "join-notices")) {
    items.push(...posts(eq(chatMessage.noticeKind, "member-joined")).map(({ key, createdAt, authorId, authorName }) => ({
      kind: "member-joined" as const, key, createdAt, memberId: authorId, memberName: authorName,
    })));
  }
  if (featureEnabled(community, "celebrations")) {
    items.push(...tx.select({
      messageId: chatMessage.id, createdAt: chatMessage.createdAt, memberName: membership.displayName,
      unit: chatCelebration.unit, count: chatCelebration.count, fieldName: profileDateField.name,
    }).from(chatCelebration)
      .innerJoin(chatMessage, and(
        eq(chatMessage.communityId, chatCelebration.communityId), eq(chatMessage.feed, chatCelebration.feed), eq(chatMessage.id, chatCelebration.messageId),
      ))
      .innerJoin(membership, author).innerJoin(user, eq(user.id, membership.accountId))
      .innerJoin(profileDateField, and(eq(profileDateField.communityId, chatCelebration.communityId), eq(profileDateField.id, chatCelebration.fieldId)))
      // The card stays in Chat if the member later withdraws consent, but Home no longer points to it.
      .innerJoin(profileCelebrationConsent, and(
        eq(profileCelebrationConsent.communityId, chatCelebration.communityId), eq(profileCelebrationConsent.membershipId, chatCelebration.memberId),
        eq(profileCelebrationConsent.fieldId, chatCelebration.fieldId),
      ))
      .where(shown()).orderBy(...newest).limit(limit).all()
      .map(({ messageId, createdAt, memberName, unit, count, fieldName }) => ({
        kind: "celebration" as const, key: "chat-" + messageId, createdAt: createdAt.toISOString(), messageId, memberName, milestone: { unit, count }, fieldName,
      })));
  }
  return newestActivity(items, limit);
}
