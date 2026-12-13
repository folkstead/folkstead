import type { Database } from "#platform/api";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** The token the app binds to Community Chat's implementation of {@link MeetupChat}. */
export const MEETUP_CHAT = Symbol("meetup-chat");

/** One member's saved answer to a Meetup, as Community Chat needs it to settle that member's attendance notice. */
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
 * What Meetups tells Community Chat, which implements it. Every method that takes `tx` runs inside the Meetup change's
 * own transaction, so what Chat records commits or rolls back with the change; `wake` and `arm` run after it commits.
 */
export interface MeetupChat {
  /**
   * An answer was saved. Leaving Yes cancels a pending attendance notice and withdraws a published one; a move into Yes
   * records when the notice is due. `changed`: a published notice changed (wake live clients). `pending`: a due time is
   * waiting (arm the timer).
   */
  settle(tx: Transaction, change: AttendanceChange, now: Date): { changed: boolean; pending: boolean };
  /** The Meetup was rescheduled or cancelled: withdraws every published attendance notice and cancels every pending one. True when a published notice was removed. */
  withdrawAll(tx: Transaction, communityId: string, meetupId: string, now: Date): boolean;
  /** The Meetup's details changed: its shared cards and attendance notices follow. True when any of them did. */
  meetupChanged(tx: Transaction, communityId: string, meetupId: string): boolean;
  /**
   * A member turned "Show my name on Meetups I'm attending" on or off. Updates that member's published attendance notices in
   * this community to match (and the same transaction commits the setting). True when any notice changed (wake live clients).
   */
  attendanceSharingChanged(tx: Transaction, communityId: string, memberId: string, shown: boolean, now: Date): boolean;
  /** After commit: wakes live Community Chat clients. */
  wake(communityId: string): void;
  /** After commit: arms the timer that publishes pending attendance notices. Never throws. */
  arm(): void;
}
