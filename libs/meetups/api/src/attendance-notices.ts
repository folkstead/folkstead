import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, isNotNull, lte } from "drizzle-orm";
import type { AutomaticPosts, Database } from "#platform/api";
import { activeCommunityMember, AUTOMATIC_POSTS, featureEnabled, ScheduledPosts } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { meetup, meetupAttendanceSharing, meetupRsvp } from "./schema.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export const ATTENDANCE_NOTICE_DELAY_MS = Symbol("attendance-notice-delay-ms");
/** A Yes becomes an attendance notice after this long, so a quick change of mind posts nothing. */
export const defaultAttendanceNoticeDelayMs = 10_000;

/** One member's saved answer to a Meetup, as needed to settle that member's attendance notice. */
export interface AttendanceChange {
  communityId: string;
  meetupId: string;
  memberId: string;
  proposalRevision: number;
  /** The answer this member had saved for this proposal before the save being settled, or null for none. */
  previousAnswer: "yes" | "maybe" | "no" | null;
  answer: "yes" | "maybe" | "no" | null;
}

/**
 * Turns Yes answers into attendance notices after a short delay. The RSVP transaction records a due time on the RSVP row (or
 * withdraws a published notice); this is a scheduled-post source that asks `AUTOMATIC_POSTS` to post what has come due, unless
 * the community has turned attendance notices or Meetups off. Whether a notice is taken (Chat being on) is the implementer's
 * call; either way the due time is settled, so a notice that comes due while it is not taken never posts later.
 */
@Injectable()
export class AttendanceNotices {
  constructor(
    @Inject(ScheduledPosts) private readonly scheduled: ScheduledPosts,
    @Inject(AUTOMATIC_POSTS) private readonly posts: AutomaticPosts,
    @Inject(ATTENDANCE_NOTICE_DELAY_MS) private readonly delayMs: number,
  ) {
    this.scheduled.register({
      name: "attendance-notices",
      nextDueAt: (db) => this.nextDueAt(db),
      publishDue: (tx, now) => this.publishDueIn(tx, now),
    });
  }

  /**
   * Called in the RSVP's own transaction. Leaving Yes cancels a pending notice and withdraws a published one; a move into Yes
   * records when it is due; a Yes that was already saved (a mode change, or a Yes from before notices existed) never posts one.
   * Whether a name shows comes from the member's setting, not from the reply. `changed` means a published notice changed (wake
   * live clients); `pending` means a due time is waiting (arm the timer).
   */
  settle(tx: Transaction, rsvp: AttendanceChange, now = new Date()) {
    const { communityId, meetupId, memberId, proposalRevision, previousAnswer, answer } = rsvp;
    const row = and(
      eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, meetupId),
      eq(meetupRsvp.proposalRevision, proposalRevision), eq(meetupRsvp.memberId, memberId),
    );
    if (answer !== "yes") {
      tx.update(meetupRsvp).set({ chatNoticeDueAt: null }).where(row).run();
      return { changed: this.posts.withdraw(tx, communityId, { kind: "meetup-attendance", meetupId, memberId }, now), pending: false };
    }
    if (previousAnswer === "yes") return { changed: false, pending: false };
    // Repeated Yes answers inside the window keep the first due time rather than postponing it.
    const current = tx.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).where(row).get();
    if (!current?.due) tx.update(meetupRsvp).set({ chatNoticeDueAt: new Date(now.getTime() + this.delayMs) }).where(row).run();
    return { changed: false, pending: true };
  }

  /**
   * The Meetup was rescheduled or cancelled, so earlier answers no longer stand: withdraws the published attendance notices and
   * cancels every pending one. `keep` names the members whose Yes carries over, so their published notices stay; the caller
   * saves their pending due times with the replies it carries. Runs in the caller's transaction; true when a published notice
   * was removed.
   */
  withdrawAll(tx: Transaction, communityId: string, meetupId: string, now = new Date(), keep: readonly string[] = []) {
    const withdrawn = this.posts.withdraw(tx, communityId, {
      kind: "meetup-attendance", meetupId, ...(keep.length ? { exceptMemberIds: keep } : {}),
    }, now);
    tx.update(meetupRsvp).set({ chatNoticeDueAt: null }).where(and(
      eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, meetupId), isNotNull(meetupRsvp.chatNoticeDueAt),
    )).run();
    return withdrawn;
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
      .where(and(lte(meetupRsvp.chatNoticeDueAt, now), eq(meetupRsvp.answer, "yes"), activeCommunityMember()))
      .orderBy(asc(meetupRsvp.chatNoticeDueAt), asc(meetupRsvp.meetupId), asc(meetupRsvp.memberId)).all()
      // Checked now, as the notice comes due, and read in the application so no SQL depends on the switches. Attendance Notices
      // nests under Chat and needs Meetups, so this one answer covers all three.
      .filter(({ features }) => featureEnabled(features, "attendance-notices"));
    const communities = new Set<string>();
    for (const { rsvp, shown, features } of due) {
      // A member with no saved setting shows their name.
      const post = { kind: "meetup-attendance", memberId: rsvp.memberId, meetupId: rsvp.meetupId, shared: shown ?? true } as const;
      if (this.posts.post(tx, { id: rsvp.communityId, ...features }, post, now)) communities.add(rsvp.communityId);
    }
    // Whatever came due is settled, including answers that changed, were rescheduled away, lost access, or whose community turned
    // attendance notices, Meetups, or Chat off.
    tx.update(meetupRsvp).set({ chatNoticeDueAt: null }).where(lte(meetupRsvp.chatNoticeDueAt, now)).run();
    return communities;
  }
}
