import { beforeEach, expect, it, vi } from "vitest";
import { clearChatDrafts } from "#messaging/web/shell";
import { button, container, first, home, homePath, interact, meetupApi, meetupFixture, mockApi, priorities, remountRoot, sharedTopic, visit } from "../journey-harness";
import type { Handler } from "../journey-harness";

/*
 * What Chat's switch takes with it, in every other area's screens: its tab, its Home card, its unread count and arrival
 * stream, its old links, and each place another area leads into it. The API answers 404 for Chat while it is off, so
 * none of these screens may ask it anything.
 */

const conversationId = "11ebc2cf-0cff-417b-94c8-394d56cae67e";
const memberId = "10000000-0000-4000-8000-000000000002";
const reportId = "9d3a3f3e-5d5b-4a6b-8f4e-1b1c2d3e4f50";
const messageId = "f2bc488f-2120-4b20-b00d-cf188761c507";
const chatOn = first.features;
// A feature under Chat is not in the effective list while Chat is off.
const underChat = ["announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices", "celebrations"];
const chatOff = first.features.filter((id) => id !== "chat" && !underChat.includes(id));

const streams: string[] = [];
const communityStream = "/api/communities/" + first.id + "/events";
class FakeStream {
  constructor(url: string) { streams.push(url); }
  addEventListener() {}
  close() {}
}
beforeEach(() => {
  // Chat keeps each community's conversation list in the module, so a test must not inherit the last one's.
  clearChatDrafts();
  streams.length = 0;
  vi.stubGlobal("EventSource", FakeStream);
});

function mockCommunity(features: readonly string[], extra: Handler = () => Response.json({})) {
  return mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json({ ...first, membership: { ...first.membership, role: "member" }, features });
    if (path === homePath) return Response.json(features.includes("chat") ? home() : { areas: [{ id: "meetups", data: priorities([]) }], recentActivity: [] });
    return extra(path, options);
  });
}
const isChatRequest = (path: string) => /\/(chat|chat-arrivals|direct-messages)(\/|\?|$)/.test(path);
const chatRequests = (fetcher: ReturnType<typeof mockCommunity>) => fetcher.mock.calls.map(([path]) => String(path)).filter(isChatRequest);
const chatLinks = () => Array.from(container.querySelectorAll("nav a")).filter((link) => link.textContent?.trim() === "Chat");
const headings = () => Array.from(container.querySelectorAll("h2")).map((heading) => heading.textContent);
const link = (text: string) => Array.from(container.querySelectorAll("a")).find((candidate) => candidate.textContent === text);

it("shows the Chat tab and its Home card while Chat is on", async () => {
  mockCommunity(chatOn);
  await visit("/c/sunday-table/home");
  expect(chatLinks().length).toBeGreaterThan(0);
  expect(headings()).toContain("Announcements & Chat");
});

it("removes the Chat tab from both navs and its card from Home, and asks Chat for nothing, while Chat is off", async () => {
  const fetcher = mockCommunity(chatOff);
  await visit("/c/sunday-table/home");
  expect(container.querySelector("h1")?.textContent).toBe("Home");
  expect(chatLinks()).toHaveLength(0);
  await interact(() => button("More")?.click());
  expect(container.querySelector(".community-more-menu")).not.toBeNull();
  expect(chatLinks()).toHaveLength(0);
  expect(headings()).not.toContain("Announcements & Chat");
  expect(container.querySelector("#community-home-unread")).toBeNull();
  // No unread count, no direct-message count, and no arrival stream or sound: only the community's own stream is open.
  expect(chatRequests(fetcher)).toEqual([]);
  expect(streams).toEqual([communityStream]);
});

it("still opens Home and takes Home's one request for the areas that are on, with Chat off", async () => {
  const fetcher = mockCommunity(chatOff);
  await visit("/c/sunday-table/home");
  expect(fetcher.mock.calls.some(([path]) => path === homePath)).toBe(true);
  expect(headings()).toContain("Our Purpose");
});

it.each([
  "/c/sunday-table/chat", "/c/sunday-table/chat/announcements", "/c/sunday-table/chat/messages", "/c/sunday-table/chat/messages/new",
  "/c/sunday-table/chat/messages/" + conversationId, "/c/sunday-table/chat?message=" + messageId, "/c/sunday-table/chat/search?q=garden",
  "/c/sunday-table/chat/reports/mine",
])("shows the unavailable page for %s and makes no request for Chat while Chat is off", async (path) => {
  const fetcher = mockCommunity(chatOff);
  await visit(path);
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(chatRequests(fetcher)).toEqual([]);
  expect(streams).toEqual([communityStream]);
});

it("opens Community Chat while Chat is on, so the old links above are unavailable only because of the switch", async () => {
  const fetcher = mockCommunity(chatOn, (path) => {
    if (path.includes("/chat/community/messages")) {
      return Response.json({ items: [], hasOlder: false, hasNewer: false, changeCursor: 0, feedHead: 0, viewerMembershipId: memberId, readSequence: 0, firstUnreadSequence: null, unreadCount: 0 });
    }
    if (path.endsWith("/pins")) return Response.json({ items: [], nextCursor: null, changeCursor: 0 });
    return Response.json({ changes: [], nextCursor: 0, capturedCursor: 0, hasMore: false, feedHead: 0, resetRequired: false });
  });
  await visit("/c/sunday-table/chat");
  expect(container.querySelector("h1")?.textContent).not.toBe("This page is unavailable.");
  expect(chatRequests(fetcher).length).toBeGreaterThan(0);
});

it("leaves Message off a member's profile and never downloads it or asks for conversations while Chat is off", async () => {
  const profile = { displayName: "River", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [], layout: { sections: [] } };
  const fetcher = mockCommunity(chatOff, (path) => path === "/api/communities/" + first.id + "/members/" + memberId + "/profile" ? Response.json(profile) : Response.json({}));
  await visit("/c/sunday-table/members/" + memberId);
  expect(container.querySelector("h1")?.textContent).toContain("River");
  expect(button("Message")).toBeUndefined();
  expect(chatRequests(fetcher)).toEqual([]);
});

it("offers Message on a member's profile while Chat is on", async () => {
  const profile = { displayName: "River", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [], layout: { sections: [] } };
  mockCommunity(chatOn, (path) => {
    if (path === "/api/communities/" + first.id + "/members/" + memberId + "/profile") return Response.json(profile);
    if (path === "/api/communities/" + first.id + "/direct-messages?limit=50") return Response.json({ items: [], nextCursor: null });
    return Response.json({});
  });
  await visit("/c/sunday-table/members/" + memberId);
  expect(button("Message")).toBeDefined();
});

it.each([[chatOn, true], [chatOff, false]] as const)("offers Share in Community Chat on a Meetup only while Chat is on (%j)", async (features, shown) => {
  mockCommunity(features, (path) => path === meetupApi ? Response.json(meetupFixture) : Response.json({}));
  await visit("/c/sunday-table/meetups/" + meetupFixture.id);
  expect(container.querySelector("h1")?.textContent).toBe(meetupFixture.title);
  expect(button("Share in Community Chat") !== undefined).toBe(shown);
});

it.each([[chatOn, true], [chatOff, false]] as const)("offers Share in Community Chat on a Discussion only while Chat is on (%j)", async (features, shown) => {
  const base = "/api/communities/" + first.id + "/threads/" + sharedTopic.id;
  mockCommunity(features, (path) => {
    if (path === base) return Response.json(sharedTopic);
    if (path === base + "/replies") return Response.json({ items: [], nextCursor: null });
    return Response.json({});
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  expect(container.querySelector("h1")?.textContent).toBe(sharedTopic.title);
  expect(button("Share in Community Chat") !== undefined).toBe(shown);
});

const reportsBase = "/api/communities/" + first.id + "/chat/reports";
const listed = {
  id: reportId, feed: "community", messageId, messageVersion: 1, version: 1, submittedAt: "2026-12-10T10:00:00.000Z", expiresAt: "2027-01-09T10:00:00.000Z",
  expired: false, status: "open", outcome: null, resolvedAt: null, note: null, reporterDisplayName: "Ada", reportedDisplayName: "Sam", reason: "Rude to a new member",
  evidence: { text: "Be kind or leave", attachment: null },
};
const report = { ...listed, liveMessage: { feed: "community", messageId, state: "available" } };

function mockOwner(features: readonly string[]) {
  return mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json({ ...first, features });
    if (path === reportsBase) return Response.json({ items: [listed], nextCursor: null });
    if (path === reportsBase + "/summary") return Response.json({ open: 1 });
    if (path === reportsBase + "/" + reportId) return Response.json(report);
    return Response.json({});
  });
}

it("keeps Admin's reports reachable while Chat is off, and links to no message in Chat", async () => {
  mockOwner(chatOff);
  await visit("/c/sunday-table/admin/reports");
  expect(container.querySelector("h1")?.textContent).toBe("Reports");
  expect(container.querySelector(".report-rows")?.textContent).toContain("Ada reported Sam");
  remountRoot();
  await visit("/c/sunday-table/admin/reports/" + reportId);
  expect(container.querySelector("h1")?.textContent).toBe("Report Details");
  expect(container.querySelector("blockquote")?.textContent).toBe("Be kind or leave");
  expect(button("Mark resolved")).toBeDefined();
  expect(link("View message in Chat")).toBeUndefined();
  expect(container.querySelector('a[href*="/chat"]')).toBeNull();
  expect(container.textContent).toContain("To act, go to Members & Invitations");
  expect(container.textContent).not.toContain("open the message in Chat");
});

it("links a report to its message in Chat while Chat is on", async () => {
  mockOwner(chatOn);
  await visit("/c/sunday-table/admin/reports/" + reportId);
  expect(link("View message in Chat")?.getAttribute("href")).toBe("/c/sunday-table/chat?message=" + messageId);
  expect(container.textContent).toContain("To act, open the message in Chat or go to Members & Invitations");
});

it("still counts open reports on Admin's page while Chat is off", async () => {
  mockOwner(chatOff);
  await visit("/c/sunday-table/admin");
  expect(container.querySelector('nav[aria-label="Admin sections"] a[href$="/admin/reports"] .unread-count')?.textContent).toBe("1");
});

it("opens the Communities Dashboard when no community has Chat unread, as when every community has Chat off", async () => {
  const fetcher = mockApi((path) => {
    if (path === "/api/me/communities/dashboard") return Response.json({ hasCommunities: true, upcoming: [], needsReply: [], unreadAnnouncements: [], unreadCommunityChat: [] });
    return new Response(null, { status: 404 });
  });
  await visit("/communities/dashboard");
  const section = (id: string) => container.querySelector(`section[aria-labelledby=${id}]`);
  expect(section("unread-announcements")?.textContent).toContain("You’re caught up.");
  expect(section("unread-community-chat")?.textContent).toContain("You’re caught up.");
  expect(container.querySelector('a[href*="/chat"]')).toBeNull();
  expect(fetcher.mock.calls.filter(([path]) => String(path).startsWith("/api/me/communities/dashboard")).map(([path]) => path)).toEqual(["/api/me/communities/dashboard"]);
});
