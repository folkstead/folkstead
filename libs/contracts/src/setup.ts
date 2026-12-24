import { z } from "zod";

// Guided setup: one checklist for the account and one for each membership. What is done is read from saved data;
// only skipped steps and completion are stored.
export const accountSetupSteps = ["usual-times", "notifications", "recovery"] as const;
export const communitySetupSteps = ["profile-basics", "profile-fields", "usual-times", "notifications"] as const;
export const accountSetupStepSchema = z.enum(accountSetupSteps);
export const communitySetupStepSchema = z.enum(communitySetupSteps);
export type AccountSetupStep = z.infer<typeof accountSetupStepSchema>;
export type CommunitySetupStep = z.infer<typeof communitySetupStepSchema>;
export type SetupStepId = AccountSetupStep | CommunitySetupStep;

export const setupStepStatusSchema = z.enum(["open", "done", "skipped"]);
export type SetupStepStatus = z.infer<typeof setupStepStatusSchema>;

/** Only the steps that are available now. `complete` can be true while a step is open, when the member skipped the rest. */
export const accountSetupSchema = z.object({
  complete: z.boolean(),
  steps: z.array(z.object({ id: accountSetupStepSchema, status: setupStepStatusSchema })),
});
export type AccountSetup = z.infer<typeof accountSetupSchema>;

export const communitySetupSchema = z.object({
  complete: z.boolean(),
  /** An admin of this community asked the member to go through setup again. */
  repeat: z.boolean(),
  /** Identifies the membership and the current repeat request, when offered by the server. */
  sequence: z.object({ membershipId: z.uuid(), repeatId: z.uuid().nullable() }).optional(),
  steps: z.array(z.object({ id: communitySetupStepSchema, status: setupStepStatusSchema })),
});
export type CommunitySetup = z.infer<typeof communitySetupSchema>;

export const skipAccountSetupStepSchema = z.strictObject({ step: accountSetupStepSchema });
export const finishCommunitySetupSchema = z.strictObject({ sequence: communitySetupSchema.shape.sequence });
export const skipCommunitySetupStepSchema = finishCommunitySetupSchema.extend({ step: communitySetupStepSchema });
