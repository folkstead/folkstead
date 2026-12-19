import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { CelebrationMilestone } from "#contracts/chat";
import type { Database } from "./database.js";
import type { FeatureRow } from "./features.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Automatic posts in Chat (decision 16): what join notices, attendance notices, and celebrations ask Chat to post, without
 * importing it. Core owns the point, Chat alone implements it, and the app binds Chat's module to `AUTOMATIC_POSTS`; with
 * nothing bound, {@link quietAutomaticPosts} posts nothing. Designed from its three users (decision 29).
 */
export const AUTOMATIC_POSTS = Symbol("automatic-posts");

/** What a caller asks to post. Posting is idempotent by the implementer's own rules, so asking twice posts once. */
export type AutomaticPost =
  | { kind: "member-joined"; memberId: string }
  | { kind: "meetup-attendance"; memberId: string; meetupId: string; shared: boolean }
  | { kind: "celebration"; memberId: string; fieldId: string; startDate: string; day: string; milestone: CelebrationMilestone };

/**
 * Live posts that no longer hold: one member's attendance notice for a Meetup, or everyone's when `memberId` is absent.
 * `exceptMemberIds` names the members whose notices still hold.
 */
export type AutomaticPostWithdrawal = { kind: "meetup-attendance"; meetupId: string; memberId?: string; exceptMemberIds?: readonly string[] };

/** The community a post is for: its id and the columns that decide its features, so the implementer checks its own switch at no cost. */
export type AutomaticPostCommunity = FeatureRow & { id: string };

export interface AutomaticPosts {
  /**
   * Called inside the caller's transaction, and does only quick database writes through it (decision 30). Posts nothing while
   * the implementer's feature is off. True when a post was made.
   */
  post(tx: Transaction, community: AutomaticPostCommunity, post: AutomaticPost, now: Date): boolean;
  /**
   * Removes live posts that no longer hold, inside the caller's transaction, whether or not the implementer's feature is on
   * (decision 31): a post withdrawn while it is off must not return with it. True when a published post was removed.
   */
  withdraw(tx: Transaction, communityId: string, which: AutomaticPostWithdrawal, now: Date): boolean;
  /** After commit: tells live clients that something was posted or withdrawn. Never throws. */
  wake(communityId: string): void;
}

const quiet: AutomaticPosts = {
  post: () => false,
  withdraw: () => false,
  wake: () => undefined,
};

@Module({})
class QuietAutomaticPostsModule {}

/** The do-nothing default: posts nothing, withdraws nothing, and wakes nobody. Feature specs that run without Chat use it. */
export function quietAutomaticPosts(): DynamicModule {
  return { module: QuietAutomaticPostsModule, providers: [{ provide: AUTOMATIC_POSTS, useValue: quiet }], exports: [AUTOMATIC_POSTS] };
}
