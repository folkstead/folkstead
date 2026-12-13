import { describe, expect, it } from "vitest";
import { chatMeetupCardSchema, chatMessageSchema } from "./chat.js";

describe("chatMeetupCardSchema", () => {
  it("accepts an unavailable card with no other fields", () => {
    expect(chatMeetupCardSchema.safeParse({ available: false }).success).toBe(true);
  });

  it("rejects an available card that carries no meetup", () => {
    expect(chatMeetupCardSchema.safeParse({ available: true }).success).toBe(false);
  });

  it("is the form of a message's meetup, which may still be null", () => {
    expect(chatMessageSchema.shape.meetup.safeParse(null).success).toBe(true);
    expect(chatMessageSchema.shape.meetup.safeParse({ available: false }).success).toBe(true);
    expect(chatMessageSchema.shape.meetup.safeParse({ available: true }).success).toBe(false);
  });
});
