import { z } from "zod";

/** The reserved mention word: `@everyone` is never a member's name, whatever the case. */
export const everyoneMention = "everyone";
/** Shown inline under the message field when anyone but the owner (or a Discussion) writes `@everyone`. */
export const everyoneMentionError = "Only the owner and admins can mention everyone in Community Chat and Announcements.";
/** A suggestion list is short; the composer narrows it by typing. */
export const mentionSuggestionLimit = 8;
export const mentionQueryMaxLength = 60;

// One saved mention: the span `[start, end)` of the stored (trimmed) body that begins at its "@". Spans are saved
// by the server only; a client never sends them. `memberId` is null for `@everyone`, whose `displayName` is
// `everyone` (clients render "@" followed by the display name either way). For a member it is the member's
// current name, not the text that was typed.
export const messageMentionSchema = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  memberId: z.uuid().nullable(),
  displayName: z.string().min(1),
}).refine(({ start, end }) => end > start, { path: ["end"], message: "A mention ends after it starts." });
export type MessageMention = z.infer<typeof messageMentionSchema>;

export const messageMentionsSchema = z.array(messageMentionSchema);

// An empty query lists the first members alphabetically; a longer one is matched by the server.
export const mentionSuggestionsQuerySchema = z.object({
  q: z.string().trim().max(mentionQueryMaxLength).default(""),
}).strict();
export type MentionSuggestionsQuery = z.infer<typeof mentionSuggestionsQuerySchema>;

export const mentionSuggestionSchema = z.object({ id: z.uuid(), displayName: z.string() });
export const mentionSuggestionsSchema = z.object({
  items: z.array(mentionSuggestionSchema).max(mentionSuggestionLimit),
});
export type MentionSuggestions = z.infer<typeof mentionSuggestionsSchema>;
