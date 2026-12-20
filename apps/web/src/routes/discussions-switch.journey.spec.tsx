import { expect, it } from "vitest";
import { button, container, first, interact, mockApi, visit } from "../journey-harness";

const threadId = "20000000-0000-4000-8000-000000000001";

function mockCommunity(features: string[]) {
  return mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json({ ...first, membership: { ...first.membership, role: "member" }, features });
    return Response.json({});
  });
}
const discussionsLinks = () => Array.from(container.querySelectorAll("nav a")).filter((link) => link.textContent?.trim() === "Discussions");
const requestedThreads = (fetcher: ReturnType<typeof mockCommunity>) => fetcher.mock.calls.some(([path]) => String(path).includes("/threads"));
const homeAction = () => Array.from(container.querySelectorAll("a")).filter((link) => link.textContent === "Go to Discussions");

it("shows the Discussions tab, in both navs, without duplicating it on Home", async () => {
  mockCommunity(["meetups", "chat", "discussions"]);
  await visit("/c/sunday-table/home");
  expect(homeAction()).toHaveLength(0);
  expect(discussionsLinks()).toHaveLength(2);
  await interact(() => button("More")?.click());
  expect(container.querySelector("#community-more")).not.toBeNull();
  expect(discussionsLinks()).toHaveLength(2);
});

it("removes the Discussions tab from both navs and the Home action while Discussions is off", async () => {
  const fetcher = mockCommunity(["meetups", "chat"]);
  await visit("/c/sunday-table/home");
  expect(discussionsLinks()).toHaveLength(0);
  expect(homeAction()).toHaveLength(0);
  await interact(() => button("More")?.click());
  expect(container.querySelector("#community-more")).not.toBeNull();
  expect(discussionsLinks()).toHaveLength(0);
  expect(requestedThreads(fetcher)).toBe(false);
});

it.each(["/c/sunday-table/conversations", "/c/sunday-table/conversations/" + threadId])("shows the unavailable page for %s and makes no request for topics while Discussions is off", async (path) => {
  const fetcher = mockCommunity(["meetups", "chat"]);
  await visit(path);
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(requestedThreads(fetcher)).toBe(false);
});
