import { communityAreas } from "@folkstead/contracts/areas";
import { expect, it } from "vitest";
import { button, container, emptyPage, first, interact, meetupId, mockApi, visit, visitAreas } from "../journey-harness";

const ballotId = "6f1e9d5c-3b7a-4c8e-9a2d-1b4f7c0e8a35";
const meetupFeatures = ["meetups", "find-a-time", "meetup-feedback", "attendee-names"];

function mockCommunity(features: string[]) {
  return mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json({ ...first, membership: { ...first.membership, role: "member" }, features });
    return Response.json({ ...emptyPage, areas: [] });
  });
}
const meetupsLinks = () => Array.from(container.querySelectorAll("nav a")).filter((link) => link.textContent?.trim() === "Meetups");
const requested = (fetcher: ReturnType<typeof mockCommunity>, part: string) => fetcher.mock.calls.some(([path]) => String(path).includes(part));
const homeCards = () => Array.from(container.querySelectorAll("h2")).map((heading) => heading.textContent);

it("shows the Meetups tab while Meetups is on", async () => {
  mockCommunity(meetupFeatures);
  await visit("/c/sunday-table/home");
  expect(meetupsLinks().length).toBeGreaterThan(0);
});

it("removes the Meetups tab and cards from Home, and asks for nothing, while Meetups is off", async () => {
  const fetcher = mockCommunity([]);
  await visit("/c/sunday-table/home");
  expect(meetupsLinks()).toHaveLength(0);
  if (button("More")) await interact(() => button("More")?.click());
  expect(meetupsLinks()).toHaveLength(0);
  expect(homeCards()).not.toContain("Meetup Changes");
  expect(homeCards()).not.toContain("Next Confirmed Meetup");
  expect(requested(fetcher, "/meetups")).toBe(false);
  expect(container.querySelector("#community-home-next, #community-home-replies, .community-home-updates")).toBeNull();
});

it("loads the shared Home response for personal reminders with optional data cards off", async () => {
  const fetcher = mockCommunity([]);
  await visitAreas(communityAreas.filter(({ id }) => id !== "chat"), "/c/sunday-table/home", { features: [] });
  expect(container.querySelector("h1")?.textContent).toBe("Home");
  expect(requested(fetcher, "/home")).toBe(true);
});

it.each([
  "/c/sunday-table/meetups", "/c/sunday-table/meetups/new", "/c/sunday-table/meetups/find-a-time",
  "/c/sunday-table/meetups/ballots/" + ballotId, "/c/sunday-table/meetups/" + meetupId, "/c/sunday-table/meetups/" + meetupId + "/edit",
])("shows the unavailable page for %s and makes no request for Meetups while Meetups is off", async (path) => {
  const fetcher = mockCommunity([]);
  await visit(path);
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(requested(fetcher, "/meetup")).toBe(false);
});

it.each(["/c/sunday-table/meetups/find-a-time", "/c/sunday-table/meetups/ballots/" + ballotId])(
  "shows the unavailable page for %s while only Find a Time is off", async (path) => {
    const fetcher = mockCommunity(["meetups", "meetup-feedback", "attendee-names"]);
    await visit(path);
    expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
    expect(requested(fetcher, "/meetup-ballots")).toBe(false);
  });

it("leaves Find a time, its section, and the ballots request out of the list while Find a Time is off", async () => {
  const fetcher = mockCommunity(["meetups", "meetup-feedback", "attendee-names"]);
  await visit("/c/sunday-table/meetups");
  expect(container.querySelector("h1")?.textContent).toBe("Meetups");
  expect(Array.from(container.querySelectorAll("main a")).some((link) => link.textContent === "Find a time")).toBe(false);
  expect(container.textContent).not.toContain("Choosing a Time");
  expect(requested(fetcher, "/meetup-ballots")).toBe(false);
});

it("asks for the ballots and offers Find a time while Find a Time is on", async () => {
  const fetcher = mockCommunity(meetupFeatures);
  await visit("/c/sunday-table/meetups");
  expect(Array.from(container.querySelectorAll("main a")).some((link) => link.textContent === "Find a time")).toBe(true);
  expect(requested(fetcher, "/meetup-ballots")).toBe(true);
});
