// What the app loads at start from Meetups: its routes, the account's calendar sync (which downloads its code only in
// the native app), Home's cards for a community with Meetups on, and Edit Profile's Privacy setting, each downloaded
// when first needed. Everything else downloads when a member first opens Meetups. `#meetups/web` is the full entry, for other areas' pages and on-demand modules.
import { onDemand, onDemandMemberSetting } from "#platform/web";

export { meetupRoutes, meetupsPages } from "./routes";
export { MeetupsAccountWork } from "./calendar-sync-work";
export { HomeReplyVisitContext } from "./home-reply-visit";
export type { HomeReplyMemory } from "./home-reply-visit";
// Community Chat shares status and replies here without downloading Meetup pages or their schedule formatting.
export { QuickInviteInterest } from "./quick-invite-interest";
export { quickInviteLocation, quickInvitePath, useInviteTime } from "./quick-invite-resource";
export { MeetupStatusChip, useSharedMeetupReplyOpen } from "./meetup-status";
export { compactNameHint, offersName } from "./reply-naming";
export const dashboardReply = onDemand(() => import("./reply-control").then(({ ReplyControl }) => ReplyControl));
export const sharedMeetupReply = onDemand(() => import("./shared-meetup-reply").then(({ SharedMeetupReply }) => SharedMeetupReply));
export type { SharedMeetupReplyClosure } from "./shared-meetup-reply";

/** Meetups' cards on Home. */
export const meetupsHome = onDemand(() => import("./meetups-home").then(({ home }) => home));

/** The member's attendance Privacy setting on Edit Profile, composed into the profile page by the app so Profile never imports Meetups. Neither loaded nor shown while Attendee Names is off. Its code downloads when the profile page loads it. */
export const attendancePrivacy = onDemandMemberSetting({
  id: "attendance-privacy",
  feature: "attendee-names",
  part: onDemand(() => import("./attendance-privacy").then((module) => module.attendancePrivacyPart)),
});
