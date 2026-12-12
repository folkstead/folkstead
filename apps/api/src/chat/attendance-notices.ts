import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, isNotNull, isNull, lte } from "drizzle-orm";
import type { AppDatabase } from "../db/database.js";
import { chatMessage, meetup, meetupRsvp } from "../db/schema.js";
import { liveAttendanceNotice, recordAttendance, removeAttendance, updateAttendanceSharing } from "./chat-notices.js";
import { activeCommunityMember } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { ScheduledPosts } from "./scheduled-posts.js";

type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

export const ATTENDANCE_NOTICE_DELAY_MS = Symbol("attendance-notice-delay-ms");
/** A Yes becomes a chat notice after this long, so a quick change of mind posts nothing. */
export const defaultAttendanceNoticeDelayMs = 10_000;

export interface RsvpNotice {
  communityId: string;
  meetupId: string;
  memberId: string;
  proposalRevision: number;
  /** The answer this member had saved for this proposal before the save being settled, or null for none. */
  previousAnswer: "yes" | "maybe" | "no" | null;
  answer: "yes" | "maybe" | "no" | null;
  shareAttendance: boolean;
}

/**
 * Turns Yes answers into Community Chat attendance notices after a short delay. The RSVP transaction records a due
 * time on the RSVP row (or withdraws a published notice); this is a scheduled-post source that publishes what has come due,
 * unless the community has turned attendance notices off, in which case it only settles the due time.
 */
@Injectable()
export class AttendanceNotices {
  constructor(
    @Inject(ScheduledPosts) private readonly scheduled: ScheduledPosts,
    @Inject(ATTENDANCE_NOTICE_DELAY_MS) private readonly delayMs: number,
  ) {
    this.scheduled.register({
      name: "attendance-notices",
      nextDueAt: (db) => this.nextDueAt(db),
      publishDue: (tx, now) => this.publishDueIn(tx, now),
    });
  }

  /**
   * Called in the RSVP's own transaction. Leaving Yes cancels a pending notice and withdraws a published one;
   * a move into Yes records when it is due; a Yes that was already saved (a sharing or mode change, or a Yes from before
   * notices existed) never posts one, and only refreshes whether attendance is shared on a published notice.
   * `changed` means a published notice changed (wake live clients); `pending` means a due time is waiting (arm the timer).
   */
  settle(tx: Transaction, rsvp: RsvpNotice, now = new Date()) {
    const { communityId, meetupId, memberId, proposalRevision, previousAnswer, answer, shareAttendance } = rsvp;
    const row = and(
      eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, meetupId),
      eq(meetupRsvp.proposalRevision, proposalRevision), eq(meetupRsvp.memberId, memberId),
    );
    const live = liveAttendanceNotice(tx, communityId, memberId, meetupId);
    if (answer !== "yes") {
      tx.update(meetupRsvp).set({ chatNoticeDueAt: null }).where(row).run();
      if (live) removeAttendance(tx, live, now);
      return { changed: live !== undefined, pending: false };
    }
    if (live) {
      tx.update(meetupRsvp).set({ chatNoticeDueAt: null }).where(row).run();
      if (live.noticeShared === shareAttendance) return { changed: false, pending: false };
      updateAttendanceSharing(tx, live, shareAttendance, now);
      return { changed: true, pending: false };
    }
    if (previousAnswer === "yes") return { changed: false, pending: false };
    // Repeated Yes answers inside the window keep the first due time rather than postponing it.
    const current = tx.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).where(row).get();
    if (!current?.due) tx.update(meetupRsvp).set({ chatNoticeDueAt: new Date(now.getTime() + this.delayMs) }).where(row).run();
    return { changed: false, pending: true };
  }

  /**
   * The Meetup was rescheduled or cancelled, so nobody's earlier Yes still stands: removes every published attendance
   * notice and cancels every pending one. Runs in the caller's transaction; true when a published notice was removed.
   */
  withdrawAll(tx: Transaction, communityId: string, meetupId: string, now = new Date()) {
    const live = tx.select().from(chatMessage).where(and(
      eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"),
      eq(chatMessage.noticeKind, "meetup-attendance"), eq(chatMessage.noticeMeetupId, meetupId), isNull(chatMessage.removedAt),
    )).all();
    for (const notice of live) removeAttendance(tx, notice, now);
    tx.update(meetupRsvp).set({ chatNoticeDueAt: null }).where(and(
      eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, meetupId), isNotNull(meetupRsvp.chatNoticeDueAt),
    )).run();
    return live.length > 0;
  }

  /** Publishes every notice due at `now` through the scheduled-post publisher, which then re-arms. Returns how many communities it posted to. */
  publishDue(now = new Date()) {
    return this.scheduled.publishDue(now);
  }

  /** Re-arms the scheduled-post timer; never throws. */
  arm() {
    this.scheduled.arm();
  }

  private nextDueAt(db: Pick<AppDatabase, "select">) {
    return db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp)
      .where(isNotNull(meetupRsvp.chatNoticeDueAt)).orderBy(asc(meetupRsvp.chatNoticeDueAt)).limit(1).get()?.due ?? undefined;
  }

  private publishDueIn(tx: Transaction, now: Date) {
    const due = tx.select({ rsvp: meetupRsvp }).from(meetupRsvp)
      .innerJoin(meetup, and(
        eq(meetup.communityId, meetupRsvp.communityId), eq(meetup.id, meetupRsvp.meetupId), eq(meetup.proposalRevision, meetupRsvp.proposalRevision),
      ))
      .innerJoin(membership, and(eq(membership.communityId, meetupRsvp.communityId), eq(membership.id, meetupRsvp.memberId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .innerJoin(community, eq(community.id, meetupRsvp.communityId))
      .where(and(lte(meetupRsvp.chatNoticeDueAt, now), eq(meetupRsvp.answer, "yes"), eq(community.attendanceNotices, "on"), activeCommunityMember()))
      .orderBy(asc(meetupRsvp.chatNoticeDueAt), asc(meetupRsvp.meetupId), asc(meetupRsvp.memberId)).all();
    const communities = new Set<string>();
    for (const { rsvp } of due) {
      if (recordAttendance(tx, rsvp.communityId, rsvp.memberId, rsvp.meetupId, rsvp.shareAttendance, now)) communities.add(rsvp.communityId);
    }
    // Whatever came due is settled, including answers that changed, were rescheduled away, lost access, or whose
    // community turned attendance notices off.
    tx.update(meetupRsvp).set({ chatNoticeDueAt: null }).where(lte(meetupRsvp.chatNoticeDueAt, now)).run();
    return communities;
  }
}
