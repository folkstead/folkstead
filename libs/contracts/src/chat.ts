import { z } from "zod";
import { sharedThreadSchema } from "./conversation.js";
import { sharedMeetupSchema } from "./meetup.js";

export const chatFeedSchema = z.enum(["community", "announcements"]);
export type ChatFeed = z.infer<typeof chatFeedSchema>;

const sequenceSchema = z.number().int().nonnegative();
export const messageTextSchema = z.string().trim().min(1).max(2_000);
export const chatQuoteExcerptLength = 280;
export const chatMeetupQuote = "Shared a Meetup";
export const chatThreadQuote = "Shared a discussion";
/** In the order reactions are listed everywhere: the action sheet, the picker, and the pills under a message. */
export const chatEmojis = ["like", "love", "laugh", "celebrate", "surprised", "folded-hands"] as const;
export const chatEmojiSchema = z.enum(chatEmojis);
export type ChatEmoji = z.infer<typeof chatEmojiSchema>;

export const setChatReactionSchema = z.object({
  emoji: chatEmojiSchema,
  active: z.boolean(),
  operationKey: z.uuid(),
}).strict();
export type SetChatReaction = z.infer<typeof setChatReactionSchema>;

export const setChatPinSchema = z.object({ pinned: z.boolean(), operationKey: z.uuid() }).strict();
export type SetChatPin = z.infer<typeof setChatPinSchema>;

export const chatQuoteSchema = z.object({
  messageId: z.uuid(),
  version: z.number().int().positive(),
  body: z.string().max(chatQuoteExcerptLength).nullable(),
  edited: z.boolean(),
  unavailable: z.boolean(),
});

// Activity notices take a place in the Community Chat feed but are not messages: they have no body, reactions,
// quote, or pin, and never count as unread. A removed notice stays in change feeds (removed: true) so live
// clients drop it, and is never listed again. An attendance notice that does not share attendance has no author.
export const chatNoticeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("member-joined") }),
  z.object({
    kind: z.literal("meetup-attendance"),
    meetup: z.object({ id: z.uuid(), title: z.string() }),
    attendanceShared: z.boolean(),
  }),
]);
export type ChatNotice = z.infer<typeof chatNoticeSchema>;

// The chat-arrivals stream names only the new message, and null for the connection's opening event.
export const chatArrivalSchema = z.strictObject({ messageId: z.uuid().nullable() });
export type ChatArrival = z.infer<typeof chatArrivalSchema>;

export const chatMessageSchema = z.object({
  id: z.uuid(),
  feed: chatFeedSchema,
  sequence: sequenceSchema,
  version: z.number().int().positive(),
  body: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  author: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  isOwn: z.boolean(),
  edited: z.boolean(),
  removed: z.boolean(),
  quote: chatQuoteSchema.nullable(),
  meetup: sharedMeetupSchema.nullable(),
  thread: sharedThreadSchema.nullable(),
  reactionRevision: sequenceSchema,
  pinned: z.boolean(),
  pinRevision: sequenceSchema,
  reactions: z.array(z.object({ emoji: chatEmojiSchema, count: z.int().positive(), isOwn: z.boolean() })),
  // The API always sends this (null for a message); it is optional only so existing clients compile unchanged.
  notice: chatNoticeSchema.nullable().optional(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

const optionalQuerySequence = z.string().regex(/^\d+$/).transform(Number).pipe(sequenceSchema).optional();
export const chatMessagesQuerySchema = z.object({
  beforeSequence: optionalQuerySequence,
  afterSequence: optionalQuerySequence,
  around: z.uuid().optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).default(50),
}).check((context) => {
  const value = context.value;
  if ([value.beforeSequence, value.afterSequence, value.around].filter((item) => item !== undefined).length > 1) {
    context.issues.push({ code: "custom", message: "Choose one timeline anchor", input: value });
  }
});
export type ChatMessagesQuery = z.infer<typeof chatMessagesQuerySchema>;

export const chatPageSchema = z.object({
  items: z.array(chatMessageSchema),
  hasOlder: z.boolean(),
  hasNewer: z.boolean(),
  changeCursor: sequenceSchema,
  feedHead: sequenceSchema,
  viewerMembershipId: z.uuid(),
  readSequence: sequenceSchema,
  firstUnreadSequence: sequenceSchema.nullable(),
  unreadCount: sequenceSchema,
});
export type ChatPage = z.infer<typeof chatPageSchema>;

const pageLimitSchema = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).default(20);
export const chatSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  cursor: z.string().min(1).max(2_000).optional(),
  limit: pageLimitSchema,
}).strict();
export type ChatSearchQuery = z.infer<typeof chatSearchQuerySchema>;
export const chatPinsQuerySchema = z.object({ cursor: z.string().min(1).max(2_000).optional(), limit: pageLimitSchema }).strict();
export type ChatPinsQuery = z.infer<typeof chatPinsQuerySchema>;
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
  meetupId: z.uuid().optional(),
  threadId: z.uuid().optional(),
}).refine(({ meetupId, threadId }) => meetupId === undefined || threadId === undefined, {
  path: ["threadId"], message: "A message can have one attachment.",
}).refine(({ body, meetupId, threadId }) => body.length > 0 || meetupId !== undefined || threadId !== undefined, {
  path: ["body"], message: "Enter a message or attach a Meetup.",
});
export type CreateChatMessage = z.infer<typeof createChatMessageSchema>;

export const editChatMessageSchema = z.object({
  body: messageTextSchema,
  expectedVersion: z.number().int().positive(),
  operationKey: z.uuid(),
});
export type EditChatMessage = z.infer<typeof editChatMessageSchema>;

export const removeChatMessageSchema = z.object({
  expectedVersion: z.number().int().positive(),
  operationKey: z.uuid(),
  reason: z.string().trim().min(1).max(500).optional(),
});
export type RemoveChatMessage = z.infer<typeof removeChatMessageSchema>;

export const chatChangesQuerySchema = z.object({
  after: z.string().regex(/^\d+$/).transform(Number).pipe(sequenceSchema).default(0),
  through: optionalQuerySequence,
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(100)).default(100),
});
export type ChatChangesQuery = z.infer<typeof chatChangesQuerySchema>;

export const chatChangeSchema = z.object({
  cursor: z.number().int().positive(),
  kind: z.enum(["created", "edited", "removed", "quote-updated", "meetup-updated", "reaction-updated", "pin-updated"]),
  message: chatMessageSchema,
});
export const chatChangesSchema = z.object({
  changes: z.array(chatChangeSchema),
  nextCursor: sequenceSchema,
  capturedCursor: sequenceSchema,
  hasMore: z.boolean(),
  feedHead: sequenceSchema,
  resetRequired: z.boolean(),
});
export type ChatChanges = z.infer<typeof chatChangesSchema>;

export const chatReadPositionSchema = z.object({ sequence: sequenceSchema });
export type ChatReadPosition = z.infer<typeof chatReadPositionSchema>;

const unreadCountSchema = z.number().int().nonnegative();
export const chatUnreadSummarySchema = z.strictObject({
  announcements: unreadCountSchema,
  community: unreadCountSchema,
});
export type ChatUnreadSummary = z.infer<typeof chatUnreadSummarySchema>;
