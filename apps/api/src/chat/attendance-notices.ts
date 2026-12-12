import { Inject, Injectable } from "@nestjs/common";
import type { OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { and, asc, eq, isNotNull, lte } from "drizzle-orm";
import { activeCommunityMember } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { meetup, meetupRsvp, membership, user } from "../db/schema.js";
import { liveAttendanceNotice, recordAttendance, removeAttendance, updateAttendanceSharing } from "./chat-notices.js";
import { ChatFeedWakeups } from "./feed-changes.js";

type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

export const ATTENDANCE_NOTICE_DELAY_MS = Symbol("attendance-notice-delay-ms");
/** A Yes becomes a chat notice after this long, so a quick change of mind posts nothing. */
export const defaultAttendanceNoticeDelayMs = 10_000;
const retryDelayMs = 5_000;
const maxTimerMs = 2 ** 31 - 1;

export interface RsvpNotice {
  communityId: string;
  meetupId: string;
  memberId: string;
  proposalRevision: number;
  answer: "yes" | "maybe" | "no" | null;
  shareAttendance: boolean;
}

/**
 * Turns Yes answers into Community Chat attendance notices after a short delay. The RSVP transaction records a due
 * time on the RSVP row (or withdraws a published notice); this service publishes what has come due from one
 * timer armed for the earliest due time, and publishes anything overdue at startup so a restart loses nothing.
 */
@Injectable()
export class AttendanceNotices implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(ChatFeedWakeups) private readonly wakeups: ChatFeedWakeups,
    @Inject(ATTENDANCE_NOTICE_DELAY_MS) private readonly delayMs: number,
  ) {}

  onApplicationBootstrap() {
    this.closed = false;
    this.run();
  }

  onModuleDestroy() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /**
   * Called in the RSVP's own transaction. Leaving Yes cancels a pending notice and withdraws a published one;
   * a Yes with no notice yet records when it is due; a Yes with a notice only refreshes whether attendance is shared.
   * `changed` means a published notice changed (wake live clients); `pending` means a due time is waiting (arm the timer).
   */
  settle(tx: Transaction, rsvp: RsvpNotice, now = new Date()) {
    const { communityId, meetupId, memberId, proposalRevision, answer, shareAttendance } = rsvp;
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
    // Repeated Yes answers inside the window keep the first due time rather than postponing it.
    const current = tx.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).where(row).get();
    if (!current?.due) tx.update(meetupRsvp).set({ chatNoticeDueAt: new Date(now.getTime() + this.delayMs) }).where(row).run();
    return { changed: false, pending: true };
  }

  /** Publishes every notice due at `now`, then re-arms the timer. Returns how many it posted. */
  publishDue(now = new Date()) {
    const posted = this.db.transaction((tx) => {
      const due = tx.select({ rsvp: meetupRsvp }).from(meetupRsvp)
        .innerJoin(meetup, and(
          eq(meetup.communityId, meetupRsvp.communityId), eq(meetup.id, meetupRsvp.meetupId), eq(meetup.proposalRevision, meetupRsvp.proposalRevision),
        ))
        .innerJoin(membership, and(eq(membership.communityId, meetupRsvp.communityId), eq(membership.id, meetupRsvp.memberId)))
        .innerJoin(user, eq(user.id, membership.accountId))
        .where(and(lte(meetupRsvp.chatNoticeDueAt, now), eq(meetupRsvp.answer, "yes"), activeCommunityMember()))
        .orderBy(asc(meetupRsvp.chatNoticeDueAt), asc(meetupRsvp.meetupId), asc(meetupRsvp.memberId)).all();
      const communities = new Set<string>();
      for (const { rsvp } of due) {
        if (liveAttendanceNotice(tx, rsvp.communityId, rsvp.memberId, rsvp.meetupId)) continue;
        recordAttendance(tx, rsvp.communityId, rsvp.memberId, rsvp.meetupId, rsvp.shareAttendance, now);
        communities.add(rsvp.communityId);
      }
      // Whatever came due is settled, including answers that changed, were rescheduled away, or lost access.
      tx.update(meetupRsvp).set({ chatNoticeDueAt: null }).where(lte(meetupRsvp.chatNoticeDueAt, now)).run();
      return communities;
    }, { behavior: "immediate" });
    for (const communityId of posted) this.wakeups.notify(communityId, "community");
    this.arm();
    return posted.size;
  }

  /** Waits for the earliest due time. One unref'd timer at most, so it never keeps the process alive. */
  arm() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.closed) return;
    const next = this.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp)
      .where(isNotNull(meetupRsvp.chatNoticeDueAt)).orderBy(asc(meetupRsvp.chatNoticeDueAt)).limit(1).get();
    if (next?.due) this.schedule(next.due.getTime() - Date.now());
  }

  private schedule(delay: number) {
    this.timer = setTimeout(() => { this.run(); }, Math.min(Math.max(delay, 0), maxTimerMs));
    this.timer.unref();
  }

  private run() {
    this.timer = undefined;
    try {
      this.publishDue();
    } catch {
      console.error("A Folkstead chat attendance notice could not be published.");
      if (!this.closed) this.schedule(retryDelayMs);
    }
  }
}
