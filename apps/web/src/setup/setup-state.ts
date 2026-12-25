import { accountSetupSchema, communitySetupSchema } from "@folkstead/contracts/setup";
import { clearSetupInvitation } from "#invitations/web";
import { api, communityPath } from "#platform/web";
import { readProgress, setupProgressKey } from "./setup-progress";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Set on a page opened from a setup checklist, so it can link back there. A null slug is the account's own checklist. */
    setupReturn?: { slug: string | null };
    /** Set by Create a Community, so this visit to setup offers the owner's next steps. */
    createdCommunity?: string;
  }
}

export const accountSetupPath = "/api/account/setup";
export const communitySetupPath = (communityId: string) => communityPath(communityId) + "/setup";

export function loadCommunitySetup(communityId: string, signal: AbortSignal) {
  return api(communitySetupPath(communityId), communitySetupSchema, { signal, cache: "no-store" });
}

export function loadAccountSetupState(signal: AbortSignal) {
  return api(accountSetupPath, accountSetupSchema, { signal, cache: "no-store" });
}

export async function loadHomeSetup(accountId: string, communityId: string, signal: AbortSignal) {
  const community = await loadCommunitySetup(communityId, signal);
  // The owner's steps end with community setup, even while the account's half of the walk-through is still open.
  if (community.complete) clearSetupInvitation(accountId, communityId);
  // A paused combined walk-through may have finished its membership steps before its account steps.
  if (!community.complete || !readProgress(setupProgressKey(accountId, communityId, community)).active) return community;
  const account = await loadAccountSetupState(signal);
  return { ...community, complete: account.complete };
}
