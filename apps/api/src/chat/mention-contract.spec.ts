import { expect, it } from "vitest";
import { chatMessageSchema } from "../../../../libs/contracts/src/chat.js";
import { replySchema, threadDetailSchema } from "#discussions/contracts";
import {
  everyoneMention, everyoneMentionError, mentionSuggestionLimit, mentionSuggestionsQuerySchema, mentionSuggestionsSchema, messageMentionSchema,
} from "../../../../libs/contracts/src/mention.js";

const id = "6f1c2f3e-3a4b-4d5e-8f60-0123456789ab";
const mention = { start: 0, end: 4, memberId: id, displayName: "Ana" };

it("exports the reserved word and its error", () => {
  expect(everyoneMention).toBe("everyone");
  expect(everyoneMentionError).toBe("Only the owner and admins can mention everyone in Community Chat and Announcements.");
});

it("accepts a member mention and an everyone mention, and rejects an empty or negative span", () => {
  expect(messageMentionSchema.safeParse(mention).success).toBe(true);
  expect(messageMentionSchema.safeParse({ start: 2, end: 11, memberId: null, displayName: everyoneMention }).success).toBe(true);
  expect(messageMentionSchema.safeParse({ ...mention, end: 0 }).success).toBe(false);
  expect(messageMentionSchema.safeParse({ ...mention, start: 4 }).success).toBe(false);
  expect(messageMentionSchema.safeParse({ ...mention, start: -1 }).success).toBe(false);
  expect(messageMentionSchema.safeParse({ ...mention, memberId: "not a uuid" }).success).toBe(false);
});

it("requires mentions and mentionsYou on messages, replies, and Discussions", () => {
  const reply = { id, body: "hi @Ana", authorDisplayName: "Bo", createdAt: "2026-01-01T00:00:00.000Z", photo: null };
  expect(replySchema.safeParse(reply).success).toBe(false);
  expect(replySchema.parse({ ...reply, mentions: [mention], mentionsYou: true }).mentionsYou).toBe(true);
  const topic = { ...reply, title: "Topic", canSetOutcome: false, mentions: [], mentionsYou: false, photo: null, photosEnabled: false, outcome: null };
  expect(threadDetailSchema.parse(topic).outcome).toBeNull();
  expect(threadDetailSchema.safeParse({ ...topic, outcome: reply }).success).toBe(false);
  expect(threadDetailSchema.parse({ ...topic, outcome: { ...reply, mentions: [], mentionsYou: false } }).outcome?.mentions).toEqual([]);
  expect(chatMessageSchema.shape.mentions).toBeDefined();
  expect(chatMessageSchema.shape.mentionsYou).toBeDefined();
});

it("trims the suggestion query, allows it empty, and bounds it at 60 characters", () => {
  expect(mentionSuggestionsQuerySchema.parse({})).toEqual({ q: "" });
  expect(mentionSuggestionsQuerySchema.parse({ q: "  an  " })).toEqual({ q: "an" });
  expect(mentionSuggestionsQuerySchema.safeParse({ q: "x".repeat(60) }).success).toBe(true);
  expect(mentionSuggestionsQuerySchema.safeParse({ q: "x".repeat(61) }).success).toBe(false);
  expect(mentionSuggestionsQuerySchema.safeParse({ q: ["a", "b"] }).success).toBe(false);
  expect(mentionSuggestionsQuerySchema.safeParse({ q: "a", extra: "x" }).success).toBe(false);
});

it("lists at most eight suggestions", () => {
  const item = { id, displayName: "Ana" };
  expect(mentionSuggestionsSchema.safeParse({ items: Array.from({ length: mentionSuggestionLimit }, () => item) }).success).toBe(true);
  expect(mentionSuggestionsSchema.safeParse({ items: Array.from({ length: mentionSuggestionLimit + 1 }, () => item) }).success).toBe(false);
});
