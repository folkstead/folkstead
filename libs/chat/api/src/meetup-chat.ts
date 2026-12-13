import { Inject, Injectable, Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { and, eq, isNull, ne } from "drizzle-orm";
import { MEETUP_CHAT } from "#meetups/api";
import type { AttendanceChange, MeetupChat } from "#meetups/api";
import type { Database } from "#platform/api";
import { ProfileCelebrationChangesModule } from "#profile-dates/api";
import { chatMessage, chatMessageMeetup } from "./schema.js";
import { updateAttendanceSharing } from "./chat-notices.js";
import { ATTENDANCE_NOTICE_DELAY_MS, AttendanceNotices, defaultAttendanceNoticeDelayMs } from "./attendance-notices.js";
import { CelebrationPosts } from "./celebrations.js";
import { ChatFeedWakeups, ChatFeedWakeupsModule, recordChatChange } from "./feed-changes.js";
import { ScheduledPostsModule } from "./scheduled-posts.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * What Community Chat does when a Meetup changes: settles attendance notices, updates the cards and notices that show the
 * Meetup, and wakes live clients. Meetups calls it through `MEETUP_CHAT`, inside its own transaction.
 */
@Injectable()
export class ChatMeetupLink implements MeetupChat {
  constructor(
    @Inject(AttendanceNotices) private readonly attendance: AttendanceNotices,
    @Inject(ChatFeedWakeups) private readonly wakeups: ChatFeedWakeups,
  ) {}

  settle(tx: Transaction, change: AttendanceChange, now: Date) {
    return this.attendance.settle(tx, change, now);
  }

  withdrawAll(tx: Transaction, communityId: string, meetupId: string, now: Date) {
    return this.attendance.withdrawAll(tx, communityId, meetupId, now);
  }

  meetupChanged(tx: Transaction, communityId: string, meetupId: string) {
    const messages = tx.select({ messageId: chatMessage.id, messageVersion: chatMessage.version })
      .from(chatMessageMeetup)
      .innerJoin(chatMessage, and(eq(chatMessage.communityId, chatMessageMeetup.communityId),
        eq(chatMessage.feed, chatMessageMeetup.feed), eq(chatMessage.id, chatMessageMeetup.messageId)))
      .where(and(eq(chatMessageMeetup.communityId, communityId), eq(chatMessageMeetup.meetupId, meetupId), isNull(chatMessage.removedAt))).all();
    // Attendance notices show the Meetup's title, so they follow its edits like a shared card does.
    const notices = tx.select({ messageId: chatMessage.id, messageVersion: chatMessage.version }).from(chatMessage).where(and(
      eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"), eq(chatMessage.noticeKind, "meetup-attendance"),
      eq(chatMessage.noticeMeetupId, meetupId), isNull(chatMessage.removedAt),
    )).all();
    for (const message of [...messages, ...notices]) {
      recordChatChange(tx, { communityId, feed: "community", kind: "meetup-updated", ...message });
    }
    return messages.length + notices.length > 0;
  }

  attendanceSharingChanged(tx: Transaction, communityId: string, memberId: string, shown: boolean, now: Date) {
    const notices = tx.select().from(chatMessage).where(and(
      eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"), eq(chatMessage.noticeKind, "meetup-attendance"),
      eq(chatMessage.authorId, memberId), isNull(chatMessage.removedAt), ne(chatMessage.noticeShared, shown),
    )).all();
    for (const notice of notices) updateAttendanceSharing(tx, notice, shown, now);
    return notices.length > 0;
  }

  wake(communityId: string) {
    this.wakeups.notify(communityId, "community");
  }

  arm() {
    this.attendance.arm();
  }
}

/**
 * Provides `MEETUP_CHAT`, the one `AttendanceNotices`, and the `CelebrationPosts` source (with the scheduled posts behind them).
 * Register it once; Meetups imports it. Celebrations listen to the one change signal Profile Dates also imports.
 */
@Module({
  imports: [ChatFeedWakeupsModule, ProfileCelebrationChangesModule],
  providers: [AttendanceNotices, CelebrationPosts, ChatMeetupLink, { provide: MEETUP_CHAT, useExisting: ChatMeetupLink }],
  exports: [MEETUP_CHAT, AttendanceNotices],
})
export class MeetupChatModule {
  static register(db: Database, attendanceNoticeDelayMs = defaultAttendanceNoticeDelayMs): DynamicModule {
    return {
      module: MeetupChatModule,
      imports: [ScheduledPostsModule.register(db)],
      providers: [{ provide: ATTENDANCE_NOTICE_DELAY_MS, useValue: attendanceNoticeDelayMs }],
    };
  }
}
