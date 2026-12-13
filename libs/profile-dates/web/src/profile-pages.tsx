import { selfProfileDatesSchema } from "#profile-dates/contracts";
import { api, communityPath } from "#platform/web";

/*
 * The member's own Profile page and what its route loads, downloaded when a member first opens Profile. The route in
 * `routes.tsx` stays in the app's first download and reaches these only through `profilePages`.
 */

export { ProfileDateEditor } from "./profile-date-editor";

/** The member's own profile. */
export function loadOwnProfile(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/profile-dates/me", selfProfileDatesSchema, { signal });
}
