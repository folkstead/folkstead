import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, isNotNull, isNull, lte } from "drizzle-orm";
import type { AttendanceChange } from "#meetups/api";
import type { Database } from "#platform/api";
import { chatMessage } from "./schema.js";
import { meetup, meetupAttendanceSharing, meetupRsvp } from "#meetups/api";
import { liveAttendanceNotice, recordAttendance, removeAttendance } from "./chat-notices.js";
import { activeCommunityMember, featureEnabled } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { ScheduledPosts } from "./scheduled-posts.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export const ATTENDANCE_NOTICE_DELAY_MS = Symbol("attendance-notice-delay-ms");
/** A Yes becomes a chat notice after this long, so a quick change of mind posts nothing. */
export const defaultAttendanceNoticeDelayMs = 10_000;

/**
 * Turns Yes answers into Community Chat attendance notices after a short delay. The RSVP transaction records a due
 * time on the RSVP row (or withdraws a published notice); this is a scheduled-post source that publishes what has come due,
 * unless the community has turned attendance notices or Meetups off, in which case it only settles the due time.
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
   * a move into Yes records when it is due; a Yes that was already saved (a mode change, or a Yes from before
   * notices existed) never posts one. Whether a name shows comes from the member's setting, not from the reply.
   * `changed` means a published notice changed (wake live clients); `pending` means a due time is waiting (arm the timer).
   */
  settle(tx: Transaction, rsvp: AttendanceChange, now = new Date()) {
    const { communityId, meetupId, memberId, proposalRevision, previousAnswer, answer } = rsvp;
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
      return { changed: false, pending: false };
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

  private nextDueAt(db: Pick<Database, "select">) {
    return db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp)
      .where(isNotNull(meetupRsvp.chatNoticeDueAt)).orderBy(asc(meetupRsvp.chatNoticeDueAt)).limit(1).get()?.due ?? undefined;
  }

  private publishDueIn(tx: Transaction, now: Date) {
    const due = tx.select({
      rsvp: meetupRsvp, shown: meetupAttendanceSharing.shown,
      features: { featureSwitches: community.featureSwitches, plan: community.plan, featureAvailability: community.featureAvailability },
    }).from(meetupRsvp)
      .innerJoin(meetup, and(
        eq(meetup.communityId, meetupRsvp.communityId), eq(meetup.id, meetupRsvp.meetupId), eq(meetup.proposalRevision, meetupRsvp.proposalRevision),
      ))
      .innerJoin(membership, and(eq(membership.communityId, meetupRsvp.communityId), eq(membership.id, meetupRsvp.memberId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .innerJoin(community, eq(community.id, meetupRsvp.communityId))
      .leftJoin(meetupAttendanceSharing, and(
        eq(meetupAttendanceSharing.communityId, meetupRsvp.communityId), eq(meetupAttendanceSharing.memberId, meetupRsvp.memberId),
      ))
      .where(and(lte(meetupRsvp.chatNoticeDueAt, now), eq(meetupRsvp.answer, "yes"), eq(community.attendanceNotices, "on"), activeCommunityMember()))
      .orderBy(asc(meetupRsvp.chatNoticeDueAt), asc(meetupRsvp.meetupId), asc(meetupRsvp.memberId)).all()
      // Meetups is checked now, as the notice comes due, and read in the application so no SQL depends on the switches.
      .filter(({ features }) => featureEnabled(features, "meetups"));
    const communities = new Set<string>();
    for (const { rsvp, shown } of due) {
      // A member with no saved setting shows their name.
      if (recordAttendance(tx, rsvp.communityId, rsvp.memberId, rsvp.meetupId, shown ?? true, now)) communities.add(rsvp.communityId);
    }
    // Whatever came due is settled, including answers that changed, were rescheduled away, lost access, or whose
    // community turned attendance notices or Meetups off.
    tx.update(meetupRsvp).set({ chatNoticeDueAt: null }).where(lte(meetupRsvp.chatNoticeDueAt, now)).run();
    return communities;
  }
}
