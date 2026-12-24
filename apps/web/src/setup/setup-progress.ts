import { z } from "zod";
import { accountSetupSteps, communitySetupSteps } from "@folkstead/contracts/setup";
import type { AccountSetup, CommunitySetup, SetupStepId, SetupStepStatus } from "@folkstead/contracts/setup";

export interface Setup {
  account: AccountSetup;
  community: CommunitySetup | null;
}

const progressSchema = z.object({
  order: z.array(z.enum([...new Set([...communitySetupSteps, ...accountSetupSteps])])),
  reviewed: z.partialRecord(z.enum([...new Set([...communitySetupSteps, ...accountSetupSteps])]), z.enum(["done", "skipped"])),
  active: z.boolean(),
});
export type SetupProgress = z.infer<typeof progressSchema>;

export function setupProgressKey(accountId: string, communityId: string | undefined, community: CommunitySetup | null) {
  const scope = community?.sequence;
  return "folkstead:setup:" + JSON.stringify([accountId, communityId, scope?.membershipId, scope?.repeatId ?? community?.repeat]);
}

export function readProgress(key: string): SetupProgress {
  try {
    const stored = sessionStorage.getItem(key);
    if (stored) return progressSchema.parse(JSON.parse(stored));
  } catch {
    // Setup can continue from the server even when this tab cannot store its order.
  }
  return { order: [], reviewed: {}, active: false };
}

export function saveProgress(key: string, progress: SetupProgress) {
  try {
    sessionStorage.setItem(key, JSON.stringify(progress));
  } catch {
    // The server still owns the actual saves and skips.
  }
}

/** Each open checklist contributes its steps once, with community steps first. */
export function reconcileOrder({ account, community }: Setup, progress: SetupProgress, deviceSupported: boolean): SetupProgress {
  const memberSteps = community?.steps ?? [];
  const accountSteps = account.complete ? [] : account.steps.filter(({ id }) => id !== "notifications" || deviceSupported);
  return {
    ...progress,
    order: [...new Set([...progress.order, ...memberSteps.map(({ id }) => id), ...accountSteps.map(({ id }) => id)])],
  };
}

export function stepStatus({ account, community }: Setup, id: SetupStepId, deviceSupported: boolean): SetupStepStatus | undefined {
  const member = community?.steps.find((step) => step.id === id);
  const platform = id === "notifications" && !deviceSupported ? undefined : account.steps.find((step) => step.id === id);
  const open = (!community?.complete && member?.status === "open") || (!account.complete && platform?.status === "open");
  if (open) return "open";
  // A skip from finished account setup cannot replace a saved community choice.
  if (account.complete && member?.status === "done") return "done";
  if (member?.status === "skipped" || platform?.status === "skipped") return "skipped";
  if (member?.status === "done" || platform?.status === "done") return "done";
  return undefined;
}

export function nextSetupStep(setup: Setup, progress: SetupProgress, deviceSupported: boolean) {
  return progress.order.find((id) => {
    const status = stepStatus(setup, id, deviceSupported);
    return status === "open" || (setup.community?.repeat && status !== undefined && progress.reviewed[id] === undefined);
  });
}
