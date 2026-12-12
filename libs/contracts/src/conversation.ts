import { z } from "zod";
import { messageMentionSchema } from "./mention.js";

export const createThreadSchema = z.object({
  title: z.string().trim().min(1, "Enter a topic.").max(120),
  body: z.string().trim().min(1, "Enter a message.").max(3_000),
}).strict();

export const createReplySchema = z.object({
  body: z.string().trim().min(1, "Enter a reply.").max(1_000),
}).strict();

export const cursorQuerySchema = z.object({ cursor: z.uuid().optional() }).strict();

export const replySchema = z.object({
  id: z.uuid(),
  body: z.string(),
  authorDisplayName: z.string(),
  createdAt: z.iso.datetime(),
  // Saved mentions by position in `body` (members only: a Discussion has no @everyone), with current names.
  mentions: z.array(messageMentionSchema),
  mentionsYou: z.boolean(),
});

export const threadSchema = replySchema.extend({ title: z.string() });
export const setOutcomeSchema = z.object({ replyId: z.uuid().nullable() }).strict();
export const threadDetailSchema = threadSchema.extend({ canSetOutcome: z.boolean(), outcome: replySchema.nullable() });
export const threadListItemSchema = threadSchema.extend({
  replyCount: z.number().int().nonnegative(),
  lastActivityAt: z.iso.datetime(),
});
// List cursors are opaque to clients: "<asOfMs>_<threadId>" pins the page set to one moment.
export const threadPageSchema = z.object({ items: z.array(threadListItemSchema), nextCursor: z.string().nullable() });
export const threadListQuerySchema = z.object({
  cursor: z.string().regex(/^\d{1,15}_/).transform((value, context) => {
    const separator = value.indexOf("_");
    const id = z.uuid().safeParse(value.slice(separator + 1));
    if (!id.success) {
      context.addIssue({ code: "custom", message: "Invalid cursor." });
      return z.NEVER;
    }
    return { asOf: Number(value.slice(0, separator)), id: id.data };
  }).optional(),
}).strict();
export const replyPageSchema = z.object({ items: z.array(replySchema), nextCursor: z.uuid().nullable() });

export type CreateThread = z.infer<typeof createThreadSchema>;
export type CreateReply = z.infer<typeof createReplySchema>;
export type Thread = z.infer<typeof threadSchema>;
export type ThreadListItem = z.infer<typeof threadListItemSchema>;
export type SetOutcome = z.infer<typeof setOutcomeSchema>;
export type ThreadDetail = z.infer<typeof threadDetailSchema>;
export type Reply = z.infer<typeof replySchema>;

export const sharedThreadSchema = z.discriminatedUnion("available", [
  z.object({ available: z.literal(true), id: z.uuid(), title: z.string() }),
  z.object({ available: z.literal(false) }),
]);
export type SharedThread = z.infer<typeof sharedThreadSchema>;
