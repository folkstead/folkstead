import { expect, it } from "vitest";
import { z } from "zod";
import { createCommunitySchema } from "../../../libs/contracts/src/community";
import { createReplySchema, createThreadSchema } from "../../../libs/contracts/src/conversation";
import { createMeetupSchema } from "../../../libs/contracts/src/meetup";
import { profileDateSettingsSchema } from "../../../libs/contracts/src/profile-dates";

function messages(result: { success: boolean; error?: z.ZodError }, field: string) {
  const fieldErrors: Record<string, string[] | undefined> = result.error ? z.flattenError(result.error).fieldErrors : {};
  return fieldErrors[field];
}

it("tells members what to enter instead of showing validator text", () => {
  const community = createCommunitySchema.safeParse({ name: " ", purpose: "", displayName: "", guidelines: " ", theme: "grove" });
  expect(messages(community, "name")).toEqual(["Enter a community name."]);
  expect(messages(community, "purpose")).toEqual(["Say what brings you together."]);
  expect(messages(community, "displayName")).toEqual(["Enter a name."]);
  expect(messages(community, "guidelines")).toEqual(["Enter community guidelines."]);

  const thread = createThreadSchema.safeParse({ title: "", body: " " });
  expect(messages(thread, "title")).toEqual(["Enter a topic."]);
  expect(messages(thread, "body")).toEqual(["Enter a message."]);
  expect(messages(createReplySchema.safeParse({ body: "" }), "body")).toEqual(["Enter a reply."]);

  const meetup = createMeetupSchema.safeParse({
    title: "", description: "", localStart: "2040-01-15T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
    durationMinutes: 60, mode: "online", location: "", meetingUrl: "https://example.test/room",
  });
  expect(messages(meetup, "title")).toEqual(["Enter a title."]);
});

it("names a blank profile date field in plain words", () => {
  const result = profileDateSettingsSchema.safeParse({
    revision: 0,
    fields: [{ id: "6769c75d-9da3-4f0f-a15c-75913abe7fd2", name: " ", helpText: "", type: "date", format: "month-day", archived: false, sharing: "only-me" }],
    layout: { fieldIds: [], sections: [] },
  });
  const text = JSON.stringify(result.error?.issues);
  expect(text).toContain("Enter a name.");
  expect(text).not.toMatch(/Too small/);
});

it("names bad choice options in plain words", () => {
  const field = (options: { id: string; label: string }[]) => profileDateSettingsSchema.safeParse({
    revision: 0,
    fields: [{ id: "6769c75d-9da3-4f0f-a15c-75913abe7fd3", type: "choice", name: "Interests", helpText: "", archived: false, sharing: "community-visible", options }],
    layout: { fieldIds: [], sections: [] },
  });
  const one = { id: "6769c75d-9da3-4f0f-a15c-75913abe7fd4", label: "Host" };
  const two = { id: "6769c75d-9da3-4f0f-a15c-75913abe7fd5", label: " host " };
  expect(JSON.stringify(field([]).error?.issues)).toContain("Add at least one option.");
  expect(JSON.stringify(field([{ ...one, label: " " }]).error?.issues)).toContain("Enter a label for each option.");
  expect(JSON.stringify(field([one, two]).error?.issues)).toContain("Use a different label for each option.");
});
