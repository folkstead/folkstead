import type { Database } from "#platform/api";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** The token the app binds to Community Chat's implementation of {@link MeetupChat}. */
export const MEETUP_CHAT = Symbol("meetup-chat");

/**
 * What Meetups tells Community Chat about posts that already exist, which Chat implements. Posting and withdrawing attendance
 * notices go through core's `AUTOMATIC_POSTS` instead (see `AttendanceNotices`). Every method that takes `tx` runs inside the
 * Meetup change's own transaction, so what Chat records commits or rolls back with the change; `wake` runs after it commits.
 */
export interface MeetupChat {
  quickInvitePosted(tx: Transaction, communityId: string, inviteId: string, organizerId: string, now: Date): boolean;
  quickInviteChanged(tx: Transaction, communityId: string, inviteId: string): boolean;
  /** The Meetup's details changed: its shared cards and attendance notices follow. True when any of them did. */
  meetupChanged(tx: Transaction, communityId: string, meetupId: string, now: Date): boolean;
  /** A proposal or an Activity Idea was added or withdrawn. True when it changed a live roundup. */
  roundupChanged(tx: Transaction, communityId: string, now: Date): boolean;
  meetupPhotoChanged(tx: Transaction, communityId: string, photoId: string): boolean;
  /**
   * A member turned "Show my name on Meetups I'm attending" on or off. Updates that member's published attendance notices in
   * this community to match (and the same transaction commits the setting). True when any notice changed (wake live clients).
   */
  attendanceSharingChanged(tx: Transaction, communityId: string, memberId: string, shown: boolean, now: Date): boolean;
  /** After commit: wakes live Community Chat clients. */
  wake(communityId: string): void;
}
