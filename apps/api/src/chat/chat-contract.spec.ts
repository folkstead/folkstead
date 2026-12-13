import { expect, it } from "vitest";
import { createChatMessageSchema } from "#chat/contracts";
import { chatMessageSchema } from "../../../../libs/contracts/src/chat.js";

const id = "6f1c2f3e-3a4b-4d5e-8f60-0123456789ab";
const other = "7a1c2f3e-3a4b-4d5e-8f60-0123456789ab";

it("accepts a discussion attachment with or without a caption", () => {
  expect(createChatMessageSchema.safeParse({ threadId: id }).success).toBe(true);
  expect(createChatMessageSchema.safeParse({ body: "Look", threadId: id }).success).toBe(true);
  expect(createChatMessageSchema.safeParse({}).success).toBe(false);
});

it("rejects two attachments on the thread field", () => {
  const result = createChatMessageSchema.safeParse({ meetupId: id, threadId: other });
  expect(result.success).toBe(false);
  expect(result.error?.issues.map(({ path }) => path)).toContainEqual(["threadId"]);
});

it("keeps the parsed shape of an existing request byte-identical", () => {
  expect(JSON.stringify(createChatMessageSchema.parse({ body: "hi" }))).toBe('{"body":"hi"}');
  expect(JSON.stringify(createChatMessageSchema.parse({ body: "hi", meetupId: id }))).toBe(`{"body":"hi","meetupId":"${id}"}`);
});

const message = {
  id, feed: "community", sequence: 1, version: 1, body: null, createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z", author: null, isOwn: false, edited: false, removed: false, quote: null,
  meetup: null, reactionRevision: 0, pinned: false, pinRevision: 0, reactions: [], mentions: [], mentionsYou: false,
};

it("requires the thread projection and accepts both union members", () => {
  expect(chatMessageSchema.safeParse(message).success).toBe(false);
  expect(chatMessageSchema.parse({ ...message, thread: null }).thread).toBeNull();
  expect(chatMessageSchema.parse({ ...message, thread: { available: true, id, title: "Topic" } }).thread)
    .toEqual({ available: true, id, title: "Topic" });
  expect(chatMessageSchema.parse({ ...message, thread: { available: false, id, title: "Secret" } }).thread)
    .toEqual({ available: false });
});

it("accepts both notice shapes and still parses a message without one", () => {
  const base = { ...message, thread: null };
  expect(chatMessageSchema.parse(base).notice).toBeUndefined();
  expect(chatMessageSchema.parse({ ...base, notice: null }).notice).toBeNull();
  expect(chatMessageSchema.parse({ ...base, notice: { kind: "member-joined" } }).notice).toEqual({ kind: "member-joined" });
  const attendance = { kind: "meetup-attendance", meetup: { id, title: "Walk" }, attendanceShared: false };
  expect(chatMessageSchema.parse({ ...base, notice: attendance }).notice).toEqual(attendance);
  expect(chatMessageSchema.safeParse({ ...base, notice: { kind: "meetup-attendance", meetup: { id, title: "Walk" } } }).success).toBe(false);
  expect(chatMessageSchema.safeParse({ ...base, notice: { kind: "other" } }).success).toBe(false);
});
