import { describe, expect, it } from "vitest";
import { meetupDeclineReasonSchema, meetupRsvpSchema } from "../../../../libs/contracts/src/meetup.js";

const reply = { proposalRevision: 1, expectedRsvpVersion: 0, participationMode: null, shareAttendance: false };

describe("decline reason contract", () => {
  it.each(["time", "place", "not-this-time"])("accepts the reason %s with No", (declineReason) => {
    expect(meetupRsvpSchema.parse({ ...reply, answer: "no", declineReason }).declineReason).toBe(declineReason);
  });

  it("accepts No without a reason", () => {
    expect(meetupRsvpSchema.safeParse({ ...reply, answer: "no", declineReason: null }).success).toBe(true);
  });

  it("rejects an unknown reason", () => {
    expect(meetupDeclineReasonSchema.safeParse("busy").success).toBe(false);
    expect(meetupRsvpSchema.safeParse({ ...reply, answer: "no", declineReason: "busy" }).success).toBe(false);
  });

  it.each(["yes", "maybe", null])("rejects a reason with the answer %s", (answer) => {
    const result = meetupRsvpSchema.safeParse({
      ...reply, answer, declineReason: "time", participationMode: answer === null ? null : "online",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.some(({ path }) => path[0] === "declineReason")).toBe(true);
  });

  it.each(["yes", "maybe", null])("accepts a null reason with the answer %s", (answer) => {
    expect(meetupRsvpSchema.safeParse({ ...reply, answer, declineReason: null }).success).toBe(true);
  });

  it.each(["yes", "maybe", "no", null])("reads a body without the reason as null for the answer %s", (answer) => {
    const parsed = meetupRsvpSchema.parse({ ...reply, answer, participationMode: answer === "yes" || answer === "maybe" ? "online" : null });
    expect(parsed.declineReason).toBeNull();
  });
});
