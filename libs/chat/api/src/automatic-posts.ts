import { Inject, Injectable } from "@nestjs/common";
import { and, eq, isNull, notInArray, or } from "drizzle-orm";
import type { AutomaticPost, AutomaticPostCommunity, AutomaticPosts, AutomaticPostWithdrawal, Database } from "#platform/api";
import { featureEnabled } from "#platform/api";
import { recordAttendance, recordCelebration, recordMemberJoined, removeAttendance } from "./chat-notices.js";
import { ChatFeedWakeups } from "./feed-changes.js";
import { chatCelebration, chatMessage } from "./schema.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** A card already posted for this member and field, for this starting date and milestone, or for this day. */
function celebrated(tx: Transaction, communityId: string, post: Extract<AutomaticPost, { kind: "celebration" }>) {
  return tx.select({ messageId: chatCelebration.messageId }).from(chatCelebration).where(and(
    eq(chatCelebration.communityId, communityId), eq(chatCelebration.memberId, post.memberId), eq(chatCelebration.fieldId, post.fieldId),
    or(
      and(eq(chatCelebration.startDate, post.startDate), eq(chatCelebration.unit, post.milestone.unit), eq(chatCelebration.count, post.milestone.count)),
      eq(chatCelebration.day, post.day),
    ),
  )).get() !== undefined;
}

/**
 * Chat's side of `AUTOMATIC_POSTS`: join notices, attendance notices, and celebration cards in Community Chat. Callers decide when a
 * post is due; this decides only whether Chat takes it. While Chat is off it posts nothing, and what was asked is not kept for later.
 */
@Injectable()
export class ChatAutomaticPosts implements AutomaticPosts {
  constructor(@Inject(ChatFeedWakeups) private readonly wakeups: ChatFeedWakeups) {}

  post(tx: Transaction, community: AutomaticPostCommunity, post: AutomaticPost, now: Date) {
    if (!featureEnabled(community, "chat")) return false;
    switch (post.kind) {
      case "member-joined":
        return recordMemberJoined(tx, community.id, post.memberId, now) !== undefined;
      case "meetup-attendance":
        return recordAttendance(tx, community.id, post.memberId, post.meetupId, post.shared, now) !== undefined;
      case "celebration":
        if (celebrated(tx, community.id, post)) return false;
        recordCelebration(tx, {
          communityId: community.id, memberId: post.memberId, fieldId: post.fieldId, startDate: post.startDate, day: post.day, milestone: post.milestone,
        }, now);
        return true;
    }
  }

  withdraw(tx: Transaction, communityId: string, which: AutomaticPostWithdrawal, now: Date) {
    const live = tx.select().from(chatMessage).where(and(
      eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"), eq(chatMessage.noticeKind, which.kind),
      eq(chatMessage.noticeMeetupId, which.meetupId), which.memberId === undefined ? undefined : eq(chatMessage.authorId, which.memberId),
      which.exceptMemberIds === undefined ? undefined : notInArray(chatMessage.authorId, [...which.exceptMemberIds]),
      isNull(chatMessage.removedAt),
    )).all();
    for (const notice of live) removeAttendance(tx, notice, now);
    return live.length > 0;
  }

  wake(communityId: string) {
    this.wakeups.notify(communityId, "community");
  }
}
