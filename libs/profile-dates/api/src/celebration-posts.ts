import { Inject, Injectable } from "@nestjs/common";
import type { OnModuleDestroy } from "@nestjs/common";
import { and, eq, or } from "drizzle-orm";
import type { CelebrationMilestone } from "#contracts/chat";
import type { AutomaticPosts, Database } from "#platform/api";
import { AUTOMATIC_POSTS, ScheduledPosts } from "#platform/api";
import { celebrationDay, milestone, nextCelebrationAt } from "./celebration-milestones.js";
import { celebrationCandidates, celebrationCommunities, ProfileCelebrationChanges } from "./profile-celebrations.js";
import type { CelebrationCandidate } from "./profile-celebrations.js";
import { profileDateCelebration } from "./schema.js";

type ReadDatabase = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

interface DueCelebration {
  candidate: CelebrationCandidate;
  day: string;
  milestone: CelebrationMilestone;
}

const hourMs = 3_600_000;

/**
 * Celebrates a consenting member who reaches a milestone of the date field the owner chose, by asking `AUTOMATIC_POSTS` for a card
 * in Community Chat. It is a scheduled-post source. `celebrationCandidates` decides who is eligible; this applies the milestone rule
 * for the celebration day in each community's zone, which runs from 09:00 to 09:00 the next morning, so something that becomes due
 * later in the day, or while the API was down, still posts until the next morning. Eligibility is read again inside the posting
 * transaction. A community whose zone cannot be read is skipped. Each celebration that comes due is recorded here whether or not
 * the card is taken, so one that comes due while Chat is off is settled and never posts later.
 */
@Injectable()
export class CelebrationPosts implements OnModuleDestroy {
  private readonly unsubscribe: () => void;

  constructor(
    @Inject(ScheduledPosts) private readonly scheduled: ScheduledPosts,
    @Inject(AUTOMATIC_POSTS) private readonly posts: AutomaticPosts,
    @Inject(ProfileCelebrationChanges) changes: ProfileCelebrationChanges,
  ) {
    this.scheduled.register({
      name: "celebrations",
      nextDueAt: (db) => this.nextDueAt(db),
      publishDue: (tx, now) => this.publishDueIn(tx, now),
    });
    // A saved switch, field, consent, or date can make a celebration due now, long before the next 09:00.
    this.unsubscribe = changes.subscribe(() => { this.scheduled.arm(); });
  }

  onModuleDestroy() {
    this.unsubscribe();
  }

  /**
   * Now when a celebration is due; otherwise the next 09:00 in any community that celebrates, at most an hour away, so a zone
   * change or a reinstatement is noticed without a signal; undefined when no community celebrates. Never throws for one bad zone.
   */
  nextDueAt(db: ReadDatabase, now = new Date()): Date | undefined {
    if (this.due(db, now).length > 0) return now;
    let next: Date | undefined;
    for (const { timeZone } of celebrationCommunities(db)) {
      const at = nextCelebrationAt(now, timeZone);
      if (at && (!next || at < next)) next = at;
    }
    if (!next) return undefined;
    return new Date(Math.min(next.getTime(), now.getTime() + hourMs));
  }

  private publishDueIn(tx: Transaction, now: Date) {
    const communities = new Set<string>();
    for (const { candidate, day, milestone: reached } of this.due(tx, now)) {
      tx.insert(profileDateCelebration).values({
        communityId: candidate.communityId, membershipId: candidate.membershipId, fieldId: candidate.fieldId, startDate: candidate.value, day,
        unit: reached.unit, count: reached.count,
      }).run();
      const posted = this.posts.post(tx, { id: candidate.communityId, ...candidate.features }, {
        kind: "celebration", memberId: candidate.membershipId, fieldId: candidate.fieldId, startDate: candidate.value, day, milestone: reached,
      }, now);
      if (posted) communities.add(candidate.communityId);
    }
    return communities;
  }

  /** The celebrations that have a milestone today and were not yet settled, for this milestone or for this day. */
  private due(db: ReadDatabase, now: Date): DueCelebration[] {
    const days = new Map<string, string | undefined>();
    const due: DueCelebration[] = [];
    for (const candidate of celebrationCandidates(db)) {
      if (!days.has(candidate.timeZone)) days.set(candidate.timeZone, celebrationDay(now, candidate.timeZone));
      const day = days.get(candidate.timeZone);
      const reached = day === undefined ? undefined : milestone(candidate.value, day);
      if (day === undefined || !reached) continue;
      const settled = db.select({ day: profileDateCelebration.day }).from(profileDateCelebration).where(and(
        eq(profileDateCelebration.communityId, candidate.communityId), eq(profileDateCelebration.membershipId, candidate.membershipId),
        eq(profileDateCelebration.fieldId, candidate.fieldId),
        or(
          and(eq(profileDateCelebration.startDate, candidate.value), eq(profileDateCelebration.unit, reached.unit), eq(profileDateCelebration.count, reached.count)),
          eq(profileDateCelebration.day, day),
        ),
      )).get();
      if (!settled) due.push({ candidate, day, milestone: reached });
    }
    return due;
  }
}
