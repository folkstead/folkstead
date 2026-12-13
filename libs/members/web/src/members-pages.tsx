import { memberDirectorySchema } from "#members/contracts";
import { api, communityPath, routeResourceError } from "#platform/web";

/*
 * The Members directory and what its route loads, downloaded when a member first opens it. A community with the
 * directory off never downloads this. A member's profile is in `member-profile-pages.tsx`, since it opens from Chat
 * and Meetups even with the directory off.
 */

export { MembersPage } from "./members-page";

export function loadMembers(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/members", memberDirectorySchema, { signal }).catch(routeResourceError);
}
