import { z } from "zod";
import { chatChangesSchema, chatMessageSchema, chatPageSchema, chatPinsQuerySchema, removeChatMessageSchema } from "#contracts/chat";
import { createChatPollSchema } from "#contracts/chat-poll";
import { photoVersionSchema } from "#contracts/profile-photo";

// Each member may start this many new conversations per community in any rolling 24 hours.
export const directConversationDailyLimit = 20;

// Why a participant cannot send: the other member is not available. It covers a departed or suspended
// member and a block in either direction alike.
export const directSendBlockedReasonSchema = z.enum(["unavailable"]);
export type DirectSendBlockedReason = z.infer<typeof directSendBlockedReasonSchema>;

export const openDirectConversationSchema = z.strictObject({ memberId: z.uuid() });
export type OpenDirectConversation = z.infer<typeof openDirectConversationSchema>;

export const directLastLineLength = 160;

// What a conversation's row says about its last message. Only the two participants receive it.
export const directLastMessageSchema = z.discriminatedUnion("kind", [
  // The first line, as plain text.
  z.strictObject({ kind: z.literal("text"), isOwn: z.boolean(), text: z.string() }),
  // "photo-unavailable" is a photo without words while photos are off.
  z.strictObject({ kind: z.enum(["photo", "photo-unavailable", "poll", "removed"]), isOwn: z.boolean() }),
]);
export type DirectLastMessage = z.infer<typeof directLastMessageSchema>;

// The other member's community display name and photo are null once their membership is no longer active.
export const directConversationSchema = z.strictObject({
  id: z.uuid(),
  // The photo is their profile photo in this community. Optional, so a new client reads an older server.
  otherMember: z.strictObject({ membershipId: z.uuid(), displayName: z.string().nullable(), photoVersion: photoVersionSchema.nullable().optional() }),
  lastActivityAt: z.iso.datetime(),
  unreadCount: z.number().int().nonnegative(),
  muted: z.boolean(),
  blockedByMe: z.boolean(),
  canSend: z.boolean(),
  sendBlockedReason: directSendBlockedReasonSchema.nullable(),
  // Absent while nobody has written.
  lastMessage: directLastMessageSchema.optional(),
});
export type DirectConversation = z.infer<typeof directConversationSchema>;

export const directConversationsQuerySchema = chatPinsQuerySchema;
export type DirectConversationsQuery = z.infer<typeof directConversationsQuerySchema>;

export const directConversationListSchema = z.strictObject({
  items: z.array(directConversationSchema),
  nextCursor: z.string().nullable(),
});
export type DirectConversationList = z.infer<typeof directConversationListSchema>;

// Unread messages across unmuted conversations, for the Chat navigation item.
export const directUnreadSummarySchema = z.strictObject({ unread: z.number().int().nonnegative() });
export type DirectUnreadSummary = z.infer<typeof directUnreadSummarySchema>;

export const directMessageSchema = chatMessageSchema.pick({
  id: true, sequence: true, version: true, body: true, createdAt: true, updatedAt: true, isOwn: true, edited: true, removed: true,
  quote: true, reactionRevision: true, reactions: true, photo: true, photoHidden: true, poll: true,
}).extend({ conversationId: z.uuid() });
export type DirectMessage = z.infer<typeof directMessageSchema>;

export const directMessagePageSchema = chatPageSchema.extend({ items: z.array(directMessageSchema) });
export type DirectMessagePage = z.infer<typeof directMessagePageSchema>;

export const createDirectMessageSchema = z.strictObject({
  body: z.string().trim().max(2_000).default(""),
  quoteMessageId: z.uuid().optional(),
  photoId: z.uuid().optional(),
  poll: createChatPollSchema.optional(),
}).refine(({ body, photoId, poll }) => body.length > 0 || photoId !== undefined || poll !== undefined, {
  path: ["body"], message: "Enter a message or attach a photo.",
}).refine(({ body, photoId, poll }) => !poll || (!body && !photoId), {
  path: ["poll"], message: "Enter the question in the poll and remove the other attachment.",
});
export type CreateDirectMessage = z.infer<typeof createDirectMessageSchema>;

// Only the author removes a direct message, so there is no moderation reason.
export const removeDirectMessageSchema = removeChatMessageSchema.omit({ reason: true }).strict();
export type RemoveDirectMessage = z.infer<typeof removeDirectMessageSchema>;

export const directChangeKindSchema = z.enum(["created", "edited", "removed", "reaction-updated", "poll-updated"]);
export const directChangeSchema = z.object({
  cursor: z.number().int().positive(),
  kind: directChangeKindSchema,
  message: directMessageSchema,
});
export const directChangesSchema = chatChangesSchema.extend({ changes: z.array(directChangeSchema) });
export type DirectChanges = z.infer<typeof directChangesSchema>;

// The data of a `wakeup` event on the member's direct-message stream: an invalidation signal only. `head`
// moves when any of the member's conversations changes; `conversationId` names the one that changed, if known.
export const directEventSchema = z.strictObject({ head: z.number().int().nonnegative(), conversationId: z.uuid().nullable() });
export type DirectEvent = z.infer<typeof directEventSchema>;
