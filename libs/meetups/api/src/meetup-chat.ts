import type { Database } from "#platform/api";

type Reader = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** The token the app binds to Community Chat's implementation of {@link MeetupChat}. */
export const MEETUP_CHAT = Symbol("meetup-chat");

/**
 * What Meetups tells Community Chat about posts that already exist, and asks about them, which Chat implements. Posting and
 * withdrawing attendance notices go through core's `AUTOMATIC_POSTS` instead (see `AttendanceNotices`). Every method that takes
 * `tx` runs inside the Meetup change's own transaction, so what Chat records commits or rolls back with the change; `wake` runs
 * after it commits.
 */
export interface MeetupChat {
  quickInvitePosted(tx: Transaction, communityId: string, inviteId: string, organizerId: string, now: Date): boolean;
  quickInviteChanged(tx: Transaction, communityId: string, inviteId: string): boolean;
  /** The Meetup's details changed: its shared cards and attendance notices follow. True when any of them did. */
  meetupChanged(tx: Transaction, communityId: string, meetupId: string, now: Date): boolean;
  /** Refresh shared cards from each reader's own view. No reply or member data is recorded. */
  meetupRepliesChanged(tx: Transaction, communityId: string, meetupId: string): boolean;
  /** A proposal or an Activity Idea was added or withdrawn. True when it changed a live roundup. */
  roundupChanged(tx: Transaction, communityId: string, now: Date): boolean;
  meetupPhotoChanged(tx: Transaction, communityId: string, photoId: string): boolean;
  /**
   * A member turned "Show my name on Meetups I'm attending" on or off. Updates that member's published attendance notices in
   * this community to match (and the same transaction commits the setting). True when any notice changed (wake live clients).
   */
  attendanceSharingChanged(tx: Transaction, communityId: string, memberId: string, shown: boolean, now: Date): boolean;
  /** When Chat posted each of these quick invites, by invite id. Meetups keeps no time itself; one without a post is left out. */
  quickInvitesPostedAt(db: Reader, communityId: string, inviteIds: readonly string[]): ReadonlyMap<string, Date>;
  /** When Chat posted each live attendance notice of these Meetups, by Meetup and then member. A reply without one is left out. */
  attendancePostedAt(db: Reader, communityId: string, meetupIds: readonly string[]): ReadonlyMap<string, ReadonlyMap<string, Date>>;
  /** After commit: wakes live Community Chat clients. */
  wake(communityId: string): void;
}
