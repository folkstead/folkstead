import { z } from "zod";
import { chatHistoryAccessSchema, displayNameSchema } from "#contracts/community";

export const issueInvitationSchema = z.object({
  email: z.email().max(254).trim().transform((email) => email.toLowerCase()),
}).strict();

export const acceptInvitationSchema = z.object({
  displayName: displayNameSchema,
  guidelinesAccepted: z.literal(true),
  guidelines: z.string().min(1).max(1_000),
}).strict();

export const invitationSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  status: z.enum(["pending", "accepted", "revoked", "expired"]),
  deliveryStatus: z.enum(["pending", "sent", "failed", "not_requested"]),
  expiresAt: z.iso.datetime(),
});

export const invitationsSchema = z.array(invitationSchema);

export const generatedInvitationSchema = z.object({
  invitation: invitationSchema,
  url: z.url(),
});

export const invitationPreviewSchema = z.object({
  name: z.string(),
  purpose: z.string(),
  guidelines: z.string(),
  // Absent while Chat is off or locked, so the join page says nothing about Chat.
  chatHistory: chatHistoryAccessSchema.optional(),
});

export type Invitation = z.infer<typeof invitationSchema>;
export type AcceptInvitation = z.infer<typeof acceptInvitationSchema>;
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;
