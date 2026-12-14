import { z } from "zod";
import { meetupActionTargetSchema } from "#contracts/meetup";
import { chatMessageSchema, pageLimitSchema, sequenceSchema } from "#contracts/chat";
import { createChatPollSchema } from "#contracts/chat-poll";

// Chat's own contracts: photo limits, the message-sending, search, pin, and unread shapes, and the report flows. The message
// model itself (`chatMessageSchema`, pages, changes, reactions, notices) stays in `@folkstead/contracts/chat`: Direct Messages,
// Messaging, and Discussions read it too.
export const chatMeetupQuote = "Shared a Meetup";
export const chatThreadQuote = "Shared a discussion";
export { chatPhotoQuote } from "#contracts/chat";
// A photo is stored as WebP, longest side at most chatPhotoMaxSide, from an upload of at most chatPhotoMaxBytes.
// The upload limits live in `@folkstead/contracts/chat` because the browser checks them in every place that takes a photo.
export { chatPhotoHourlyLimit, chatPhotoMaxBytes } from "#contracts/chat";
export const chatPhotoMaxSide = 1600;

export const setChatPinSchema = z.object({ pinned: z.boolean(), operationKey: z.uuid() }).strict();
export type SetChatPin = z.infer<typeof setChatPinSchema>;

export const chatSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  cursor: z.string().min(1).max(2_000).optional(),
  limit: pageLimitSchema,
}).strict();
export type ChatSearchQuery = z.infer<typeof chatSearchQuerySchema>;
export const chatSearchPageSchema = z.object({
  items: z.array(chatMessageSchema), nextCursor: z.string().nullable(),
  changeCursors: z.object({ community: sequenceSchema, announcements: sequenceSchema }),
});
export const chatPinsPageSchema = z.object({
  items: z.array(chatMessageSchema), nextCursor: z.string().nullable(), changeCursor: sequenceSchema,
});

export const createChatMessageSchema = z.object({
  body: z.string().trim().max(2_000).default(""),
  quoteMessageId: z.uuid().optional(),
  meetupId: meetupActionTargetSchema.optional(),
  meetupPhotoId: z.uuid().optional(),
  threadId: z.uuid().optional(),
  photoId: z.uuid().optional(),
  poll: createChatPollSchema.optional(),
}).refine(({ meetupId, meetupPhotoId, threadId, photoId, poll }) => [meetupId, meetupPhotoId, threadId, photoId, poll].filter((item) => item !== undefined).length <= 1, {
  path: ["threadId"], message: "A message can have one attachment.",
}).refine(({ body, meetupId, meetupPhotoId, threadId, photoId, poll }) => body.length > 0 || [meetupId, meetupPhotoId, threadId, photoId, poll].some((item) => item !== undefined), {
  path: ["body"], message: "Enter a message or attach a photo or Meetup.",
}).refine(({ body, poll }) => !poll || !body, {
  path: ["body"], message: "Enter the question in the poll.",
}).refine(({ body, meetupPhotoId, quoteMessageId }) => !meetupPhotoId || (!body && !quoteMessageId), {
  path: ["meetupPhotoId"], message: "Send a Meetup photo as its own card.",
});
export type CreateChatMessage = z.infer<typeof createChatMessageSchema>;

const unreadCountSchema = z.number().int().nonnegative();
export const chatUnreadSummarySchema = z.strictObject({
  announcements: unreadCountSchema,
  community: unreadCountSchema,
});
export type ChatUnreadSummary = z.infer<typeof chatUnreadSummarySchema>;

// Reports about messages. The contracts are shared, since Community Admin and Staff review reports whether or not Chat is on.
export * from "#contracts/chat-reports";
