import { communitySetupSchema } from "@folkstead/contracts/setup";
import { api, communityPath } from "#platform/web";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Set on a page opened from a setup checklist, so it can link back there. A null slug is the account's own checklist. */
    setupReturn?: { slug: string | null };
  }
}

export const accountSetupPath = "/api/account/setup";
export const communitySetupPath = (communityId: string) => communityPath(communityId) + "/setup";

export function loadCommunitySetup(communityId: string, signal: AbortSignal) {
  return api(communitySetupPath(communityId), communitySetupSchema, { signal, cache: "no-store" });
}
