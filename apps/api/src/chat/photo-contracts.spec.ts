import { expect, it } from "vitest";
import { chatPhotoQuote, createChatMessageSchema } from "#chat/contracts";
import { chatPhotoQuote as sharedQuote } from "../../../../libs/contracts/src/chat.js";
import { createDirectMessageSchema } from "#direct-messages/contracts";
import { createReplySchema, createThreadSchema } from "#discussions/contracts";

const photoId = "6f1c2f3e-3a4b-4d5e-8f60-0123456789ab";
const meetupId = "7a1c2f3e-3a4b-4d5e-8f60-0123456789ab";

it("accepts a direct message that is a photo alone or a photo with a caption, and refuses an empty one", () => {
  expect(createDirectMessageSchema.parse({ photoId })).toEqual({ body: "", photoId });
  expect(createDirectMessageSchema.parse({ body: " Look ", photoId })).toEqual({ body: "Look", photoId });
  expect(createDirectMessageSchema.parse({ body: "Hi" })).toEqual({ body: "Hi" });
  const empty = createDirectMessageSchema.safeParse({ body: "  " });
  expect(empty.success).toBe(false);
  expect(empty.error?.issues.map(({ path }) => path)).toContainEqual(["body"]);
  expect(createDirectMessageSchema.safeParse({}).success).toBe(false);
  expect(createDirectMessageSchema.safeParse({ photoId: "not-an-id" }).success).toBe(false);
  expect(createDirectMessageSchema.safeParse({ photoId, extra: 1 }).success).toBe(false);
  expect(createDirectMessageSchema.safeParse({ body: "x".repeat(2_001), photoId }).success).toBe(false);
});

it("accepts a topic or reply that is a photo alone or a photo with text, and refuses an empty one", () => {
  expect(createThreadSchema.parse({ title: "Garden", photoId })).toEqual({ title: "Garden", body: "", photoId });
  expect(createThreadSchema.parse({ title: "Garden", body: "Beds", photoId })).toEqual({ title: "Garden", body: "Beds", photoId });
  expect(createThreadSchema.safeParse({ title: "Garden" }).success).toBe(false);
  expect(createThreadSchema.safeParse({ title: "", photoId }).success).toBe(false);
  expect(createReplySchema.parse({ photoId })).toEqual({ body: "", photoId });
  expect(createReplySchema.parse({ body: "Nice" })).toEqual({ body: "Nice" });
  expect(createReplySchema.safeParse({ body: " " }).success).toBe(false);
  expect(createReplySchema.safeParse({ body: "x", photoId, other: 1 }).success).toBe(false);
});

it("still refuses a Chat message with two attachments, and reads a photo-only quote as Photo", () => {
  expect(createChatMessageSchema.safeParse({ photoId }).success).toBe(true);
  expect(createChatMessageSchema.safeParse({ photoId, meetupId }).success).toBe(false);
  expect(chatPhotoQuote).toBe("Photo");
  expect(sharedQuote).toBe(chatPhotoQuote);
});
