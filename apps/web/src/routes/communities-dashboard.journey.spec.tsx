import { expect, it, vi } from "vitest";
import { rememberLastCommunity } from "#platform/web";
import { container, visit, interact, element, button, mockApi, first } from "../journey-harness";

const dashboardCommunity = {
  communityId: "635e6d96-edfa-417a-976d-5e7df718e19f", communityName: "Sunday Table", communitySlug: "sunday-table", communityTheme: "clay", communityHasLogo: false,
};

const emptyDashboard = { hasCommunities: true, upcoming: [], needsReply: [], unreadAnnouncements: [], unreadCommunityChat: [] };
const dashboardApi = "/api/me/communities/dashboard";
const dashboardRequests = (fetcher: ReturnType<typeof mockApi>) => fetcher.mock.calls.filter(([path]) => String(path).startsWith(dashboardApi));

const dashboardMeetup = (n: number, startAt: string, community: Partial<typeof dashboardCommunity & { communityLogoVersion: string }> = {}) => ({
  id: "5f0f2bd5-8f0e-4a41-9d7c-6c1b7d2c3a1" + n, title: "Garden swap " + n, startAt, ...dashboardCommunity, ...community,
});

/** The switch between views, whose buttons carry the server's totals. */
const viewButton = (name: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("[role=group][aria-label=Show] button")).find(({ textContent }) => textContent?.startsWith(name));
const week = () => element('section[aria-label="Your Week"]', HTMLElement);
const unreadSection = () => element("section[aria-labelledby=dashboard-unread]", HTMLElement);
const titles = () => Array.from(week().querySelectorAll("li .item-title"), ({ textContent }) => textContent);
const summary = () => container.querySelector(".dashboard-summary")?.textContent?.replaceAll("\u00a0", " ");
const serve = (data: object) => mockApi((path) => path === dashboardApi ? Response.json({ ...emptyDashboard, ...data }) : new Response(null, { status: 404 }));
/** Matches the phone breakpoint, or none, as a browser of that width would. */
const asPhone = (phone: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query === "(max-width: 620px)", media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));

it.each(["active", "missing", "stale", "foreign account", "unavailable"] as const)(
  "only offers the remembered community when it is active for this account (%s)", async (state) => {
    localStorage.removeItem("folkstead.last-community.v1");
    if (state !== "missing") rememberLastCommunity(state === "foreign account" ? "other@example.test" : "north@example.test", first.id);
    mockApi((path) => {
      if (path === dashboardApi) return Response.json(emptyDashboard);
      if (path === "/api/me/communities" && state !== "unavailable") return Response.json(state === "stale" ? [] : [first]);
      return new Response(null, { status: 503 });
    }, undefined, { communities: true });
    await visit("/communities/dashboard");
    const link = Array.from(container.querySelectorAll("main a")).find(({ textContent }) => textContent === "Back to Sunday Table");
    expect(link?.getAttribute("href")).toBe(state === "active" ? "/c/sunday-table/home" : undefined);
    expect(summary()).toBe("You’re all caught up.");
    localStorage.removeItem("folkstead.last-community.v1");
  },
);

it("names the page for assistive technology, shows Your Week, and says when there is nothing to do", async () => {
  serve({});
  await visit("/communities/dashboard");
  expect(Array.from(container.querySelectorAll("h1"), ({ textContent }) => textContent)).toEqual(["Your Week"]);
  expect(summary()).toBe("You\u2019re all caught up.");
  expect(Array.from(container.querySelectorAll("main .dashboard-grid :is(h2, h3)"), ({ textContent }) => textContent)).toEqual(["No upcoming meetups", "Unread"]);
  expect(unreadSection().textContent).toContain("You\u2019re caught up.");
  expect(container.querySelector("main .dashboard-grid .unread-count")).toBeNull();
  await interact(() => viewButton("Needs reply")?.click());
  expect(week().querySelector("h3")?.textContent).toBe("No proposals need your reply");
});

it("sums up the week with the server's totals, leaving out what is empty", async () => {
  const meetup = dashboardMeetup(1, "2040-01-15T10:00:00.000Z");
  serve({ upcoming: [meetup], upcomingTotal: 1, needsReplyTotal: 0, unreadCommunityChat: [dashboardCommunity] });
  await visit("/communities/dashboard");
  expect(summary()).toBe("1 meetup coming up \u00b7 unread in 1 community");
  serve({ upcoming: [meetup], upcomingTotal: 34, needsReply: [dashboardMeetup(2, "2040-01-16T10:00:00.000Z")], needsReplyTotal: 21 });
  await interact(() => button("Refresh")?.click());
  expect(summary()).toBe("21 proposals need your reply \u00b7 34 meetups coming up");
  expect(viewButton("Needs reply")?.textContent).toBe("Needs reply21 21 proposals");
});

it("starts the summary with a capital when unread feeds are all there is", async () => {
  serve({ unreadCommunityChat: [dashboardCommunity] });
  await visit("/communities/dashboard");
  expect(summary()).toBe("Unread in 1 community");
});

it("merges both lists into one agenda by day, with the member's answer or Reply on each row", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 12, 9, 0));
  try {
    const local = (...args: [number, number, number, number, number]) => new Date(...args).toISOString();
    const grove = { communityName: "Morning Grove", communitySlug: "morning-grove", communityTheme: "tide" };
    serve({
      upcoming: [
        { ...dashboardMeetup(1, local(2026, 11, 12, 18, 30)), ownAnswer: "yes" },
        { ...dashboardMeetup(2, local(2026, 11, 13, 11, 0), grove), ownAnswer: null },
        { ...dashboardMeetup(3, local(2026, 11, 13, 15, 0)), ownAnswer: "maybe" },
        { ...dashboardMeetup(4, local(2026, 11, 15, 7, 0)), ownAnswer: "no" },
        { ...dashboardMeetup(5, local(2027, 0, 4, 10, 0)), ownAnswer: null, viewerIsOrganizer: true },
      ], upcomingTotal: 5,
      needsReply: [{ ...dashboardMeetup(6, local(2026, 11, 13, 12, 0), { communityTheme: "berry" }), ownAnswer: null }], needsReplyTotal: 1,
    });
    await visit("/communities/dashboard");
    expect(Array.from(week().querySelectorAll("h3"), ({ textContent }) => textContent)).toEqual([
      "Today Sat, Dec 12", "Tomorrow Sun, Dec 13", "Tuesday Dec 15 \u00b7 in 3 days", "Monday Jan 4, 2027",
    ]);
    const rows = Array.from(week().querySelectorAll("li > a"));
    expect(rows.map((row) => [row.querySelector(".item-title")?.textContent, row.querySelector(".chip")?.textContent])).toEqual([
      ["Garden swap 1", "Going"], ["Garden swap 2", undefined], ["Garden swap 6", "Reply"], ["Garden swap 3", "Maybe"],
      ["Garden swap 4", "Can\u2019t go"], ["Garden swap 5", "Organizing"],
    ]);
    expect(rows[0]?.getAttribute("href")).toBe("/c/sunday-table/meetups/5f0f2bd5-8f0e-4a41-9d7c-6c1b7d2c3a11");
    expect(rows[1]?.querySelector(".agenda-community")?.textContent).toBe("Morning Grove");
    expect(rows[1]?.querySelector(".community-mark")?.getAttribute("data-theme")).toBe("tide");
    expect(container.querySelector(".calendar-tile")).toBeNull();

    await interact(() => viewButton("Needs reply")?.click());
    expect(viewButton("Needs reply")?.getAttribute("aria-pressed")).toBe("true");
    expect(titles()).toEqual(["Garden swap 6"]);
    expect(Array.from(week().querySelectorAll(".chip"), ({ textContent }) => textContent)).toEqual(["Reply"]);
    await interact(() => viewButton("Agenda")?.click());
    expect(titles()).toHaveLength(6);
  } finally {
    vi.useRealTimers();
  }
});

// Times on one far day, so only the order and the cut matter. Ids end in the number given, which settles equal starts.
const on = (n: number, minute: number) => dashboardMeetup(n, `2040-01-15T10:${String(minute).padStart(2, "0")}:00.000Z`);
const cutNote = "This list ends here.";
it.each([
  { name: "neither list is cut short", upcoming: [on(1, 1), on(3, 9)], needsReply: [on(2, 5)], totals: [2, 1], shown: [1, 2, 3], cut: false },
  { name: "only the confirmed list is cut short", upcoming: [on(1, 1), on(3, 5)], needsReply: [on(2, 3), on(4, 9)], totals: [7, 2], shown: [1, 2, 3], cut: true },
  { name: "only the reply list is cut short", upcoming: [on(1, 1), on(3, 9)], needsReply: [on(2, 5)], totals: [2, 4], shown: [1, 2], cut: true },
  { name: "both are cut short, ending at the earlier end", upcoming: [on(1, 1), on(3, 5)], needsReply: [on(2, 3), on(4, 8)], totals: [9, 9], shown: [1, 2, 3], cut: true },
  { name: "a start ties with the cut, shown only up to the last known Meetup", upcoming: [on(1, 1), on(3, 5)], needsReply: [on(2, 5), on(4, 5)], totals: [3, 2], shown: [1, 2, 3], cut: true },
  { name: "a Meetup is in both lists, shown once and waiting for a reply", upcoming: [on(1, 1), on(2, 5)], needsReply: [on(2, 5), on(3, 6)], totals: [2, 2], shown: [1, 2, 3], cut: false },
  { name: "equal starts follow the server's order by id", upcoming: [on(2, 5), on(4, 5)], needsReply: [on(1, 5), on(3, 5)], totals: [2, 2], shown: [1, 2, 3, 4], cut: false },
])("ends the agenda where it can no longer be complete: $name", async ({ upcoming, needsReply, totals, shown, cut }) => {
  serve({ upcoming, needsReply, upcomingTotal: totals[0], needsReplyTotal: totals[1] });
  await visit("/communities/dashboard");
  expect(titles()).toEqual(shown.map((n) => "Garden swap " + n));
  expect(week().textContent?.includes(cutNote)).toBe(cut);
  expect(week().querySelectorAll(".chip")).toHaveLength(needsReply.filter(({ title }) => titles().includes(title)).length);
  // The filter is the server's whole reply list, whatever the agenda left out.
  await interact(() => viewButton("Needs reply")?.click());
  expect(titles()).toEqual(needsReply.map(({ title }) => title));
  expect(week().textContent?.includes(`Showing the next ${needsReply.length} of ${totals[1]}.`)).toBe((totals[1] ?? 0) > needsReply.length);
});

it("reads a response without totals or answers as whole lists without chips", async () => {
  serve({ upcoming: [on(1, 1)], needsReply: [on(2, 2)] });
  await visit("/communities/dashboard");
  expect(summary()).toBe("1 proposal needs your reply \u00b7 1 meetup coming up");
  expect(Array.from(week().querySelectorAll("li > a"), (row) => row.querySelector(".chip")?.textContent)).toEqual([undefined, "Reply"]);
  expect(week().textContent).not.toContain(cutNote);
});

it("shows one unread row per community that names its feeds and opens Announcements first", async () => {
  const grove = { ...dashboardCommunity, communityId: "735e6d96-edfa-417a-976d-5e7df718e19f", communityName: "Morning Grove", communitySlug: "morning-grove", communityTheme: "tide" };
  const poker = { ...dashboardCommunity, communityId: "835e6d96-edfa-417a-976d-5e7df718e19f", communityName: "Poker Night", communitySlug: "poker-night" };
  serve({ unreadAnnouncements: [dashboardCommunity, poker].reverse(), unreadCommunityChat: [grove, dashboardCommunity] });
  await visit("/communities/dashboard");
  expect(Array.from(unreadSection().querySelectorAll("li > a"), (row) => [row.querySelector(".item-title")?.textContent, row.querySelector(".meta")?.textContent, row.getAttribute("href")])).toEqual([
    ["Morning Grove", "Community Chat", "/c/morning-grove/chat"],
    ["Poker Night", "Announcements", "/c/poker-night/chat/announcements"],
    ["Sunday Table", "Announcements \u00b7 Community Chat", "/c/sunday-table/chat/announcements"],
  ]);
  expect(unreadSection().querySelector(".section-heading-count")?.textContent).toBe("33 communities");
  expect(unreadSection().querySelector(".community-mark")?.getAttribute("data-theme")).toBe("tide");
});

it("offers Unread as a view on phones only, and shows it under the agenda but not under Needs reply", async () => {
  asPhone(true);
  serve({ upcoming: [on(1, 1)], upcomingTotal: 1, unreadCommunityChat: [dashboardCommunity] });
  await visit("/communities/dashboard");
  const sections = () => Array.from(container.querySelectorAll(".dashboard-grid section[aria-labelledby], .dashboard-grid section[aria-label]"), (section) => section.getAttribute("aria-labelledby") ?? section.getAttribute("aria-label"));
  expect(sections()).toEqual(["Your Week", "dashboard-unread"]);
  expect(viewButton("Unread")?.textContent).toBe("Unread1 1 community");
  await interact(() => viewButton("Unread")?.click());
  expect(sections()).toEqual(["dashboard-unread"]);
  await interact(() => viewButton("Needs reply")?.click());
  expect(sections()).toEqual(["Your Week"]);
});

it("keeps Unread beside either view on wider screens, with no Unread view", async () => {
  asPhone(false);
  serve({ upcoming: [on(1, 1)], upcomingTotal: 1, unreadCommunityChat: [dashboardCommunity] });
  await visit("/communities/dashboard");
  expect(viewButton("Unread")).toBeUndefined();
  await interact(() => viewButton("Needs reply")?.click());
  expect(unreadSection().querySelectorAll("li")).toHaveLength(1);
});

it("shows a community's logo in its dashboard mark", async () => {
  serve({ upcoming: [dashboardMeetup(1, "2040-01-15T10:00:00.000Z", { communityHasLogo: true, communityLogoVersion: "0123456789abcdef" })] });
  await visit("/communities/dashboard");
  expect(element('section[aria-label="Your Week"] .community-mark img.mark', HTMLImageElement).getAttribute("src"))
    .toBe(`/api/communities/${dashboardCommunity.communityId}/logo?v=0123456789abcdef`);
});

it("keeps the dashboard content on screen while Refresh loads, marking its sections busy", async () => {
  const meetup = dashboardMeetup(1, "2027-03-04T18:00:00.000Z");
  const unread = [dashboardCommunity];
  const second = Promise.withResolvers<Response>();
  let meetupCalls = 0;
  mockApi((path) => {
    if (path === dashboardApi) return ++meetupCalls === 1 ? Response.json({ ...emptyDashboard, upcoming: [meetup], unreadAnnouncements: unread, unreadCommunityChat: unread }) : second.promise;
    return new Response(null, { status: 404 });
  });
  await visit("/communities/dashboard");
  expect(container.textContent).toContain("Garden swap 1");
  expect(container.querySelector(".skeleton")).toBeNull();
  await interact(() => button("Refresh")?.click());
  expect(meetupCalls).toBe(2);
  expect(container.textContent).toContain("Garden swap 1");
  expect(container.querySelector(".skeleton")).toBeNull();
  expect(button("Refresh")?.getAttribute("aria-busy")).toBe("true");
  expect(button("Refresh")?.disabled).toBe(true);
  expect(container.querySelector('section[aria-label="Your Week"]')?.getAttribute("aria-busy")).toBe("true");
  await interact(() => second.resolve(Response.json({ ...emptyDashboard, upcoming: [{ ...meetup, title: "Seed swap" }] })));
  expect(container.textContent).toContain("Seed swap");
  expect(container.textContent).not.toContain("Garden swap 1");
  expect(container.querySelector('section[aria-label="Your Week"]')?.hasAttribute("aria-busy")).toBe(false);
  expect(button("Refresh")?.hasAttribute("aria-busy")).toBe(false);
});

it("keeps the space of the list it last showed while it loads, with no heading or link to find", async () => {
  const held = Promise.withResolvers<Response>();
  let calls = 0;
  mockApi((path) => path !== dashboardApi ? new Response(null, { status: 404 }) : ++calls === 1 ? held.promise : new Promise<Response>(() => undefined));
  await visit("/communities/dashboard");
  expect(week().getAttribute("aria-hidden")).toBe("true");
  // The list's limit is 20, and a skeleton stops at 10.
  expect(week().querySelectorAll("[role=status] li")).toHaveLength(10);
  expect(unreadSection().querySelectorAll("[role=status] li")).toHaveLength(3);
  expect(container.querySelector(".dashboard-grid a[href]")).toBeNull();
  await interact(() => held.resolve(Response.json({ ...emptyDashboard, upcoming: [on(1, 1), on(2, 2)], upcomingTotal: 2 })));
  expect(week().querySelector("[role=status]")).toBeNull();
  expect(week().hasAttribute("aria-hidden")).toBe(false);
  // Hiding the page drops what was on it, so coming back loads it again.
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await interact(() => document.dispatchEvent(new Event("visibilitychange")));
  visibility.mockRestore();
  expect(container.textContent).not.toContain("Garden swap");
  expect(week().querySelectorAll("[role=status] li")).toHaveLength(2);
});

it("shows one loading state for the whole page while its one request is pending", async () => {
  const held = Promise.withResolvers<Response>();
  mockApi((path) => path === dashboardApi ? held.promise : new Response(null, { status: 404 }));
  await visit("/communities/dashboard");
  const loading = () => Array.from(container.querySelectorAll("[role=status]")).filter((region) => region.textContent === "Loading Your Week");
  expect(loading()).toHaveLength(1);
  expect(container.querySelector("[role=alert]")).toBeNull();
  expect(button("Try again")).toBeUndefined();
  await interact(() => held.resolve(Response.json(emptyDashboard)));
  expect(loading()).toHaveLength(0);
});

it("shows one error and one Try again when the request fails, and no sections, until retrying loads the page", async () => {
  const retry = Promise.withResolvers<Response>();
  let calls = 0;
  const fetcher = mockApi((path) => {
    if (path === dashboardApi) return ++calls === 1 ? new Response(null, { status: 500 }) : retry.promise;
    return new Response(null, { status: 404 });
  });
  await visit("/communities/dashboard");
  expect(container.querySelectorAll("[role=alert]")).toHaveLength(1);
  expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn\u2019t load Your Week.");
  expect(Array.from(container.querySelectorAll("button")).filter((candidate) => candidate.textContent === "Try again")).toHaveLength(1);
  expect(container.querySelector("section[aria-labelledby]")).toBeNull();
  expect(viewButton("Agenda")).toBeUndefined();
  await interact(() => button("Try again")?.click());
  expect(dashboardRequests(fetcher)).toHaveLength(2);
  expect(button("Try again")?.getAttribute("aria-busy")).toBe("true");
  await interact(() => retry.resolve(Response.json({ ...emptyDashboard, unreadCommunityChat: [dashboardCommunity] })));
  expect(container.querySelector("[role=alert]")).toBeNull();
  expect(button("Try again")).toBeUndefined();
  expect(container.querySelector("section[aria-labelledby=dashboard-unread] a")?.getAttribute("href")).toBe("/c/sunday-table/chat");
});

it("keeps the page on screen when a refresh fails, with one way to try again", async () => {
  let calls = 0;
  mockApi((path) => {
    if (path === dashboardApi) return ++calls === 2 ? new Response(null, { status: 500 }) : Response.json({ ...emptyDashboard, upcoming: [dashboardMeetup(1, "2027-03-04T18:00:00.000Z")] });
    return new Response(null, { status: 404 });
  });
  await visit("/communities/dashboard");
  await interact(() => button("Refresh")?.click());
  expect(container.textContent).toContain("Garden swap 1");
  expect(container.querySelectorAll("[role=alert]")).toHaveLength(1);
  expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn\u2019t refresh this page.");
  await interact(() => button("Try again")?.click());
  expect(container.querySelector("[role=alert]")).toBeNull();
  expect(container.textContent).toContain("Garden swap 1");
});

it("makes one request for the whole page on load, and one more for each Refresh", async () => {
  const fetcher = mockApi((path) => path === dashboardApi ? Response.json(emptyDashboard) : new Response(null, { status: 404 }));
  await visit("/communities/dashboard");
  expect(dashboardRequests(fetcher).map(([path]) => path)).toEqual([dashboardApi]);
  await interact(() => button("Refresh")?.click());
  expect(dashboardRequests(fetcher).map(([path]) => path)).toEqual([dashboardApi, dashboardApi]);
});

it("keeps the page on screen, busy, while Try again retries a failed refresh", async () => {
  const meetup = dashboardMeetup(1, "2027-03-04T18:00:00.000Z");
  const loaded = { ...emptyDashboard, upcoming: [meetup], unreadCommunityChat: [dashboardCommunity] };
  const retry = Promise.withResolvers<Response>();
  let calls = 0;
  mockApi((path) => {
    if (path !== dashboardApi) return new Response(null, { status: 404 });
    return ++calls === 2 ? new Response(null, { status: 500 }) : calls === 3 ? retry.promise : Response.json(loaded);
  });
  await visit("/communities/dashboard");
  await interact(() => button("Refresh")?.click());
  expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn\u2019t refresh this page.");
  await interact(() => button("Try again")?.click());
  expect(calls).toBe(3);
  expect(container.textContent).toContain("Garden swap 1");
  expect(container.querySelector("section[aria-labelledby=dashboard-unread] a")).not.toBeNull();
  expect(container.querySelector('section[aria-label="Your Week"]')?.getAttribute("aria-busy")).toBe("true");
  expect(container.textContent).not.toContain("We couldn\u2019t load Your Week.");
  await interact(() => retry.resolve(Response.json(loaded)));
  expect(container.querySelector("[role=alert]")).toBeNull();
  expect(container.querySelector('section[aria-label="Your Week"]')?.hasAttribute("aria-busy")).toBe(false);
  expect(container.textContent).toContain("Garden swap 1");
});

it("sends a signed-out member to sign-in when the dashboard request answers 401", async () => {
  let signedOut = false;
  vi.stubGlobal("fetch", vi.fn((path: string) => {
    if (path === "/api/session") return Promise.resolve(signedOut ? new Response(null, { status: 401 }) : Response.json({ id: "north", email: "north@example.test" }));
    if (path === dashboardApi) {
      signedOut = true;
      return Promise.resolve(new Response(null, { status: 401 }));
    }
    if (path === "/api/me/communities/overview" || path === "/api/me/communities") return Promise.resolve(Response.json([]));
    return Promise.resolve(new Response(null, { status: 404 }));
  }));
  const app = await visit("/communities/dashboard");
  await interact(() => undefined);
  expect(app.state.location.pathname).toBe("/sign-in");
  expect(container.querySelector('section[aria-label="Your Week"]')).toBeNull();
});

it("offers replies beside the link only in Needs reply when the proposal has reply data", async () => {
  const reply = { claim: "a".repeat(64), canRsvp: true, mode: "online", namesOn: true, proposalRevision: 2, replyVersion: 4 };
  serve({ needsReply: [{ ...on(1, 1), reply }, on(2, 2), { ...on(3, 3), reply: { ...reply, canRsvp: false } }] });
  await visit("/communities/dashboard");
  expect(week().querySelector("button")).toBeNull();
  await interact(() => viewButton("Needs reply")?.click());
  expect(week().querySelectorAll("li > a")).toHaveLength(3);
  expect(week().querySelectorAll("li > a button")).toHaveLength(0);
  expect(week().querySelectorAll(".reply-answers")).toHaveLength(1);
});

it("does not retry a rejected operation or an interrupted answer superseded by a newer proposal", async () => {
  const reply = { claim: "b".repeat(64), canRsvp: true, mode: "online", namesOn: true, proposalRevision: 1, replyVersion: 0 };
  const row = { ...on(1, 1), ownAnswer: null, reply };
  let writes = 0;
  mockApi((path, options) => {
    if (path === dashboardApi) return Response.json({ ...emptyDashboard, needsReply: [row] });
    if (!path.includes("/dashboard-reply/")) return new Response(null, { status: 404 });
    if (options?.method === "PUT") return new Response(null, { status: ++writes === 1 ? 400 : 503 });
    return Response.json({ row, ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 } });
  });
  await visit("/communities/dashboard");
  await interact(() => viewButton("Needs reply")?.click());
  await interact(() => button("Yes")?.click());
  expect(writes).toBe(1);
  expect(button("Try again")).toBeUndefined();
  await interact(() => button("Maybe")?.click());
  expect(button("Try again")).toBeDefined();
  await interact(() => button("Refresh")?.click());
  expect(button("Try again")).toBeDefined();
  reply.proposalRevision++;
  await interact(() => button("Refresh")?.click());
  expect(button("Try again")).toBeUndefined();
  expect(button("Yes")).toBeDefined();
  expect(writes).toBe(2);
});

it("keeps a settled rejection out of an overlapping refresh and recovers focus after losing access", async () => {
  const reply = { claim: "c".repeat(64), canRsvp: true, mode: "online", namesOn: true, proposalRevision: 1, replyVersion: 0 };
  const row = { ...on(1, 1), ownAnswer: null, reply };
  const write = Promise.withResolvers<Response>();
  const read = Promise.withResolvers<Response>();
  let writes = 0;
  mockApi((path, options) => {
    if (path === dashboardApi) return Response.json({ ...emptyDashboard, needsReply: writes < 2 ? [row] : [] });
    if (!path.includes("/dashboard-reply/")) return new Response(null, { status: 404 });
    if (options?.method === "PUT") return ++writes === 1 ? write.promise : new Response(null, { status: 404 });
    return read.promise;
  });
  await visit("/communities/dashboard");
  await interact(() => viewButton("Needs reply")?.click());
  await interact(() => button("Yes")?.click());
  await interact(() => button("Refresh")?.click());
  await interact(() => write.resolve(new Response(null, { status: 400 })));
  await interact(() => read.resolve(Response.json({ row, ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 } })));
  expect(button("Try again")).toBeUndefined();
  await interact(() => { button("No")?.focus(); button("No")?.click(); });
  expect(writes).toBe(2);
  expect(document.activeElement).toBe(viewButton("Needs reply"));
});

it("reads a save completed in another dashboard view without offering it again", async () => {
  const reply = { claim: "d".repeat(64), canRsvp: true, mode: "online", namesOn: true, proposalRevision: 1, replyVersion: 0 };
  const row = { ...on(1, 1), ownAnswer: null, reply };
  const write = Promise.withResolvers<Response>();
  let saved = false;
  mockApi((path, options) => {
    if (path === dashboardApi) return Response.json({ ...emptyDashboard, needsReply: saved ? [] : [row] });
    if (!path.includes("/dashboard-reply/")) return new Response(null, { status: 404 });
    if (options?.method === "PUT") return write.promise;
    return Response.json({ row: { ...row, ownAnswer: "yes", reply: { ...reply, replyVersion: 1 } },
      ownRsvp: { answer: "yes", participationMode: "online", declineReason: null, version: 1 } });
  });
  await visit("/communities/dashboard");
  await interact(() => viewButton("Needs reply")?.click());
  await interact(() => button("Yes")?.click());
  await interact(() => viewButton("Agenda")?.click());
  saved = true;
  await interact(() => write.resolve(Response.json({ id: row.id })));
  expect(week().querySelector("li")).toBeNull();
  await interact(() => viewButton("Needs reply")?.click());
  expect(button("Try again")).toBeUndefined();
  expect(button("Change")).toBeDefined();
  expect(viewButton("Needs reply")?.textContent).toBe("Needs reply");
});
