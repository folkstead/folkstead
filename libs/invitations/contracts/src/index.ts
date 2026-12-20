import { currentTermsVersion } from "#contracts/legal";
import { z } from "zod";
import { chatHistoryAccessSchema, displayNameSchema } from "#contracts/community";
import { createOperationSchema } from "#contracts/create-operation";
import { newPasswordSchema, usernameSchema } from "#contracts/account";

export const issueInvitationSchema = z.object({
  email: z.email().max(254).trim().transform((email) => email.toLowerCase()),
}).strict();

export const acceptInvitationSchema = z.object({
  displayName: displayNameSchema,
  guidelinesAccepted: z.literal(true),
  guidelines: z.string().min(1).max(1_000),
}).strict();

const recipientLabelSchema = z.string().trim().min(1).max(80);

export const generateUnboundInvitationSchema = z.strictObject({
  operationId: createOperationSchema.shape.operationKey,
  recipientLabel: recipientLabelSchema.optional(),
});

export const addMemberDirectlySchema = z.strictObject({
  operationId: createOperationSchema.shape.operationKey,
  displayName: displayNameSchema,
});

export const invitationRegistrationSchema = z.strictObject({
  enrollmentKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  username: usernameSchema,
  password: newPasswordSchema,
  ageConfirmed: z.literal(true),
  termsVersion: z.literal(currentTermsVersion),
  acceptance: acceptInvitationSchema,
});

const invitationDetailsSchema = z.object({
  id: z.uuid(),
  status: z.enum(["pending", "accepted", "revoked", "expired"]),
  expiresAt: z.iso.datetime(),
});

export const boundInvitationSchema = invitationDetailsSchema.extend({
  email: z.email(),
  deliveryStatus: z.enum(["pending", "sent", "failed", "not_requested"]),
});

const unboundInvitationSchema = invitationDetailsSchema.extend({
  email: z.null(),
  recipientLabel: recipientLabelSchema.nullable(),
  deliveryStatus: z.literal("not_requested"),
});

export const invitationSchema = z.union([boundInvitationSchema, unboundInvitationSchema]);
export const invitationsSchema = z.array(invitationSchema);

export const generatedInvitationSchema = z.object({
  invitation: boundInvitationSchema,
  url: z.url(),
});

export const generatedUnboundInvitationSchema = z.object({
  invitation: unboundInvitationSchema,
  url: z.url().optional(),
});

export const directMemberLinkSchema = generatedUnboundInvitationSchema.extend({
  // A hint for the admin. Joining is what enforces unique names.
  nameTaken: z.boolean(),
});

export const invitationPreviewSchema = z.object({
  name: z.string(),
  purpose: z.string(),
  guidelines: z.string(),
  // Absent while Chat is off or locked, so the join page says nothing about Chat.
  chatHistory: chatHistoryAccessSchema.optional(),
  // The name an admin suggested when adding someone directly. Absent from every other link.
  proposedDisplayName: displayNameSchema.optional(),
});

export type Invitation = z.infer<typeof invitationSchema>;
export type BoundInvitation = z.infer<typeof boundInvitationSchema>;
export type UnboundInvitation = z.infer<typeof unboundInvitationSchema>;
export type GenerateUnboundInvitation = z.input<typeof generateUnboundInvitationSchema>;
export type AddMemberDirectly = z.infer<typeof addMemberDirectlySchema>;
export type DirectMemberLink = z.infer<typeof directMemberLinkSchema>;
export type AcceptInvitation = z.infer<typeof acceptInvitationSchema>;
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;
