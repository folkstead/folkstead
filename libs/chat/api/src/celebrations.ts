import { Inject, Injectable } from "@nestjs/common";
import type { OnModuleDestroy } from "@nestjs/common";
import { and, eq, or } from "drizzle-orm";
import type { CelebrationMilestone } from "#contracts/chat";
import type { Database } from "#platform/api";
import { celebrationCandidates, celebrationCommunities, ProfileCelebrationChanges } from "#profile-dates/api";
import type { CelebrationCandidate } from "#profile-dates/api";
import { celebrationDay, milestone, nextCelebrationAt } from "./celebration-milestones.js";
import { recordCelebration } from "./chat-notices.js";
import { chatCelebration } from "./schema.js";
import { ScheduledPosts } from "./scheduled-posts.js";

type ReadDatabase = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

interface DueCelebration {
  candidate: CelebrationCandidate;
  day: string;
  milestone: CelebrationMilestone;
}

const hourMs = 3_600_000;

/**
 * Posts a celebration card in Community Chat when a consenting member reaches a milestone of the date field the owner chose.
 * It is a scheduled-post source. Profile Dates owns who is eligible (`celebrationCandidates`); this applies the milestone rule
 * for the celebration day in each community's zone, which runs from 09:00 to 09:00 the next morning, so something that
 * becomes due later in the day, or while the API was down, still posts until the next morning. Eligibility is read again
 * inside the posting transaction. A community whose zone cannot be read is skipped.
 */
@Injectable()
export class CelebrationPosts implements OnModuleDestroy {
  private readonly unsubscribe: () => void;

  constructor(
    @Inject(ScheduledPosts) private readonly scheduled: ScheduledPosts,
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
      recordCelebration(tx, {
        communityId: candidate.communityId, memberId: candidate.membershipId, fieldId: candidate.fieldId,
        startDate: candidate.value, day, milestone: reached,
      }, now);
      communities.add(candidate.communityId);
    }
    return communities;
  }

  /** The celebrations that have a milestone today and no card yet, for this milestone or for this day. */
  private due(db: ReadDatabase, now: Date): DueCelebration[] {
    const days = new Map<string, string | undefined>();
    const due: DueCelebration[] = [];
    for (const candidate of celebrationCandidates(db)) {
      if (!days.has(candidate.timeZone)) days.set(candidate.timeZone, celebrationDay(now, candidate.timeZone));
      const day = days.get(candidate.timeZone);
      const reached = day === undefined ? undefined : milestone(candidate.value, day);
      if (day === undefined || !reached) continue;
      const posted = db.select({ messageId: chatCelebration.messageId }).from(chatCelebration).where(and(
        eq(chatCelebration.communityId, candidate.communityId), eq(chatCelebration.memberId, candidate.membershipId),
        eq(chatCelebration.fieldId, candidate.fieldId),
        or(
          and(eq(chatCelebration.startDate, candidate.value), eq(chatCelebration.unit, reached.unit), eq(chatCelebration.count, reached.count)),
          eq(chatCelebration.day, day),
        ),
      )).get();
      if (!posted) due.push({ candidate, day, milestone: reached });
    }
    return due;
  }
}
