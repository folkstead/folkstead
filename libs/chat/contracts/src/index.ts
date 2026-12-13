import { z } from "zod";
import { chatFeedSchema, chatMessageSchema, pageLimitSchema, sequenceSchema } from "#contracts/chat";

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
  meetupId: z.uuid().optional(),
  threadId: z.uuid().optional(),
  photoId: z.uuid().optional(),
}).refine(({ meetupId, threadId, photoId }) => [meetupId, threadId, photoId].filter((id) => id !== undefined).length <= 1, {
  path: ["threadId"], message: "A message can have one attachment.",
}).refine(({ body, meetupId, threadId, photoId }) => body.length > 0 || meetupId !== undefined || threadId !== undefined || photoId !== undefined, {
  path: ["body"], message: "Enter a message or attach a photo or Meetup.",
});
export type CreateChatMessage = z.infer<typeof createChatMessageSchema>;

const unreadCountSchema = z.number().int().nonnegative();
export const chatUnreadSummarySchema = z.strictObject({
  announcements: unreadCountSchema,
  community: unreadCountSchema,
});
export type ChatUnreadSummary = z.infer<typeof chatUnreadSummarySchema>;

// Report evidence is kept for 30 days after submission, and backups for 30 more.
export const chatReportEvidenceDays = 30;
export const chatReportBackupDays = 30;
// Each member may submit this many reports per community in any rolling 24 hours.
export const chatReportDailyLimit = 10;
export const chatReportReasonMaxLength = 500;
export const chatReportNoteMaxLength = 500;
export const chatReportMineLimit = 50;

// Where the reported message was: one of the shared feeds, or a direct message. A direct-message report
// carries only that message's text; reviewers never get its conversation or a link to it.
export const chatReportFeedSchema = z.enum([...chatFeedSchema.options, "direct"]);
export type ChatReportFeed = z.infer<typeof chatReportFeedSchema>;

export const chatReportStatusSchema = z.enum(["open", "resolved"]);
export type ChatReportStatus = z.infer<typeof chatReportStatusSchema>;

export const chatReportAudienceSchema = z.enum(["owners", "staff", "unavailable"]);
export type ChatReportAudience = z.infer<typeof chatReportAudienceSchema>;

export const chatReportPreviewSchema = z.strictObject({
  audience: chatReportAudienceSchema,
  messageVersion: z.number().int().positive(),
  hasOpenReport: z.boolean(),
  evidenceDays: z.literal(chatReportEvidenceDays),
  backupDays: z.literal(chatReportBackupDays),
});
export type ChatReportPreview = z.infer<typeof chatReportPreviewSchema>;

export const createChatReportSchema = z.strictObject({
  expectedMessageVersion: z.number().int().positive(),
  reason: z.string().trim().max(chatReportReasonMaxLength).optional(),
});
export type CreateChatReport = z.infer<typeof createChatReportSchema>;

// What the reporter sees of their own report: its status and dates only.
export const chatReportReceiptSchema = z.strictObject({
  id: z.uuid(),
  feed: chatReportFeedSchema,
  messageId: z.uuid(),
  submittedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  status: chatReportStatusSchema,
});
export type ChatReportReceipt = z.infer<typeof chatReportReceiptSchema>;

export const chatReportMineSchema = z.strictObject({ items: z.array(chatReportReceiptSchema) });
export type ChatReportMine = z.infer<typeof chatReportMineSchema>;

export const chatReportEvidenceSchema = z.strictObject({
  text: z.string().nullable(),
  attachment: z.strictObject({ kind: z.enum(["meetup", "discussion"]), title: z.string() }).nullable(),
  // The reported photo, readable by reviewers from the report's photo route until the evidence expires.
  photo: z.strictObject({ width: z.number().int().positive(), height: z.number().int().positive() }).nullable().optional(),
});

// Owners cannot remove a direct message, so "message-removed" is not an outcome for a direct-message report.
export const communityChatReportOutcomeSchema = z.enum(["no-action", "message-removed", "member-action"]);
export const staffChatReportOutcomeSchema = z.enum(["no-action", "community-suspended", "account-suspended"]);
export const chatReportOutcomeSchema = z.enum(["no-action", "message-removed", "member-action", "community-suspended", "account-suspended"]);
export type ChatReportOutcome = z.infer<typeof chatReportOutcomeSchema>;

// Display names are community-scoped and null for a member who has left.
const reportFields = {
  id: z.uuid(),
  feed: chatReportFeedSchema,
  messageId: z.uuid(),
  messageVersion: z.number().int().positive(),
  version: z.number().int().positive(),
  submittedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  expired: z.boolean(),
  status: chatReportStatusSchema,
  outcome: chatReportOutcomeSchema.nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  note: z.string().nullable(),
  reporterDisplayName: z.string().nullable(),
  reportedDisplayName: z.string().nullable(),
  reason: z.string().nullable(),
  evidence: chatReportEvidenceSchema.nullable(),
};

export const chatReportItemSchema = z.strictObject(reportFields);
export type ChatReportItem = z.infer<typeof chatReportItemSchema>;

export const chatReportDetailSchema = z.strictObject({
  ...reportFields,
  // Null for a direct-message report: reviewers get no live state or link for it.
  liveMessage: z.strictObject({ feed: chatFeedSchema, messageId: z.uuid(), state: z.enum(["available", "removed", "unavailable"]) }).nullable(),
});
export type ChatReportDetail = z.infer<typeof chatReportDetailSchema>;

export const chatReportListQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(2_000).optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).default(20),
});
export type ChatReportListQuery = z.infer<typeof chatReportListQuerySchema>;

export const chatReportListSchema = z.strictObject({ items: z.array(chatReportItemSchema), nextCursor: z.string().nullable() });
export type ChatReportList = z.infer<typeof chatReportListSchema>;

export const chatReportSummarySchema = z.strictObject({ open: z.number().int().nonnegative() });
export type ChatReportSummary = z.infer<typeof chatReportSummarySchema>;

const resolveNoteSchema = z.string().trim().max(chatReportNoteMaxLength).optional();
export const resolveChatReportSchema = z.strictObject({
  outcome: communityChatReportOutcomeSchema,
  note: resolveNoteSchema,
  expectedVersion: z.number().int().positive(),
});
export type ResolveChatReport = z.infer<typeof resolveChatReportSchema>;

export const staffChatReportItemSchema = z.strictObject({
  ...reportFields,
  communityId: z.uuid(),
  communityName: z.string(),
});
export type StaffChatReportItem = z.infer<typeof staffChatReportItemSchema>;

export const staffChatReportListSchema = z.strictObject({ items: z.array(staffChatReportItemSchema), nextCursor: z.string().nullable() });
export type StaffChatReportList = z.infer<typeof staffChatReportListSchema>;

export const resolveStaffChatReportSchema = z.strictObject({
  outcome: staffChatReportOutcomeSchema,
  note: resolveNoteSchema,
  expectedVersion: z.number().int().positive(),
});
export type ResolveStaffChatReport = z.infer<typeof resolveStaffChatReportSchema>;

export const staffSessionSchema = z.strictObject({ staff: z.boolean() });
export type StaffSession = z.infer<typeof staffSessionSchema>;
