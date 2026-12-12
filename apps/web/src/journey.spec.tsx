import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeetupChangeNotice, MeetupDetail, MeetupListSummary } from "@folkstead/contracts/meetup";
import type { MeetupBallotDetail, MeetupBallotSummary } from "@folkstead/contracts/meetup-ballot";
import { setDisplayMode } from "./display-mode";
import { router } from "./router";

const { signup, verification, signOutRequest } = vi.hoisted(() => ({
  signup: vi.fn<() => Promise<{ error: null }>>(),
  verification: vi.fn<() => Promise<{ error: { code: string } | null }>>(),
  signOutRequest: vi.fn<() => Promise<{ error: { code: string } | null }>>(),
}));

const { changelogImport } = vi.hoisted(() => ({ changelogImport: { fail: true } }));

vi.mock("virtual:folkstead-changelog", () => {
  if (changelogImport.fail) throw new Error("The changelog chunk did not load.");
  return {
    default: [
      { version: "0.1.0", date: "2025-02-03", changes: ["fix: second", "feat: first"], prNumber: 7 },
      { version: "0.0.0", date: "2025-01-01", changes: ["Initial commit"], commitSha: "ad6d0133ef63235e1efee10df3711623ef905676" },
    ],
  };
});

vi.mock("./auth-client", () => ({
  auth: { signUp: { email: signup }, sendVerificationEmail: verification, signOut: signOutRequest },
}));

const container = document.createElement("div");
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  if (originalScrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", originalScrollIntoView);
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  act(() => root.unmount());
  container.remove();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function visit(path: string) {
  const app = createRouter({ ...router.options, history: createMemoryHistory({ initialEntries: [path] }) });
  await interact(() => root.render(<RouterProvider router={app} />));
  return app;
}

function interact(action: () => void) {
  return act(() => {
    action();
    return Promise.resolve();
  });
}

function element<T extends Element>(selector: string, type: { new (): T }) {
  const found = container.querySelector(selector);
  if (found instanceof type) return found;
  throw new Error("Missing element: " + selector);
}

function write(selector: string, value: string) {
  const input = container.querySelector(selector);
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) throw new Error("Missing field: " + selector);
  const prototype = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function submit() {
  element("form", HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

function button(name: string) {
  return Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.trim() === name);
}

const first = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f",
  slug: "sunday-table",
  name: "Sunday Table",
  purpose: "Share food.",
  guidelines: "Make room for everyone.",
  theme: "clay",
  timeZone: "UTC", hasLogo: false,
  membership: { displayName: "North at the table", role: "owner" },
};
const second = {
  ...first,
  id: "f2bc488f-2120-4b20-b00d-cf188761c507",
  slug: "morning-grove",
  name: "Morning Grove",
  membership: { displayName: "North in the grove", role: "owner" },
};

const rescheduled: MeetupChangeNotice = {
  meetupId: "32fefb6c-9f10-4216-ad72-e182c2e36d02", title: "Recipe exchange", version: 2, needsReply: true,
  change: {
    kind: "updated", fields: ["start", "duration", "location", "arrival-note"], previousDurationMinutes: 60,
    previousTime: { startAt: "2030-06-15T17:00:00.000Z", planningZone: "America/Los_Angeles" },
  },
  currentTime: { startAt: "2030-06-16T17:00:00.000Z", planningZone: "America/Los_Angeles" }, currentDurationMinutes: 90,
};
const cancelled: MeetupChangeNotice = {
  meetupId: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Seed swap", version: 3, needsReply: false,
  change: { kind: "cancelled" }, currentTime: null,
};

type Handler = (path: string, options?: RequestInit) => Response | Promise<Response>;

/** `handler` sees the member's community list only when `communities` is set; otherwise the list is empty for the header switcher's preload. */
function mockApi(handler: Handler, unread?: Handler, { communities = false }: { communities?: boolean } = {}) {
  const fetcher = vi.fn((path: string, options?: RequestInit) => {
    if (path === "/api/session") return Promise.resolve(Response.json({ email: "north@example.test" }));
    // The header switcher preloads on every signed-in page; its own spec covers it.
    if (path === "/api/me/communities/unread" || (path === "/api/me/communities" && !communities)) return Promise.resolve(Response.json([]));
    if (/^\/api\/communities\/[\w-]+\/members\/access$/.test(path)) {
      return Promise.resolve(Response.json({ members: [] }));
    }
    if (/^\/api\/communities\/[\w-]+\/direct-messages\/summary$/.test(path)) return Promise.resolve(Response.json({ unread: 0 }));
    // Home's required-fields card has its own spec; here no member is missing a required field.
    if (/^\/api\/communities\/[\w-]+\/profile-dates\/me\/required$/.test(path)) return Promise.resolve(Response.json({ missing: [], dismissed: false }));
    if (/^\/api\/communities\/[\w-]+\/chat\/unread$/.test(path)) {
      return Promise.resolve(unread ? unread(path, options) : Response.json({ announcements: 0, community: 0 }));
    }
    return Promise.resolve(handler(path, options));
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

async function fillCreation() {
  await interact(() => {
    write("[name=name]", first.name);
    write("[name=purpose]", first.purpose);
    write("[name=displayName]", first.membership.displayName);
  });
  await interact(() => button("Continue")?.click());
  expect(document.activeElement?.textContent).toBe("Make it feel like your place.");
  const clay = element('input[value="clay"]', HTMLInputElement);
  clay.focus();
  await interact(() => clay.click());
  expect(clay.checked).toBe(true);
  await interact(() => write("[name=guidelines]", first.guidelines));
}

it("keeps the invitation destination when verification mail fails and signup needs only one attempt", async () => {
  signup.mockResolvedValue({ error: null });
  verification.mockResolvedValueOnce({ error: { code: "DELIVERY_FAILED" } }).mockResolvedValue({ error: null });
  await visit("/sign-up?next=%2Finvitations%2Finvited-recipient");
  await interact(() => {
    write("[name=name]", "North");
    write("[name=email]", "north@example.test");
    write("[name=password]", "local-test-password");
    submit();
  });
  expect(container.querySelector('[role="alert"]')?.textContent ?? "").toMatch(/couldn't send verification/i);
  const resend = button("Resend verification email");
  expect(resend?.disabled).toBe(false);
  await interact(() => resend?.click());
  expect(container.querySelector('[role="status"]')?.textContent).toMatch(/check your email/i);
  expect(signup).toHaveBeenCalledTimes(1);
  expect(verification).toHaveBeenLastCalledWith({
    email: "north@example.test",
    callbackURL: "/sign-in?next=%2Finvitations%2Finvited-recipient",
  });
});

it("offers the guided create flow from an empty communities list", async () => {
  mockApi(() => Response.json([]));
  await visit("/communities");
  expect(container.querySelector("h1")?.textContent).toBe("Your Communities");
  expect(container.querySelector('a[href="/communities/new"]')?.textContent ?? "").toMatch(/create a community/i);
});

it("shows one filled action, a Dashboard row, and an Owner chip on owned communities only", async () => {
  mockApi(() => Response.json([first, { ...second, membership: { displayName: "North in the grove", role: "member" } }]), undefined, { communities: true });
  await visit("/communities");
  expect(container.querySelectorAll(".page-header-actions .button").length).toBe(1);
  expect(container.querySelector(".page-header-actions .button--primary")?.textContent).toBe("Create a community");
  const row = element("main .settings-list a", HTMLAnchorElement);
  expect(row.getAttribute("href")).toBe("/communities/dashboard");
  expect(document.getElementById(row.getAttribute("aria-labelledby") ?? "")?.textContent).toBe("Communities Dashboard");
  expect(document.getElementById(row.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Upcoming meetups and unread messages across your communities.");
  const cards = Array.from(container.querySelectorAll("li.community-card"));
  expect(cards.map((card) => card.classList.contains("linked-card"))).toEqual([true, true]);
  expect(cards.map((card) => card.querySelector(".chip")?.textContent ?? null)).toEqual(["Owner", null]);
  expect(cards.map((card) => card.querySelectorAll("a").length)).toEqual([1, 1]);
});

it("explains the first-run state with the one Create a community action beside it", async () => {
  mockApi(() => Response.json([]));
  await visit("/communities");
  expect(container.querySelector(".page-header-actions")).toBeNull();
  expect(container.querySelector(".settings-list")).toBeNull();
  expect(container.querySelector(".empty h2")?.textContent).toBe("No communities yet");
  const links = Array.from(container.querySelectorAll("main a")).filter((link) => link.textContent === "Create a community");
  expect(links).toHaveLength(1);
  expect(links[0]?.closest(".empty")).not.toBeNull();
});

it("reports a blank community name in plain words", async () => {
  mockApi(() => new Response(null, { status: 404 }));
  await visit("/communities/new");
  await interact(submit);
  expect(container.querySelector("#create-name-error")?.textContent).toBe("Enter a community name.");
  expect(container.querySelector("#create-name-error")?.textContent).not.toMatch(/too small|expected/i);
});

it("reports every Meetup problem on the first submit", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : new Response(null, { status: 404 }));
  await visit("/c/sunday-table/meetups/new");
  await interact(submit);
  const messages = Array.from(container.querySelectorAll("form .error[role=alert]"), (error) => error.textContent);
  expect(messages).toContain("Enter a title.");
  expect(messages).toContain("Enter a date and time.");
  expect(messages).toContain("Enter a physical location.");
  expect(messages.join(" ")).not.toMatch(/too small|expected/i);
});

it("shows the status page as a page header with one way forward", async () => {
  mockApi(() => new Response(null, { status: 404 }));
  await visit("/not-a-page");
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(container.querySelector("main .status-page .intro p")?.textContent).toBe("It may have been removed, or you may not have access to it.");
  expect(container.querySelector("main .panel")).toBeNull();
  expect(Array.from(container.querySelectorAll("main a")).filter((link) => link.textContent === "Your Communities")).toHaveLength(1);
});

it("states the password rule and uses Title Case titles on the signed-out pages", async () => {
  mockApi(() => new Response(null, { status: 401 }));
  await visit("/sign-up");
  expect(container.querySelector("h1")?.textContent).toBe("Create Your Account");
  expect(document.title).toBe("Create Your Account \u00b7 Folkstead");
  expect(container.querySelector("#" + CSS.escape(element("[name=password]", HTMLInputElement).getAttribute("aria-describedby") ?? ""))?.textContent).toBe("Use at least 8 characters.");
});

it("names the password reset page for what it does", async () => {
  mockApi(() => new Response(null, { status: 401 }));
  await visit("/forgot-password");
  expect(container.querySelector("h1")?.textContent).toBe("Reset Your Password");
  expect(container.querySelector("main .intro p")?.textContent).toMatch(/send you a link/);
});

const dashboardCommunity = {
  communityId: "635e6d96-edfa-417a-976d-5e7df718e19f", communityName: "Sunday Table", communitySlug: "sunday-table", communityTheme: "clay", communityHasLogo: false,
};
const dashboardMeetup = (n: number, startAt: string, community: Partial<typeof dashboardCommunity & { communityLogoVersion: string }> = {}) => ({
  id: "5f0f2bd5-8f0e-4a41-9d7c-6c1b7d2c3a1" + n, title: "Garden swap " + n, startAt, ...dashboardCommunity, ...community,
});

it("shows the dashboard as three panels with four named sections", async () => {
  mockApi((path) => {
    if (path === "/api/me/communities/dashboard") return Response.json({ hasCommunities: true, upcoming: [], needsReply: [] });
    if (path.startsWith("/api/me/communities/dashboard/")) return Response.json([]);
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
      if (path === "/api/me/communities/dashboard") return Response.json({ hasCommunities: true, upcoming, needsReply });
      if (path === "/api/me/communities/dashboard/announcements") return Response.json([dashboardCommunity]);
      if (path === "/api/me/communities/dashboard/chat") return Response.json([]);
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
    expect(first.querySelector(".dashboard-row-title")?.textContent).toBe("Garden swap 1");
    expect(first.querySelector(".hint")?.textContent).toBe("Sunday Table");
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
    if (path === "/api/me/communities/dashboard") return Response.json({ hasCommunities: true, upcoming: [meetup], needsReply: [] });
    return Response.json([]);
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
    if (path === "/api/me/communities/dashboard") return ++meetupCalls === 1 ? Response.json({ hasCommunities: true, upcoming: [meetup], needsReply: [] }) : second.promise;
    if (path.startsWith("/api/me/communities/dashboard/")) return Response.json(unread);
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
  await interact(() => second.resolve(Response.json({ hasCommunities: true, upcoming: [{ ...meetup, title: "Seed swap" }], needsReply: [] })));
  expect(container.textContent).toContain("Seed swap");
  expect(container.textContent).not.toContain("Garden swap 1");
  expect(container.querySelector("#upcoming-meetups")?.closest("section")?.hasAttribute("aria-busy")).toBe(false);
  expect(button("Refresh")?.hasAttribute("aria-busy")).toBe(false);
});

it("builds the dashboard skeleton from the real row markup, with the list limit first and the last count after", async () => {
  const held = Promise.withResolvers<Response>();
  mockApi((path) => {
    if (path === "/api/me/communities/dashboard") return held.promise;
    if (path.startsWith("/api/me/communities/dashboard/")) return Response.json([]);
    return new Response(null, { status: 404 });
  });
  await visit("/communities/dashboard");
  // A row is one link whose parts are the same elements, by class, loading or loaded.
  const rows = (selector: string) => Array.from(container.querySelectorAll(selector + " li"), (row) => Array.from(row.querySelector("a")?.children ?? [], (child) => child.className));
  const section = (id: string) => `section[aria-labelledby=${id}]`;
  const skeleton = rows(section("upcoming-meetups") + " [role=status]");
  expect(skeleton).toHaveLength(5);
  expect(skeleton[0]).toEqual(["dashboard-time", "community-mark", "dashboard-row-body"]);
  // The unread list already answered (empty) while the meetups are held, so its skeleton shows the minimum row.
  expect(rows(section("unread-announcements") + " [role=status]")).toHaveLength(1);
  expect(container.querySelectorAll(section("upcoming-meetups") + " [role=status] .skeleton[data-shape=inline]")).toHaveLength(15);
  await interact(() => held.resolve(Response.json({
    hasCommunities: true, upcoming: [dashboardMeetup(1, "2027-03-04T18:00:00.000Z"), dashboardMeetup(2, "2027-03-04T19:00:00.000Z")], needsReply: [],
  })));
  expect(container.querySelector(section("upcoming-meetups") + " [role=status]")).toBeNull();
  const loaded = rows(section("upcoming-meetups") + " ul");
  expect(loaded).toHaveLength(2);
  expect(loaded[0]).toEqual(skeleton[0]);
});

it("names each page in the browser title", async () => {
  mockApi(() => Response.json([first]));
  await visit("/communities");
  expect(document.title).toBe("Your Communities \u00b7 Folkstead");
});

it("opens the account menu with the email and account actions, and closes it with Escape", async () => {
  mockApi(() => Response.json([first]));
  await visit("/communities");
  const trigger = element('button[aria-label="Account menu"]', HTMLButtonElement);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector("#account-menu")).toBeNull();
  await interact(() => trigger.click());
  const menu = element("#account-menu", HTMLElement);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.getAttribute("aria-controls")).toBe("account-menu");
  expect(menu.querySelector(".account-identity")?.textContent).toBe("Signed in asnorth@example.test");
  // Communities live in the header switcher, not here.
  expect(Array.from(menu.querySelectorAll("a"), (link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Usual Times", "/account/usual-times"], ["Notifications", "/account/notifications"],
  ]);
  expect(menu.querySelector("hr")).toBeNull();
  expect(Array.from(menu.querySelectorAll("button")).map((entry) => entry.textContent)).toEqual(["Sign out", `Folkstead v${import.meta.env.VITE_FOLKSTEAD_APP_VERSION}`]);
  expect(menu.querySelector("button.account-version")?.getAttribute("aria-label")).toBe(`Open changelog, version ${import.meta.env.VITE_FOLKSTEAD_APP_VERSION}`);
  const signOutButton = element("#account-menu button", HTMLButtonElement);
  signOutButton.focus();
  await interact(() => {
    signOutButton.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(container.querySelector("#account-menu")).toBeNull();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger);
});

it("names the current community in the header switcher on community routes only", async () => {
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json({ nextConfirmed: null, needsReply: [], changeNotices: [] }));
  const app = await visit("/c/sunday-table/home");
  expect(container.querySelector(".header-brand .community-switcher-name")?.textContent).toBe("Sunday Table");
  const brand = element(".header-brand a.brand", HTMLAnchorElement);
  expect(brand.getAttribute("href")).toBe("/communities");
  expect(brand.textContent).toBe("folkstead");
  expect(brand.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(brand.contains(container.querySelector(".community-switcher"))).toBe(false);
  await interact(() => { void app.navigate({ to: "/communities" }); });
  expect(container.querySelector(".community-switcher-name")?.textContent).toBe("Communities");
  expect(container.querySelector(".community-switcher[data-current-community]")).toBeNull();
});

it("opens the changelog from the account menu's version, retrying when it fails to load, and returns focus to the account button", async () => {
  mockApi(() => Response.json([first]));
  changelogImport.fail = true;
  await visit("/communities");
  expect(container.querySelector('header [aria-label^="Open changelog"]')).toBeNull();
  const trigger = element('button[aria-label="Account menu"]', HTMLButtonElement);
  await interact(() => trigger.click());
  const version = element("#account-menu button.account-version", HTMLButtonElement);
  expect(version.getAttribute("aria-haspopup")).toBe("dialog");
  await interact(() => version.click());
  const dialog = document.querySelector("dialog:has(#account-changelog-title)");
  if (!(dialog instanceof HTMLDialogElement)) throw new Error("Missing the account changelog dialog");
  expect(dialog.open).toBe(true);
  expect(container.querySelector("#account-menu")).toBeNull();
  expect(dialog.getAttribute("aria-labelledby")).toBe("account-changelog-title");
  expect(dialog.querySelector("#account-changelog-title")?.textContent).toBe("Changelog");
  expect(dialog.contains(document.activeElement)).toBe(true);
  expect(dialog.querySelector('section[aria-label="Release history"]')?.getAttribute("tabindex")).toBe("0");
  await vi.waitFor(() => expect(dialog.querySelector('[role="alert"]')?.textContent).toBe("We couldn\u2019t load the changelog."));
  changelogImport.fail = false;
  await interact(() => Array.from(dialog.querySelectorAll("button")).find((entry) => entry.textContent === "Try again")?.click());
  await vi.waitFor(() => expect(dialog.querySelectorAll("article")).toHaveLength(2));
  const [pull, root] = Array.from(dialog.querySelectorAll("article"));
  expect(pull?.querySelector("h3")?.textContent).toBe("v0.1.0");
  const pullLink = pull?.querySelector("a");
  expect(pullLink?.textContent).toBe("PR #7 (opens in a new tab)");
  expect(pullLink?.getAttribute("href")).toBe("https://github.com/folkstead/folkstead/pull/7");
  expect(pullLink?.getAttribute("target")).toBe("_blank");
  expect(pullLink?.getAttribute("rel")).toBe("noopener noreferrer");
  expect(pull?.querySelector("time")?.getAttribute("datetime")).toBe("2025-02-03");
  expect(pull?.querySelector("time")?.textContent).toBe("Feb 3, 2025");
  expect(Array.from(pull?.querySelectorAll("li") ?? []).map((item) => item.textContent)).toEqual(["feat: first", "fix: second"]);
  expect(root?.querySelector("h3")?.textContent).toBe("v0.0.0");
  const commit = root?.querySelector("a");
  expect(commit?.textContent).toBe("Commit ad6d013 (opens in a new tab)");
  expect(commit?.getAttribute("href")).toBe("https://github.com/folkstead/folkstead/commit/ad6d0133ef63235e1efee10df3711623ef905676");
  expect(Array.from(root?.querySelectorAll("li") ?? []).map((item) => item.textContent)).toEqual(["Initial commit"]);

  const close = dialog.querySelector('button[aria-label="Close changelog"]');
  if (!(close instanceof HTMLButtonElement)) throw new Error("Missing close button");
  await interact(() => close.click());
  expect(dialog.open).toBe(false);
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  changelogImport.fail = true;
});

it("closes the community switcher when a link is chosen and moves focus to the new page title", async () => {
  mockApi(() => Response.json([first]));
  await visit("/communities");
  const trigger = element("button.community-switcher-trigger", HTMLButtonElement);
  await interact(() => trigger.click());
  const dashboard = element('#community-switcher-menu a[href="/communities/dashboard"]', HTMLAnchorElement);
  dashboard.focus();
  await interact(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    dashboard.click();
  });
  expect(container.querySelector("#community-switcher-menu")).toBeNull();
  expect(container.querySelector("h1")?.textContent).toBe("Communities Dashboard");
  expect(document.activeElement).toBe(container.querySelector("h1"));
  await interact(() => trigger.click());
  await interact(() => element('#community-switcher-menu a[href="/communities/dashboard"]', HTMLAnchorElement).click());
  expect(container.querySelector("#community-switcher-menu")).toBeNull();
});

it("closes the account menu on an outside press and when focus leaves it", async () => {
  mockApi(() => Response.json([first]));
  await visit("/communities");
  const trigger = element('button[aria-label="Account menu"]', HTMLButtonElement);
  await interact(() => trigger.click());
  await interact(() => {
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  expect(container.querySelector("#account-menu")).toBeNull();
  await interact(() => trigger.click());
  const signOutButton = element("#account-menu button", HTMLButtonElement);
  signOutButton.focus();
  await interact(() => signOutButton.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body })));
  expect(container.querySelector("#account-menu")).toBeNull();
});

it("keeps the Sign out label while pending and reports a failure inside the open menu", async () => {
  mockApi(() => Response.json([first]));
  const pending = Promise.withResolvers<{ error: { code: string } | null }>();
  signOutRequest.mockReturnValueOnce(pending.promise);
  await visit("/communities");
  await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
  const signOutButton = element("#account-menu button", HTMLButtonElement);
  await interact(() => signOutButton.click());
  expect(signOutButton.textContent).toBe("Sign out");
  expect(signOutButton.disabled).toBe(true);
  await interact(() => pending.resolve({ error: { code: "FAILED" } }));
  expect(signOutRequest).toHaveBeenCalledTimes(1);
  expect(signOutButton.disabled).toBe(false);
  expect(container.querySelector("#account-menu")?.querySelector('[role="alert"]')?.textContent).toBe("We couldn't sign you out. Please try again.");
});

it("keeps a creation draft and blocks duplicate submissions while a request is pending", async () => {
  const response = Promise.withResolvers<Response>();
  const fetcher = mockApi((path) => {
    if (path === "/api/communities") return response.promise;
    return new Response(null, { status: 404 });
  });
  await visit("/communities/new");
  await fillCreation();
  await interact(() => {
    submit();
    submit();
  });
  expect(button("Create community")?.disabled).toBe(true);
  const creationCalls = fetcher.mock.calls.filter(([path]) => path === "/api/communities");
  expect(creationCalls).toHaveLength(1);
  expect(creationCalls[0]?.[1]?.body).toBe(JSON.stringify({
    name: first.name, purpose: first.purpose, displayName: first.membership.displayName,
    guidelines: first.guidelines, theme: "clay", timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
  }));
  await interact(() => response.resolve(Response.json({ code: "INVALID_INPUT", fieldErrors: { name: ["Choose a different name."] } }, { status: 400 })));
  expect(element("[name=name]", HTMLInputElement).value).toBe(first.name);
  expect(element("[name=name]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  expect(container.querySelector("#create-name-error")?.textContent).toBe("Choose a different name.");
  await interact(() => button("Continue")?.click());
  expect(element("[name=guidelines]", HTMLTextAreaElement).value).toBe(first.guidelines);
  expect(element('input[value="clay"]', HTMLInputElement).checked).toBe(true);
});

it("retries a failed logo separately from creating the community", async () => {
  let uploads = 0;
  const fetcher = mockApi((path) => {
    if (path === "/api/communities") return Response.json(first);
    if (path === "/api/communities/" + first.id + "/logo") {
      uploads++;
      return new Response(null, { status: uploads === 1 ? 500 : 204 });
    }
    if (path === "/api/communities/" + first.slug) return Response.json({ ...first, hasLogo: true });
    return Response.json([]);
  });
  await visit("/communities/new");
  await fillCreation();
  const logo = element('input[type="file"]', HTMLInputElement);
  const file = new File(["image"], "logo.png", { type: "image/png" });
  Object.defineProperty(logo, "files", { value: [file] });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-logo");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  await interact(() => logo.dispatchEvent(new Event("change", { bubbles: true })));
  await interact(submit);
  expect(container.querySelector('[role="alert"]')?.textContent ?? "").toMatch(/couldn't upload/i);
  await interact(() => button("Retry logo upload")?.click());
  expect(fetcher.mock.calls.filter(([path]) => path === "/api/communities")).toHaveLength(1);
  expect(uploads).toBe(2);
  expect(container.querySelector("h1")?.textContent).toBe("Members & Invitations");
  expect(container.querySelector('img[src="/api/communities/' + first.id + '/logo"]')).not.toBeNull();
});

it("offers the same generic invitation help for unavailable links, without community or recipient data", async () => {
  mockApi(() => Response.json({ name: "Private community", email: "private@example.test" }, { status: 404 }));
  await visit("/invitations/expired-or-other-recipient");
  expect(container.querySelector("h1")?.textContent).toBe("This invitation is unavailable.");
  expect(document.title).toBe("This invitation is unavailable \u00b7 Folkstead");
  expect(container.textContent).toMatch(/different email address/i);
  expect(container.textContent).not.toMatch(/Private community|private@example.test/);
  expect(button("Sign in with a different account")).toBeDefined();
});

it("carries invitation links through sign-in and account creation", async () => {
  mockApi(() => new Response(null, { status: 401 }));
  await visit("/invitations/welcome-recipient");
  expect(container.querySelector("h1")?.textContent).toBe("Your people are here.");
  const signupLink = container.querySelector('a[href^="/sign-up?"]');
  expect(signupLink?.textContent).toBe("Create an account");
  expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBe("/invitations/welcome-recipient");
});

it("redirects a saved Welcome link to Home and keeps orientation visible while priorities load", async () => {
  const priorities = Promise.withResolvers<Response>();
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return priorities.promise;
  });
  const app = await visit("/c/sunday-table/welcome");
  expect(app.state.location.pathname).toBe("/c/sunday-table/home");
  expect(container.querySelector("h1")?.textContent).toBe("Home");
  expect(container.textContent).toContain(first.membership.displayName);
  expect(container.textContent).toContain(first.guidelines);
  expect(container.textContent).toContain("Loading meetups");
  expect(container.querySelector(".intro .eyebrow")?.textContent).toBe(first.name);
  expect(container.querySelector('.community-home-actions a[href="/c/sunday-table/meetups"]')?.textContent).toBe("View all meetups");
  await interact(() => priorities.resolve(Response.json({ nextConfirmed: null, needsReply: [], changeNotices: [] })));
  expect(container.querySelector('a[href="/c/sunday-table/meetups/new"]')?.textContent).toBe("Propose a meetup");
});

it("aborts pending priorities when switching communities and retries in the active community", async () => {
  const delayed = Promise.withResolvers<Response>();
  const next = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" };
  let firstRequest: RequestInit | undefined;
  let groveAttempts = 0;
  mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + second.slug) return Response.json(second);
    if (path === "/api/communities/" + first.id + "/meetups/priorities") {
      firstRequest = options;
      return delayed.promise;
    }
    return ++groveAttempts === 1
      ? new Response(null, { status: 403 })
      : Response.json({ nextConfirmed: next, needsReply: [], changeNotices: [] });
  });
  const app = await visit("/c/sunday-table/home");
  expect(firstRequest?.cache).toBe("no-store");
  await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: second.slug } }); });
  expect(firstRequest?.signal?.aborted).toBe(true);
  expect(container.textContent).toContain(second.membership.displayName);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load meetup priorities");
  await interact(() => button("Try again")?.click());
  expect(container.querySelector('a[href="/c/morning-grove/meetups/' + next.id + '"]')).not.toBeNull();
  await interact(() => delayed.resolve(Response.json({ nextConfirmed: { ...next, title: "Private table meetup" }, needsReply: [], changeNotices: [{ ...rescheduled, title: "Private table change" }] })));
  expect(container.textContent).toContain(next.title);
  expect(container.textContent).not.toMatch(/Private table meetup|Private table change|North at the table/);
});

it("hides the previous Home when the tab becomes hidden and verifies the foreground viewer", async () => {
  const newSession = Promise.withResolvers<Response>();
  let visibility: DocumentVisibilityState = "visible";
  let accountChanged = false;
  let sessionReads = 0;
  const next = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "North’s plans", startAt: "2030-01-01T10:00:00Z" };
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/chat/unread")) return Response.json({ announcements: 0, community: 0 });
    if (url === "/api/session") {
      sessionReads++;
      return accountChanged ? newSession.promise : Response.json({ email: "north@example.test" });
    }
    if (url === "/api/communities/" + first.slug) {
      return Response.json(accountChanged ? { ...first, membership: { displayName: "South at the table", role: "member" } } : first);
    }
    return Response.json({ nextConfirmed: accountChanged ? null : next, needsReply: [], changeNotices: [] });
  }));
  await visit("/c/sunday-table/home");
  expect(container.textContent).toContain(next.title);
  await interact(() => {
    visibility = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(container.textContent).not.toContain(next.title);
  expect(container.textContent).not.toContain(first.membership.displayName);
  accountChanged = true;
  await interact(() => {
    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  expect(sessionReads).toBe(2);
  expect(container.textContent).not.toContain(first.membership.displayName);
  await interact(() => newSession.resolve(Response.json({ email: "south@example.test" })));
  expect(container.textContent).toContain("South at the table");
  expect(container.textContent).not.toContain(next.title);
  expect(container.textContent).not.toContain("Invite someone");
});

it("rechecks community access when a Home priorities request is denied", async () => {
  const priorities = Promise.withResolvers<Response>();
  let allowed = true;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return allowed ? Response.json(first) : new Response(null, { status: 404 });
    return priorities.promise;
  });
  await visit("/c/sunday-table/home");
  expect(container.textContent).toContain(first.membership.displayName);
  allowed = false;
  await interact(() => priorities.resolve(new Response(null, { status: 404 })));
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(container.textContent).not.toContain(first.membership.displayName);
  expect(container.querySelector('nav[aria-label="Community"]')).toBeNull();
});

const unreadSection = 'section[aria-labelledby="community-home-unread"]';
const emptyPriorities = { nextConfirmed: null, needsReply: [], changeNotices: [] };
const unreadPath = (community: { id: string }) => "/api/communities/" + community.id + "/chat/unread";
const homeApi = (path: string) => {
  if (path === "/api/communities/" + first.slug) return Response.json(first);
  if (path === "/api/communities/" + second.slug) return Response.json(second);
  return Response.json(emptyPriorities);
};

it("shows separate unread counts that link to each feed", async () => {
  const requests: Array<{ path: string; options: RequestInit | undefined }> = [];
  mockApi(homeApi, (path, options) => {
    requests.push({ path, options });
    return Response.json({ announcements: 2, community: 120 });
  });
  await visit("/c/sunday-table/home");
  const section = element(unreadSection, HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Announcements & Chat");
  expect(section.querySelector("h3, h4")).toBeNull();
  const announcements = element(unreadSection + ' a[href="/c/sunday-table/chat/announcements"]', HTMLAnchorElement);
  expect(announcements.textContent).toContain("Announcements");
  expect(announcements.textContent).toContain("2 unread announcements");
  expect(announcements.querySelector(".unread-count")?.textContent).toBe("2");
  const chat = element(unreadSection + ' a[href="/c/sunday-table/chat"]', HTMLAnchorElement);
  expect(chat.textContent).toContain("Community Chat");
  expect(chat.textContent).toContain("99+ unread messages");
  expect(chat.querySelector(".unread-count")?.textContent).toBe("99+");
  for (const [link, name, status] of [[announcements, "Announcements", "2 unread announcements"], [chat, "Community Chat", "99+ unread messages"]] as const) {
    expect(document.getElementById(link.getAttribute("aria-labelledby") ?? "")?.textContent).toBe(name);
    expect(document.getElementById(link.getAttribute("aria-describedby") ?? "")?.textContent).toBe(status);
  }
  // The Chat navigation badge reads the same summary, so Home and the navigation each ask once.
  expect(requests.map((request) => request.path)).toEqual([unreadPath(first), unreadPath(first)]);
  expect(requests[0]?.options?.cache).toBe("no-store");
});

it("says each feed is caught up and uses singular wording", async () => {
  mockApi(homeApi, () => Response.json({ announcements: 1, community: 0 }));
  await visit("/c/sunday-table/home");
  const announcements = element(unreadSection + ' a[href="/c/sunday-table/chat/announcements"]', HTMLAnchorElement);
  expect(announcements.textContent).toContain("1 unread announcement");
  expect(announcements.textContent).not.toContain("announcements");
  const chat = element(unreadSection + ' a[href="/c/sunday-table/chat"]', HTMLAnchorElement);
  expect(chat.textContent).toContain("You’re caught up.");
  expect(chat.querySelector(".unread-count")).toBeNull();
});

it("retries a failed unread summary beside working Meetup content", async () => {
  const next = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" };
  const retry = Promise.withResolvers<Response>();
  let summaryReads = 0;
  const fetcher = mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return Response.json({ nextConfirmed: next, needsReply: [], changeNotices: [] });
  }, () => {
    summaryReads++;
    // The navigation badge reads the summary first; both it and Home fail, then the retry waits.
    return summaryReads <= 2 ? new Response(null, { status: 500 }) : retry.promise;
  });
  await visit("/c/sunday-table/home");
  const section = element(unreadSection, HTMLElement);
  expect(section.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load unread activity");
  expect(container.querySelector('a[href="/c/sunday-table/meetups/' + next.id + '"]')).not.toBeNull();
  expect(section.querySelectorAll("a")).toHaveLength(2);
  const prioritiesReads = () => fetcher.mock.calls.filter(([path]) => path.endsWith("/meetups/priorities")).length;
  const before = prioritiesReads();
  const tryAgain = Array.from(section.querySelectorAll("button")).find((candidate) => candidate.textContent === "Try again");
  await interact(() => tryAgain?.click());
  expect(tryAgain?.disabled).toBe(true);
  expect(tryAgain?.getAttribute("aria-busy")).toBe("true");
  expect(container.querySelector('a[href="/c/sunday-table/meetups/' + next.id + '"]')).not.toBeNull();
  expect(prioritiesReads()).toBe(before);
  await interact(() => retry.resolve(Response.json({ announcements: 0, community: 3 })));
  expect(section.textContent).toContain("3 unread messages");
  expect(section.querySelector('[role="alert"]')).toBeNull();
});

it("ignores an unread response from the previous community", async () => {
  const delayed = Promise.withResolvers<Response>();
  let firstRequest: RequestInit | undefined;
  mockApi(homeApi, (path, options) => {
    if (path === unreadPath(first)) {
      firstRequest = options;
      return delayed.promise;
    }
    return Response.json({ announcements: 0, community: 1 });
  });
  const app = await visit("/c/sunday-table/home");
  await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: second.slug } }); });
  expect(firstRequest?.signal?.aborted).toBe(true);
  await interact(() => delayed.resolve(Response.json({ announcements: 5, community: 5 })));
  expect(container.textContent).toContain("1 unread message");
  expect(container.textContent).not.toContain("5 unread");
});

it("rechecks community access when the unread summary is denied", async () => {
  let allowed = true;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return allowed ? Response.json(first) : new Response(null, { status: 404 });
    return Response.json(emptyPriorities);
  }, () => {
    allowed = false;
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/home");
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(container.querySelector('nav[aria-label="Community"]')).toBeNull();
});

const updatesSection = 'section[aria-labelledby="community-home-updates"]';
const prioritiesPath = "/api/communities/" + first.id + "/meetups/priorities";
const dismissPath = (notice: MeetupChangeNotice) => "/api/communities/" + first.id + "/meetups/" + notice.meetupId + "/change-notice/dismiss";
const priorities = (changeNotices: MeetupChangeNotice[]) => ({ nextConfirmed: null, needsReply: [], changeNotices });
const updateButton = (notice: MeetupChangeNotice) =>
  element('button[aria-label="Dismiss change for ' + notice.title + '"]', HTMLButtonElement);

it("shows updates to the member's meetups on Home", async () => {
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(priorities([rescheduled, cancelled])));
  await visit("/c/sunday-table/home");
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Updates to Your Meetups");
  const [updated, removed] = Array.from(section.querySelectorAll("article"));
  const href = "/c/sunday-table/meetups/" + rescheduled.meetupId;
  expect(updated?.getAttribute("data-tone")).toBe("info");
  expect(updated?.textContent).toContain("Schedule updated");
  expect(updated?.querySelector("h3 a")?.getAttribute("href")).toBe(href);
  const rows = Array.from(updated?.querySelectorAll("dl > div") ?? []);
  expect(rows.map((row) => row.querySelector("dt")?.textContent)).toEqual(["Previously", "Now"]);
  expect(rows.map((row) => row.querySelector("time")?.getAttribute("dateTime"))).toEqual(["2030-06-15T17:00:00.000Z", "2030-06-16T17:00:00.000Z"]);
  expect(rows[0]?.textContent).toContain("60 minutes");
  expect(rows[1]?.textContent).toContain("90 minutes");
  expect(updated?.textContent).not.toContain("America/Los_Angeles");
  expect(updated?.textContent).not.toMatch(/GMT|UTC/);
  expect(updated?.textContent).toContain("Changed location and arrival note.");
  expect(Array.from(updated?.querySelectorAll("a") ?? []).find((link) => link.textContent?.startsWith("RSVP again"))?.getAttribute("href")).toBe(href);
  expect(removed?.getAttribute("data-tone")).toBe("danger");
  expect(removed?.textContent).toContain("Cancelled");
  expect(removed?.querySelector("h3 a")?.getAttribute("href")).toBe("/c/sunday-table/meetups/" + cancelled.meetupId);
  expect(removed?.querySelector("dl")).toBeNull();
  expect(removed?.textContent).not.toContain("RSVP again");
  const next = element("#community-home-next", HTMLElement).closest("section");
  const replies = element("#community-home-replies", HTMLElement);
  expect((next?.compareDocumentPosition(section) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(section.compareDocumentPosition(replies) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("shows no updates section without updates, while loading, or after a failed load", async () => {
  const pending = Promise.withResolvers<Response>();
  let mode: "empty" | "pending" | "error" = "pending";
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (mode === "pending") return pending.promise;
    return mode === "error" ? new Response(null, { status: 500 }) : Response.json(priorities([]));
  });
  await visit("/c/sunday-table/home");
  expect(container.querySelector(updatesSection)).toBeNull();
  await interact(() => pending.resolve(Response.json(priorities([]))));
  expect(container.querySelector(updatesSection)).toBeNull();
  mode = "error";
  await interact(() => root.render(null));
  await visit("/c/sunday-table/home");
  expect(container.querySelector(updatesSection)).toBeNull();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load meetup priorities");
});

it("dismisses an update on Home through the shared request and re-reads the summary", async () => {
  const dismissal = Promise.withResolvers<Response>();
  const reread = Promise.withResolvers<Response>();
  const newer: MeetupChangeNotice = { ...rescheduled, version: 4 };
  const next = { id: "ab7d7d28-85cb-4c3d-b4ef-f0f41a5c8d79", title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" };
  let reads = 0;
  let dismissals: RequestInit | undefined;
  const fetcher = mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === dismissPath(rescheduled)) {
      dismissals = options;
      return dismissal.promise;
    }
    if (path === prioritiesPath) return ++reads === 1 ? Response.json({ ...priorities([rescheduled, cancelled]), nextConfirmed: next }) : reread.promise;
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/home");
  const dismiss = updateButton(rescheduled);
  dismiss.focus();
  await interact(() => dismiss.click());
  expect(dismissals?.method).toBe("PUT");
  expect(dismissals?.body).toBe(JSON.stringify({ version: 2 }));
  expect(dismiss.disabled).toBe(true);
  expect(dismiss.getAttribute("aria-busy")).toBe("true");
  await interact(() => dismissal.resolve(new Response(null, { status: 204 })));
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelectorAll("article")).toHaveLength(1);
  expect(section.textContent).not.toContain("Recipe exchange");
  expect(container.textContent).toContain("Meetup change dismissed.");
  expect(document.activeElement).toBe(section.querySelector("h2"));
  expect(fetcher.mock.calls.filter(([path]) => path === prioritiesPath)).toHaveLength(2);
  expect(container.textContent).toContain(next.title);
  expect(container.textContent).not.toContain("Loading meetups");
  await interact(() => reread.resolve(Response.json({ ...priorities([cancelled, newer]), nextConfirmed: next })));
  expect(element(updatesSection, HTMLElement).querySelectorAll("article")).toHaveLength(2);
  expect(container.textContent).toContain("Recipe exchange");
});

it("returns focus to Next Meetup when the last update is dismissed", async () => {
  let reads = 0;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === dismissPath(cancelled)) return new Response(null, { status: 204 });
    return Response.json(priorities(++reads === 1 ? [cancelled] : []));
  });
  await visit("/c/sunday-table/home");
  updateButton(cancelled).focus();
  await interact(() => updateButton(cancelled).click());
  expect(container.querySelector(updatesSection)).toBeNull();
  expect(document.activeElement).toBe(element("#community-home-next", HTMLElement));
});

it("keeps the update and offers a retry when dismissal fails", async () => {
  let dismissals = 0;
  const fetcher = mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === dismissPath(cancelled)) return ++dismissals === 1 ? new Response(null, { status: 500 }) : new Response(null, { status: 204 });
    return Response.json(priorities([cancelled]));
  });
  await visit("/c/sunday-table/home");
  await interact(() => updateButton(cancelled).click());
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelector('[role="alert"]')?.textContent).toBe("We couldn’t dismiss this meetup change. Try again.");
  expect(section.querySelectorAll("article")).toHaveLength(1);
  expect(fetcher.mock.calls.filter(([path]) => path === prioritiesPath)).toHaveLength(1);
  await interact(() => updateButton(cancelled).click());
  expect(dismissals).toBe(2);
});

it("shows three updates and links to the rest in Meetups", async () => {
  const many = ["1", "2", "3", "4", "5"].map((digit): MeetupChangeNotice => ({
    ...cancelled, meetupId: "00000000-0000-4000-8000-00000000000" + digit, title: "Meetup " + digit,
  }));
  let notices = many;
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(priorities(notices)));
  await visit("/c/sunday-table/home");
  expect(element(updatesSection, HTMLElement).querySelectorAll("article")).toHaveLength(3);
  const more = Array.from(container.querySelectorAll(updatesSection + " a")).find((link) => link.textContent === "View all 5 updates in Meetups");
  expect(more?.getAttribute("href")).toBe("/c/sunday-table/meetups");
  notices = many.slice(0, 3);
  await interact(() => root.render(null));
  await visit("/c/sunday-table/home");
  expect(container.textContent).not.toContain("updates in Meetups");
});

it("rechecks community access when a dismissal is denied", async () => {
  let allowed = true;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return allowed ? Response.json(first) : new Response(null, { status: 404 });
    if (path === dismissPath(cancelled)) {
      allowed = false;
      return new Response(null, { status: 404 });
    }
    return Response.json(priorities([cancelled]));
  });
  await visit("/c/sunday-table/home");
  await interact(() => updateButton(cancelled).click());
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
});

it("renders the same notice on Home and on Upcoming", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === prioritiesPath) return Response.json(priorities([rescheduled]));
    if (path.startsWith("/api/communities/" + first.id + "/meetups")) {
      return Response.json({ items: [], nextCursor: null, nextConfirmed: null, needsReply: [], changeNotices: [rescheduled] });
    }
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/home");
  const home = element(updatesSection + " article", HTMLElement);
  const homeText = home.textContent;
  const homeTone = home.getAttribute("data-tone");
  await interact(() => root.render(null));
  await visit("/c/sunday-table/meetups");
  const list = element('section[aria-labelledby="meetup-changes-heading"] article', HTMLElement);
  expect(list.textContent).toBe(homeText);
  expect(list.getAttribute("data-tone")).toBe(homeTone);
});

it("keeps Home content, focus, and a retry when a background re-read fails after a dismissal", async () => {
  let reads = 0;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === dismissPath(rescheduled)) return new Response(null, { status: 204 });
    if (path !== prioritiesPath) return new Response(null, { status: 404 });
    reads++;
    if (reads === 2) return new Response(null, { status: 500 });
    return Response.json(priorities([rescheduled, cancelled]));
  });
  await visit("/c/sunday-table/home");
  updateButton(rescheduled).focus();
  await interact(() => updateButton(rescheduled).click());
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelectorAll("article")).toHaveLength(1);
  expect(document.activeElement).toBe(section.querySelector("h2"));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn’t refresh your meetups");
  expect(container.textContent).not.toContain("couldn’t load meetup priorities");
  await interact(() => button("Try again")?.click());
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(reads).toBe(3);
});

it.each([
  { path: "/c/private-community/welcome", allowedCommunity: false },
  { path: "/c/private-community/home", allowedCommunity: false },
  { path: "/c/sunday-table/conversations/32fefb6c-9f10-4216-ad72-e182c2e36d02", allowedCommunity: true },
  { path: "/c/sunday-table/invitations", allowedCommunity: true },
])("renders $path as unavailable without a route error report", async ({ path, allowedCommunity }) => {
  const reportError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  mockApi((url) => {
    if (allowedCommunity && url === "/api/communities/" + first.slug) return Response.json(first);
    return new Response(null, { status: 404 });
  });
  await visit(path);
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(button("Try again")).toBeUndefined();
  expect(reportError).not.toHaveBeenCalled();
});

it("shows failed invitation delivery and keeps the revoked link visible after replacing it", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const failed = {
    id: "80e00c4e-ecd4-4cca-9348-debd9889221a",
    email: "recipient@example.test",
    status: "pending",
    deliveryStatus: "failed",
    expiresAt: "2026-12-13T00:00:00Z",
  };
  let issued = false;
  let replacement: { id: string; email: string; status: string; deliveryStatus: string; expiresAt: string } | undefined;
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path && options?.method === "POST") {
      issued = true;
      return Response.json({ code: "INVITATION_DELIVERY_FAILED" }, { status: 502 });
    }
    if (url === path + "/" + failed.id + "/retry") {
      replacement = { ...failed, id: "32fefb6c-9f10-4216-ad72-e182c2e36d02", deliveryStatus: "sent" };
      return Response.json(replacement);
    }
    return Response.json(replacement ? [replacement, { ...failed, status: "revoked" }] : issued ? [failed] : []);
  });
  await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", failed.email));
  await interact(submit);
  expect(container.querySelector('[role="alert"]')?.textContent ?? "").toMatch(/couldn't deliver/i);
  expect(element("[name=email]", HTMLInputElement).value).toBe(failed.email);
  expect(container.textContent).toContain("Delivery failed");
  expect(container.querySelector(".member-rows .chip")?.getAttribute("data-tone")).toBe("danger");
  expect(container.textContent).not.toContain("Invitation sent.");
  await interact(() => button("Retry delivery to " + failed.email)?.click());
  expect(container.textContent).toContain("Invitation sent.");
  expect(Array.from(container.querySelectorAll(".member-rows .chip"), (element) => element.textContent)).toEqual(["Pending", "Revoked"]);
});

it("generates and copies a manual invitation link", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: "2026-12-17T00:00:00Z" };
  const inviteUrl = "http://localhost:3273/invitations/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO";
  const writeText = vi.fn<(message: string) => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Clipboard blocked"));
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === "/api/communities/" + second.slug) return Response.json(second);
    if (url === path + "/generate") return Response.json({ invitation: row, url: inviteUrl });
    return Response.json([row]);
  });
  try {
    const app = await visit("/c/sunday-table/invitations");
    await interact(() => write("[name=email]", row.email));
    await interact(() => button("Generate invite")?.click());
    const message = element("textarea", HTMLTextAreaElement);
    expect(message.readOnly).toBe(true);
    expect(message.value).toContain(inviteUrl);
    await interact(() => button("Copy invitation")?.click());
    expect(writeText).toHaveBeenCalledWith(message.value);
    expect(container.textContent).toContain("Invitation copied.");
    await interact(() => button("Copy invitation")?.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/copy it manually/i);
    expect(message.value).toContain(inviteUrl);
    await interact(() => { void app.navigate({ to: "/c/$slug/invitations", params: { slug: second.slug } }); });
    expect(container.querySelector("textarea")).toBeNull();
  } finally {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("uses invitation history to recover when generation and the first refresh both fail", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: "2026-12-17T00:00:00Z" };
  let reads = 0;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path + "/generate") return Promise.reject(new Error("Response lost"));
    if (++reads === 1) return Response.json([]);
    return reads === 2 ? new Response(null, { status: 503 }) : Response.json([row]);
  });
  await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", row.email.toUpperCase()));
  await interact(() => button("Generate invite")?.click());
  expect(button("Send invitation")?.disabled).toBe(true);
  expect(button("Generate invite")?.disabled).toBe(true);
  expect(element("[name=email]", HTMLInputElement).value).toBe(row.email.toUpperCase());
  await interact(() => button("Refresh invitations")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/revoke/i);
  expect(button("Revoke invitation for " + row.email)?.disabled).toBe(false);
});

it("hides a generated link when a revocation commits without a response", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: "2026-12-17T00:00:00Z" };
  let revoked = false;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path + "/generate") return Response.json({ invitation: row, url: "https://folkstead.example.test/invitations/test" });
    if (url === path + "/" + row.id) {
      revoked = true;
      return Promise.reject(new Error("Response lost"));
    }
    return Response.json([{ ...row, status: revoked ? "revoked" : "pending" }]);
  });
  await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", row.email));
  await interact(() => button("Generate invite")?.click());
  expect(button("Copy invitation")).toBeDefined();
  await interact(() => button("Revoke invitation for " + row.email)?.click());
  expect(button("Copy invitation")).toBeUndefined();
  expect(container.querySelector(".member-rows .chip")?.textContent).toBe("Revoked");
});

it("clears conversation drafts and shows the matching display name after community switching", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + second.slug) return Response.json(second);
    return Response.json({ items: [], nextCursor: null });
  });
  const app = await visit("/c/sunday-table/conversations");
  expect(container.textContent).toContain("Posting as North at the table");
  await interact(() => write("[name=title]", "Only for this community"));
  await interact(() => { void app.navigate({ to: "/c/$slug/conversations", params: { slug: second.slug } }); });
  expect(container.textContent).toContain("Posting as North in the grove");
  expect(container.textContent).not.toContain("North at the table");
  expect(element("[name=title]", HTMLInputElement).value).toBe("");
  await interact(() => { void app.navigate({ to: "/c/$slug/conversations", params: { slug: first.slug } }); });
  expect(element("[name=title]", HTMLInputElement).value).toBe("");
});

it("presents the topic list as Discussions with community context and clear browse and post actions", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return Response.json({ items: [{
      id: "cf4da075-af79-4923-8ec8-8e91b53ea70b", title: "Choosing a garden day", body: "How about Saturday?",
      authorDisplayName: "Another member", mentions: [], mentionsYou: false, createdAt: "2026-12-12T00:00:00Z", replyCount: 0, lastActivityAt: "2026-12-12T00:00:00Z",
    }], nextCursor: null });
  });
  await visit("/c/sunday-table/conversations");
  expect(container.querySelector("h1")?.textContent).toBe("Discussions");
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  expect(container.textContent).toContain("Ask a question, share an idea, or decide something together.");
  expect(container.textContent).not.toContain("Share food.");
  expect(Array.from(container.querySelectorAll("main h2"), (heading) => heading.textContent)).toEqual(["Recent Discussions", "Start a Discussion"]);
  expect(container.querySelector("article h3")?.textContent).toBe("Choosing a garden day");
  expect(container.querySelector("article h3 a")?.getAttribute("href")).toBe("/c/sunday-table/conversations/cf4da075-af79-4923-8ec8-8e91b53ea70b");
  const links = (name: string) => Array.from(container.querySelectorAll("a")).filter((link) => link.textContent === name);
  expect(links("Start a discussion")).toHaveLength(1);
  expect(links("Browse discussions")).toHaveLength(1);
  expect(links("Start a discussion")[0]?.closest(".page-header-actions")).not.toBeNull();
  expect(container.querySelector(".discussion-form-heading")?.contains(links("Browse discussions")[0] ?? null)).toBe(true);
  expect(container.textContent).not.toContain("Welcome, North at the table.");
});

it("offers no browse or start links before the first discussion and shows the shared empty state", async () => {
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json({ items: [], nextCursor: null }));
  await visit("/c/sunday-table/conversations");
  const links = (name: string) => Array.from(container.querySelectorAll("a")).filter((link) => link.textContent === name);
  expect(links("Start a discussion")).toHaveLength(0);
  expect(links("Browse discussions")).toHaveLength(0);
  expect(container.querySelector(".empty h2")?.textContent).toBe("No discussions yet");
});

const topicRow = {
  id: "cf4da075-af79-4923-8ec8-8e91b53ea70b", title: "Choosing a garden day", body: "How about Saturday?",
  authorDisplayName: "Another member", mentions: [], mentionsYou: false, createdAt: "2026-12-12T00:00:00Z", replyCount: 0, lastActivityAt: "2026-12-12T00:00:00Z",
};

it("confirms a posted discussion in the toast and moves focus to the list heading", async () => {
  const posts: Array<RequestInit | undefined> = [];
  let items: typeof topicRow[] = [];
  mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (options?.method === "POST") {
      posts.push(options);
      items = [topicRow];
      return Response.json(topicRow, { status: 201 });
    }
    return Response.json({ items, nextCursor: null });
  });
  await visit("/c/sunday-table/conversations");
  await interact(() => { write("[name=title]", topicRow.title); write("[name=body]", topicRow.body); });
  await interact(submit);
  expect(posts).toHaveLength(1);
  expect(element(".toast", HTMLElement).textContent).toBe("Discussion posted.");
  expect(container.querySelector("article h3")?.textContent).toBe(topicRow.title);
  expect(document.activeElement).toBe(element("#recent-discussions", HTMLElement));
});

it("shows a form error under the form and a load-more error under the list", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path.includes("?cursor=")) return new Response(null, { status: 500 });
    return Response.json({ items: [topicRow], nextCursor: topicRow.id });
  });
  await visit("/c/sunday-table/conversations");
  await interact(submit);
  const formPanel = element("#start-discussion", HTMLElement).closest(".panel");
  expect(Array.from(formPanel?.querySelectorAll('[role="alert"]') ?? [], (alert) => alert.textContent)).toContain("Complete the highlighted fields.");
  expect(element("#recent-discussions", HTMLElement).closest(".panel")?.querySelector('[role="alert"]')).toBeNull();
  await interact(() => button("Load more discussions")?.click());
  const list = element("#recent-discussions", HTMLElement).closest(".panel");
  expect(list?.querySelector('[role="alert"]')).not.toBeNull();
  expect(list?.contains(button("Load more discussions") ?? null)).toBe(true);
});

it("refreshes teammates' conversations, resets loaded pages, and preserves the draft", async () => {
  const path = "/api/communities/" + first.id + "/threads";
  const list = {
    authorDisplayName: "Another member", mentions: [], mentionsYou: false, body: "Hello from the table.", createdAt: "2026-12-12T00:00:00Z", replyCount: 0, lastActivityAt: "2026-12-12T00:00:00Z",
  };
  const original = { ...list, id: "cf4da075-af79-4923-8ec8-8e91b53ea70b", title: "Original topic" };
  const older = { ...list, id: "67c23dde-cf67-4470-80de-1365f81917c2", title: "Earlier topic" };
  const fresh = { ...list, id: "5aab443a-48f3-4e50-adf5-f6dfce9c1000", title: "Updated topic" };
  let latest = original;
  const inFlight = Promise.withResolvers<Response>();
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path + "?cursor=" + original.id) return Response.json({ items: [older], nextCursor: older.id });
    if (url === path + "?cursor=" + older.id) return inFlight.promise;
    if (url === path + "?cursor=" + fresh.id) return Response.json({ items: [original, older], nextCursor: null });
    return Response.json({ items: [latest], nextCursor: latest.id });
  });
  const app = await visit("/c/sunday-table/conversations");
  await interact(() => button("Load more discussions")?.click());
  expect(container.textContent).toContain(older.title);
  await interact(() => write("[name=title]", "Preserved draft"));
  await interact(() => button("Load more discussions")?.click());
  latest = fresh;
  await interact(() => { void app.invalidate(); });
  expect(container.textContent).toContain(fresh.title);
  expect(container.textContent).not.toContain(older.title);
  expect(container.textContent).toContain("Showing the latest discussions");
  expect(element("[name=title]", HTMLInputElement).value).toBe("Preserved draft");
  await interact(() => inFlight.resolve(Response.json({ items: [older], nextCursor: null })));
  expect(container.textContent).not.toContain(older.title);
  await interact(() => button("Load more discussions")?.click());
  expect(Array.from(container.querySelectorAll("article h3"), (item) => item.textContent)).toEqual([fresh.title, original.title, older.title]);
});

describe("discussion activity", () => {
  const listPath = "/api/communities/" + first.id + "/threads";
  const base = { authorDisplayName: "Another member", mentions: [], mentionsYou: false, body: "Hello from the table.", createdAt: "2026-12-12T00:00:00Z" };
  const alpha = { ...base, id: "cf4da075-af79-4923-8ec8-8e91b53ea70b", title: "Alpha topic", replyCount: 0, lastActivityAt: "2026-12-12T00:00:00Z" };
  const beta = { ...base, id: "67c23dde-cf67-4470-80de-1365f81917c2", title: "Beta topic", replyCount: 0, lastActivityAt: "2026-12-11T00:00:00Z" };
  const repliedBeta = { ...beta, replyCount: 1, lastActivityAt: "2026-12-13T00:00:00Z" };
  const busyBeta = { ...beta, replyCount: 3, lastActivityAt: "2026-12-13T00:00:00Z" };
  const titles = () => Array.from(container.querySelectorAll("article h3"), (item) => item.textContent);
  const status = () => Array.from(container.querySelectorAll('[role="status"]'), (item) => item.textContent).join("|");

  function serve(pages: () => Response | Promise<Response>) {
    return mockApi((url) => {
      if (url === "/api/communities/" + first.slug) return Response.json(first);
      return pages();
    });
  }

  it("describes replies and recent activity on each row", async () => {
    serve(() => Response.json({ items: [busyBeta, repliedBeta, alpha], nextCursor: null }));
    await visit("/c/sunday-table/conversations");
    const metas = Array.from(container.querySelectorAll("article .meta"), (item) => item.textContent ?? "");
    expect(metas[0]).toMatch(/^Another member · 3 replies · Last reply /);
    expect(metas[1]).toMatch(/^Another member · 1 reply · Last reply /);
    expect(metas[2]).toMatch(/^Another member · No replies yet · Started /);
    expect(container.querySelector("article time")?.getAttribute("dateTime")).toBe(busyBeta.lastActivityAt);
    expect(container.querySelector("article h3")?.nextElementSibling?.classList.contains("meta")).toBe(true);
    expect(container.querySelector(".discussion-list .hint")?.textContent).toBe("Latest activity first.");
  });

  it("re-sorts on Refresh, keeps the draft and the focus on the button, and announces the change", async () => {
    let items = [alpha, beta];
    const fetcher = serve(() => Response.json({ items, nextCursor: null }));
    await visit("/c/sunday-table/conversations");
    expect(titles()).toEqual(["Alpha topic", "Beta topic"]);
    await interact(() => write("[name=title]", "Draft in progress"));
    const refresh = button("Refresh");
    refresh?.focus();
    items = [repliedBeta, alpha];
    await interact(() => refresh?.click());
    expect(titles()).toEqual(["Beta topic", "Alpha topic"]);
    expect(element("[name=title]", HTMLInputElement).value).toBe("Draft in progress");
    expect(document.activeElement).toBe(button("Refresh"));
    expect(button("Refresh")?.hasAttribute("disabled")).toBe(false);
    expect(status()).toContain("Discussions updated.");
    await interact(() => button("Refresh")?.click());
    expect(status()).toContain("No new activity.");
    expect(fetcher.mock.calls.filter(([url]) => url === listPath)).toHaveLength(3);
  });

  it("blocks repeat refreshes without disabling the focused controls", async () => {
    const pending = Promise.withResolvers<Response>();
    let calls = 0;
    serve(() => (++calls === 1 ? Response.json({ items: [alpha], nextCursor: alpha.id }) : pending.promise));
    await visit("/c/sunday-table/conversations");
    const refresh = button("Refresh");
    refresh?.focus();
    await interact(() => refresh?.click());
    expect(refresh?.getAttribute("aria-busy")).toBe("true");
    expect(refresh?.getAttribute("aria-disabled")).toBe("true");
    expect(refresh?.hasAttribute("disabled")).toBe(false);
    expect(button("Load more discussions")?.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(refresh);
    await interact(() => refresh?.click());
    await interact(() => button("Load more discussions")?.click());
    expect(calls).toBe(2);
    await interact(() => pending.resolve(Response.json({ items: [alpha], nextCursor: alpha.id })));
    expect(button("Refresh")?.hasAttribute("aria-busy")).toBe(false);
    expect(button("Load more discussions")?.getAttribute("aria-disabled")).toBe("false");
  });

  it("keeps a focused topic link on its topic when the list reorders", async () => {
    let items = [alpha, beta];
    serve(() => Response.json({ items, nextCursor: null }));
    await visit("/c/sunday-table/conversations");
    const link = Array.from(container.querySelectorAll("article h3 a")).find((item) => item.textContent === "Beta topic");
    if (!(link instanceof HTMLElement)) throw new Error("Missing topic link");
    link.focus();
    items = [repliedBeta, alpha];
    await interact(() => button("Refresh")?.click());
    expect(titles()).toEqual(["Beta topic", "Alpha topic"]);
    expect(document.activeElement?.textContent).toBe("Beta topic");
    expect(document.activeElement?.tagName).toBe("A");
  });

  it("moves focus to the list heading when the focused topic leaves the list", async () => {
    let items = [alpha, beta];
    serve(() => Response.json({ items, nextCursor: null }));
    await visit("/c/sunday-table/conversations");
    const link = Array.from(container.querySelectorAll("article h3 a")).find((item) => item.textContent === "Beta topic");
    if (!(link instanceof HTMLElement)) throw new Error("Missing topic link");
    link.focus();
    items = [alpha];
    await interact(() => button("Refresh")?.click());
    expect(document.activeElement).toBe(element("#recent-discussions", HTMLElement));
  });

  it("refreshes when the window regains focus, keeping older pages when nothing changed", async () => {
    let items = [alpha];
    mockApi((url) => {
      if (url === "/api/communities/" + first.slug) return Response.json(first);
      if (url === listPath + "?cursor=" + alpha.id) return Response.json({ items: [beta], nextCursor: null });
      return Response.json({ items, nextCursor: alpha.id });
    });
    await visit("/c/sunday-table/conversations");
    await interact(() => button("Load more discussions")?.click());
    expect(titles()).toEqual(["Alpha topic", "Beta topic"]);
    await interact(() => { window.dispatchEvent(new Event("focus")); });
    expect(titles()).toEqual(["Alpha topic", "Beta topic"]);
    expect(status()).not.toContain("No new activity.");
    expect(container.textContent).not.toContain("Showing the latest discussions");
    items = [{ ...alpha, replyCount: 1, lastActivityAt: "2026-12-14T00:00:00Z" }];
    await interact(() => { window.dispatchEvent(new Event("focus")); });
    expect(titles()).toEqual(["Alpha topic"]);
    expect(element(".discussion-list .hint[role=status]", HTMLElement).textContent).toBe("Showing the latest discussions. Load older discussions again.");
    expect(status()).toContain("Discussions updated.");
  });

  it("shows an inline error and keeps the list when a refresh fails", async () => {
    let fail = false;
    serve(() => fail ? new Response(null, { status: 500 }) : Response.json({ items: [alpha], nextCursor: null }));
    await visit("/c/sunday-table/conversations");
    fail = true;
    await interact(() => button("Refresh")?.click());
    expect(element(".discussion-list [role=alert]", HTMLElement).textContent).toBe("We couldn’t refresh discussions. Try again.");
    expect(titles()).toEqual(["Alpha topic"]);
  });

  it("revalidates the route when a refresh is denied", async () => {
    let denied = false;
    const fetcher = serve(() => {
      if (denied) {
        denied = false;
        return new Response(null, { status: 404 });
      }
      return Response.json({ items: [alpha], nextCursor: null });
    });
    await visit("/c/sunday-table/conversations");
    denied = true;
    await interact(() => button("Refresh")?.click());
    expect(fetcher.mock.calls.filter(([url]) => url === listPath).length).toBeGreaterThanOrEqual(3);
    expect(titles()).toEqual(["Alpha topic"]);
  });
});

it("revalidates replies and invitations while preserving each open draft", async () => {
  const threadId = "6769c75d-9da3-4f0f-a15c-75913abe7fd2";
  const base = "/api/communities/" + first.id;
  const topic = { id: threadId, title: "Current topic", body: "Example body", authorDisplayName: "North", mentions: [], mentionsYou: false, createdAt: "2026-12-12T00:00:00Z", canSetOutcome: false, outcome: null };
  const reply = { id: "b5916d35-6b75-42d8-8ce1-4093199c12d9", body: "A reply from someone else", authorDisplayName: "Guest", mentions: [], mentionsYou: false, createdAt: topic.createdAt };
  let updated = false;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "/threads/" + threadId) return Response.json(topic);
    if (url === base + "/invitations") return Response.json(updated ? [{
      id: "084d0338-a711-41ba-8092-ee86143fcd61", email: "new@example.test",
      status: "pending", deliveryStatus: "sent", expiresAt: topic.createdAt,
    }] : []);
    return Response.json({ items: updated ? [reply] : [], nextCursor: null });
  });
  const app = await visit("/c/sunday-table/conversations/" + threadId);
  await interact(() => write("[name=body]", "My reply draft"));
  updated = true;
  await interact(() => { void app.invalidate(); });
  expect(container.textContent).toContain(reply.body);
  expect(element("[name=body]", HTMLTextAreaElement).value).toBe("My reply draft");
  updated = false;
  await interact(() => { void app.navigate({ to: "/c/$slug/invitations", params: { slug: first.slug } }); });
  await interact(() => write("[name=email]", "my-draft@example.test"));
  updated = true;
  await interact(() => { void app.invalidate(); });
  expect(container.textContent).toContain("new@example.test");
  expect(element("[name=email]", HTMLInputElement).value).toBe("my-draft@example.test");
});

it("reuses a creation key when the response is lost and changes it for an edited draft", async () => {
  const requests: Array<string | null> = [];
  mockApi((url, options) => {
    if (url === "/api/communities") {
      requests.push(new Headers(options?.headers).get("idempotency-key"));
      throw new TypeError("Connection lost");
    }
    throw new Error("Unexpected API path " + url);
  });
  await visit("/communities/new");
  await fillCreation();
  await interact(submit);
  await interact(submit);
  await interact(() => write("[name=guidelines]", "Edited draft"));
  await interact(submit);
  expect(requests).toHaveLength(3);
  expect(requests[0]).toMatch(/^[a-f0-9-]{36}$/);
  expect(requests[1]).toBe(requests[0]);
  expect(requests[2]).not.toBe(requests[1]);
});

it("refreshes the current invitation list after a send outlives its original route data", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const invited = { status: "pending", deliveryStatus: "sent", expiresAt: "2026-12-15T00:00:00Z" };
  const other = { ...invited, id: "a5dceb8e-dad9-46bd-be8b-f897ed577a35", email: "other@example.test" };
  const sent = { ...invited, id: "838bd124-ad56-4807-9730-d092377938ab", email: "sent@example.test" };
  const outgoing = Promise.withResolvers<Response>();
  let rows: typeof sent[] = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path && options?.method === "POST") return outgoing.promise;
    return Response.json(rows);
  });
  const app = await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", sent.email));
  await interact(submit);
  rows = [other];
  await interact(() => { void app.invalidate(); });
  expect(container.textContent).toContain(other.email);
  rows = [sent, other];
  await interact(() => outgoing.resolve(Response.json(sent)));
  expect(container.textContent).toContain(sent.email);
  expect(container.textContent).toContain(other.email);
  expect(element("[name=email]", HTMLInputElement).value).toBe("");
});

it("refreshes member access without showing an older roster after a suspension", async () => {
  const base = "/api/communities/" + first.id;
  const active = { membershipId: second.id, displayName: "Neighbor", role: "member", status: "active", accessVersion: 0 };
  const suspended = { ...active, status: "suspended", accessVersion: 1 };
  const olderRead = Promise.withResolvers<Response>();
  let rows: typeof active[] = [];
  let delayNextRead = false;
  vi.stubGlobal("fetch", (url: string, options?: RequestInit) => {
    if (url === "/api/session") return Response.json({ email: "north@example.test" });
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "/invitations") return Response.json([]);
    if (url === base + "/members/access") {
      if (delayNextRead) {
        delayNextRead = false;
        return olderRead.promise;
      }
      return Response.json({ members: rows });
    }
    if (url === base + "/members/" + active.membershipId + "/access" && options?.method === "PATCH") {
      rows = [suspended];
      return Response.json(suspended);
    }
    throw new Error("Unexpected API path " + url);
  });
  const app = await visit("/c/sunday-table/admin/members-and-invitations");
  rows = [active];
  await interact(() => { void app.invalidate(); });
  expect(button("Suspend Neighbor")).toBeDefined();

  await interact(() => button("Suspend Neighbor")?.click());
  delayNextRead = true;
  await interact(() => { void app.invalidate(); });
  await interact(() => button("Confirm suspension")?.click());
  await interact(() => olderRead.resolve(Response.json({ members: [active] })));
  expect(button("Suspend Neighbor")).toBeUndefined();
  await interact(() => button("Suspended")?.click());
  expect(button("Restore Neighbor")).toBeDefined();
});

it("loads meetup views from the URL", async () => {
  const base = "/api/communities/" + first.id + "/meetups";
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "?view=past") return Response.json({ items: [], nextCursor: null, nextConfirmed: null, needsReply: [], changeNotices: [] });
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/meetups?view=past");
  expect(container.querySelector("h1")?.textContent).toBe("Meetups");
  expect(container.querySelector('a[aria-current="page"][href$="view=past"]')?.textContent).toBe("Past");
  const views = element('nav.segmented[aria-label="Meetup views"]', HTMLElement);
  expect(Array.from(views.querySelectorAll("a"), (link) => link.textContent)).toEqual(["Upcoming", "Past"]);
  expect(views.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  expect(container.querySelector(".empty h2")?.textContent).toBe("No past meetups");
  expect(container.querySelector(".empty p")?.textContent).toBe("Meetups appear here after they end.");
  expect(fetcher.mock.calls.some(([url]) => url === base + "?view=past")).toBe(true);
});

it.each([
  "/c/sunday-table/meetups?view=past",
  "/c/sunday-table/meetups/new",
  "/c/sunday-table/meetups/new?from=32fefb6c-9f10-4216-ad72-e182c2e36d02",
  "/c/sunday-table/meetups/32fefb6c-9f10-4216-ad72-e182c2e36d02/edit",
  "/c/sunday-table/meetups/find-a-time",
  "/c/sunday-table/meetups/ballots/6f1e9d5c-3b7a-4c8e-9a2d-1b4f7c0e8a35",
])("keeps the protected meetup destination %s after sign-in", async (path) => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))));
  await visit(path);
  const signupLink = container.querySelector('a[href^="/sign-up?"]');
  expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBe(path);
});

const meetupId = "32fefb6c-9f10-4216-ad72-e182c2e36d02";
const meetupsBase = "/api/communities/" + first.id + "/meetups";
const meetupApi = meetupsBase + "/" + meetupId;
const viewerZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;
const meetupUrl = "/c/" + first.slug + "/meetups/" + meetupId;
const meetupFixture: MeetupDetail = {
  id: meetupId, title: "Recipe exchange", description: "Bring a recipe.", location: "Library kitchen",
  meetingUrl: "https://example.test/room", arrivalNote: "", status: "proposed", mode: "hybrid",
  startAt: "2030-06-15T17:00:00.000Z", planningZone: "America/Los_Angeles", durationMinutes: 60,
  organizerDisplayName: "North at the table", version: 1, proposalRevision: 1,
  counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: 1,
  ownRsvp: { answer: null, participationMode: null, shareAttendance: false, version: 0 },
  canEdit: true, canReschedule: true, canConfirm: true, canCancel: true, canRsvp: false, canJoin: false, feedback: null,
};

function select(name: string, value: string) {
  const field = element("[name=" + name + "]", HTMLSelectElement);
  field.value = value;
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

it("shows mode-specific fields and requires an explicit choice of repeated wall time", async () => {
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupsBase && options?.method === "POST") return Response.json({ id: meetupId });
    if (url === meetupApi) return Response.json(meetupFixture);
    return new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new");
  expect(container.querySelector("[name=meetingUrl]")).toBeNull();
  await interact(() => select("mode", "online"));
  expect(container.querySelector("[name=location]")).toBeNull();
  await interact(() => {
    write("[name=title]", meetupFixture.title);
    write("[name=meetingUrl]", meetupFixture.meetingUrl);
    write("[name=planningZone]", "America/Los_Angeles");
    write("[name=localStart]", "2030-03-10T02:30");
  });
  await interact(submit);
  expect(container.textContent).toContain("This time does not exist in the planning zone.");
  expect(element("[name=localStart]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  await interact(() => write("[name=localStart]", "2030-11-03T01:30"));
  await interact(submit);
  const choice = element("[name=utcOffsetMinutes]", HTMLSelectElement);
  expect(choice.getAttribute("aria-invalid")).toBe("true");
  expect(Array.from(choice.options, (option) => option.textContent)).toEqual(["Choose a time", "Earlier (UTC−07:00)", "Later (UTC−08:00)"]);
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  await interact(() => select("utcOffsetMinutes", "-480"));
  await interact(submit);
  expect(fetcher.mock.calls.find(([url]) => url === meetupsBase)?.[1]?.body).toContain('"utcOffsetMinutes":-480');
  expect(container.querySelector("h1")?.textContent).toBe(meetupFixture.title);
});

it("preserves a stale edit and reapplies only changed fields after review", async () => {
  let detail = meetupFixture;
  const patches: Array<RequestInit["body"] | undefined> = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupApi && options?.method === "PATCH") {
      patches.push(options.body);
      if (patches.length === 1) return Response.json({ code: "MEETUP_STALE" }, { status: 409 });
      return Response.json({ id: meetupId });
    }
    if (url === meetupApi) return Response.json(detail);
    return new Response(null, { status: 404 });
  });
  await visit(meetupUrl + "/edit");
  await interact(() => {
    write("[name=title]", "My title change");
    write("[name=durationMinutes]", "90");
  });
  detail = { ...detail, version: 2, proposalRevision: 2, location: "New library entrance" };
  await interact(submit);
  expect(patches[0]).toContain('"expectedVersion":1');
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/refresh and review/i);
  await interact(() => window.dispatchEvent(new Event("focus")));
  expect(button("Save changes")?.disabled).toBe(true);
  expect(element("[name=title]", HTMLInputElement).value).toBe("My title change");
  expect(container.querySelector('[aria-label="Latest meetup details"]')?.textContent).toContain("New library entrance");
  await interact(() => button("Use latest version with my changes")?.click());
  expect(element("[name=location]", HTMLInputElement).value).toBe("New library entrance");
  expect(element("[name=durationMinutes]", HTMLInputElement).value).toBe("90");
  await interact(submit);
  expect(patches[1]).toContain('"expectedVersion":2');
  expect(patches[1]).toContain('"location":"New library entrance"');
});

it("retries a lost meetup response with its original key and ignores success after leaving the draft", async () => {
  const retry = Promise.withResolvers<Response>();
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === "/api/communities/" + second.slug) return Response.json(second);
    if (url === meetupsBase && options?.method === "POST") {
      const calls = fetcher.mock.calls.filter(([path]) => path === meetupsBase);
      if (calls.length === 1) throw new TypeError("Response lost");
      return retry.promise;
    }
    return Response.json(meetupFixture);
  });
  const app = await visit("/c/" + first.slug + "/meetups/new");
  await interact(() => {
    write("[name=title]", meetupFixture.title);
    write("[name=localStart]", "2030-06-15T10:00");
    write("[name=location]", meetupFixture.location);
  });
  await interact(submit);
  expect(element("[name=title]", HTMLInputElement).value).toBe(meetupFixture.title);
  expect(container.textContent).toMatch(/save may have gone through/i);
  await interact(submit);
  const calls = fetcher.mock.calls.filter(([path]) => path === meetupsBase).map(([, init]) => init);
  expect(calls).toHaveLength(2);
  expect(calls[0]?.body).toBe(calls[1]?.body);
  const key = new Headers(calls[0]?.headers).get("idempotency-key");
  expect(key).toMatch(/^[a-f0-9-]{36}$/);
  expect(new Headers(calls[1]?.headers).get("idempotency-key")).toBe(key);
  await interact(() => { void app.navigate({ to: "/c/$slug/meetups/new", params: { slug: second.slug } }); });
  await interact(() => retry.resolve(Response.json({ id: meetupId })));
  expect(app.state.location.pathname).toBe("/c/" + second.slug + "/meetups/new");
  expect(element("[name=title]", HTMLInputElement).value).toBe("");
  expect(container.textContent).not.toContain("Meetup proposed.");
});

it("keeps a draft reply on refresh and requires fresh consent on a new proposal", async () => {
  let detail = { ...meetupFixture, canRsvp: true, canEdit: false, canReschedule: false, awaitingReplyCount: null };
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupApi) return Response.json(detail);
    if (url === meetupApi + "/rsvp" && options?.method === "PUT") return Response.json({ id: meetupId });
    return new Response(null, { status: 404 });
  });
  await visit(meetupUrl);
  const yes = element("[name=answer][value=yes]", HTMLInputElement);
  yes.focus();
  expect(document.activeElement).toBe(yes);
  await interact(() => yes.click());
  await interact(() => select("participationMode", "online"));
  await interact(() => element("[name=shareAttendance]", HTMLInputElement).click());
  detail = { ...detail, version: 2, proposalRevision: 2, startAt: "2030-06-22T17:00:00.000Z" };
  await interact(() => button("Refresh")?.click());
  expect(button("Save RSVP")?.disabled).toBe(true);
  expect(element("[name=shareAttendance]", HTMLInputElement).checked).toBe(true);
  await interact(() => button("Use latest meetup for my reply")?.click());
  expect(yes.checked).toBe(true);
  expect(element("[name=shareAttendance]", HTMLInputElement).checked).toBe(false);
  expect(element("[name=participationMode]", HTMLSelectElement).value).toBe("");
  await interact(() => select("participationMode", "in-person"));
  await interact(submit);
  expect(fetcher.mock.calls.find(([url]) => url === meetupApi + "/rsvp")?.[1]?.body).toBe(JSON.stringify({
    answer: "yes", participationMode: "in-person", shareAttendance: false, proposalRevision: 2, expectedRsvpVersion: 0,
  }));
});

it("retries a lost clear-RSVP response after refresh shows the reply was cleared", async () => {
  const replied: MeetupDetail["ownRsvp"] = { answer: "yes", participationMode: "online", shareAttendance: true, version: 1 };
  let detail = { ...meetupFixture, ownRsvp: replied, canRsvp: true, canEdit: false, canReschedule: false };
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupApi) return Response.json(detail);
    if (url === meetupApi + "/rsvp" && options?.method === "PUT") {
      const calls = fetcher.mock.calls.filter(([path]) => path === url);
      if (calls.length === 1) throw new TypeError("Response lost");
      return Response.json({ id: meetupId });
    }
    return new Response(null, { status: 404 });
  });
  await visit(meetupUrl);
  await interact(() => button("Clear RSVP")?.click());
  detail = { ...detail, ownRsvp: { ...meetupFixture.ownRsvp, version: 2 } };
  await interact(() => button("Refresh")?.click());
  expect(button("Clear RSVP")).toBeUndefined();
  const retry = button("Retry RSVP");
  expect(retry?.disabled).toBe(false);
  await interact(() => retry?.click());
  const requests = fetcher.mock.calls.filter(([url]) => url === meetupApi + "/rsvp").map(([, init]) => init);
  expect(requests).toHaveLength(2);
  expect(requests[0]?.body).toBe('{"answer":null,"participationMode":null,"shareAttendance":false,"proposalRevision":1,"expectedRsvpVersion":1}');
  expect(requests[1]?.body).toBe(requests[0]?.body);
  expect(new Headers(requests[1]?.headers).get("idempotency-key")).toBe(new Headers(requests[0]?.headers).get("idempotency-key"));
  expect(container.textContent).toContain("RSVP cleared.");
});

it("displays both endpoints with their zone abbreviations when a meetup crosses a clock change", async () => {
  const original = process.env["TZ"];
  process.env["TZ"] = "America/New_York";
  try {
    mockApi((url) => {
      if (url === "/api/communities/" + first.slug) return Response.json(first);
      if (url === meetupApi) return Response.json({ ...meetupFixture, startAt: "2030-11-03T05:30:00.000Z" });
      return new Response(null, { status: 404 });
    });
    await visit(meetupUrl);
    expect(container.textContent).toMatch(/1:30.*EDT.*1:30.*EST/);
  } finally {
    if (original === undefined) delete process.env["TZ"];
    else process.env["TZ"] = original;
  }
});

it("shows a meetup time without a time zone label or planning time", async () => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi ? Response.json(meetupFixture) : new Response(null, { status: 404 });
  });
  await visit(meetupUrl);
  const time = container.querySelector("time")?.parentElement?.textContent ?? "";
  expect(time).not.toContain(viewerZone());
  expect(time).not.toMatch(/\b(GMT|UTC)|\b[A-Z]{2,4}T\b/);
  expect(container.textContent).not.toContain("Planning time in");
});

it("keeps newer meetup data when older revalidation finishes later", async () => {
  const old = Promise.withResolvers<Response>();
  const fresh = Promise.withResolvers<Response>();
  let reads = 0;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupApi) {
      reads++;
      return reads === 1 ? Response.json(meetupFixture) : reads === 2 ? old.promise : fresh.promise;
    }
    return new Response(null, { status: 404 });
  });
  await visit(meetupUrl);
  await interact(() => window.dispatchEvent(new Event("focus")));
  await interact(() => window.dispatchEvent(new Event("focus")));
  await interact(() => fresh.resolve(Response.json({ ...meetupFixture, title: "New details", version: 3 })));
  expect(container.querySelector("h1")?.textContent).toBe("New details");
  await interact(() => old.resolve(Response.json({ ...meetupFixture, title: "Old refresh", version: 2 })));
  expect(container.querySelector("h1")?.textContent).toBe("New details");
});

const listItem = (id: string, title: string, over: Partial<MeetupListSummary> = {}): MeetupListSummary => ({
  id, title, status: "proposed", mode: "hybrid", startAt: "2030-06-15T17:00:00.000Z", planningZone: "America/Los_Angeles",
  durationMinutes: 60, organizerDisplayName: "North at the table", ownAnswer: null, ...over,
});
const emptyPage = { items: [], nextCursor: null, nextConfirmed: null, needsReply: [], changeNotices: [] };

it("marks meetup status with text and a tone", async () => {
  const items = [
    listItem("00000000-0000-4000-8000-000000000001", "Confirmed supper", { status: "confirmed", ownAnswer: "yes" }),
    listItem("00000000-0000-4000-8000-000000000002", "Proposed walk"),
    listItem("00000000-0000-4000-8000-000000000003", "Cancelled picnic", { status: "cancelled" }),
  ];
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : Response.json({ ...emptyPage, items }));
  await visit("/c/sunday-table/meetups");
  expect(container.querySelector("h1")?.textContent).toBe("Meetups");
  expect(container.querySelector(".intro .eyebrow")?.textContent).toBe(first.name);
  const tones = Array.from(container.querySelectorAll("article")).map((card) => {
    const status = card.querySelector(".chip");
    return [card.querySelector("h3 a")?.textContent, status?.textContent, status?.getAttribute("data-tone")];
  });
  expect(tones).toEqual([["Confirmed supper", "Confirmed", "success"], ["Proposed walk", "Proposed", null], ["Cancelled picnic", "Cancelled", "danger"]]);
  const heading = container.querySelector("article h3");
  const chip = container.querySelector("article .chip");
  expect((heading?.compareDocumentPosition(chip ?? container) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(container.querySelector('article .chip[data-tone="accent"]')?.textContent).toBe("Your reply: Yes");
  expect(container.querySelectorAll("main .button--primary")).toHaveLength(1);
});

it("shows neither the planning time nor a zone name on a card planned in another zone", async () => {
  const elsewhere = viewerZone() === "Pacific/Auckland" ? "Europe/Paris" : "Pacific/Auckland";
  const items = [listItem("00000000-0000-4000-8000-000000000005", "Other zone", { planningZone: elsewhere })];
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : Response.json({ ...emptyPage, items }));
  await visit("/c/sunday-table/meetups");
  const card = container.querySelector("article");
  expect(card?.textContent).toContain("Other zone");
  expect(card?.textContent).not.toContain("Planning time in");
  expect(card?.textContent).not.toContain(elsewhere);
  expect(card?.textContent).not.toContain(viewerZone());
});

it("asks before cancelling with a danger action", async () => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi ? Response.json(meetupFixture) : new Response(null, { status: 404 });
  });
  await visit(meetupUrl);
  expect(container.querySelector(".notice")).toBeNull();
  expect(container.querySelector('a[href$="/edit"]')?.textContent).toBe("Edit meetup");
  expect(button("Cancel meetup")?.classList.contains("button--danger")).toBe(true);
  await interact(() => button("Cancel meetup")?.click());
  const confirmation = element('.notice[data-tone="danger"]', HTMLElement);
  expect(confirmation.textContent).toContain("Cancel this meetup?");
  expect(Array.from(confirmation.querySelectorAll("button"), (item) => item.textContent)).toEqual(["Yes, cancel meetup", "Keep meetup"]);
  await interact(() => button("Keep meetup")?.click());
  expect(container.querySelector(".notice")).toBeNull();
});

const completedFixture: MeetupDetail = { ...meetupFixture, status: "confirmed", startAt: "2020-01-01T10:00:00.000Z", canEdit: false, canConfirm: false, canCancel: false, canRsvp: true };

it.each([
  ["completed", completedFixture, true],
  ["proposed", { ...completedFixture, status: "proposed" as const }, false],
  ["cancelled", { ...completedFixture, status: "cancelled" as const }, false],
  ["upcoming confirmed", { ...completedFixture, startAt: "2030-06-15T17:00:00.000Z" }, false],
  ["in progress", { ...completedFixture, startAt: new Date(Date.now() - 30 * 60_000).toISOString() }, false],
])("offers Meet again only on a completed meetup (%s)", async (_name, detail, offered) => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi ? Response.json(detail) : new Response(null, { status: 404 });
  });
  await visit(meetupUrl);
  const link = Array.from(container.querySelectorAll("a")).find((item) => item.textContent === "Meet again");
  expect(link !== undefined).toBe(offered);
  if (link) {
    expect(link.getAttribute("href")).toBe("/c/" + first.slug + "/meetups/new?from=" + meetupId);
    expect(container.textContent).toContain("Start a new proposal with the same details and a new date.");
  }
});

it("seeds a new proposal from a completed meetup without its date, place, or link", async () => {
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupsBase && options?.method === "POST") return Response.json({ id: "9a1d7a1e-1f0b-4b6e-8f3a-6f1d1c2b3a4d" });
    return url === meetupApi ? Response.json(completedFixture) : new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new?from=" + meetupId);
  expect(container.querySelector("h1")?.textContent).toBe("Propose a Meetup");
  expect(element("[name=title]", HTMLInputElement).value).toBe("Recipe exchange");
  expect(element("[name=description]", HTMLTextAreaElement).value).toBe("Bring a recipe.");
  expect(element("[name=durationMinutes]", HTMLInputElement).value).toBe("60");
  expect(element("[name=mode]", HTMLSelectElement).value).toBe("hybrid");
  expect(element("[name=localStart]", HTMLInputElement).value).toBe("");
  expect(element("[name=location]", HTMLInputElement).value).toBe("");
  expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("");
  expect(container.querySelector('a[href="' + meetupUrl + '"]')?.textContent).toBe("Back to Meetup");
  expect(button("Propose meetup")).toBeDefined();
  await interact(submit);
  const messages = Array.from(container.querySelectorAll("form .error[role=alert]"), (error) => error.textContent);
  expect(messages).toContain("Enter a date and time.");
  expect(messages).toContain("Enter a physical location.");
  expect(messages.length).toBeGreaterThanOrEqual(3);
  expect(element("[name=title]", HTMLInputElement).value).toBe("Recipe exchange");
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  await interact(() => {
    write("[name=localStart]", "2030-07-01T18:00");
    write("[name=location]", "Town hall");
    write("[name=meetingUrl]", "https://example.test/new-room");
  });
  await interact(submit);
  const post = fetcher.mock.calls.find(([url, options]) => url === meetupsBase && options?.method === "POST");
  expect(post?.[1]?.body).toContain('"title":"Recipe exchange"');
  expect(post?.[1]?.body).toContain('"location":"Town hall"');
  expect(post?.[1]?.body).not.toContain("expectedVersion");
});

it("copies the arrival note when meeting again", async () => {
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupsBase && options?.method === "POST") return Response.json({ id: "9a1d7a1e-1f0b-4b6e-8f3a-6f1d1c2b3a4d" });
    return url === meetupApi ? Response.json({ ...completedFixture, arrivalNote: "Long table by the window." }) : new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new?from=" + meetupId);
  expect(element("[name=arrivalNote]", HTMLTextAreaElement).value).toBe("Long table by the window.");
  await interact(() => {
    write("[name=localStart]", "2030-07-01T18:00");
    write("[name=location]", "Town hall");
    write("[name=meetingUrl]", "https://example.test/new-room");
  });
  await interact(submit);
  const post = fetcher.mock.calls.find(([url, options]) => url === meetupsBase && options?.method === "POST");
  expect(post?.[1]?.body).toContain('"arrivalNote":"Long table by the window."');
});

it("edits the arrival note without asking for fresh replies and drops it for an online meetup", async () => {
  const patches: Array<RequestInit["body"] | undefined> = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupApi && options?.method === "PATCH") {
      patches.push(options.body);
      return Response.json({ id: meetupId });
    }
    return url === meetupApi ? Response.json({ ...meetupFixture, arrivalNote: "Front desk." }) : new Response(null, { status: 404 });
  });
  await visit(meetupUrl + "/edit");
  const note = element("[name=arrivalNote]", HTMLTextAreaElement);
  expect(note.value).toBe("Front desk.");
  expect(container.querySelector("label[for='" + note.id + "']")?.textContent).toBe("Arrival note (optional)");
  expect(note.maxLength).toBe(1_000);
  await interact(() => write("[name=arrivalNote]", "Look for the green flag."));
  expect(container.textContent).toContain("Members who replied will see that the arrival note changed. Their replies are kept.");
  expect(container.textContent).not.toContain("will return the meetup to Proposed");
  await interact(() => select("mode", "online"));
  expect(container.querySelector("[name=arrivalNote]")).toBeNull();
  await interact(submit);
  expect(patches[0]).toContain('"mode":"online"');
  expect(patches[0]).toContain('"arrivalNote":""');
});

it("requires a new meeting URL when meeting again from an online source", async () => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi ? Response.json({ ...completedFixture, mode: "online", location: "" }) : new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new?from=" + meetupId);
  expect(container.querySelector("[name=location]")).toBeNull();
  expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("");
  await interact(submit);
  expect(element("[name=meetingUrl]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
});

it.each([
  ["not completed", { ...completedFixture, status: "proposed" as const }, "?from=" + meetupId],
  ["missing in this community", undefined, "?from=" + meetupId],
])("does not prefill when the source is %s", async (_name, detail, query) => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi && detail ? Response.json(detail) : new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new" + query);
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(container.querySelector("[name=title]")).toBeNull();
});

it("ignores an invalid from value on the new meetup route", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : new Response(null, { status: 404 }));
  await visit("/c/" + first.slug + "/meetups/new?from=not-an-id");
  expect(container.querySelector("h1")?.textContent).toBe("Propose a Meetup");
  expect(element("[name=title]", HTMLInputElement).value).toBe("");
});

it("groups details, schedule, and place fields", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : new Response(null, { status: 404 }));
  await visit("/c/sunday-table/meetups/new");
  expect(Array.from(container.querySelectorAll("form h2"), (heading) => heading.textContent)).toEqual(["What", "When", "Where"]);
  const row = (name: string) => element("[name=" + name + "]", HTMLElement).closest(".meetup-fields");
  expect(row("localStart")).not.toBeNull();
  expect(row("durationMinutes")).toBe(row("localStart"));
  expect(row("planningZone")).toBeNull();
});

const sharedTopic = {
  id: "6769c75d-9da3-4f0f-a15c-75913abe7fd2", title: "Current topic", body: "Example body",
  authorDisplayName: "North", mentions: [], mentionsYou: false, createdAt: "2026-12-12T00:00:00Z", canSetOutcome: false, outcome: null,
};

it("confirms a reply in the toast and returns focus to the reply field", async () => {
  const base = "/api/communities/" + first.id + "/threads/" + sharedTopic.id;
  let replies: Array<{ id: string; body: string; authorDisplayName: string; mentions: unknown[]; mentionsYou: boolean; createdAt: string }> = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base) return Response.json(sharedTopic);
    if (url === base + "/replies" && options?.method === "POST") {
      replies = [{ id: "b5916d35-6b75-42d8-8ce1-4093199c12d9", body: "Thanks", authorDisplayName: "North", mentions: [], mentionsYou: false, createdAt: sharedTopic.createdAt }];
      return Response.json(replies[0], { status: 201 });
    }
    return Response.json({ items: replies, nextCursor: null });
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => write("[name=body]", "Thanks"));
  await interact(submit);
  expect(element(".toast", HTMLElement).textContent).toBe("Reply posted.");
  expect(container.textContent).toContain("Thanks");
  expect(document.activeElement).toBe(element("[name=body]", HTMLTextAreaElement));
  expect(container.querySelector(".reply-list")).not.toBeNull();
});

const outcomeReplies = Array.from({ length: 4 }, (_, index) => ({
  id: "00000000-0000-4000-8000-00000000000" + (index + 1), body: "Reply number " + (index + 1),
  authorDisplayName: index === 3 ? "Guest" : "Neighbor " + (index + 1), mentions: [], mentionsYou: false, createdAt: sharedTopic.createdAt,
}));

function mockOutcomeThread(options: { canSetOutcome: boolean; outcome?: typeof outcomeReplies[number]; put?: Handler; replies?: Handler }) {
  const base = "/api/communities/" + first.id + "/threads/" + sharedTopic.id;
  const detail = { ...sharedTopic, canSetOutcome: options.canSetOutcome, outcome: options.outcome ?? null };
  const fetcher = mockApi((url, init) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base) return Response.json(detail);
    if (url === base + "/outcome") return options.put?.(url, init) ?? new Response(null, { status: 500 });
    if (options.replies && url.startsWith(base + "/replies?cursor=")) return options.replies(url, init);
    return Response.json({ items: outcomeReplies.slice(0, 2), nextCursor: outcomeReplies[1]?.id });
  });
  return { base, fetcher };
}

it("shows the outcome to a member without controls", async () => {
  const target = outcomeReplies[1];
  if (!target) throw new Error("Missing fixture");
  mockOutcomeThread({ canSetOutcome: false, outcome: target });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  const section = element("section[aria-labelledby=outcome-heading]", HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Outcome");
  expect(section.textContent).toContain(target.authorDisplayName);
  expect(section.textContent).toContain(target.body);
  expect(button("View in replies")).toBeDefined();
  expect(button("Clear outcome")).toBeUndefined();
  expect(button("Mark as outcome")).toBeUndefined();
  expect(button("Make this the outcome")).toBeUndefined();
  expect(element("#reply-" + target.id + " .chip", HTMLElement).textContent).toBe("Outcome");
  expect(container.querySelector("[name=body]")).not.toBeNull();
});

it("lets the topic author mark, replace, and clear the outcome", async () => {
  const [one, two] = outcomeReplies;
  if (!one || !two) throw new Error("Missing fixture");
  let current: typeof one | null = null;
  const bodies: unknown[] = [];
  mockOutcomeThread({
    canSetOutcome: true,
    put: (_url, init) => {
      const parsed: unknown = JSON.parse(typeof init?.body === "string" ? init.body : "null");
      bodies.push(parsed);
      const replyId = typeof parsed === "object" && parsed !== null && "replyId" in parsed ? parsed.replyId : null;
      current = replyId === one.id ? one : replyId === two.id ? two : null;
      return Response.json({ ...sharedTopic, canSetOutcome: true, outcome: current });
    },
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  expect(container.querySelector("section[aria-labelledby=outcome-heading]")).toBeNull();
  const mark = Array.from(container.querySelectorAll("button")).filter((candidate) => candidate.textContent === "Mark as outcome");
  expect(mark).toHaveLength(2);
  await interact(() => mark[0]?.click());
  expect(bodies).toEqual([{ replyId: one.id }]);
  expect(element(".toast", HTMLElement).textContent).toBe("Outcome marked.");
  expect(document.activeElement).toBe(element("#reply-" + one.id, HTMLElement));
  expect(element("section[aria-labelledby=outcome-heading]", HTMLElement).textContent).toContain(one.authorDisplayName);
  await interact(() => button("Make this the outcome")?.click());
  expect(bodies[1]).toEqual({ replyId: two.id });
  expect(element(".toast", HTMLElement).textContent).toBe("Outcome replaced.");
  expect(document.activeElement).toBe(element("#reply-" + two.id, HTMLElement));
  await interact(() => button("Clear outcome")?.click());
  expect(bodies[2]).toEqual({ replyId: null });
  expect(element(".toast", HTMLElement).textContent).toBe("Outcome cleared.");
  expect(container.querySelector("section[aria-labelledby=outcome-heading]")).toBeNull();
  expect(document.activeElement).toBe(element("#replies-heading", HTMLElement));
});

it("keeps the label and shows an inline error when saving the outcome fails", async () => {
  mockOutcomeThread({ canSetOutcome: true, put: () => new Response(null, { status: 500 }) });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => button("Mark as outcome")?.click());
  expect(element("li [role=alert]", HTMLElement).textContent).toBe("We couldn’t save the outcome. Try again.");
  expect(Array.from(container.querySelectorAll("button")).filter((candidate) => candidate.textContent === "Mark as outcome")).toHaveLength(2);
  expect(container.querySelector("section[aria-labelledby=outcome-heading]")).toBeNull();
});

it("loads older replies to reach the outcome reply and focuses it", async () => {
  const [one, two, three, four] = outcomeReplies;
  if (!one || !two || !three || !four) throw new Error("Missing fixture");
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const base = "/api/communities/" + first.id + "/threads/" + sharedTopic.id + "/replies";
  mockOutcomeThread({
    canSetOutcome: false, outcome: four,
    replies: (url) => url === base + "?cursor=" + two.id
      ? Response.json({ items: [three], nextCursor: three.id })
      : Response.json({ items: [four], nextCursor: null }),
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  expect(container.querySelector("#reply-" + four.id)).toBeNull();
  await interact(() => button("View in replies")?.click());
  expect(Array.from(container.querySelectorAll(".reply-list > li"), (item) => item.id)).toEqual([one, two, three, four].map((item) => "reply-" + item.id));
  expect(document.activeElement).toBe(element("#reply-" + four.id, HTMLElement));
  expect(element("#reply-" + four.id, HTMLElement).hasAttribute("data-highlighted")).toBe(true);
  expect(scroll).toHaveBeenCalledWith({ block: "center" });
  expect(button("Load more replies")).toBeUndefined();
});

it("jumps to an outcome reply that is already loaded without fetching", async () => {
  const target = outcomeReplies[1];
  if (!target) throw new Error("Missing fixture");
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const fetcher = mockOutcomeThread({
    canSetOutcome: false, outcome: target,
    replies: () => { throw new Error("Unexpected page fetch"); },
  }).fetcher;
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  const calls = fetcher.mock.calls.length;
  await interact(() => button("View in replies")?.click());
  expect(fetcher.mock.calls).toHaveLength(calls);
  expect(document.activeElement).toBe(element("#reply-" + target.id, HTMLElement));
  expect(element("#reply-" + target.id, HTMLElement).hasAttribute("data-highlighted")).toBe(true);
  expect(scroll).toHaveBeenCalledWith({ block: "center" });
});

it("blocks loading more replies while jumping and jumping while loading more", async () => {
  const [, two, , four] = outcomeReplies;
  if (!two || !four) throw new Error("Missing fixture");
  Element.prototype.scrollIntoView = vi.fn();
  const pending = Promise.withResolvers<Response>();
  mockOutcomeThread({ canSetOutcome: false, outcome: four, replies: () => pending.promise });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => button("View in replies")?.click());
  expect(button("Load more replies")?.disabled).toBe(true);
  expect(button("View in replies")?.disabled).toBe(true);
  expect(element("section.form-stack", HTMLElement).getAttribute("aria-busy")).toBe("true");
  await interact(() => pending.resolve(Response.json({ items: [four], nextCursor: null })));
  expect(button("View in replies")?.disabled).toBe(false);
});

it("clears a stale jump error after the outcome changes", async () => {
  const [one, , , four] = outcomeReplies;
  if (!one || !four) throw new Error("Missing fixture");
  mockOutcomeThread({
    canSetOutcome: true, outcome: four,
    replies: () => new Response(null, { status: 500 }),
    put: () => Response.json({ ...sharedTopic, canSetOutcome: true, outcome: one }),
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => button("View in replies")?.click());
  expect(container.textContent).toContain("We couldn’t load that reply. Try again.");
  await interact(() => button("Make this the outcome")?.click());
  expect(container.textContent).not.toContain("We couldn’t load that reply. Try again.");
});

it("reports a failed jump inline and lets the member retry", async () => {
  const four = outcomeReplies[3];
  if (!four) throw new Error("Missing fixture");
  Element.prototype.scrollIntoView = vi.fn();
  let fail = true;
  mockOutcomeThread({
    canSetOutcome: false, outcome: four,
    replies: () => fail ? new Response(null, { status: 500 }) : Response.json({ items: [four], nextCursor: null }),
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => button("View in replies")?.click());
  expect(element("section[aria-labelledby=outcome-heading] [role=alert]", HTMLElement).textContent).toBe("We couldn’t load that reply. Try again.");
  fail = false;
  await interact(() => button("View in replies")?.click());
  expect(container.querySelector("section[aria-labelledby=outcome-heading] [role=alert]")).toBeNull();
  expect(document.activeElement).toBe(element("#reply-" + four.id, HTMLElement));
});

it("shares a discussion from its page into the Community Chat composer", async () => {
  const base = "/api/communities/" + first.id + "/threads/" + sharedTopic.id;
  vi.stubGlobal("EventSource", class { close() {} addEventListener() {} });
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base) return Response.json(sharedTopic);
    if (url === base + "/replies") return Response.json({ items: [], nextCursor: null });
    if (url.includes("/chat/community/messages")) return Response.json({
      items: [], hasOlder: false, hasNewer: false, changeCursor: 0, feedHead: 0, viewerMembershipId: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a",
      readSequence: 0, firstUnreadSequence: null, unreadCount: 0,
    });
    if (url.endsWith("/pins")) return Response.json({ items: [], nextCursor: null, changeCursor: 0 });
    return Response.json({ changes: [], nextCursor: 0, capturedCursor: 0, hasMore: false, feedHead: 0, resetRequired: false });
  });
  const app = await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  const share = button("Share in Community Chat");
  expect(share?.type).toBe("button");
  share?.focus();
  await interact(() => share?.click());
  expect(app.state.location.pathname).toBe("/c/sunday-table/chat");
  const card = element(".chat-composer .chat-card", HTMLElement);
  expect(card.querySelector(".chat-card-kind")?.textContent).toBe("Discussion");
  expect(card.querySelector("a")?.textContent).toBe(sharedTopic.title);
  expect(document.activeElement).toBe(element("textarea[name=message]", HTMLTextAreaElement));
});

function mockAdmin(chatHistory: { value: string; patch?: (body: unknown) => Response } = { value: "all" }) {
  const base = "/api/communities/" + first.id;
  return mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "/invitations") return Response.json([]);
    if (url === base + "/settings/direct-messages") return Response.json({ directMessages: "on" });
    if (url === base + "/settings/chat-photos") return Response.json({ chatPhotos: "on" });
    if (url === base + "/settings/chat-history") {
      return options?.method === "PATCH" && chatHistory.patch ? chatHistory.patch(JSON.parse(typeof options.body === "string" ? options.body : "null")) : Response.json({ chatHistory: chatHistory.value });
    }
    throw new Error("Unexpected API path " + url);
  });
}

function sample() {
  return element("aside.preview", HTMLElement);
}

it("previews a theme in light and dark without saving or changing the display mode", async () => {
  const fetcher = mockAdmin();
  await visit("/c/sunday-table/admin/appearance");
  expect(sample().dataset.theme).toBe("clay");
  expect(sample().dataset.mode).toBe("light");
  const pageMode = document.documentElement.dataset.mode;
  await interact(() => button("Dark")?.click());
  expect(sample().dataset.mode).toBe("dark");
  expect(document.documentElement.dataset.mode).toBe(pageMode);
  expect(localStorage.getItem("folkstead.display-mode")).toBeNull();
  expect(button("Save changes")?.disabled).toBe(true);
  expect(fetcher.mock.calls.every(([, options]) => (options?.method ?? "GET") === "GET")).toBe(true);
  await interact(() => element('input[value="ink"]', HTMLInputElement).click());
  expect(sample().dataset.theme).toBe("ink");
  expect(sample().dataset.mode).toBe("dark");
  expect(button("Save changes")?.disabled).toBe(false);
});

it("the preview follows the viewer's mode until a preview mode is chosen", async () => {
  mockAdmin();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  try {
    await visit("/c/sunday-table/admin/appearance");
    await interact(() => setDisplayMode("dark"));
    expect(sample().dataset.mode).toBe("dark");
    await interact(() => button("Light")?.click());
    expect(sample().dataset.mode).toBe("light");
    await interact(() => setDisplayMode("light"));
    await interact(() => setDisplayMode("dark"));
    expect(sample().dataset.mode).toBe("light");
  } finally {
    setDisplayMode("light");
    localStorage.clear();
  }
});

it("the header toggle starts in light mode on a dark device, switches the mode, and saves the choice for this browser", async () => {
  mockAdmin();
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  const toggle = () => element('header button.display-mode', HTMLButtonElement);
  try {
    setDisplayMode("light");
    localStorage.clear();
    await visit("/c/sunday-table/admin/appearance");
    expect(document.documentElement.dataset.mode).toBe("light");
    expect(toggle().getAttribute("aria-label")).toBe("Switch to dark mode");
    expect(toggle().textContent).toBe("");
    expect(localStorage.getItem("folkstead.display-mode")).toBeNull();

    await interact(() => toggle().click());
    expect(document.documentElement.dataset.mode).toBe("dark");
    expect(localStorage.getItem("folkstead.display-mode")).toBe("dark");
    expect(toggle().getAttribute("aria-label")).toBe("Switch to light mode");

    await interact(() => toggle().click());
    expect(document.documentElement.dataset.mode).toBe("light");
    expect(localStorage.getItem("folkstead.display-mode")).toBe("light");
    expect(toggle().getAttribute("aria-label")).toBe("Switch to dark mode");
  } finally {
    setDisplayMode("light");
    localStorage.clear();
  }
});

it("keeps theme option names and shows both versions in each swatch", async () => {
  mockAdmin();
  await visit("/c/sunday-table/admin/appearance");
  const labels = Array.from(container.querySelectorAll(".theme-list label"));
  expect(labels.map((label) => label.textContent)).toEqual(["Grove", "Clay", "Ink", "Tide", "Plum", "Berry", "Ochre", "Olive", "Slate"]);
  expect(labels.map((label) => label.querySelector("input")?.getAttribute("name"))).toEqual(Array.from(labels, () => "theme"));
  expect(labels).toHaveLength(9);
  for (const label of labels) {
    const theme = label.getAttribute("data-theme");
    expect(label.querySelectorAll('.theme-swatch[aria-hidden="true"]')).toHaveLength(1);
    expect(label.querySelector('[data-mode="light"]')?.getAttribute("data-theme")).toBe(theme);
    expect(label.querySelector('[data-mode="dark"]')?.getAttribute("data-theme")).toBe(theme);
  }
});

it("lists the Admin sections as linked rows with the community as the eyebrow", async () => {
  mockAdmin();
  await visit("/c/sunday-table/admin");
  const links = Array.from(container.querySelectorAll('nav[aria-label="Admin sections"] a'));
  expect(links.map((link) => link.getAttribute("href")?.split("/").pop())).toEqual(["community-details", "appearance", "privacy-and-access", "automatic-posts", "members-and-invitations", "profile-fields", "reports"]);
  for (const link of links) {
    const title = document.getElementById(link.getAttribute("aria-labelledby") ?? "");
    const description = document.getElementById(link.getAttribute("aria-describedby") ?? "");
    expect(title?.textContent).toBeTruthy();
    expect(description?.textContent).toBeTruthy();
    expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  }
  expect(links.map((link) => link.querySelector(".icon-tile")?.getAttribute("data-icon"))).toEqual(["info", "palette", "shield", "chat", "users", "list", "flag"]);
  expect(links.every((link) => link.firstElementChild?.classList.contains("icon-tile") && link.lastElementChild?.classList.contains("chevron"))).toBe(true);
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  expect(container.querySelector("h1")?.textContent).toBe("Admin");
});

it("gives Admin pages a back link with a decorative chevron", async () => {
  mockAdmin();
  await visit("/c/sunday-table/admin/privacy-and-access");
  const back = container.querySelector("main a.back-link");
  expect(back?.textContent).toBe("Back to Admin");
  expect(back?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  const headings = Array.from(container.querySelectorAll(".panel-heading"), (heading) => [heading.querySelector("h2")?.textContent, heading.querySelector(".icon-tile")?.getAttribute("data-icon")]);
  expect(headings).toEqual([["Joining the Community", "users"], ["Community Visibility", "shield"], ["Chat History", "chat"], ["Photos in Community Chat", "chat"], ["Direct Messages", "chat"], ["Profile Fields", "calendar"]]);
  expect(container.textContent).toContain("Text, Link, and Choice fields, such as Volunteer interests, are Community Visible: a member\u2019s details appear on their profile for Community Members only after they confirm, and they can save a draft first or leave the field blank.");
});

const historyRadio = (name: string) => Array.from(container.querySelectorAll('input[type="radio"][name="chatHistory"]'))
  .find((input): input is HTMLInputElement => input instanceof HTMLInputElement && input.parentElement?.textContent?.trim() === name);
const afterJoin = "Only messages sent after they join";
const chooseHistory = (name: string) => interact(() => historyRadio(name)?.click());

it("shows the Chat history rule as a labelled radio group with its effect on current members", async () => {
  mockAdmin();
  await visit("/c/sunday-table/admin/privacy-and-access");
  const group = element("fieldset", HTMLFieldSetElement);
  expect(group.querySelector("legend")?.textContent).toBe("Chat history for new members");
  expect(Array.from(group.querySelectorAll("label"), (label) => label.textContent?.trim())).toEqual(["All messages", afterJoin]);
  expect(historyRadio("All messages")?.checked).toBe(true);
  expect(historyRadio(afterJoin)?.checked).toBe(false);
  expect(container.textContent).toContain("Changing this applies to people who join from now on. Current members keep the history they can already read.");
  expect(button("Save changes")?.disabled).toBe(true);
});

it("saves the Chat history rule, confirms with the shared toast, and shows the saved value", async () => {
  const writes: unknown[] = [];
  const state = { value: "all", patch: (body: unknown) => {
    writes.push(body);
    state.value = "after-join";
    return Response.json({ chatHistory: state.value });
  } };
  mockAdmin(state);
  await visit("/c/sunday-table/admin/privacy-and-access");
  await chooseHistory(afterJoin);
  expect(button("Save changes")?.disabled).toBe(false);
  await interact(submit);
  expect(writes).toEqual([{ chatHistory: "after-join", expectedChatHistory: "all" }]);
  expect(element(".toast", HTMLElement).textContent).toBe("Chat history setting saved.");
  expect(historyRadio(afterJoin)?.checked).toBe(true);
  expect(button("Save changes")?.disabled).toBe(true);
});

it("keeps the Chat history selection and offers a reload when the setting changed first", async () => {
  mockAdmin({ value: "all", patch: () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 }) });
  await visit("/c/sunday-table/admin/privacy-and-access");
  await chooseHistory(afterJoin);
  await interact(submit);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("These settings changed while you were editing.");
  expect(historyRadio(afterJoin)?.checked).toBe(true);
  expect(button("Save changes")?.disabled).toBe(true);
  await interact(() => button("Discard draft and reload")?.click());
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(historyRadio("All messages")?.checked).toBe(true);
});

it("keeps the Chat history selection and shows an inline error when saving fails", async () => {
  mockAdmin({ value: "all", patch: () => Response.json({ code: "BOOM" }, { status: 500 }) });
  await visit("/c/sunday-table/admin/privacy-and-access");
  await chooseHistory(afterJoin);
  await interact(submit);
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/couldn.t complete your request/i);
  expect(historyRadio(afterJoin)?.checked).toBe(true);
  expect(button("Save changes")?.disabled).toBe(false);
  expect(container.querySelector(".toast")?.textContent ?? "").toBe("");
});

it("shows member access as a switch with avatar rows, status chips, and an in-row confirmation", async () => {
  const base = "/api/communities/" + first.id;
  const active = { membershipId: second.id, displayName: "Neighbor", role: "member", status: "active", accessVersion: 0 };
  let rows = [active];
  vi.stubGlobal("fetch", (url: string, options?: RequestInit) => {
    if (url === "/api/session") return Response.json({ email: "north@example.test" });
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "/invitations") return Response.json([]);
    if (url === base + "/members/access") return Response.json({ members: rows });
    if (url === base + "/members/" + active.membershipId + "/access" && options?.method === "PATCH") {
      rows = [{ ...active, status: "suspended", accessVersion: 1 }];
      return Response.json(rows[0]);
    }
    if (url === "/api/me/communities") return Response.json([]);
    throw new Error("Unexpected API path " + url);
  });
  const app = await visit("/c/sunday-table/admin/members-and-invitations");
  const access = element('section[aria-labelledby="member-access-heading"]', HTMLElement);
  const group = access.querySelector('div.segmented[aria-label="Member access views"]');
  expect(group?.querySelector('[aria-pressed="true"]')?.textContent).toBe("Active");
  const row = element(".member-row", HTMLElement);
  expect(row.querySelectorAll('.avatar[aria-hidden="true"]')).toHaveLength(1);
  expect(row.querySelector('.chip[data-tone="success"]')?.textContent).toBe("Active");
  const suspend = row.querySelector("button.button--danger");
  expect(suspend?.textContent).toBe("Suspend Neighbor");
  await interact(() => suspend instanceof HTMLElement ? suspend.click() : undefined);
  const inset = element(".confirm-inset", HTMLElement);
  expect(inset.querySelector("button.button--danger")?.textContent).toBe("Confirm suspension");
  expect(inset.querySelector("button.button--quiet")?.textContent).toBe("Cancel");
  await interact(() => button("Cancel")?.click());
  expect(container.querySelector(".confirm-inset")).toBeNull();
  expect(document.activeElement).toBe(suspend);
  await interact(() => suspend instanceof HTMLElement ? suspend.click() : undefined);
  await interact(() => button("Confirm suspension")?.click());
  expect(container.querySelector(".toast")?.textContent).toContain("Neighbor’s access suspended.");
  expect(document.activeElement).toBe(document.getElementById("member-access-heading"));
  await interact(() => { void app.navigate({ to: "/communities" }); });
  expect(container.querySelector(".toast")?.textContent).toBe("");
});

it("labels each current owner in the Members directory, beside You when the viewer owns the community", async () => {
  const ownerId = "10000000-0000-4000-8000-000000000001";
  const memberId = "10000000-0000-4000-8000-000000000002";
  const coOwnerId = "10000000-0000-4000-8000-000000000003";
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + first.id + "/members") {
      return Response.json({ viewerMembershipId: ownerId, members: [
        { membershipId: ownerId, displayName: "Alder", owner: true },
        { membershipId: memberId, displayName: "Birch", owner: false },
        { membershipId: coOwnerId, displayName: "Cedar", owner: true },
      ] });
    }
    return Response.json({});
  });
  await visit("/c/sunday-table/members");
  const items = Array.from(container.querySelectorAll(".member-list > li"));
  expect(items.map((item) => item.textContent)).toEqual(["AAlder (You)Owner", "BBirch", "CCedarOwner"]);
  const alder = items[0];
  expect(alder?.querySelector('.chip')?.textContent).toBe("Owner");
  expect(alder?.querySelector("a")?.textContent).toContain("Alder (You)");
  expect(alder?.querySelector("a .chip")).not.toBeNull();
  expect(items[1]?.querySelector(".chip")).toBeNull();
  expect(items[2]?.querySelector(".chip")?.textContent).toBe("Owner");
});

it("keeps the typed name and shows the server's duplicate-name error inline when joining", async () => {
  const message = "That name is already used in this community. Choose a different one.";
  let accepts = 0;
  mockApi((path, options) => {
    if (path === "/api/invitations/abc" && !options?.method) return Response.json({ name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone.", chatHistory: "all" });
    if (path === "/api/invitations/abc/accept") {
      accepts++;
      return accepts === 1
        ? Response.json({ code: "INVALID_INPUT", fieldErrors: { displayName: [message] } }, { status: 400 })
        : Response.json(first, { status: 201 });
    }
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return Response.json({ nextConfirmed: null, needsReply: [], changeNotices: [] });
  });
  const app = await visit("/invitations/abc");
  await interact(() => write("[name=displayName]", "ALDER"));
  await interact(() => {
    const consent = container.querySelector("[name=guidelinesAccepted]");
    if (consent instanceof HTMLInputElement) consent.click();
  });
  await interact(submit);
  const field = element("[name=displayName]", HTMLInputElement);
  expect(field.value).toBe("ALDER");
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(container.querySelector(".field .error, .error")?.textContent).toContain(message);
  expect(app.state.location.pathname).toBe("/invitations/abc");
  await interact(() => write("[name=displayName]", "Alder Two"));
  await interact(submit);
  expect(accepts).toBe(2);
  expect(app.state.location.pathname).toBe("/c/sunday-table/home");
});

it("announces a missing guidelines consent and keeps it described by the checkbox", async () => {
  const message = "Accept the guidelines to join.";
  mockApi((path, options) => {
    if (path === "/api/invitations/abc" && !options?.method) return Response.json({ name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone.", chatHistory: "all" });
    if (path === "/api/invitations/abc/accept") return Response.json({ code: "INVALID_INPUT", fieldErrors: { guidelinesAccepted: [message] } }, { status: 400 });
    return Response.json([]);
  });
  await visit("/invitations/abc");
  await interact(() => write("[name=displayName]", "ALDER"));
  await interact(submit);
  const alert = element("[role=alert]", HTMLElement);
  expect(alert.textContent).toBe(message);
  expect(alert.id).toBe("join-consent-error");
  expect(element("[name=guidelinesAccepted]", HTMLInputElement).getAttribute("aria-describedby")).toBe(alert.id);
});

it("tells the invitee which Chat history they will be able to read", async () => {
  const preview = (chatHistory: string) => Response.json({ name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone.", chatHistory });
  for (const [chatHistory, copy, other] of [
    ["all", "You’ll be able to read messages sent before you joined.", "You’ll see messages sent after you join."],
    ["after-join", "You’ll see messages sent after you join.", "You’ll be able to read messages sent before you joined."],
  ] as const) {
    mockApi((path) => path === "/api/invitations/abc" ? preview(chatHistory) : Response.json([]));
    await visit("/invitations/abc");
    expect(container.querySelector("form")?.textContent).toContain(copy);
    expect(container.querySelector("form")?.textContent).not.toContain(other);
    await interact(() => root.render(<></>));
  }
});

const ballotId = "6f1e9d5c-3b7a-4c8e-9a2d-1b4f7c0e8a35";
const optionIds = ["a1111111-1111-4111-8111-111111111111", "b2222222-2222-4222-8222-222222222222", "c3333333-3333-4333-8333-333333333333"] as const;
const [optionA, optionB, optionC] = optionIds;
const ballotsBase = "/api/communities/" + first.id + "/meetup-ballots";
const ballotApi = ballotsBase + "/" + ballotId;
const ballotUrl = "/c/" + first.slug + "/meetups/ballots/" + ballotId;
const findUrl = "/c/" + first.slug + "/meetups/find-a-time";
const ballotFixture: MeetupBallotDetail = {
  id: ballotId, title: "Garden supper", description: "Pick every evening that works.", mode: "hybrid", state: "open",
  durationMinutes: 90, planningZone: "America/Los_Angeles", organizerDisplayName: "North at the table", version: 1, meetupId: null,
  options: optionIds.map((id, index) => ({ id, startAt: `2030-06-${15 + index}T17:00:00.000Z`, votable: true, total: null })),
  ownResponse: { optionIds: [], version: 0 }, canVote: true, canConvert: false, canCancel: false,
};
const organizerFixture: MeetupBallotDetail = {
  ...ballotFixture, canVote: false, canConvert: true, canCancel: true,
  options: ballotFixture.options.map((option, index) => ({ ...option, total: [3, 0, 1][index] ?? 0 })),
};
const ballotSummary = (id: string, title: string, ownOptionIds: string[]): MeetupBallotSummary => ({
  id, title, mode: "hybrid", state: "open", durationMinutes: 90, planningZone: "America/Los_Angeles",
  organizerDisplayName: "North at the table", ownOptionIds, canVote: true, options: ballotFixture.options.map(({ id: optionId, startAt, votable }) => ({ id: optionId, startAt, votable })),
});

function ballotBoxes() {
  return Array.from(container.querySelectorAll('input[type="checkbox"][name="optionIds"]')).filter((box) => box instanceof HTMLInputElement);
}

function alertTexts() {
  return Array.from(container.querySelectorAll("main [role=alert]"), (item) => item.textContent);
}

function ballotWrites(fetcher: ReturnType<typeof mockApi>, path: string) {
  return fetcher.mock.calls.filter(([url, init]) => url === path && init?.method !== undefined && init.method !== "GET").map(([, init]) => init);
}

function ballotMock(detail: () => MeetupBallotDetail, writes: Handler = () => Response.json({ id: ballotId, meetupId: null })) {
  return mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotApi) return Response.json(detail());
    if (url.startsWith(ballotApi + "/") || (url === ballotsBase && options?.method === "POST")) return writes(url, options);
    if (url === meetupApi) return Response.json(meetupFixture);
    return new Response(null, { status: 404 });
  });
}

it("offers Find a time beside Propose a meetup without a second header action", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : Response.json({ ...emptyPage, items: [] }));
  await visit("/c/sunday-table/meetups");
  const link = element('a[href="' + findUrl + '"]', HTMLAnchorElement);
  expect(link.textContent).toBe("Find a time");
  expect(link.classList.contains("button--secondary")).toBe(true);
  expect(container.querySelectorAll("main .button--primary")).toHaveLength(1);
});

it("reports every Find a Time problem at once, preserves input, and requires a choice for a repeated wall time", async () => {
  const fetcher = ballotMock(() => ballotFixture);
  await visit(findUrl);
  expect(container.querySelector("h1")?.textContent).toBe("Find a Time");
  expect(Array.from(container.querySelectorAll("form label"), (label) => label.textContent)).toEqual(expect.arrayContaining(["First time", "Second time"]));
  expect(container.querySelector("[name=localStart3]")).toBeNull();
  expect(container.querySelector("[name=location]")).toBeNull();
  expect(container.querySelector("[name=meetingUrl]")).toBeNull();
  await interact(() => {
    write("[name=planningZone]", "America/Los_Angeles");
    write("[name=localStart1]", "2020-01-01T10:00");
    write("[name=localStart2]", "2030-03-10T02:30");
  });
  await interact(submit);
  expect(alertTexts()).toEqual(expect.arrayContaining(["Enter a title.", "Choose a future time.", "This time does not exist in the planning zone."]));
  expect(element("[name=localStart1]", HTMLInputElement).value).toBe("2020-01-01T10:00");
  expect(element("[name=localStart2]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  await interact(() => {
    write("[name=title]", ballotFixture.title);
    write("[name=localStart1]", "2030-06-15T10:00");
    write("[name=localStart2]", "2030-06-15T10:00");
  });
  await interact(submit);
  expect(alertTexts()).toContain("Choose a different time for each option.");
  await interact(() => write("[name=localStart2]", "2030-11-03T01:30"));
  const choice = element("[name=utcOffsetMinutes2]", HTMLSelectElement);
  expect(Array.from(choice.options, (option) => option.textContent)).toEqual(["Choose a time", "Earlier (UTC−07:00)", "Later (UTC−08:00)"]);
  await interact(submit);
  expect(choice.getAttribute("aria-invalid")).toBe("true");
  expect(ballotWrites(fetcher, ballotsBase)).toHaveLength(0);
  await interact(() => select("utcOffsetMinutes2", "-480"));
  await interact(submit);
  expect(ballotWrites(fetcher, ballotsBase)[0]?.body).toContain('"options":[{"localStart":"2030-06-15T10:00","utcOffsetMinutes":-420},{"localStart":"2030-11-03T01:30","utcOffsetMinutes":-480}]');
});

it("shares a three-time ballot, explains privacy and join details, and opens the ballot", async () => {
  const fetcher = ballotMock(() => ballotFixture);
  const app = await visit(findUrl);
  await interact(() => button("Add a third time")?.click());
  expect(element("[name=localStart3]", HTMLInputElement)).toBeDefined();
  expect(button("Add a third time")).toBeUndefined();
  await interact(() => button("Remove third time")?.click());
  expect(container.querySelector("[name=localStart3]")).toBeNull();
  await interact(() => button("Add a third time")?.click());
  await interact(() => {
    write("[name=title]", ballotFixture.title);
    write("[name=description]", ballotFixture.description);
    write("[name=durationMinutes]", "90");
    write("[name=planningZone]", "America/Los_Angeles");
    write("[name=localStart1]", "2030-06-15T10:00");
    write("[name=localStart2]", "2030-06-16T10:00");
    write("[name=localStart3]", "2030-06-17T10:00");
    select("mode", "hybrid");
  });
  expect(container.textContent).toMatch(/location and meeting link are entered when a time is chosen/i);
  expect(container.textContent).toMatch(/how many members can make each time, not who chose it/i);
  expect(container.textContent).toMatch(/small group/i);
  await interact(submit);
  const [request] = ballotWrites(fetcher, ballotsBase);
  expect(request?.method).toBe("POST");
  expect(request?.body).toContain('"title":"Garden supper"');
  expect(request?.body).toContain('"durationMinutes":90');
  expect(request?.body).toContain('"mode":"hybrid"');
  expect(request?.body).toContain('"options":[{"localStart":"2030-06-15T10:00","utcOffsetMinutes":-420},{"localStart":"2030-06-16T10:00","utcOffsetMinutes":-420},{"localStart":"2030-06-17T10:00","utcOffsetMinutes":-420}]');
  expect(request?.body).not.toContain("location");
  expect(new Headers(request?.headers).get("idempotency-key")).toMatch(/^[a-f0-9-]{36}$/);
  expect(app.state.location.pathname).toBe(ballotUrl.split("?")[0]);
  expect(container.querySelector("h1")?.textContent).toBe("Garden supper");
  expect(container.querySelector(".toast")?.textContent).toBe("Times shared.");
});

it("shows server time errors beside the times, keeps the input, and retries a lost response with the same key", async () => {
  let attempt = 0;
  const fetcher = ballotMock(() => ballotFixture, () => {
    attempt++;
    if (attempt === 1) return Response.json({ code: "INVALID_INPUT", fieldErrors: { options: ["Choose future start times."] } }, { status: 400 });
    if (attempt === 2) throw new TypeError("Response lost");
    return Response.json({ id: ballotId, meetupId: null });
  });
  await visit(findUrl);
  await interact(() => {
    write("[name=title]", ballotFixture.title);
    write("[name=planningZone]", "America/Los_Angeles");
    write("[name=localStart1]", "2030-06-15T10:00");
    write("[name=localStart2]", "2030-06-16T10:00");
  });
  await interact(submit);
  expect(container.querySelector('[data-testid="ballot-times"] [role=alert]')?.textContent).toBe("Choose future start times.");
  expect(element("[name=title]", HTMLInputElement).value).toBe(ballotFixture.title);
  await interact(submit);
  expect(container.textContent).toMatch(/save may have gone through/i);
  expect(element("[name=localStart2]", HTMLInputElement).value).toBe("2030-06-16T10:00");
  await interact(submit);
  const calls = ballotWrites(fetcher, ballotsBase);
  expect(calls).toHaveLength(3);
  expect(calls[2]?.body).toBe(calls[1]?.body);
  expect(new Headers(calls[2]?.headers).get("idempotency-key")).toBe(new Headers(calls[1]?.headers).get("idempotency-key"));
});

it("lets a member select, revise and clear times with the response version", async () => {
  let detail = ballotFixture;
  const fetcher = ballotMock(() => detail);
  await visit(ballotUrl);
  expect(container.querySelector("h1")?.textContent).toBe("Garden supper");
  expect(container.querySelector(".chip")?.textContent).toBe("Open");
  expect(container.querySelector("fieldset legend")?.textContent).toBe("Which times work for you?");
  expect(ballotBoxes()).toHaveLength(3);
  expect(container.textContent).not.toMatch(/members? can make this|No one yet/);
  const optionText = container.querySelector("[data-testid=ballot-option]")?.textContent ?? "";
  expect(optionText).not.toContain("Planning time in");
  expect(optionText).not.toContain(viewerZone());
  expect(optionText).not.toContain("America/Los_Angeles");
  expect(button("Save my times")?.disabled).toBe(true);
  expect(button("Clear my times")).toBeUndefined();
  await interact(() => { ballotBoxes()[0]?.click(); ballotBoxes()[2]?.click(); });
  detail = { ...detail, ownResponse: { optionIds: [optionA, optionC], version: 1 } };
  await interact(() => button("Save my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[0]?.body).toBe(JSON.stringify({ optionIds: [optionA, optionC], expectedVersion: 0 }));
  expect(ballotWrites(fetcher, ballotApi + "/response")[0]?.method).toBe("PUT");
  expect(container.querySelector(".toast")?.textContent).toBe("Times saved.");
  expect(ballotBoxes().map((box) => box.checked)).toEqual([true, false, true]);
  expect(container.textContent).toContain("You chose 2 times.");
  await interact(() => { ballotBoxes()[2]?.click(); ballotBoxes()[1]?.click(); });
  detail = { ...detail, ownResponse: { optionIds: [optionA, optionB], version: 2 } };
  await interact(() => button("Save my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[1]?.body).toBe(JSON.stringify({ optionIds: [optionA, optionB], expectedVersion: 1 }));
  detail = { ...detail, ownResponse: { optionIds: [], version: 3 } };
  await interact(() => button("Clear my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[2]?.body).toBe(JSON.stringify({ optionIds: [], expectedVersion: 2 }));
  expect(container.querySelector(".toast")?.textContent).toBe("Times cleared.");
  expect(ballotBoxes().map((box) => box.checked)).toEqual([false, false, false]);
});

it("disables a time that has passed and saves only times that can still be chosen", async () => {
  const past = { ...ballotFixture, ownResponse: { optionIds: [optionA, optionB], version: 4 },
    options: ballotFixture.options.map((option, index) => index === 0 ? { ...option, votable: false } : option) };
  const fetcher = ballotMock(() => past);
  await visit(ballotUrl);
  expect(ballotBoxes().map((box) => box.disabled)).toEqual([true, false, false]);
  expect(container.textContent).toContain("This time has passed");
  await interact(() => ballotBoxes()[2]?.click());
  await interact(() => button("Save my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[0]?.body).toBe(JSON.stringify({ optionIds: [optionB, optionC], expectedVersion: 4 }));
});

it("keeps a member's selection when their response changed elsewhere and saves against the refreshed version", async () => {
  let detail = ballotFixture;
  let attempts = 0;
  const fetcher = ballotMock(() => detail, () => {
    attempts++;
    return attempts === 1 ? Response.json({ code: "MEETUP_BALLOT_STALE" }, { status: 409 }) : Response.json({ id: ballotId, meetupId: null });
  });
  await visit(ballotUrl);
  await interact(() => ballotBoxes()[0]?.click());
  detail = { ...detail, ownResponse: { optionIds: [optionB], version: 3 } };
  await interact(() => button("Save my times")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/save again/i);
  expect(fetcher.mock.calls.filter(([url, init]) => url === ballotApi && init?.method === undefined).length).toBeGreaterThanOrEqual(2);
  expect(ballotBoxes().map((box) => box.checked)).toEqual([true, false, false]);
  expect(button("Save my times")?.disabled).toBe(false);
  await interact(() => button("Save my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[1]?.body).toBe(JSON.stringify({ optionIds: [optionA], expectedVersion: 3 }));
});

it("shows the organizer per-option totals and no checkboxes, and members no totals", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : url === ballotApi ? Response.json(organizerFixture) : new Response(null, { status: 404 }));
  await visit(ballotUrl);
  expect(ballotBoxes()).toHaveLength(0);
  expect(container.querySelector("fieldset")).toBeNull();
  const rows = Array.from(container.querySelectorAll("[data-testid=ballot-option]"), (row) => row.textContent ?? "");
  expect(rows[0]).toContain("3 members can make this");
  expect(rows[1]).toContain("No one yet");
  expect(rows[2]).toContain("1 member can make this");
  expect(container.textContent).toMatch(/not who chose it/i);
  expect(Array.from(container.querySelectorAll("button"), (item) => item.textContent).filter((text) => text === "Choose this time")).toHaveLength(3);
  expect(container.textContent).toContain("Garden supper");
  expect(container.textContent).toContain("90 minutes");
});

it("offers Choose this time only for times still ahead", async () => {
  const detail = { ...organizerFixture, options: organizerFixture.options.map((option, index) => index === 0 ? { ...option, votable: false } : option) };
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : url === ballotApi ? Response.json(detail) : new Response(null, { status: 404 }));
  await visit(ballotUrl);
  expect(Array.from(container.querySelectorAll("button"), (item) => item.textContent).filter((text) => text === "Choose this time")).toHaveLength(2);
});

it.each([
  ["hybrid", true, true],
  ["in-person", true, false],
  ["online", false, true],
] as const)("converts a %s ballot with inline validation and navigates to the new Meetup", async (mode, location, meetingUrl) => {
  const detail = { ...organizerFixture, mode };
  let attempt = 0;
  const fetcher = ballotMock(() => detail, () => {
    attempt++;
    return attempt === 1 && meetingUrl
      ? Response.json({ code: "INVALID_INPUT", fieldErrors: { meetingUrl: ["Enter an HTTPS meeting link without credentials."] } }, { status: 400 })
      : Response.json({ id: ballotId, meetupId });
  });
  const app = await visit(ballotUrl);
  await interact(() => Array.from(container.querySelectorAll("button")).filter((item) => item.textContent === "Choose this time")[1]?.click());
  const section = element("[data-testid=ballot-convert]", HTMLElement);
  expect(section.closest("[role=dialog]")).toBeNull();
  expect(section.textContent).toMatch(/asked to RSVP again/i);
  expect(section.textContent).toMatch(/closes this ballot/i);
  expect(Array.from(section.querySelectorAll("button"), (item) => item.textContent)).toEqual(["Propose meetup", "Cancel"]);
  expect(section.querySelector("[name=location]") !== null).toBe(location);
  expect(section.querySelector("[name=meetingUrl]") !== null).toBe(meetingUrl);
  await interact(submit);
  expect(ballotWrites(fetcher, ballotApi + "/convert")).toHaveLength(0);
  expect(section.querySelectorAll("[role=alert]").length).toBeGreaterThanOrEqual(1);
  if (meetingUrl) {
    await interact(() => {
      if (location) write("[name=location]", "Garden gate");
      write("[name=meetingUrl]", "http://example.test/room");
    });
    await interact(submit);
    expect(ballotWrites(fetcher, ballotApi + "/convert")).toHaveLength(0);
    expect(section.querySelector("[name=meetingUrl]")?.getAttribute("aria-invalid")).toBe("true");
    expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("http://example.test/room");
    await interact(() => write("[name=meetingUrl]", "https://example.test/room"));
    await interact(submit);
    // The server's field error appears inline and the input is kept.
    expect(ballotWrites(fetcher, ballotApi + "/convert")).toHaveLength(1);
    expect(section.textContent).toContain("Enter an HTTPS meeting link without credentials.");
    expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("https://example.test/room");
    if (location) expect(element("[name=location]", HTMLInputElement).value).toBe("Garden gate");
  } else {
    await interact(() => write("[name=location]", "Garden gate"));
  }
  await interact(submit);
  const sent = ballotWrites(fetcher, ballotApi + "/convert").at(-1)?.body;
  const body = typeof sent === "string" ? sent : "";
  expect(body).toContain('"optionId":"' + optionB + '"');
  expect(body).toContain('"expectedVersion":1');
  expect(body).toContain(location ? '"location":"Garden gate"' : '"location":""');
  expect(body).toContain(meetingUrl ? '"meetingUrl":"https://example.test/room"' : '"meetingUrl":""');
  expect(app.state.location.pathname).toBe("/c/" + first.slug + "/meetups/" + meetupId);
  expect(container.querySelector("h1")?.textContent).toBe(meetupFixture.title);
  expect(container.querySelector(".toast")?.textContent).toBe("Meetup proposed.");
});

it("closes the inline choose section without sending anything", async () => {
  const fetcher = ballotMock(() => organizerFixture);
  await visit(ballotUrl);
  await interact(() => button("Choose this time")?.click());
  expect(container.querySelector("[data-testid=ballot-convert]")).not.toBeNull();
  await interact(() => button("Cancel")?.click());
  expect(container.querySelector("[data-testid=ballot-convert]")).toBeNull();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
});

it("asks before cancelling a ballot and cancels with the ballot version", async () => {
  let detail = organizerFixture;
  const fetcher = ballotMock(() => detail);
  await visit(ballotUrl);
  expect(button("Cancel ballot")?.classList.contains("button--danger")).toBe(true);
  await interact(() => button("Cancel ballot")?.click());
  const confirmation = element('.notice[data-tone="danger"]', HTMLElement);
  expect(confirmation.textContent).toContain("Cancel this ballot?");
  expect(Array.from(confirmation.querySelectorAll("button"), (item) => item.textContent)).toEqual(["Yes, cancel ballot", "Keep ballot"]);
  await interact(() => button("Keep ballot")?.click());
  expect(container.querySelector(".notice")).toBeNull();
  await interact(() => button("Cancel ballot")?.click());
  detail = { ...detail, state: "cancelled", canConvert: false, canCancel: false };
  await interact(() => button("Yes, cancel ballot")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/cancel")[0]?.body).toBe('{"expectedVersion":1}');
  expect(container.querySelector(".toast")?.textContent).toBe("Ballot cancelled.");
  expect(container.querySelector(".chip")?.textContent).toBe("Cancelled");
  expect(button("Cancel ballot")).toBeUndefined();
});

it("shows an owner who is not the organizer the voting form and the cancel control only", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : url === ballotApi ? Response.json({ ...ballotFixture, canCancel: true }) : new Response(null, { status: 404 }));
  await visit(ballotUrl);
  expect(ballotBoxes()).toHaveLength(3);
  expect(button("Cancel ballot")).toBeDefined();
  expect(button("Choose this time")).toBeUndefined();
  expect(container.textContent).not.toMatch(/members? can make this|No one yet/);
});

it.each([
  ["converted", "Time chosen", "View meetup", "/c/" + first.slug + "/meetups/" + meetupId],
  ["cancelled", "Cancelled", "Find a time", findUrl],
  ["expired", "Closed", "Find a time", findUrl],
] as const)("presents a %s ballot without voting or conversion controls", async (state, chip, linkText, href) => {
  const detail: MeetupBallotDetail = {
    ...ballotFixture, state, meetupId: state === "converted" ? meetupId : null, canVote: false,
    ownResponse: { optionIds: [optionA], version: 1 }, options: ballotFixture.options.map((option) => ({ ...option, votable: false })),
  };
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : url === ballotApi ? Response.json(detail) : new Response(null, { status: 404 }));
  await visit(ballotUrl);
  expect(container.querySelector(".chip")?.textContent).toBe(chip);
  expect(ballotBoxes()).toHaveLength(0);
  expect(button("Save my times")).toBeUndefined();
  expect(button("Choose this time")).toBeUndefined();
  expect(container.querySelector('main a[href="' + href + '"]')?.textContent).toBe(linkText);
  expect(container.querySelector("[data-testid=ballot-option]")?.textContent).toContain("You chose this time");
});

it.each([
  ["missing", ballotUrl, true],
  ["malformed", "/c/" + first.slug + "/meetups/ballots/not-an-id", false],
])("shows the unavailable page for a %s ballot", async (_name, path, asksApi) => {
  const fetcher = mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : new Response(JSON.stringify({ code: "MEETUP_BALLOT_NOT_FOUND" }), { status: 404 }));
  await visit(path);
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("/meetup-ballots/"))).toBe(asksApi);
});

it("lists open ballots above upcoming meetups and hides the section when there are none", async () => {
  const otherId = "7a2f0e6d-4c8b-4d9f-8b3e-2c5a8d1f9b46";
  let ballots = { items: [ballotSummary(ballotId, "Garden supper", [optionA, optionB]), ballotSummary(otherId, "Book swap", [])] };
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json(ballots);
    return Response.json({ ...emptyPage, items: [listItem("00000000-0000-4000-8000-000000000011", "Plain meetup")] });
  });
  await visit("/c/sunday-table/meetups");
  const section = element('section[aria-labelledby="finding-a-time-heading"]', HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Finding a Time");
  const rows = Array.from(section.querySelectorAll("li"));
  expect(rows).toHaveLength(2);
  expect(rows[0]?.querySelector("a")?.getAttribute("href")).toBe(ballotUrl);
  expect(rows[0]?.textContent).toContain("Garden supper");
  expect(rows[0]?.textContent).toContain("Organized by North at the table");
  expect(rows[0]?.textContent).toContain("3 times");
  expect(rows[0]?.textContent).toContain("You chose 2 times");
  expect(rows[1]?.textContent).toContain("Choose your times");
  const heading = container.querySelector("#chronological-heading");
  expect((section.compareDocumentPosition(heading ?? container)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  ballots = { items: [] };
  await interact(() => button("Refresh")?.click());
  expect(container.querySelector('section[aria-labelledby="finding-a-time-heading"]')).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => url === ballotsBase).length).toBeGreaterThanOrEqual(2);
});

it("keeps the Meetups list when the ballot list fails and retries only that section", async () => {
  let fail = true;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return fail ? new Response(null, { status: 500 }) : Response.json({ items: [ballotSummary(ballotId, "Garden supper", [])] });
    return Response.json({ ...emptyPage, items: [listItem("00000000-0000-4000-8000-000000000012", "Plain meetup")] });
  });
  await visit("/c/sunday-table/meetups");
  expect(container.textContent).toContain("Plain meetup");
  const section = element('section[aria-labelledby="finding-a-time-heading"]', HTMLElement);
  expect(section.querySelector("[role=alert]")?.textContent).toMatch(/couldn’t load/i);
  fail = false;
  await interact(() => Array.from(section.querySelectorAll("button")).find((item) => item.textContent === "Try again")?.click());
  expect(container.textContent).toContain("Garden supper");
  expect(container.querySelector('section[aria-labelledby="finding-a-time-heading"] [role=alert]')).toBeNull();
});

it("does not load ballots for the past view", async () => {
  const fetcher = mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : Response.json(emptyPage));
  await visit("/c/sunday-table/meetups?view=past");
  expect(fetcher.mock.calls.some(([url]) => url === ballotsBase)).toBe(false);
  expect(container.querySelector('section[aria-labelledby="finding-a-time-heading"]')).toBeNull();
});

it("drops a malformed ballot destination after sign-in", async () => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))));
  await visit("/c/sunday-table/meetups/ballots/not-an-id");
  const signupLink = container.querySelector('a[href^="/sign-up"]');
  expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBeNull();
});

function viewLink(name: "Upcoming" | "Past") {
  const link = Array.from(container.querySelectorAll('nav[aria-label="Meetup views"] a')).find((item) => item.textContent === name);
  if (link instanceof HTMLAnchorElement) return link;
  throw new Error("Missing view link: " + name);
}

function listCalls(fetcher: ReturnType<typeof mockApi>, view?: "upcoming" | "past") {
  return fetcher.mock.calls.filter(([url]) => view ? url === meetupsBase + "?view=" + view : url.startsWith(meetupsBase + "?")).length;
}

const soonSupper = listItem("00000000-0000-4000-8000-000000000021", "Soon supper");
const oldPicnic = listItem("00000000-0000-4000-8000-000000000022", "Old picnic");

it("switches Meetup views in place and shows a recently loaded view at once", async () => {
  const pastResponse = Promise.withResolvers<Response>();
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "?view=past") return pastResponse.promise;
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  await visit("/c/sunday-table/meetups");
  const heading = element("main h1", HTMLElement);
  const toolbar = element(".meetup-toolbar", HTMLElement);
  const findATime = element('a[href="/c/sunday-table/meetups/find-a-time"]', HTMLAnchorElement);
  const before = fetcher.mock.calls.length;
  const past = viewLink("Past");
  past.focus();
  await interact(() => past.click());
  expect(past.getAttribute("aria-current")).toBe("page");
  expect(viewLink("Upcoming").getAttribute("aria-current")).toBeNull();
  expect(element(".meetup-view", HTMLElement).getAttribute("aria-busy")).toBe("true");
  expect(container.textContent).toContain("Soon supper");
  expect(button("Refresh")?.disabled).toBe(true);
  await interact(() => pastResponse.resolve(Response.json({ ...emptyPage, items: [oldPicnic] })));
  expect(container.textContent).toContain("Old picnic");
  expect(container.textContent).not.toContain("Soon supper");
  expect(element(".meetup-view", HTMLElement).getAttribute("aria-busy")).toBeNull();
  expect(container.querySelector("main h1")).toBe(heading);
  expect(container.querySelector(".meetup-toolbar")).toBe(toolbar);
  expect(container.querySelector('a[href="/c/sunday-table/meetups/find-a-time"]')).toBe(findATime);
  expect(document.activeElement).toBe(past);
  // Only the new view's list loads: the session and community verified for this page are reused.
  expect(fetcher.mock.calls.slice(before).map(([url]) => url)).toEqual([meetupsBase + "?view=past"]);

  const loaded = fetcher.mock.calls.length;
  await interact(() => viewLink("Upcoming").click());
  expect(viewLink("Upcoming").getAttribute("aria-current")).toBe("page");
  expect(container.textContent).toContain("Soon supper");
  expect(fetcher.mock.calls.length).toBe(loaded);

  await interact(() => button("Refresh")?.click());
  expect(listCalls(fetcher, "upcoming")).toBe(2);
  expect(fetcher.mock.calls.filter(([url]) => url === ballotsBase)).toHaveLength(2);
});

it("preloads a Meetup view on intent so choosing it makes no new request", async () => {
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "?view=past") return Response.json({ ...emptyPage, items: [oldPicnic] });
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  await visit("/c/sunday-table/meetups");
  const past = viewLink("Past");
  await interact(() => past.focus());
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(listCalls(fetcher, "past")).toBe(1);
  const preloaded = fetcher.mock.calls.length;
  await interact(() => past.click());
  expect(container.textContent).toContain("Old picnic");
  expect(fetcher.mock.calls.length).toBe(preloaded);
});

it("never mixes older Meetup pages between views", async () => {
  const older = Promise.withResolvers<Response>();
  const olderPast = listItem("00000000-0000-4000-8000-000000000023", "Older picnic");
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "?view=past&cursor=" + oldPicnic.id) return older.promise;
    if (url === meetupsBase + "?view=past") return Response.json({ ...emptyPage, items: [oldPicnic], nextCursor: oldPicnic.id });
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  await visit("/c/sunday-table/meetups?view=past");
  await interact(() => button("Load more meetups")?.click());
  await interact(() => viewLink("Upcoming").click());
  await interact(() => older.resolve(Response.json({ ...emptyPage, items: [olderPast] })));
  expect(container.textContent).toContain("Soon supper");
  expect(container.textContent).not.toMatch(/Old picnic|Older picnic/);
  expect(container.textContent).not.toContain("Showing the latest meetups.");
  await interact(() => viewLink("Past").click());
  expect(container.textContent).toContain("Old picnic");
  expect(container.textContent).not.toContain("Older picnic");
  expect(button("Load more meetups")?.disabled).toBe(false);
});

it("keeps the chosen Meetup view with an inline error and a retry when it fails to load", async () => {
  let fail = true;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "?view=past") return fail ? new Response(null, { status: 500 }) : Response.json({ ...emptyPage, items: [oldPicnic] });
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  await visit("/c/sunday-table/meetups");
  await interact(() => viewLink("Past").click());
  expect(viewLink("Past").getAttribute("aria-current")).toBe("page");
  expect(container.querySelector("main h1")?.textContent).toBe("Meetups");
  expect(container.querySelector("main [role=alert]")?.textContent).toBe("We couldn’t load these meetups. Try again.");
  fail = false;
  await interact(() => button("Try again")?.click());
  expect(container.textContent).toContain("Old picnic");
  expect(container.querySelector("main [role=alert]")).toBeNull();
  expect(viewLink("Past").getAttribute("aria-current")).toBe("page");
});

it("loads Meetups again after leaving the page, changing community, or signing out", async () => {
  const fetcher = mockApi((url) => {
    if (url === "/api/me/communities") return Response.json([first, second]);
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === "/api/communities/" + second.slug) return Response.json(second);
    if (url.startsWith("/api/communities/" + second.id + "/meetups?")) return Response.json({ ...emptyPage, items: [oldPicnic] });
    if (url.endsWith("/meetup-ballots")) return Response.json({ items: [] });
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  const app = await visit("/c/sunday-table/meetups");
  await interact(() => void app.navigate({ to: "/c/$slug/meetups", params: { slug: second.slug } }));
  expect(container.textContent).toContain("Old picnic");
  expect(container.textContent).not.toContain("Soon supper");
  await interact(() => void app.navigate({ to: "/c/$slug/meetups", params: { slug: first.slug } }));
  expect(container.textContent).toContain("Soon supper");
  expect(container.textContent).not.toContain("Old picnic");
  expect(listCalls(fetcher, "upcoming")).toBe(2);
  signOutRequest.mockResolvedValue({ error: null });
  await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
  await interact(() => element("#account-menu button", HTMLButtonElement).click());
  expect(app.state.location.pathname).toBe("/sign-in");
  await interact(() => void app.navigate({ to: "/c/$slug/meetups", params: { slug: first.slug } }));
  expect(container.textContent).toContain("Soon supper");
  expect(listCalls(fetcher, "upcoming")).toBe(3);
});

/** Opens another page from scratch, as a new tab would. */
async function visitAnother(path: string) {
  act(() => root.unmount());
  root = createRoot(container);
  return visit(path);
}

const reportsBase = "/api/communities/" + first.id + "/chat/reports";
const reportId = "9d3a3f3e-5d5b-4a6b-8f4e-1b1c2d3e4f50";
const reportedMessageId = "f2bc488f-2120-4b20-b00d-cf188761c507";
const reportFixture = {
  id: reportId, feed: "community", messageId: reportedMessageId, messageVersion: 1, version: 1,
  submittedAt: "2026-12-10T10:00:00.000Z", expiresAt: "2027-01-09T10:00:00.000Z", expired: false, status: "open", outcome: null,
  resolvedAt: null, note: null, reporterDisplayName: "Ada", reportedDisplayName: "Sam", reason: "Rude to a new member",
  evidence: { text: "Be kind or leave", attachment: null },
};
const reportDetail = { ...reportFixture, liveMessage: { feed: "community", messageId: reportedMessageId, state: "available" } };
const member = { ...first, membership: { displayName: "Guest", role: "member" } };

function mockReports(handler: Handler, community: typeof first | typeof member = first) {
  return mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(community);
    return handler(path, options);
  });
}

function postBody(options?: RequestInit) {
  return JSON.parse(typeof options?.body === "string" ? options.body : "null") as unknown;
}

function radio(name: string) {
  return Array.from(container.querySelectorAll('input[type="radio"][name="outcome"]'))
    .find((input): input is HTMLInputElement => input instanceof HTMLInputElement && input.parentElement?.textContent?.trim() === name);
}

it("shows the open report count beside Reports on the Admin page, and nothing at zero", async () => {
  mockReports((path) => path === reportsBase + "/summary" ? Response.json({ open: 3 }) : Response.json({}));
  await visit("/c/sunday-table/admin");
  const link = element('nav[aria-label="Admin sections"] a[href$="/admin/reports"]', HTMLAnchorElement);
  expect(link.querySelector(".unread-count")?.textContent).toBe("3");
  expect(link.querySelector(".unread-count")?.getAttribute("aria-hidden")).toBe("true");
  expect(document.getElementById(link.getAttribute("aria-labelledby") ?? "")?.textContent).toContain("Reports");
  expect(document.getElementById(link.getAttribute("aria-labelledby") ?? "")?.textContent).toContain("3 open");
  act(() => root.unmount());
  root = createRoot(container);
  mockReports((path) => path === reportsBase + "/summary" ? Response.json({ open: 0 }) : Response.json({}));
  await visit("/c/sunday-table/admin");
  expect(container.querySelector('nav[aria-label="Admin sections"] .unread-count')).toBeNull();
  expect(document.getElementById(container.querySelector('a[href$="/admin/reports"]')?.getAttribute("aria-labelledby") ?? "")?.textContent).not.toContain("open");
});

it("lists reports newest first with names, dates, status, and Load more", async () => {
  const older = { ...reportFixture, id: "1e6ff0c8-7e5b-4f6a-9d6c-1f6a1b0c2a11", reporterDisplayName: null, expired: true, evidence: null, status: "resolved", outcome: "no-action", resolvedAt: "2026-12-11T10:00:00.000Z" };
  const requests: string[] = [];
  mockReports((path) => {
    requests.push(path);
    if (path === reportsBase) return Response.json({ items: [reportFixture], nextCursor: "next-page" });
    if (path === reportsBase + "?cursor=next-page") return Response.json({ items: [older], nextCursor: null });
    return Response.json({});
  });
  await visit("/c/sunday-table/admin/reports");
  expect(container.querySelector("h1")?.textContent).toBe("Reports");
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  expect(container.querySelector("main a.back-link")?.textContent).toBe("Back to Admin");
  const rows = () => Array.from(container.querySelectorAll(".report-rows > li"));
  expect(rows()).toHaveLength(1);
  expect(rows()[0]?.textContent).toContain("Ada reported Sam");
  expect(rows()[0]?.textContent).toContain("Community Chat");
  expect(rows()[0]?.textContent).toContain("Expires");
  expect(rows()[0]?.textContent).toContain("Open");
  expect(rows()[0]?.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/admin/reports/" + reportId);
  await interact(() => button("Load more")?.click());
  expect(rows()).toHaveLength(2);
  expect(rows()[1]?.textContent).toContain("Former member reported Sam");
  expect(rows()[1]?.textContent).toContain("Evidence expired");
  expect(rows()[1]?.textContent).toContain("Resolved");
  expect(button("Load more")).toBeUndefined();
  expect(requests).toContain(reportsBase + "?cursor=next-page");
});

it("shows an empty state when there are no reports", async () => {
  mockReports((path) => path === reportsBase ? Response.json({ items: [], nextCursor: null }) : Response.json({}));
  await visit("/c/sunday-table/admin/reports");
  expect(container.querySelector(".empty h2")?.textContent).toBe("No reports");
});

it("shows a report with its reported text, reason, and links, and resolves it once with one key", async () => {
  const posts: Array<[string, RequestInit | undefined]> = [];
  mockReports((path, options) => {
    if (path === reportsBase + "/" + reportId + "/resolve") {
      posts.push([path, options]);
      return Response.json({ ...reportDetail, status: "resolved", version: 2, outcome: "message-removed", note: "Removed it", resolvedAt: "2026-12-11T12:00:00.000Z" });
    }
    if (path === reportsBase + "/" + reportId) return Response.json(reportDetail);
    return Response.json({});
  });
  await visit("/c/sunday-table/admin/reports/" + reportId);
  expect(container.querySelector("h1")?.textContent).toBe("Report Details");
  expect(container.querySelector("main a.back-link")?.textContent).toBe("Back to Reports");
  expect(container.querySelector("blockquote")?.textContent).toBe("Be kind or leave");
  expect(container.textContent).toContain("Rude to a new member");
  expect(container.textContent).toContain("Reported by Ada about a message from Sam.");
  expect(container.querySelector('a[href="/c/sunday-table/chat?message=' + reportedMessageId + '"]')?.textContent).toBe("View message in Chat");
  expect(container.querySelector('a[href="/c/sunday-table/admin/members-and-invitations"]')?.textContent).toBe("Members & Invitations");
  expect(container.textContent).toContain("Resolving a report records the outcome only.");
  const legend = container.querySelector("fieldset legend")?.textContent;
  expect(legend).toBe("Outcome");
  expect(Array.from(container.querySelectorAll('input[name="outcome"]'), (input) => input.parentElement?.textContent?.trim())).toEqual(["No action needed", "Message removed", "Member access changed"]);
  expect(button("Mark resolved")?.disabled).toBe(true);
  await interact(() => radio("Message removed")?.click());
  await interact(() => write("textarea", "Removed it"));
  await interact(() => button("Mark resolved")?.click());
  expect(posts).toHaveLength(1);
  expect(postBody(posts[0]?.[1])).toEqual({ outcome: "message-removed", expectedVersion: 1, note: "Removed it" });
  expect(new Headers(posts[0]?.[1]?.headers).get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
  expect(container.querySelector("form")).toBeNull();
  expect(container.textContent).toContain("Message removed");
  expect(container.textContent).toContain("Removed it");
  expect(container.textContent).toContain("Report resolved.");
  expect(document.activeElement?.textContent).toBe("Resolved");
});

it("says when the reported text has expired and when the message is gone", async () => {
  mockReports((path) => path === reportsBase + "/" + reportId
    ? Response.json({ ...reportDetail, expired: true, evidence: null, reason: null, liveMessage: { feed: "community", messageId: reportedMessageId, state: "removed" } })
    : Response.json({}));
  await visit("/c/sunday-table/admin/reports/" + reportId);
  expect(container.querySelector("blockquote")).toBeNull();
  expect(container.textContent).toMatch(/The reported text expired on .+ and is no longer available\./);
  expect(container.textContent).toContain("The message was removed.");
  expect(container.textContent).toContain("Evidence expired");
  expect(container.querySelector('a[href*="message="]')).toBeNull();
});

it("refreshes a report that was resolved elsewhere and says so", async () => {
  let resolved = false;
  mockReports((path) => {
    if (path === reportsBase + "/" + reportId + "/resolve") return Response.json({ code: "CHAT_REPORT_VERSION_CONFLICT" }, { status: 409 });
    if (path === reportsBase + "/" + reportId) {
      return Response.json(resolved ? { ...reportDetail, status: "resolved", version: 2, outcome: "no-action", resolvedAt: "2026-12-11T12:00:00.000Z" } : reportDetail);
    }
    return Response.json({});
  });
  await visit("/c/sunday-table/admin/reports/" + reportId);
  await interact(() => radio("No action needed")?.click());
  resolved = true;
  await interact(() => button("Mark resolved")?.click());
  expect(container.textContent).toContain("This report was already resolved.");
  expect(container.textContent).toContain("No action needed");
  expect(container.querySelector("form")).toBeNull();
});

it("keeps the choice and retries with the same key after a failed resolve", async () => {
  const keys: Array<string | null> = [];
  let calls = 0;
  mockReports((path, options) => {
    if (path === reportsBase + "/" + reportId + "/resolve") {
      keys.push(new Headers(options?.headers).get("idempotency-key"));
      return ++calls === 1 ? new Response(null, { status: 500 }) : Response.json({ ...reportDetail, status: "resolved", version: 2, outcome: "no-action", resolvedAt: "2026-12-11T12:00:00.000Z" });
    }
    return path === reportsBase + "/" + reportId ? Response.json(reportDetail) : Response.json({});
  });
  await visit("/c/sunday-table/admin/reports/" + reportId);
  await interact(() => radio("No action needed")?.click());
  await interact(() => button("Mark resolved")?.click());
  expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t resolve this report. Try again.");
  expect(radio("No action needed")?.checked).toBe(true);
  await interact(() => button("Mark resolved")?.click());
  expect(keys[1]).toBe(keys[0]);
  expect(container.querySelector("form")).toBeNull();
});

it("keeps the Reports pages away from members who are not owners", async () => {
  const fetcher = mockReports(() => Response.json({}), member);
  await visit("/c/sunday-table/admin/reports");
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  await visitAnother("/c/sunday-table/admin/reports/" + reportId);
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(fetcher.mock.calls.some(([path]) => String(path).includes("/chat/reports"))).toBe(false);
});

it("lists the member's own reports with status, dates, and a link to the message", async () => {
  mockReports((path) => path === "/api/communities/" + first.id + "/chat/reports/mine" ? Response.json({ items: [
    { id: reportId, feed: "community", messageId: reportedMessageId, submittedAt: "2026-12-10T10:00:00.000Z", expiresAt: "2027-01-09T10:00:00.000Z", status: "open" },
    { id: "1e6ff0c8-7e5b-4f6a-9d6c-1f6a1b0c2a11", feed: "announcements", messageId: "0922a235-86a7-4b9f-8b69-bbd81dc6b17d", submittedAt: "2026-12-01T10:00:00.000Z", expiresAt: "2026-12-31T10:00:00.000Z", status: "resolved" },
  ] }) : Response.json({}), member);
  await visit("/c/sunday-table/chat/reports/mine");
  expect(container.querySelector("h1")?.textContent).toBe("My Reports");
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  expect(container.querySelector("main a.back-link")?.textContent).toBe("Back to Chat");
  const rows = Array.from(container.querySelectorAll(".report-rows > li"));
  expect(rows.map((row) => row.querySelector("strong")?.textContent)).toEqual(["Community Chat", "Announcements"]);
  expect(rows.map((row) => row.querySelector(".chip")?.textContent)).toEqual(["Open", "Resolved"]);
  expect(rows[0]?.textContent).toContain("Expires");
  expect(rows[0]?.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/chat?message=" + reportedMessageId);
  expect(rows[1]?.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/chat/announcements?message=0922a235-86a7-4b9f-8b69-bbd81dc6b17d");
});

const staffReport = { ...reportFixture, communityId: first.id, communityName: "Sunday Table" };

function mockStaff(staff: boolean, handler: Handler = () => Response.json({})) {
  return mockApi((path, options) => path === "/api/staff/session" ? Response.json({ staff }) : handler(path, options));
}

it("adds Usual Times to the account menu, and Staff Reports for staff only", async () => {
  mockStaff(true, () => Response.json([first]));
  await visit("/communities");
  await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
  await act(() => Promise.resolve());
  expect(Array.from(element("#account-menu", HTMLElement).querySelectorAll("a"), (link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Usual Times", "/account/usual-times"],
    ["Notifications", "/account/notifications"],
    ["Staff Reports", "/staff/reports"],
  ]);
  act(() => root.unmount());
  root = createRoot(container);
  mockStaff(false, () => Response.json([first]));
  await visit("/communities");
  await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
  await act(() => Promise.resolve());
  expect(Array.from(element("#account-menu", HTMLElement).querySelectorAll("a"), (link) => link.textContent)).toEqual(["Usual Times", "Notifications"]);
});

it("shows staff the reports about only owners with the community, and resolves with staff outcomes", async () => {
  const posts: Array<RequestInit | undefined> = [];
  mockStaff(true, (path, options) => {
    if (path === "/api/staff/chat-reports") return Response.json({ items: [staffReport], nextCursor: null });
    if (path === "/api/staff/chat-reports/" + reportId + "/resolve") {
      posts.push(options);
      return Response.json({ ...staffReport, status: "resolved", version: 2, outcome: "community-suspended", resolvedAt: "2026-12-11T12:00:00.000Z" });
    }
    if (path === "/api/staff/chat-reports/" + reportId) return Response.json(staffReport);
    return Response.json({});
  });
  await visit("/staff/reports");
  expect(container.querySelector("h1")?.textContent).toBe("Staff Reports");
  expect(container.textContent).toContain("Staff can see reported messages only, and each view is logged.");
  expect(container.querySelector(".report-rows > li")?.textContent).toContain("Sunday Table");
  expect(container.querySelector(".report-rows a")?.getAttribute("href")).toBe("/staff/reports/" + reportId);
  await visitAnother("/staff/reports/" + reportId);
  expect(container.querySelector("main a.back-link")?.textContent).toBe("Back to Staff Reports");
  expect(container.textContent).toContain("Sunday Table");
  expect(container.querySelector("blockquote")?.textContent).toBe("Be kind or leave");
  expect(container.querySelector('a[href*="/c/"]')).toBeNull();
  expect(Array.from(container.querySelectorAll('input[name="outcome"]'), (input) => input.parentElement?.textContent?.trim())).toEqual(["No action needed", "Community suspended", "Account suspended"]);
  await interact(() => radio("Community suspended")?.click());
  await interact(() => button("Mark resolved")?.click());
  expect(postBody(posts[0])).toEqual({ outcome: "community-suspended", expectedVersion: 1 });
  expect(container.textContent).toContain("Community suspended");
});

it("gives people who are not staff the standard unavailable page without asking for reports", async () => {
  const fetcher = mockStaff(false);
  await visit("/staff/reports");
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  await visitAnother("/staff/reports/" + reportId);
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(fetcher.mock.calls.some(([path]) => String(path).startsWith("/api/staff/chat-reports"))).toBe(false);
});

it("returns to report pages after sign-in, and only to well-formed ones", async () => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))));
  const destinations = [
    "/c/sunday-table/admin/reports", "/c/sunday-table/admin/reports/" + reportId, "/c/sunday-table/chat/reports/mine",
    "/staff/reports", "/staff/reports/" + reportId,
  ];
  for (const destination of destinations) {
    await visitAnother(destination);
    const signupLink = container.querySelector('a[href^="/sign-up"]');
    expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBe(destination);
  }
  for (const rejected of ["/c/sunday-table/admin/reports/not-an-id", "/staff/reports/not-an-id", "/staff/other"]) {
    await visitAnother(rejected);
    const signupLink = container.querySelector('a[href^="/sign-up"]');
    expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBeNull();
  }
});

const directReport = { ...reportFixture, feed: "direct" };
const directReportDetail = { ...directReport, liveMessage: null };

it("labels a direct-message report in My Reports and offers no link to the message", async () => {
  mockReports((path) => path === "/api/communities/" + first.id + "/chat/reports/mine" ? Response.json({ items: [
    { id: reportId, feed: "direct", messageId: reportedMessageId, submittedAt: "2026-12-10T10:00:00.000Z", expiresAt: "2027-01-09T10:00:00.000Z", status: "open" },
  ] }) : Response.json({}), member);
  await visit("/c/sunday-table/chat/reports/mine");
  const row = element(".report-rows > li", HTMLElement);
  expect(row.querySelector("strong")?.textContent).toBe("Direct message");
  expect(row.querySelector("a")).toBeNull();
  expect(row.textContent).not.toContain("View message in Chat");
  expect(row.querySelector(".chip")?.textContent).toBe("Open");
});

it("labels a direct-message report in the owner list and detail, with no live message and no removal outcome", async () => {
  mockReports((path) => {
    if (path === reportsBase) return Response.json({ items: [directReport], nextCursor: null });
    if (path === reportsBase + "/" + reportId) return Response.json(directReportDetail);
    return Response.json({});
  });
  await visit("/c/sunday-table/admin/reports");
  expect(element(".report-rows > li", HTMLElement).textContent).toContain("Direct message");
  expect(element(".report-rows > li", HTMLElement).textContent).not.toContain("Community Chat");
  await visitAnother("/c/sunday-table/admin/reports/" + reportId);
  expect(container.textContent).toContain("Direct message · Sent");
  expect(container.textContent).toContain("To act, go to Members & Invitations");
  expect(container.querySelector("blockquote")?.textContent).toBe("Be kind or leave");
  expect(container.querySelector('a[href*="message="]')).toBeNull();
  expect(container.textContent).not.toMatch(/View message in Chat|The message was removed|no longer available\./);
  expect(Array.from(container.querySelectorAll('input[name="outcome"]'), (input) => input.parentElement?.textContent?.trim())).toEqual(["No action needed", "Member access changed"]);
});

it("labels a direct-message report for staff", async () => {
  mockStaff(true, (path) => {
    if (path === "/api/staff/chat-reports") return Response.json({ items: [{ ...staffReport, feed: "direct" }], nextCursor: null });
    if (path === "/api/staff/chat-reports/" + reportId) return Response.json({ ...staffReport, feed: "direct" });
    return Response.json({});
  });
  await visit("/staff/reports");
  expect(element(".report-rows > li", HTMLElement).textContent).toContain("Sunday Table · Direct message");
  await visitAnother("/staff/reports/" + reportId);
  expect(container.textContent).toContain("Sunday Table · Direct message · Sent");
  expect(container.querySelector('a[href*="/c/"]')).toBeNull();
});

const suggestedPath = "/api/communities/" + first.id + "/suggested-times";
const suggestedFixture = {
  membersTotal: 3, membersShared: 2,
  suggestions: [{ day: "thu", part: "evening", suits: 2 }, { day: "mon", part: "morning", suits: 1 }, { day: "sat", part: "afternoon", suits: 1 }],
};
function suggestedMock(suggested: () => Response) {
  return mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === suggestedPath) return suggested();
    return new Response(null, { status: 404 });
  });
}
const startOf = (selector: string) => element(selector, HTMLInputElement).value;

it("adds suggested times to Find a Time rows, then to a new row, and stops when all three are filled or already used", async () => {
  suggestedMock(() => Response.json(suggestedFixture));
  await visit(findUrl);
  const group = element("[role=group][aria-label='Suggested times']", HTMLElement);
  expect(group.textContent).toContain("From the usual times 2 of 3 members have shared.");
  expect(group.textContent).toContain("Suits 2 of 2");
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Add Thursday evening']")?.click());
  expect(startOf("[name=localStart1]")).toMatch(/^\d{4}-\d{2}-\d{2}T18:30$/);
  expect(startOf("[name=localStart2]")).toBe("");
  expect(group.querySelector("[role=status]")?.textContent).toBe("Thursday evening added as the first time.");
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Add Thursday evening']")?.disabled).toBe(true);
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Add Monday morning']")?.click());
  expect(startOf("[name=localStart2]")).toMatch(/T10:00$/);
  expect(container.querySelector("[name=localStart3]")).toBeNull();
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Add Saturday afternoon']")?.click());
  expect(startOf("[name=localStart3]")).toMatch(/T14:00$/);
  expect(group.querySelector("[role=status]")?.textContent).toBe("Saturday afternoon added as the third time.");
  expect(container.textContent).toContain("All three times are filled. Clear one to add a suggestion.");
  expect([...group.querySelectorAll("button")].every((control) => control.disabled)).toBe(true);
  await interact(() => write("[name=localStart2]", ""));
  expect(container.textContent).not.toContain("All three times are filled.");
  await interact(() => write("[name=localStart1]", "2030-06-15T10:00"));
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Add Thursday evening']")?.disabled).toBe(false);
});

it("uses a suggested time to fill the proposal's date and time and leaves it editable", async () => {
  suggestedMock(() => Response.json(suggestedFixture));
  await visit("/c/" + first.slug + "/meetups/new");
  expect(startOf("[name=localStart]")).toBe("");
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Use Thursday evening']")?.click());
  expect(startOf("[name=localStart]")).toMatch(/^\d{4}-\d{2}-\d{2}T18:30$/);
  expect(container.querySelector("[role=group] [role=status]")?.textContent).toBe("Thursday evening filled in. You can change the time.");
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Use Thursday evening']")?.disabled).toBe(true);
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Use Monday morning']")?.disabled).toBe(false);
  await interact(() => write("[name=localStart]", "2030-06-15T09:15"));
  expect(startOf("[name=localStart]")).toBe("2030-06-15T09:15");
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Use Thursday evening']")?.disabled).toBe(false);
});

it("shows no suggestions in either form when nobody has shared or the request fails", async () => {
  suggestedMock(() => Response.json({ membersTotal: 2, membersShared: 0, suggestions: [] }));
  await visit(findUrl);
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  expect(container.querySelector("[name=localStart1]")).not.toBeNull();
  await visitAnother("/c/" + first.slug + "/meetups/new");
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  suggestedMock(() => new Response(null, { status: 500 }));
  await visitAnother("/c/" + first.slug + "/meetups/new");
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  expect(container.querySelector("[name=localStart]")).not.toBeNull();
});
