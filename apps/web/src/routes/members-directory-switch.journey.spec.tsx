import { expect, it } from "vitest";
import { button, container, first, interact, mockApi, visit } from "../journey-harness";

const memberId = "10000000-0000-4000-8000-000000000002";
const directory = { viewerMembershipId: "10000000-0000-4000-8000-000000000001", members: [
  { membershipId: memberId, displayName: "Birch", photoVersion: null, owner: false, badges: [] },
] };
const profile = { displayName: "Birch", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [], layout: { sections: [] } };

function mockCommunity(features: string[]) {
  return mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json({ ...first, membership: { ...first.membership, role: "member" }, features });
    if (path === "/api/communities/" + first.id + "/members") return Response.json(directory);
    if (path === "/api/communities/" + first.id + "/members/" + memberId + "/profile") return Response.json(profile);
    return Response.json({});
  });
}
const membersLinks = () => Array.from(container.querySelectorAll("nav a")).filter((link) => link.textContent?.trim() === "Members");
const requestedDirectory = (fetcher: ReturnType<typeof mockCommunity>) => fetcher.mock.calls.some(([path]) => path === "/api/communities/" + first.id + "/members");

it("shows the Members tab, in both navs, while the feature is on", async () => {
  mockCommunity(["meetups", "chat", "members-directory"]);
  await visit("/c/sunday-table/home");
  expect(membersLinks()).toHaveLength(1);
  await interact(() => button("More")?.click());
  expect(membersLinks()).toHaveLength(2);
});

it("shows the directory while the feature is on", async () => {
  const fetcher = mockCommunity(["meetups", "chat", "members-directory"]);
  await visit("/c/sunday-table/members");
  expect(container.textContent).toContain("Birch");
  expect(requestedDirectory(fetcher)).toBe(true);
});

it("removes Members from both navs while the feature is off", async () => {
  const fetcher = mockCommunity(["meetups", "chat"]);
  await visit("/c/sunday-table/home");
  expect(membersLinks()).toHaveLength(0);
  await interact(() => button("More")?.click());
  expect(container.querySelector(".community-more-menu")).not.toBeNull();
  expect(membersLinks()).toHaveLength(0);
  expect(requestedDirectory(fetcher)).toBe(false);
});

it("shows the unavailable page for the directory and makes no directory request while the feature is off", async () => {
  const fetcher = mockCommunity(["meetups", "chat"]);
  await visit("/c/sunday-table/members");
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(requestedDirectory(fetcher)).toBe(false);
});

it("still opens a member's profile with the feature off, without a way back to the directory", async () => {
  mockCommunity(["meetups", "chat"]);
  await visit("/c/sunday-table/members/" + memberId);
  expect(container.querySelector("h1")?.textContent).toContain("Birch");
  expect(Array.from(container.querySelectorAll("a")).some((link) => link.textContent === "Back to Members")).toBe(false);
});

it("keeps the way back to the directory on a profile while the feature is on", async () => {
  mockCommunity(["meetups", "chat", "members-directory"]);
  await visit("/c/sunday-table/members/" + memberId);
  expect(Array.from(container.querySelectorAll("a")).some((link) => link.textContent === "Back to Members")).toBe(true);
});

it.each([[[], false], [["members-directory"], true]] as const)("shows the directory button on Members & Invitations only when the feature is on (%j)", async (features, shown) => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json({ ...first, features });
    if (path === "/api/communities/" + first.id + "/invitations") return Response.json([]);
    return Response.json({});
  });
  await visit("/c/sunday-table/admin/members-and-invitations");
  expect(container.querySelector("h1")?.textContent).toBe("Members & Invitations");
  expect(Array.from(container.querySelectorAll("a")).some((link) => link.textContent === "View member directory")).toBe(shown);
});
