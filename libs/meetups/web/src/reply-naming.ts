import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";

// What the Chat card and its on-demand reply control share about the name choice on a No.

/** The line above a Chat card's first answer. The card reserves its room while the control downloads. */
export const compactNameHint = "No is unnamed unless you share.";

export function offersName(community: Community, viewer: { viewerIsOrganizer: boolean }) {
  return hasFeature(community, "attendee-names") && !viewer.viewerIsOrganizer;
}
