import { meetupBallotDetailSchema } from "#meetups/contracts";
import { api, routeResourceError } from "#platform/web";
import { ballotPath } from "./resource";

/*
 * The time polls' pages and what their routes load, downloaded when a member first opens a poll. A community with
 * Find a Time off never downloads them.
 */

export { BallotDetails } from "./ballot-details";
export { BallotForm } from "./ballot-form";

export function loadBallot(communityId: string, ballotId: string, signal: AbortSignal) {
  return api(ballotPath(communityId, ballotId), meetupBallotDetailSchema, { signal }).catch(routeResourceError);
}
