import { z } from "zod";
import { chatPollSchema } from "./chat-poll.js";
import { quickInviteChatSchema } from "./quick-invite.js";
import { dailyRoundupNoticeSchema } from "./daily-roundup.js";
import { meetupPhotoCardSchema } from "./meetup-photo.js";
import { sharedMeetupCardSchema } from "./meetup.js";
import { messageMentionSchema } from "./mention.js";
import { photoVersionSchema } from "./profile-photo.js";

// A Discussions topic shared into Chat. It stays here with the message model, which Direct Messages and Messaging also read
// (see P4 in docs/plans/ci-and-monorepo-structure.md).
export const sharedThreadSchema = z.discriminatedUnion("available", [
  z.object({ available: z.literal(true), id: z.uuid(), title: z.string() }),
  z.object({ available: z.literal(false) }),
]);
export type SharedThread = z.infer<typeof sharedThreadSchema>;

// A Meetup shared into Chat. When Meetups is off, the message keeps its place and the card says it is no longer available.
export const chatMeetupCardSchema = z.discriminatedUnion("available", [
  sharedMeetupCardSchema.extend({ available: z.literal(true) }),
  z.object({ available: z.literal(false) }),
]);
export type ChatMeetupCard = z.infer<typeof chatMeetupCardSchema>;

export const chatFeedSchema = z.enum(["community", "announcements"]);
export type ChatFeed = z.infer<typeof chatFeedSchema>;

export const sequenceSchema = z.number().int().nonnegative();
export const messageTextSchema = z.string().trim().min(1).max(2_000);
export const chatQuoteExcerptLength = 280;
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

export const chatQuoteSchema = z.object({
  messageId: z.uuid(),
  version: z.number().int().positive(),
  body: z.string().max(chatQuoteExcerptLength).nullable(),
  edited: z.boolean(),
  unavailable: z.boolean(),
});

// Activity notices take a place in the Community Chat feed but are not messages: they have no body, quote, or pin,
// and never count as unread. A removed notice stays in change feeds (removed: true) so live clients drop it, and is
// never listed again. An attendance notice that does not share attendance has no author. A celebration is the one
// notice members can react to and reply to; it is still never edited, removed, pinned, or reported.
export const celebrationUnits = ["week", "month", "year"] as const;
export const celebrationMilestoneSchema = z.strictObject({ unit: z.enum(celebrationUnits), count: z.int().positive() });
export type CelebrationMilestone = z.infer<typeof celebrationMilestoneSchema>;

/** The milestone as a short phrase: "1 week", "3 weeks", "13 months", "2 years". */
export function celebrationMilestoneLabel({ unit, count }: CelebrationMilestone) {
  return count + " " + unit + (count === 1 ? "" : "s");
}

export const chatNoticeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("member-joined") }),
  z.object({
    kind: z.literal("meetup-attendance"),
    meetup: z.object({ id: z.uuid(), title: z.string() }),
    attendanceShared: z.boolean(),
  }),
  // The author is the member celebrated. The field name is the field's current name; the date itself is never sent.
  z.object({ kind: z.literal("celebration"), milestone: celebrationMilestoneSchema, fieldName: z.string() }),
  z.object({ kind: z.literal("daily-tip"), text: z.string() }),
  dailyRoundupNoticeSchema,
]);
export type ChatNotice = z.infer<typeof chatNoticeSchema>;

// A photo upload may be at most this large, and each member may upload this many photos per community in any rolling hour.
export const chatPhotoMaxBytes = 8 * 1024 * 1024;
export const chatPhotoHourlyLimit = 30;
/** The code of the 404 an active member gets when adding or sending a photo while the place's photo switch is off. */
export const chatPhotosOffCode = "CHAT_PHOTOS_DISABLED";
// What a quote of a photo-only message reads.
export const chatPhotoQuote = "Photo";
export const chatPhotoSchema = z.strictObject({ width: z.number().int().positive(), height: z.number().int().positive() });
export type ChatPhoto = z.infer<typeof chatPhotoSchema>;
// A staged upload: it belongs to the uploader until a message claims it.
export const chatPhotoUploadSchema = chatPhotoSchema.extend({ id: z.uuid() });
export type ChatPhotoUpload = z.infer<typeof chatPhotoUploadSchema>;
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
  author: z.object({ id: z.uuid(), displayName: z.string(), photoVersion: photoVersionSchema.nullable().optional() }).nullable(),
  isOwn: z.boolean(),
  edited: z.boolean(),
  removed: z.boolean(),
  quote: chatQuoteSchema.nullable(),
  meetup: chatMeetupCardSchema.nullable(),
  quickInvite: quickInviteChatSchema.optional(),
  meetupPhoto: meetupPhotoCardSchema.optional(),
  thread: sharedThreadSchema.nullable(),
  // Where the message has a photo, its size; the image itself is read from the photo route. Optional so existing clients compile unchanged.
  photo: chatPhotoSchema.nullable().optional(),
  // Set when the message has a photo that the community's photo switch hides.
  photoHidden: z.literal(true).optional(),
  poll: chatPollSchema.optional(),
  reactionRevision: sequenceSchema,
  pinned: z.boolean(),
  pinRevision: sequenceSchema,
  reactions: z.array(z.object({ emoji: chatEmojiSchema, count: z.int().positive(), isOwn: z.boolean() })),
  // Saved mentions of active members and of everyone, by position in `body`, with each member's current name.
  mentions: z.array(messageMentionSchema),
  // True when the message mentions the viewer or everyone and the viewer is not its author.
  mentionsYou: z.boolean(),
  // The API always sends this (null for a message); it is optional only so existing clients compile unchanged.
  notice: chatNoticeSchema.nullable().optional(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

const optionalQuerySequence = z.string().regex(/^\d+$/).transform(Number).pipe(sequenceSchema).optional();
export const chatMessagesQuerySchema = z.object({
  beforeSequence: optionalQuerySequence,
  afterSequence: optionalQuerySequence,
  around: z.uuid().optional(),
  // The newest page, even with unread messages before it. Without an anchor, a page opens at the first unread message.
  newest: z.literal("true").optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).default(50),
}).check((context) => {
  const value = context.value;
  if ([value.beforeSequence, value.afterSequence, value.around, value.newest].filter((item) => item !== undefined).length > 1) {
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
  // Whether the viewer may add a new photo in this place now. Sent for every place.
  photosEnabled: z.boolean().optional(),
});
export type ChatPage = z.infer<typeof chatPageSchema>;

export const pageLimitSchema = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).default(20);
export const chatPinsQuerySchema = z.object({ cursor: z.string().min(1).max(2_000).optional(), limit: pageLimitSchema }).strict();
export type ChatPinsQuery = z.infer<typeof chatPinsQuerySchema>;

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
  kind: z.enum(["created", "edited", "removed", "quote-updated", "meetup-updated", "reaction-updated", "pin-updated", "poll-updated"]),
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
