import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { communitiesDashboardSchema, communitiesOverviewSchema, dashboardMeetupLimit } from "./index.js";

const community = (extra: object = {}) => ({
  communityId: randomUUID(), communityName: "North", communitySlug: "north", communityTheme: "grove", communityHasLogo: false, ...extra,
});
const meetup = (extra: object = {}) => ({ id: randomUUID(), title: "Walk", startAt: "2040-01-15T10:00:00.000Z", durationMinutes: 60, ownAnswer: null, ...community(), ...extra });
const response = (extra: object = {}) => ({
  hasCommunities: true, upcoming: [meetup()], upcomingTotal: 1, needsReply: [meetup()], needsReplyTotal: 1, unreadAnnouncements: [community()], unreadCommunityChat: [community()], ...extra,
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

it("accepts the member's answer, and whether they organize the meetup only when they do", () => {
  for (const ownAnswer of ["yes", "maybe", "no", null]) {
    expect(communitiesDashboardSchema.safeParse(response({ upcoming: [meetup({ ownAnswer, viewerIsOrganizer: true })] })).success, String(ownAnswer)).toBe(true);
  }
  expect(communitiesDashboardSchema.safeParse(response({ upcoming: [meetup({ ownAnswer: "perhaps" })] })).success).toBe(false);
  expect(communitiesDashboardSchema.safeParse(response({ upcoming: [meetup({ viewerIsOrganizer: false })] })).success).toBe(false);
});

it("accepts a total larger than the list, but not a negative one", () => {
  expect(communitiesDashboardSchema.safeParse(response({ upcomingTotal: 48, needsReplyTotal: 21 })).success).toBe(true);
  expect(communitiesDashboardSchema.safeParse(response({ upcomingTotal: -1 })).success).toBe(false);
});

it("reads a response from a server that has no answers or totals yet", () => {
  const old = { id: randomUUID(), title: "Walk", startAt: "2040-01-15T10:00:00.000Z", ...community() };
  expect(communitiesDashboardSchema.safeParse(
    { hasCommunities: true, upcoming: [old], needsReply: [old], unreadAnnouncements: [], unreadCommunityChat: [] },
  ).success).toBe(true);
});

it("accepts an overview row with counts and a start, and nothing that names a community or a Meetup", () => {
  const row = { communityId: randomUUID(), unread: 0, needsReply: 2, nextStartAt: null };
  expect(communitiesOverviewSchema.safeParse([row, { ...row, nextStartAt: "2040-01-15T10:00:00.000Z" }]).success).toBe(true);
  for (const extra of [{ communityName: "North" }, { title: "Walk" }, { needsReply: -1 }, { nextStartAt: "soon" }]) {
    expect(communitiesOverviewSchema.safeParse([{ ...row, ...extra }]).success, JSON.stringify(extra)).toBe(false);
  }
});
