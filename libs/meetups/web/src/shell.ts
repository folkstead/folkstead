// What the app loads at start from Meetups: its routes, the account's calendar sync (which downloads its code only in
// the native app), Home's cards for a community with Meetups on, and Edit Profile's Privacy setting, each downloaded
// when first needed. Everything else downloads when a member first opens Meetups. `#meetups/web` is the full entry, for other areas' pages and on-demand modules.
import { onDemand, onDemandMemberSetting } from "#platform/web";

export { meetupRoutes, meetupsPages } from "./routes";
export { MeetupsAccountWork } from "./calendar-sync-work";
export { HomeReplyVisitContext } from "./home-reply-visit";
export type { HomeReplyMemory } from "./home-reply-visit";
// A Meetup's time and status, which a card in Community Chat shows too. They are small and need nothing else of Meetups,
// so Chat takes them from here and downloads none of the Meetups pages.
export { QuickInviteInterest } from "./quick-invite-interest";
export { quickInviteLocation, quickInvitePath, useInviteTime } from "./quick-invite-resource";
export { MeetupStatus, MeetupTime } from "./meetup-time";

/** Meetups' cards on Home. */
export const meetupsHome = onDemand(() => import("./meetups-home").then(({ home }) => home));

/** The member's attendance Privacy setting on Edit Profile, composed into the profile page by the app so Profile never imports Meetups. Neither loaded nor shown while Attendee Names is off. Its code downloads when the profile page loads it. */
export const attendancePrivacy = onDemandMemberSetting({
  id: "attendance-privacy",
  feature: "attendee-names",
  part: onDemand(() => import("./attendance-privacy").then((module) => module.attendancePrivacyPart)),
});
