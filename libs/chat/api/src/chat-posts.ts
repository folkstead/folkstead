import { randomUUID } from "node:crypto";
import { Inject, Injectable, Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { and, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { meetupPhoto } from "#meetups/api/schema";
import { MEETUP_CHAT } from "#meetups/api";
import type { MeetupChat } from "#meetups/api";
import type { Database } from "#platform/api";
import { AUTOMATIC_POSTS } from "#platform/api";
import { chatMessage, chatMessageMeetup } from "./schema.js";
import { updateAttendanceSharing } from "./chat-notices.js";
import { ChatAutomaticPosts } from "./automatic-posts.js";
import { ChatFeedWakeups, ChatFeedWakeupsModule, recordChatChange, recordMeetupPhotoChange, reserveSequence } from "./feed-changes.js";
import { refreshDailyRoundup } from "./daily-roundup.js";

type Reader = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * What Community Chat does when a Meetup changes, besides posting: updates the cards and notices that show the Meetup, and
 * wakes live clients. Meetups calls it through `MEETUP_CHAT`, inside its own transaction.
 */
@Injectable()
export class ChatMeetupLink implements MeetupChat {
  constructor(@Inject(ChatFeedWakeups) private readonly wakeups: ChatFeedWakeups) {}

  quickInvitePosted(tx: Transaction, communityId: string, inviteId: string, organizerId: string, now: Date) {
    const message = tx.insert(chatMessage).values({
      id: randomUUID(), communityId, feed: "community", authorId: organizerId, quickInviteId: inviteId,
      createOperationKey: "quick-invite:" + inviteId, createFingerprint: "quick-invite",
      sequence: reserveSequence(tx, communityId, "community"), createdAt: now, updatedAt: now,
    }).returning({ id: chatMessage.id, version: chatMessage.version }).get();
    recordChatChange(tx, { communityId, feed: "community", kind: "created", messageId: message.id, messageVersion: message.version });
    return true;
  }

  quickInviteChanged(tx: Transaction, communityId: string, inviteId: string) {
    const message = tx.update(chatMessage).set({ version: sql`${chatMessage.version} + 1` })
      .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"),
        eq(chatMessage.quickInviteId, inviteId), isNull(chatMessage.removedAt)))
      .returning({ id: chatMessage.id, version: chatMessage.version }).get();
    if (!message) return false;
    recordChatChange(tx, { communityId, feed: "community", kind: "meetup-updated", messageId: message.id, messageVersion: message.version });
    return true;
  }

  meetupRepliesChanged(tx: Transaction, communityId: string, meetupId: string) {
    const messages = tx.select({ messageId: chatMessage.id, messageVersion: chatMessage.version })
      .from(chatMessageMeetup)
      .innerJoin(chatMessage, and(eq(chatMessage.communityId, chatMessageMeetup.communityId),
        eq(chatMessage.feed, chatMessageMeetup.feed), eq(chatMessage.id, chatMessageMeetup.messageId)))
      .where(and(eq(chatMessageMeetup.communityId, communityId), eq(chatMessageMeetup.meetupId, meetupId), isNull(chatMessage.removedAt))).all();
    for (const message of messages) recordChatChange(tx, { communityId, feed: "community", kind: "meetup-updated", ...message });
    return messages.length > 0;
  }

  meetupChanged(tx: Transaction, communityId: string, meetupId: string, now: Date) {
    const sharedChanged = this.meetupRepliesChanged(tx, communityId, meetupId);
    // Attendance notices show the Meetup's title, so they follow its edits like a shared card does.
    const notices = tx.select({ messageId: chatMessage.id, messageVersion: chatMessage.version }).from(chatMessage).where(and(
      eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"), eq(chatMessage.noticeKind, "meetup-attendance"),
      eq(chatMessage.noticeMeetupId, meetupId), isNull(chatMessage.removedAt),
    )).all();
    for (const message of notices) {
      recordChatChange(tx, { communityId, feed: "community", kind: "meetup-updated", ...message });
    }
    const photos = tx.select({ id: meetupPhoto.id }).from(meetupPhoto)
      .where(and(eq(meetupPhoto.communityId, communityId), eq(meetupPhoto.meetupId, meetupId)));
    const cards = tx.select({ messageId: chatMessage.id, messageVersion: chatMessage.version }).from(chatMessage)
      .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"),
        inArray(chatMessage.meetupPhotoId, photos), isNull(chatMessage.removedAt))).all();
    for (const card of cards) recordChatChange(tx, { communityId, feed: "community", kind: "meetup-updated", ...card });
    const roundupChanged = this.roundupChanged(tx, communityId, now);
    return roundupChanged || sharedChanged || notices.length + cards.length > 0;
  }

  roundupChanged(tx: Transaction, communityId: string, now: Date) {
    return refreshDailyRoundup(tx, communityId, now);
  }

  meetupPhotoChanged(tx: Transaction, communityId: string, photoId: string) {
    return recordMeetupPhotoChange(tx, communityId, photoId);
  }

  attendanceSharingChanged(tx: Transaction, communityId: string, memberId: string, shown: boolean, now: Date) {
    const notices = tx.select().from(chatMessage).where(and(
      eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"), eq(chatMessage.noticeKind, "meetup-attendance"),
      eq(chatMessage.authorId, memberId), isNull(chatMessage.removedAt), ne(chatMessage.noticeShared, shown),
    )).all();
    for (const notice of notices) updateAttendanceSharing(tx, notice, shown, now);
    return notices.length > 0;
  }

  quickInvitesPostedAt(db: Reader, communityId: string, inviteIds: readonly string[]) {
    const posts = db.select({ inviteId: chatMessage.quickInviteId, createdAt: chatMessage.createdAt }).from(chatMessage).where(and(
      eq(chatMessage.communityId, communityId), isNotNull(chatMessage.quickInviteId), inArray(chatMessage.quickInviteId, [...inviteIds]),
    )).all();
    return new Map(posts.flatMap(({ inviteId, createdAt }) => inviteId === null ? [] : [[inviteId, createdAt] as const]));
  }

  attendancePostedAt(db: Reader, communityId: string, meetupIds: readonly string[]) {
    const notices = db.select({ meetupId: chatMessage.noticeMeetupId, memberId: chatMessage.authorId, createdAt: chatMessage.createdAt })
      .from(chatMessage).where(and(
        eq(chatMessage.communityId, communityId), eq(chatMessage.noticeKind, "meetup-attendance"),
        inArray(chatMessage.noticeMeetupId, [...meetupIds]), isNull(chatMessage.removedAt),
      )).all();
    const times = new Map<string, Map<string, Date>>();
    for (const { meetupId, memberId, createdAt } of notices) {
      if (meetupId === null) continue;
      const members = times.get(meetupId) ?? new Map<string, Date>();
      times.set(meetupId, members.set(memberId, createdAt));
    }
    return times;
  }

  wake(communityId: string) {
    this.wakeups.notify(communityId, "community");
  }
}

/**
 * Chat's posts in other features' transactions: `AUTOMATIC_POSTS` (join notices, attendance notices, celebrations) and
 * `MEETUP_CHAT`. It needs no database, since every call brings the caller's transaction. Nest builds it once however often it
 * is imported, so the app can pass it to the scheduled posts, Meetups, and Invitations alike.
 */
@Module({
  imports: [ChatFeedWakeupsModule],
  providers: [
    ChatMeetupLink, ChatAutomaticPosts, { provide: MEETUP_CHAT, useExisting: ChatMeetupLink }, { provide: AUTOMATIC_POSTS, useExisting: ChatAutomaticPosts },
  ],
  exports: [MEETUP_CHAT, AUTOMATIC_POSTS],
})
export class ChatPostsModule {
  static register(): DynamicModule {
    return { module: ChatPostsModule };
  }
}
