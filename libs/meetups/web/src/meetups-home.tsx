import { meetupPrioritiesSchema } from "@folkstead/contracts/meetup";
import { dataCards } from "#platform/web";
import type { AreaHome } from "#platform/web";
import { QuickInvitesHomeCard } from "./quick-invites-home";
import { IdeasGainingInterestCard, MeetupUpdatesCard, NextMeetupCard } from "./home-cards";

/** Meetups' cards on Home, drawn from Meetups' entry of Home's response. Downloaded only while Meetups is on. */
export const home: AreaHome = dataCards(meetupPrioritiesSchema, {
  "next-meetup": NextMeetupCard, "meetup-updates": MeetupUpdatesCard,
  "ideas-gaining-interest": IdeasGainingInterestCard, "quick-invites": QuickInvitesHomeCard,
});
