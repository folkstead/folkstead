import { z } from "zod";
import { accountSetupSteps, communitySetupSteps } from "@folkstead/contracts/setup";
import type { AccountSetup, CommunitySetup, SetupStepId, SetupStepStatus } from "@folkstead/contracts/setup";

export interface Setup {
  account: AccountSetup;
  community: CommunitySetup | null;
}

/** Steps only a community's creator gets. This tab keeps what became of them; the server has no checklist for them. */
const ownerSetupSteps = ["invite", "plan"] as const;
export type OwnerSetupStep = typeof ownerSetupSteps[number];
export type WalkStepId = SetupStepId | OwnerSetupStep;
const walkStep = z.enum([...new Set([...ownerSetupSteps, ...communitySetupSteps, ...accountSetupSteps])]);

export function isOwnerStep(id: WalkStepId): id is OwnerSetupStep {
  return id === "invite" || id === "plan";
}

const progressSchema = z.object({
  order: z.array(walkStep),
  reviewed: z.partialRecord(walkStep, z.enum(["done", "skipped"])),
  active: z.boolean(),
  /** The "community is ready" page is still to be passed. */
  intro: z.boolean().optional(),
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

/** A new community's creator starts with the steps that are about the community, before their own profile. */
export function ownerProgress(meetups: boolean): SetupProgress {
  return { order: meetups ? ["invite", "plan"] : ["invite"], reviewed: {}, active: true, intro: true };
}

/** Each open checklist contributes its steps once, with community steps first. Owner steps a community can't offer drop out. */
export function reconcileOrder(
  { account, community }: Setup, progress: SetupProgress, deviceSupported: boolean, offered: ReadonlySet<OwnerSetupStep>,
): SetupProgress {
  const memberSteps = community?.steps ?? [];
  const accountSteps = account.complete ? [] : account.steps.filter(({ id }) => id !== "notifications" || deviceSupported);
  return {
    ...progress,
    order: [...new Set([...progress.order, ...memberSteps.map(({ id }) => id), ...accountSteps.map(({ id }) => id)])]
      .filter((id) => !isOwnerStep(id) || offered.has(id)),
  };
}

/** A step's status in the walk-through. Owner steps end with community setup, whoever finishes or dismisses it. */
export function walkStatus(setup: Setup, progress: SetupProgress, id: WalkStepId, deviceSupported: boolean): SetupStepStatus | undefined {
  if (!isOwnerStep(id)) return stepStatus(setup, id, deviceSupported);
  return progress.reviewed[id] ?? (setup.community?.complete === false ? "open" : undefined);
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
    const status = walkStatus(setup, progress, id, deviceSupported);
    return status === "open" || (setup.community?.repeat && status !== undefined && progress.reviewed[id] === undefined);
  });
}
