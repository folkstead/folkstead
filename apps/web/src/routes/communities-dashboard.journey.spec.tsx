import { expect, it, vi } from "vitest";
import { container, visit, interact, element, button, mockApi } from "../journey-harness";

const dashboardCommunity = {
  communityId: "635e6d96-edfa-417a-976d-5e7df718e19f", communityName: "Sunday Table", communitySlug: "sunday-table", communityTheme: "clay", communityHasLogo: false,
};

const emptyDashboard = { hasCommunities: true, upcoming: [], needsReply: [], unreadAnnouncements: [], unreadCommunityChat: [] };
const dashboardApi = "/api/me/communities/dashboard";
const dashboardRequests = (fetcher: ReturnType<typeof mockApi>) => fetcher.mock.calls.filter(([path]) => String(path).startsWith(dashboardApi));

const dashboardMeetup = (n: number, startAt: string, community: Partial<typeof dashboardCommunity & { communityLogoVersion: string }> = {}) => ({
  id: "5f0f2bd5-8f0e-4a41-9d7c-6c1b7d2c3a1" + n, title: "Garden swap " + n, startAt, ...dashboardCommunity, ...community,
});

it("shows the dashboard as three panels with four named sections", async () => {
  mockApi((path) => {
    if (path === dashboardApi) return Response.json(emptyDashboard);
    return new Response(null, { status: 404 });
  });
  await visit("/communities/dashboard");
  expect(container.querySelector("main .intro p")?.textContent).toBe("What\u2019s coming up and what\u2019s new across your communities.");
  const panels = Array.from(container.querySelectorAll("main .stack > .panel"));
  expect(panels.map((panel) => Array.from(panel.querySelectorAll("section h2"), (heading) => heading.textContent))).toEqual([
    ["Upcoming Meetups"],
    ["Needs Your Reply"],
    ["Unread Announcements", "Unread Community Chat"],
  ]);
  expect(panels[2]?.classList.contains("panel-groups")).toBe(true);
  expect(container.querySelector(".dashboard-count")).toBeNull();
});

it("groups dashboard meetups by local day with count pills, themed marks, and a Reply chip only where a reply is needed", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 12, 9, 0));
  try {
    const local = (...args: [number, number, number, number, number]) => new Date(...args).toISOString();
    const upcoming = [
      dashboardMeetup(1, local(2026, 11, 12, 18, 30)),
      dashboardMeetup(2, local(2026, 11, 13, 11, 0), { communityName: "Morning Grove", communitySlug: "morning-grove", communityTheme: "tide" }),
      dashboardMeetup(3, local(2026, 11, 13, 15, 0)),
      dashboardMeetup(4, local(2026, 11, 15, 7, 0)),
      dashboardMeetup(5, local(2027, 0, 4, 10, 0)),
    ];
    const needsReply = [dashboardMeetup(6, local(2026, 11, 14, 12, 0), { communityTheme: "berry" })];
    mockApi((path) => {
      if (path === dashboardApi) return Response.json({ ...emptyDashboard, upcoming, needsReply, unreadAnnouncements: [dashboardCommunity] });
      return new Response(null, { status: 404 });
    });
    await visit("/communities/dashboard");
    const section = (id: string) => element(`section[aria-labelledby=${id}]`, HTMLElement);
    const days = (id: string) => Array.from(section(id).querySelectorAll("h3.dashboard-day"), (heading) => heading.textContent);
    expect(days("upcoming-meetups")).toEqual(["Today", "Tomorrow", "Tuesday, Dec 15", "Monday, Jan 4, 2027"]);
    expect(days("needs-your-reply")).toEqual(["Monday, Dec 14"]);
    const grouped = Array.from(section("upcoming-meetups").querySelectorAll(".dashboard-agenda > ul"), (list) => list.children.length);
    expect(grouped).toEqual([1, 2, 1, 1]);

    const first = element("section[aria-labelledby=upcoming-meetups] a", HTMLAnchorElement);
    expect(first.getAttribute("href")).toBe("/c/sunday-table/meetups/5f0f2bd5-8f0e-4a41-9d7c-6c1b7d2c3a11");
    expect(first.querySelector("time")?.getAttribute("datetime")).toBe(upcoming[0]?.startAt);
    expect(first.querySelector("time")?.textContent).toMatch(/^6:30\sPM$/);
    expect(first.querySelector(".item-title")?.textContent).toBe("Garden swap 1");
    expect(first.querySelector(".dashboard-row-body .meta")?.textContent).toBe("Sunday Table");
    expect(first.querySelector(".dashboard-date .calendar-tile-month")?.textContent).toBeTruthy();
    expect(first.querySelector(".dashboard-date .calendar-tile-day")?.textContent).toBe("12");
    expect(first.querySelector(".dashboard-date")?.getAttribute("data-theme")).toBe("clay");
    expect(first.querySelector(".dashboard-date")?.getAttribute("aria-hidden")).toBe("true");
    expect(first.querySelector(".community-mark")?.getAttribute("data-theme")).toBe("clay");
    expect(first.querySelector(".mark")?.textContent).toBe("S");
    const grove = section("upcoming-meetups").querySelector('a[href^="/c/morning-grove/"] .community-mark');
    expect(grove?.getAttribute("data-theme")).toBe("tide");
    expect(grove?.querySelector(".mark")?.textContent).toBe("M");
    expect(section("needs-your-reply").querySelector(".community-mark")?.getAttribute("data-theme")).toBe("berry");

    expect(section("upcoming-meetups").querySelector(".chip")?.className).toContain("dashboard-count");
    expect(section("upcoming-meetups").querySelectorAll("a .chip")).toHaveLength(0);
    expect(Array.from(section("needs-your-reply").querySelectorAll("a .chip"), (chip) => chip.textContent)).toEqual(["Reply"]);
    expect(section("needs-your-reply").querySelector("a .chip")?.getAttribute("data-tone")).toBe("accent");
    const count = (id: string) => section(id).querySelector(".dashboard-count");
    expect(count("upcoming-meetups")?.firstElementChild?.textContent).toBe("5");
    expect(count("upcoming-meetups")?.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    expect(count("upcoming-meetups")?.lastElementChild?.textContent).toBe("5 meetups");
    expect(count("needs-your-reply")?.lastElementChild?.textContent).toBe("1 meetup");
    expect(count("unread-announcements")?.lastElementChild?.textContent).toBe("1 community");
    expect(count("unread-community-chat")).toBeNull();

    const unread = element("section[aria-labelledby=unread-announcements] a", HTMLAnchorElement);
    expect(unread.getAttribute("href")).toBe("/c/sunday-table/chat/announcements");
    expect(unread.getAttribute("aria-label")).toBe("Sunday Table, Announcements");
    expect(unread.querySelector(".community-mark")?.getAttribute("data-theme")).toBe("clay");
    expect(unread.querySelector("svg.chevron")).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("shows a community's logo in its dashboard mark", async () => {
  const meetup = dashboardMeetup(1, "2040-01-15T10:00:00.000Z", { communityHasLogo: true, communityLogoVersion: "0123456789abcdef" });
  mockApi((path) => {
    if (path === dashboardApi) return Response.json({ ...emptyDashboard, upcoming: [meetup] });
    return new Response(null, { status: 404 });
  });
  await visit("/communities/dashboard");
  expect(element("section[aria-labelledby=upcoming-meetups] .community-mark img.mark", HTMLImageElement).getAttribute("src"))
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
  expect(container.querySelector("#upcoming-meetups")?.closest("section")?.getAttribute("aria-busy")).toBe("true");
  await interact(() => second.resolve(Response.json({ ...emptyDashboard, upcoming: [{ ...meetup, title: "Seed swap" }] })));
  expect(container.textContent).toContain("Seed swap");
  expect(container.textContent).not.toContain("Garden swap 1");
  expect(container.querySelector("#upcoming-meetups")?.closest("section")?.hasAttribute("aria-busy")).toBe(false);
  expect(button("Refresh")?.hasAttribute("aria-busy")).toBe(false);
});

it("builds the dashboard skeleton from the real row markup, with the list limit first and the last count after", async () => {
  const held = Promise.withResolvers<Response>();
  mockApi((path) => {
    if (path === dashboardApi) return held.promise;
    return new Response(null, { status: 404 });
  });
  await visit("/communities/dashboard");
  // A row is one link whose parts are the same elements, by class, loading or loaded.
  const rows = (selector: string) => Array.from(container.querySelectorAll(selector + " li"), (row) => Array.from(row.querySelector("a")?.children ?? [], (child) => child.className));
  const section = (id: string) => `section[aria-labelledby=${id}]`;
  const skeleton = rows(section("upcoming-meetups") + " [role=status]");
  expect(skeleton).toHaveLength(5);
  expect(skeleton[0]).toEqual(["dashboard-date", "community-mark", "dashboard-row-body", "dashboard-time meta"]);
  // Nothing is remembered for the unread lists, so their skeleton shows the typical number of rows.
  expect(rows(section("unread-announcements") + " [role=status]")).toHaveLength(3);
  expect(container.querySelectorAll(section("upcoming-meetups") + " [role=status] .skeleton[data-shape=inline]")).toHaveLength(15);
  await interact(() => held.resolve(Response.json({
    ...emptyDashboard, upcoming: [dashboardMeetup(1, "2027-03-04T18:00:00.000Z"), dashboardMeetup(2, "2027-03-04T19:00:00.000Z")],
  })));
  expect(container.querySelector(section("upcoming-meetups") + " [role=status]")).toBeNull();
  const loaded = rows(section("upcoming-meetups") + " ul");
  expect(loaded).toHaveLength(2);
  expect(loaded[0]).toEqual(skeleton[0]);
});

it("shows one loading state for the whole page while its one request is pending", async () => {
  const held = Promise.withResolvers<Response>();
  mockApi((path) => path === dashboardApi ? held.promise : new Response(null, { status: 404 }));
  await visit("/communities/dashboard");
  const loading = () => Array.from(container.querySelectorAll("[role=status]")).filter((region) => region.textContent === "Loading dashboard");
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
  expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn\u2019t load your dashboard.");
  expect(Array.from(container.querySelectorAll("button")).filter((candidate) => candidate.textContent === "Try again")).toHaveLength(1);
  expect(container.querySelector("section[aria-labelledby]")).toBeNull();
  await interact(() => button("Try again")?.click());
  expect(dashboardRequests(fetcher)).toHaveLength(2);
  expect(button("Try again")?.getAttribute("aria-busy")).toBe("true");
  await interact(() => retry.resolve(Response.json({ ...emptyDashboard, unreadCommunityChat: [dashboardCommunity] })));
  expect(container.querySelector("[role=alert]")).toBeNull();
  expect(button("Try again")).toBeUndefined();
  expect(container.querySelector("section[aria-labelledby=unread-community-chat] a")?.getAttribute("href")).toBe("/c/sunday-table/chat");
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
  expect(container.querySelector("section[aria-labelledby=unread-community-chat] a")).not.toBeNull();
  expect(container.querySelector("section[aria-labelledby=upcoming-meetups]")?.getAttribute("aria-busy")).toBe("true");
  expect(container.textContent).not.toContain("We couldn\u2019t load your dashboard.");
  await interact(() => retry.resolve(Response.json(loaded)));
  expect(container.querySelector("[role=alert]")).toBeNull();
  expect(container.querySelector("section[aria-labelledby=upcoming-meetups]")?.hasAttribute("aria-busy")).toBe(false);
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
    if (path === "/api/me/communities/unread" || path === "/api/me/communities") return Promise.resolve(Response.json([]));
    return Promise.resolve(new Response(null, { status: 404 }));
  }));
  const app = await visit("/communities/dashboard");
  await interact(() => undefined);
  expect(app.state.location.pathname).toBe("/sign-in");
  expect(container.querySelector("section[aria-labelledby=upcoming-meetups]")).toBeNull();
});
