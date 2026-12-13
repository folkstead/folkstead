import { expect, it } from "vitest";
import {
  chatNoticesSettingSchema, communitySchema, communityTimeZoneSchema, createCommunitySchema, updateChatNoticesSchema, updateCommunityTimeZoneSchema,
} from "../../../../libs/contracts/src/community.js";

const draft = { name: "Table", purpose: "Eat", displayName: "Alex", guidelines: "Kind", theme: "grove" };

it.each(["UTC", "America/New_York", "Europe/London", "Etc/GMT+5", "Asia/Kolkata", "America/Argentina/Buenos_Aires"])("accepts the zone %s as given", (zone) => {
  expect(communityTimeZoneSchema.parse(zone)).toBe(zone);
});

it("does not canonicalize a valid zone", () => {
  expect(communityTimeZoneSchema.parse("america/new_york")).toBe("america/new_york");
  expect(communityTimeZoneSchema.parse("  UTC ")).toBe("UTC");
});

it.each(["", "Not/AZone", "Mars", "1UTC", "UTC; DROP", "America/New York", "a".repeat(101)])("rejects the zone %j", (zone) => {
  const result = communityTimeZoneSchema.safeParse(zone);
  expect(result.success).toBe(false);
  expect(result.error?.issues[0]?.message).toBe("Choose a valid time zone.");
});

it("makes the zone optional when creating, and validates it when present", () => {
  expect(createCommunitySchema.safeParse(draft).success).toBe(true);
  expect(createCommunitySchema.safeParse({ ...draft, timeZone: "Europe/Paris" }).success).toBe(true);
  expect(createCommunitySchema.safeParse({ ...draft, timeZone: "Nowhere/Land" }).success).toBe(false);
});

it("requires both zones to be valid when changing the zone", () => {
  expect(updateCommunityTimeZoneSchema.safeParse({ timeZone: "UTC", expectedTimeZone: "Europe/Paris" }).success).toBe(true);
  expect(updateCommunityTimeZoneSchema.safeParse({ timeZone: "UTC" }).success).toBe(false);
  expect(updateCommunityTimeZoneSchema.safeParse({ timeZone: "Bad/Zone", expectedTimeZone: "UTC" }).success).toBe(false);
  expect(updateCommunityTimeZoneSchema.safeParse({ timeZone: "UTC", expectedTimeZone: "UTC", extra: 1 }).success).toBe(false);
});

it("accepts only on and off for each notice, and requires the expected values", () => {
  const on = { joinNotices: "on", attendanceNotices: "off" };
  expect(chatNoticesSettingSchema.safeParse(on).success).toBe(true);
  expect(chatNoticesSettingSchema.safeParse({ ...on, joinNotices: "maybe" }).success).toBe(false);
  expect(chatNoticesSettingSchema.safeParse({ joinNotices: "on" }).success).toBe(false);
  expect(updateChatNoticesSchema.safeParse({ ...on, expected: on }).success).toBe(true);
  expect(updateChatNoticesSchema.safeParse(on).success).toBe(false);
  expect(updateChatNoticesSchema.safeParse({ ...on, expected: { ...on, extra: 1 } }).success).toBe(false);
});

it("requires a zone on every community summary", () => {
  const summary = {
    id: "0b3f0a0e-8e0c-4f6b-9f6e-3a1d3f5f4b11", slug: "table", name: "Table", purpose: "Eat", guidelines: "Kind", theme: "grove",
    hasLogo: false, features: [], membership: { displayName: "Alex", role: "owner" },
  };
  expect(communitySchema.safeParse(summary).success).toBe(false);
  expect(communitySchema.safeParse({ ...summary, timeZone: "UTC" }).success).toBe(true);
});

it("requires the effective features, and reads a feature name it does not know", () => {
  const summary = {
    id: "0b3f0a0e-8e0c-4f6b-9f6e-3a1d3f5f4b11", slug: "table", name: "Table", purpose: "Eat", guidelines: "Kind", theme: "grove",
    timeZone: "UTC", hasLogo: false, membership: { displayName: "Alex", role: "owner" },
  };
  expect(communitySchema.safeParse(summary).success).toBe(false);
  expect(communitySchema.safeParse({ ...summary, features: ["members-directory", "a-newer-feature"] }).success).toBe(true);
});
