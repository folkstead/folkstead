import { z } from "zod";

export const quickInviteWindowMs = 24 * 60 * 60 * 1_000;

export function quickInviteTimeAllowed(start: number, now: number) {
  return start > now && start <= now + quickInviteWindowMs;
}

const fields = {
  title: z.string().trim().min(1, "Enter a title.").max(120),
  startAt: z.iso.datetime(),
  mode: z.enum(["in-person", "online"]),
  place: z.string().trim().max(200),
  address: z.string().trim().max(300),
};

function checkPlace(input: { mode: "in-person" | "online"; place: string; address: string }, ctx: z.RefinementCtx) {
  if (input.mode === "in-person" && !input.place && !input.address) {
    ctx.addIssue({ code: "custom", path: ["place"], message: "Enter a place name or an address." });
  }
  if (input.mode === "online" && (input.place || input.address)) {
    ctx.addIssue({ code: "custom", path: ["place"], message: "Clear the place and address for an online invite." });
  }
}

export const createQuickInviteSchema = z.strictObject(fields).superRefine(checkPlace);
const revision = z.number().int().positive();
export const updateQuickInviteSchema = z.strictObject({ ...fields, expectedVersion: revision }).superRefine(checkPlace);
export const cancelQuickInviteSchema = z.strictObject({ expectedVersion: revision });
export const quickInviteInterestSchema = cancelQuickInviteSchema.extend({ interested: z.boolean() });

const person = z.object({ id: z.uuid(), displayName: z.string() });
export const quickInvitePreviewSchema = z.object({ ...fields, id: z.uuid() });
const quickInviteSummarySchema = quickInvitePreviewSchema.extend({
  status: z.enum(["active", "ended", "cancelled"]),
  version: revision,
  organizer: person,
  isOrganizer: z.boolean(),
  interested: z.boolean(),
  interestCount: z.number().int().nonnegative(),
});
export const quickInviteSchema = quickInviteSummarySchema.extend({ roster: z.array(person).nullable() });
export const quickInviteChatSchema = z.union([
  z.object({ status: z.literal("unavailable") }),
  z.object({ status: z.literal("cancelled") }),
  quickInviteSummarySchema.extend({ status: z.enum(["active", "ended"]) }),
]);
export const quickInvitesSchema = z.object({ active: z.array(quickInviteSchema), history: z.array(quickInvitePreviewSchema.pick({
  id: true, title: true, startAt: true,
}).extend({ status: z.enum(["ended", "cancelled"]) })) });

export type QuickInviteInput = z.infer<typeof createQuickInviteSchema>;
export type QuickInviteUpdate = z.infer<typeof updateQuickInviteSchema>;
export type QuickInviteInterest = z.infer<typeof quickInviteInterestSchema>;
export type QuickInvite = z.infer<typeof quickInviteSchema>;
export type QuickInviteChat = z.infer<typeof quickInviteChatSchema>;
export type QuickInvitePreview = z.infer<typeof quickInvitePreviewSchema>;
export type QuickInvites = z.infer<typeof quickInvitesSchema>;
