import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { communitiesDashboardSchema, dashboardMeetupLimit } from "./index.js";

const community = (extra: object = {}) => ({
  communityId: randomUUID(), communityName: "North", communitySlug: "north", communityTheme: "grove", communityHasLogo: false, ...extra,
});
const meetup = (extra: object = {}) => ({ id: randomUUID(), title: "Walk", startAt: "2040-01-15T10:00:00.000Z", ...community(), ...extra });
const response = (extra: object = {}) => ({
  hasCommunities: true, upcoming: [meetup()], needsReply: [meetup()], unreadAnnouncements: [community()], unreadCommunityChat: [community()], ...extra,
});

it("accepts a full response, and an empty one", () => {
  expect(communitiesDashboardSchema.safeParse(response()).success).toBe(true);
  expect(communitiesDashboardSchema.safeParse(
    { hasCommunities: false, upcoming: [], needsReply: [], unreadAnnouncements: [], unreadCommunityChat: [] },
  ).success).toBe(true);
});

it("requires every section", () => {
  for (const section of ["hasCommunities", "upcoming", "needsReply", "unreadAnnouncements", "unreadCommunityChat"]) {
    const rest = Object.fromEntries(Object.entries(response()).filter(([key]) => key !== section));
    expect(communitiesDashboardSchema.safeParse(rest).success, section).toBe(false);
  }
});

it("rejects an unknown key", () => {
  expect(communitiesDashboardSchema.safeParse(response({ other: [] })).success).toBe(false);
});

it("rejects more than the limit of meetups in a section, but not of unread communities", () => {
  const many = Array.from({ length: dashboardMeetupLimit + 1 }, () => meetup());
  expect(communitiesDashboardSchema.safeParse(response({ upcoming: many })).success).toBe(false);
  expect(communitiesDashboardSchema.safeParse(response({ needsReply: many })).success).toBe(false);
  expect(communitiesDashboardSchema.safeParse(response({ upcoming: many.slice(1) })).success).toBe(true);
  const communities = Array.from({ length: dashboardMeetupLimit + 1 }, () => community());
  expect(communitiesDashboardSchema.safeParse(response({ unreadAnnouncements: communities, unreadCommunityChat: communities })).success).toBe(true);
});

it("rejects a row that carries a key it should not, such as a storage key", () => {
  expect(communitiesDashboardSchema.safeParse(response({ upcoming: [meetup({ storageKey: "logos/x" })] })).success).toBe(false);
  expect(communitiesDashboardSchema.safeParse(response({ unreadAnnouncements: [community({ storageKey: "logos/x" })] })).success).toBe(false);
  expect(communitiesDashboardSchema.safeParse(response({ unreadCommunityChat: [community({ storageKey: "logos/x" })] })).success).toBe(false);
});
