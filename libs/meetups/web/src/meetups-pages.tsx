import { notFound } from "@tanstack/react-router";
import { meetupDetailSchema, meetupPageSchema } from "@folkstead/contracts/meetup";
import { meetupBallotDetailSchema, meetupBallotListSchema } from "#meetups/contracts";
import { api, routeResourceError } from "#platform/web";
import { meetupCompleted } from "./meetup-time";
import { ballotPath, meetupListPath, meetupPath } from "./resource";
import type { MeetupView } from "./resource";

/*
 * Meetups' pages and what their routes load, downloaded when a member first opens Meetups. The routes in `routes.tsx`
 * stay in the app's first download and reach these only through `meetupsPages`.
 */

export { BallotDetails } from "./ballot-details";
export { BallotForm } from "./ballot-form";
export { MeetupDetails } from "./meetup-details";
export { EditMeetup, MeetupForm } from "./meetup-form";
export { MeetupList, MeetupListFailure } from "./meetup-list";

/** One view of the Meetups list, with the open ballots beside the upcoming view. */
export async function loadMeetups(communityId: string, view: MeetupView, signal: AbortSignal) {
  // Open ballots load beside the list, but a failed ballot load must not blank the Meetups.
  const [page, ballots] = await Promise.all([
    api(meetupListPath(communityId, view), meetupPageSchema, { signal }).catch(routeResourceError),
    view === "upcoming" ? api(ballotPath(communityId), meetupBallotListSchema, { signal }).catch(() => null) : null,
  ]);
  return { page, ballots };
}

/** The completed Meetup that "Plan again" starts from, or nothing for a new Meetup. */
export async function loadMeetupSource(communityId: string, from: string | undefined, signal: AbortSignal) {
  if (!from) return undefined;
  const source = await api(meetupPath(communityId, from), meetupDetailSchema, { signal }).catch(routeResourceError);
  if (!meetupCompleted(source)) notFound({ throw: true });
  return source;
}

export function loadBallot(communityId: string, ballotId: string, signal: AbortSignal) {
  return api(ballotPath(communityId, ballotId), meetupBallotDetailSchema, { signal }).catch(routeResourceError);
}

export function loadMeetup(communityId: string, meetupId: string, signal: AbortSignal) {
  return api(meetupPath(communityId, meetupId), meetupDetailSchema, { signal }).catch(routeResourceError);
}
