import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { communityAreas } from "@folkstead/contracts/areas";
import type { Community } from "@folkstead/contracts/community";
import { router } from "../router";
import { CommunitySwitcher, CommunitySwitcherProvider, switchDestination } from "./community-switcher";

vi.mock("virtual:folkstead-changelog", () => ({ default: [] }));
vi.mock("better-auth/client", () => ({ createAuthClient: () => ({ signOut: vi.fn() }) }));

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const sunday: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f",
  slug: "sunday-table",
  name: "Sunday Table",
  purpose: "Share food.",
  guidelines: "Make room for everyone.",
  theme: "clay",
  timeZone: "UTC", hasLogo: false, features: ["members-directory", "meetups", "chat"],
  membership: { displayName: "North at the table", role: "owner" },
};
const grove: Community = {
  ...sunday,
  id: "f2bc488f-2120-4b20-b00d-cf188761c507",
  slug: "morning-grove",
  name: "Morning Grove",
  theme: "ink",
  membership: { displayName: "North in the grove", role: "member" },
};
const hollow: Community = {
  ...sunday,
  id: "a1a1488f-2120-4b20-b00d-cf188761c508",
  slug: "quiet-hollow",
  name: "Quiet Hollow",
  theme: "grove",
  membership: { displayName: "North in the hollow", role: "owner" },
};
const all = [sunday, grove, hollow];
const listPath = "/api/me/communities";
const overviewPath = "/api/me/communities/overview";

const waiting = (community: Community, counts: { unread?: number; needsReply?: number }) =>
  ({ communityId: community.id, unread: 0, needsReply: 0, nextStartAt: null, ...counts });

type Handler = (path: string, options?: RequestInit) => Response | Promise<Response>;

function mockApi(handler: Handler) {
  const fetcher = vi.fn((path: string, options?: RequestInit) => {
    if (path === "/api/session") return Promise.resolve(Response.json({ id: "north", email: "north@example.test" }));
    const bySlug = /^\/api\/communities\/([\w-]+)$/.exec(path)?.[1];
    const known = all.find((entry) => entry.slug === bySlug);
    if (known) return Promise.resolve(Response.json(known));
    return Promise.resolve(handler(path, options));
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

function interact(action: () => void) {
  return act(() => {
    action();
    return Promise.resolve();
  });
}

async function visit(path: string) {
  const app = createRouter({ ...router.options, history: createMemoryHistory({ initialEntries: [path] }) });
  await interact(() => root.render(<RouterProvider router={app} />));
  return app;
}

function element<T extends Element>(selector: string, type: { new (): T }) {
  const found = container.querySelector(selector);
  if (found instanceof type) return found;
  throw new Error("Missing element: " + selector);
}

const trigger = () => element("button.community-switcher-trigger", HTMLButtonElement);
const menu = () => container.querySelector("#community-switcher-menu");
const rows = () => Array.from(container.querySelectorAll("#community-switcher-menu .community-switcher-row"));
const requests = (fetcher: ReturnType<typeof mockApi>, path: string) => fetcher.mock.calls.filter(([called]) => called === path);

async function open() {
  await interact(() => trigger().click());
  await act(() => Promise.resolve());
}

const members = { viewerMembershipId: "10000000-0000-4000-8000-000000000001", members: [] };

function standard(overview: unknown = [], extra?: (path: string) => Response | undefined): Handler {
  return (path) => {
    if (path === listPath) return Response.json(all);
    if (path === overviewPath) return Response.json(overview);
    if (/^\/api\/communities\/[\w-]+\/members$/.test(path)) return Response.json(members);
    return extra?.(path) ?? Response.json({});
  };
}

describe("switchDestination", () => {
  const features = ["members-directory", "discussions", "meetups", "chat"];
  const owner = { slug: "quiet-hollow", features, membership: { displayName: "N", role: "owner" } } as const;
  const member = { slug: "morning-grove", features, membership: { displayName: "N", role: "member" } } as const;
  const cases: Array<[string, string]> = [
    ["/c/sunday-table/meetups", "/c/$slug/meetups"],
    ["/c/sunday-table/meetups/5f2d1c9e-0000-4000-8000-000000000001", "/c/$slug/meetups"],
    ["/c/sunday-table/meetups/new", "/c/$slug/meetups"],
    ["/c/sunday-table/chat", "/c/$slug/chat"],
    ["/c/sunday-table/chat/announcements", "/c/$slug/chat"],
    ["/c/sunday-table/chat/search", "/c/$slug/chat"],
    ["/c/sunday-table/conversations/5f2d1c9e-0000-4000-8000-000000000001", "/c/$slug/conversations"],
    ["/c/sunday-table/members/5f2d1c9e-0000-4000-8000-000000000001", "/c/$slug/members"],
    ["/c/sunday-table/profile", "/c/$slug/profile/view"],
    ["/c/sunday-table/profile/view", "/c/$slug/profile/view"],
    ["/c/sunday-table/home", "/c/$slug/home"],
    ["/c/sunday-table/invitations", "/c/$slug/home"],
    ["/c/sunday-table/welcome", "/c/$slug/home"],
    ["/c/sunday-table/settings/profile-dates", "/c/$slug/home"],
    ["/c/sunday-table", "/c/$slug/home"],
    ["/c/sunday-table/unknown", "/c/$slug/home"],
    ["/communities", "/c/$slug/home"],
    ["/communities/dashboard", "/c/$slug/home"],
    ["/staff/reports", "/c/$slug/home"],
  ];
  it.each(cases)("sends %s to %s", (pathname, to) => {
    expect(switchDestination(pathname, member)).toEqual({ to, params: { slug: "morning-grove" } });
  });

  it.each(communityAreas.flatMap(({ contributes }) => contributes.tab ? [contributes.tab] : []))("sends $label to $label in a community where it is on", ({ path }) => {
    expect(switchDestination("/c/sunday-table/" + path, owner)).toEqual({ to: "/c/$slug/" + path, params: { slug: "quiet-hollow" } });
  });

  it("opens Home from Members when the other community has switched the directory off", () => {
    const off = { ...member, features: ["meetups", "chat"] };
    expect(switchDestination("/c/sunday-table/members", off)).toEqual({ to: "/c/$slug/home", params: { slug: "morning-grove" } });
    expect(switchDestination("/c/sunday-table/members/5f2d1c9e-0000-4000-8000-000000000001", off)).toEqual({ to: "/c/$slug/home", params: { slug: "morning-grove" } });
    expect(switchDestination("/c/sunday-table/meetups", off)).toEqual({ to: "/c/$slug/meetups", params: { slug: "morning-grove" } });
  });

  it("opens Home from Meetups when the other community has switched them off", () => {
    const off = { ...member, features: [] };
    expect(switchDestination("/c/sunday-table/meetups", off)).toEqual({ to: "/c/$slug/home", params: { slug: "morning-grove" } });
    expect(switchDestination("/c/sunday-table/meetups/new", off)).toEqual({ to: "/c/$slug/home", params: { slug: "morning-grove" } });
  });

  it.each([
    "/c/sunday-table/chat", "/c/sunday-table/chat/announcements", "/c/sunday-table/chat/messages",
    "/c/sunday-table/chat/messages/5f2d1c9e-0000-4000-8000-000000000001", "/c/sunday-table/chat/search", "/c/sunday-table/chat/reports/mine",
  ])("opens Home from %s when the other community has switched Chat off", (pathname) => {
    const off = { ...member, features: ["meetups"] };
    expect(switchDestination(pathname, off)).toEqual({ to: "/c/$slug/home", params: { slug: "morning-grove" } });
    expect(switchDestination("/c/sunday-table/meetups", off)).toEqual({ to: "/c/$slug/meetups", params: { slug: "morning-grove" } });
  });

  it("opens Home from Discussions when the other community has switched them off", () => {
    const off = { ...member, features: [] };
    expect(switchDestination("/c/sunday-table/conversations", off)).toEqual({ to: "/c/$slug/home", params: { slug: "morning-grove" } });
    expect(switchDestination("/c/sunday-table/conversations/5f2d1c9e-0000-4000-8000-000000000001", off)).toEqual({ to: "/c/$slug/home", params: { slug: "morning-grove" } });
  });

  it("opens Admin only in a community the member owns, and Home otherwise", () => {
    expect(switchDestination("/c/sunday-table/admin", owner)).toEqual({ to: "/c/$slug/admin", params: { slug: "quiet-hollow" } });
    expect(switchDestination("/c/sunday-table/admin/members-and-invitations", owner)).toEqual({ to: "/c/$slug/admin", params: { slug: "quiet-hollow" } });
    expect(switchDestination("/c/sunday-table/admin/reports/abc", member)).toEqual({ to: "/c/$slug/home", params: { slug: "morning-grove" } });
  });
});

describe("community switcher", () => {
  it("reads Communities on platform pages and keeps the menu closed", async () => {
    mockApi(standard());
    await visit("/communities");
    expect(trigger().textContent).toBe("Communities");
    expect(trigger().getAttribute("aria-label")).toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(trigger().getAttribute("aria-controls")).toBeNull();
    expect(trigger().querySelector(".mark")).toBeNull();
    expect(container.querySelector(".community-switcher")?.hasAttribute("data-current-community")).toBe(false);
    expect(menu()).toBeNull();
    expect(container.querySelector(".account-nav-link")).toBeNull();
    expect(container.querySelector(".brand-community")).toBeNull();
  });

  it("is absent when signed out", async () => {
    mockApi(() => new Response(null, { status: 401 }));
    await visit("/sign-in");
    expect(container.querySelector(".community-switcher")).toBeNull();
  });

  it("shows the current community's mark and name at once", async () => {
    mockApi(standard());
    await visit("/c/sunday-table/members");
    expect(trigger().getAttribute("aria-label")).toBe("Sunday Table, switch community");
    expect(trigger().querySelector(".community-switcher-name")?.textContent).toBe("Sunday Table");
    expect(trigger().querySelector("[data-theme]")?.getAttribute("data-theme")).toBe("clay");
    expect(trigger().querySelector(".mark")?.textContent).toBe("S");
    expect(container.querySelector(".community-switcher")?.getAttribute("data-current-community")).toBe("true");
  });

  it("preloads the list, counts, and logos so the first open shows them without filling in", async () => {
    const images: string[] = [];
    vi.stubGlobal("Image", class { set src(value: string) { images.push(value); } });
    const fetcher = mockApi((path) => path === listPath
      ? Response.json([sunday, { ...grove, hasLogo: true, features: ["members-directory"], logoVersion: "0123456789abcdef" }, hollow])
      : standard([waiting(grove, { unread: 3 })])(path));
    await visit("/c/sunday-table/members");
    expect(menu()).toBeNull();
    expect(requests(fetcher, listPath)).toHaveLength(1);
    expect(requests(fetcher, overviewPath)).toHaveLength(1);
    expect(images).toEqual([`/api/communities/${grove.id}/logo?v=0123456789abcdef`]);
    await interact(() => trigger().click());
    expect(container.querySelector("#community-switcher-menu [role=status]")).toBeNull();
    expect(rows()).toHaveLength(3);
    expect(rows()[1]?.querySelector(".unread-count")?.textContent).toBe("3");
    expect(requests(fetcher, listPath)).toHaveLength(2);
  });

  it("lists communities with unread counts and marks the current one", async () => {
    const fetcher = mockApi(standard([waiting(grove, { unread: 3 }), waiting(hollow, { unread: 120 })]));
    await visit("/c/sunday-table/members");
    await open();
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(trigger().getAttribute("aria-controls")).toBe("community-switcher-menu");
    expect(container.querySelector('nav[aria-labelledby="community-switcher-heading"]')).not.toBeNull();
    expect(rows().map((row) => row.querySelector(".community-switcher-row-name")?.textContent)).toEqual(["Sunday Table", "Morning Grove", "Quiet Hollow"]);
    expect(rows().map((row) => row.querySelector(".unread-count")?.textContent ?? null)).toEqual([null, "3", "99+"]);
    expect(rows().map((row) => row.getAttribute("aria-label"))).toEqual(["Sunday Table", "Morning Grove, 3 unread", "Quiet Hollow, 120 unread"]);
    expect(rows().map((row) => row.getAttribute("aria-current"))).toEqual(["true", null, null]);
    expect(rows().map((row) => row.querySelector(".meta")?.textContent ?? null)).toEqual(["Current community", null, null]);
    expect(rows()[0]?.querySelector(".community-switcher-check")).not.toBeNull();
    expect(rows()[1]?.querySelector(".community-switcher-check")).toBeNull();
    expect(rows().map((row) => row.querySelector("[data-theme]")?.getAttribute("data-theme"))).toEqual(["clay", "ink", "grove"]);
    expect(menu()?.getAttribute("data-theme")).toBeNull();
    for (const call of [listPath, overviewPath]) {
      const init = requests(fetcher, call)[0]?.[1];
      expect(init?.cache).toBe("no-store");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("shows no count for a community the server leaves out of the overview, as it does while Chat is off there", async () => {
    mockApi(standard([waiting(hollow, { unread: 4 })]));
    await visit("/c/sunday-table/members");
    await open();
    expect(rows().map((row) => row.querySelector(".unread-count")?.textContent ?? null)).toEqual([null, null, "4"]);
    expect(rows().map((row) => row.getAttribute("aria-label"))).toEqual(["Sunday Table", "Morning Grove", "Quiet Hollow, 4 unread"]);
  });

  it("says which communities need replies, and their sum on the dashboard row", async () => {
    mockApi(standard([waiting(sunday, { needsReply: 1 }), waiting(hollow, { needsReply: 21, unread: 4 })]));
    await visit("/c/sunday-table/members");
    await open();
    expect(rows().map((row) => row.querySelector(".meta")?.textContent ?? null)).toEqual(["Current community \u00b7 1 proposal needs your reply", null, "21 proposals need your reply"]);
    const dashboard = element('.community-switcher-links a[href="/communities/dashboard"]', HTMLAnchorElement);
    expect(dashboard.getAttribute("aria-label")).toBe("Your Week");
    expect(document.getElementById(dashboard.getAttribute("aria-describedby") ?? "")?.textContent).toBe("22 proposals need your reply across communities");
  });

  it("keeps the unread count and marks the current community when it has unread messages", async () => {
    mockApi(standard([waiting(sunday, { unread: 2 })]));
    await visit("/c/sunday-table/members");
    await open();
    const current = rows()[0];
    expect(current?.getAttribute("aria-current")).toBe("true");
    expect(current?.querySelector(".unread-count")?.textContent).toBe("2");
    expect(current?.querySelector(".community-switcher-check")).toBeNull();
  });

  it("always offers the platform links after the communities", async () => {
    mockApi(standard());
    await visit("/c/sunday-table/members");
    await open();
    const links = Array.from(container.querySelectorAll("#community-switcher-menu .community-switcher-links a"));
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Your Week", "/communities/dashboard"],
      ["Your Communities", "/communities"],
      ["Create a community", "/communities/new"],
    ]);
    expect(links.map((link) => link.querySelectorAll('svg[aria-hidden="true"]').length)).toEqual([1, 1, 1]);
  });

  it("opens the same section in the chosen community and closes", async () => {
    mockApi(standard());
    const app = await visit("/c/sunday-table/members");
    await open();
    expect(rows().map((row) => row.getAttribute("href"))).toEqual(["/c/sunday-table/members", "/c/morning-grove/members", "/c/quiet-hollow/members"]);
    const target = rows()[1];
    if (!(target instanceof HTMLAnchorElement)) throw new Error("Missing row link");
    target.focus();
    await interact(() => target.click());
    await act(() => Promise.resolve());
    expect(app.state.location.pathname).toBe("/c/morning-grove/members");
    expect(menu()).toBeNull();
    expect(trigger().getAttribute("aria-label")).toBe("Morning Grove, switch community");
  });

  it("falls back to Home for Admin in a community the member does not own", async () => {
    mockApi(standard([], (path) => path.endsWith("/chat/reports/summary") ? Response.json({ open: 0 }) : undefined));
    await visit("/c/sunday-table/admin");
    await open();
    expect(rows().map((row) => row.getAttribute("href"))).toEqual(["/c/sunday-table/admin", "/c/morning-grove/home", "/c/quiet-hollow/admin"]);
  });

  it("still preloads when StrictMode remounts it and aborts the first load", async () => {
    const fetcher = mockApi(standard());
    const app = createRouter({ ...router.options, history: createMemoryHistory({ initialEntries: ["/c/sunday-table/members"] }) });
    await interact(() => root.render(<StrictMode><RouterProvider router={app} /></StrictMode>));
    await act(() => Promise.resolve());
    const lists = requests(fetcher, listPath).map(([, init]) => init?.signal?.aborted);
    expect(lists.at(-1)).toBe(false);
    await interact(() => trigger().click());
    expect(container.querySelector("#community-switcher-menu [role=status]")).toBeNull();
    expect(rows()).toHaveLength(3);
  });

  it("shows the previous list at once while a reopened menu refreshes", async () => {
    const second = Promise.withResolvers<Response>();
    let calls = 0;
    mockApi((path) => {
      if (path === listPath) return ++calls <= 2 ? Response.json(all) : second.promise;
      if (path === overviewPath) return Response.json([]);
      return Response.json(members);
    });
    await visit("/c/sunday-table/members");
    await open();
    expect(rows()).toHaveLength(3);
    await interact(() => trigger().click());
    expect(menu()).toBeNull();
    await interact(() => trigger().click());
    expect(rows()).toHaveLength(3);
    expect(container.querySelector("#community-switcher-menu [role=status]")).toBeNull();
    await interact(() => second.resolve(Response.json([sunday])));
    await act(() => Promise.resolve());
    expect(rows()).toHaveLength(1);
  });

  it("shows a labelled skeleton when opened before the first list arrives", async () => {
    const pending = Promise.withResolvers<Community[]>();
    mockApi((path) => path === listPath ? pending.promise.then((list) => Response.json(list)) : standard()(path));
    await visit("/c/sunday-table/members");
    await interact(() => trigger().click());
    expect(container.querySelector("#community-switcher-menu [role=status]")?.textContent).toBe("Loading communities");
    expect(container.querySelectorAll("#community-switcher-menu .community-switcher-links a")).toHaveLength(3);
    await interact(() => pending.resolve(all));
    await act(() => Promise.resolve());
    expect(container.querySelector("#community-switcher-menu [role=status]")).toBeNull();
    expect(rows()).toHaveLength(3);
  });

  it("keeps retry focused through another failure and returns focus when it recovers", async () => {
    const stillUnavailable = Promise.withResolvers<Response>();
    const retry = Promise.withResolvers<Response>();
    let calls = 0;
    const fetcher = mockApi((path) => {
      if (path === listPath) {
        if (++calls <= 2) return new Response(null, { status: 500 });
        return calls === 3 ? stillUnavailable.promise : retry.promise;
      }
      return standard()(path);
    });
    await visit("/c/sunday-table/members");
    await open();
    const alert = element('#community-switcher-menu [role="alert"]', HTMLElement);
    expect(alert.textContent).toBe("We couldn’t load your communities.");
    expect(container.querySelectorAll("#community-switcher-menu .community-switcher-links a")).toHaveLength(3);
    const again = element("#community-switcher-menu button", HTMLButtonElement);
    expect(again.textContent).toBe("Try again");
    await interact(() => {
      again.focus();
      again.click();
    });
    expect(document.activeElement === again).toBe(true);
    expect(again.getAttribute("aria-disabled")).toBe("true");
    expect(again.getAttribute("aria-busy")).toBe("true");
    await interact(() => again.click());
    expect(requests(fetcher, listPath)).toHaveLength(3);
    await interact(() => stillUnavailable.resolve(new Response(null, { status: 500 })));
    expect(alert.textContent).toBe("We couldn’t load your communities.");
    expect(document.activeElement === again).toBe(true);
    expect(again.hasAttribute("aria-disabled")).toBe(false);
    await interact(() => again.click());
    expect(requests(fetcher, listPath)).toHaveLength(4);
    await interact(() => retry.resolve(Response.json(all)));
    await act(() => Promise.resolve());
    expect(container.querySelector('#community-switcher-menu [role="alert"]')).toBeNull();
    expect(rows()).toHaveLength(3);
    expect(document.activeElement).toBe(trigger());
    await interact(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(menu()).toBeNull();
  });

  it.each([
    ["another menu link", "#community-switcher-menu .community-switcher-links a", true],
    ["a control outside the menu", "button.account-trigger", false],
  ])("does not move focus back to the switcher when a retry finishes after focus moves to %s", async (_name, selector, staysOpen) => {
    const retry = Promise.withResolvers<Response>();
    let calls = 0;
    mockApi((path) => {
      if (path === listPath) return ++calls <= 2 ? new Response(null, { status: 500 }) : retry.promise;
      return standard()(path);
    });
    await visit("/c/sunday-table/members");
    await open();
    const again = element("#community-switcher-menu button", HTMLButtonElement);
    await interact(() => {
      again.focus();
      again.click();
    });
    const next = element(selector, HTMLElement);
    await interact(() => next.focus());
    await interact(() => retry.resolve(Response.json(all)));
    expect(Boolean(menu())).toBe(staysOpen);
    expect(document.activeElement === next).toBe(true);
  });

  it("shows the list without counts or replies when the overview fails", async () => {
    mockApi((path) => path === overviewPath ? new Response(null, { status: 500 }) : standard()(path));
    await visit("/c/sunday-table/members");
    await open();
    expect(rows()).toHaveLength(3);
    expect(container.querySelector(".unread-count")).toBeNull();
    expect(menu()?.textContent).not.toContain("needed");
    expect(container.querySelector('#community-switcher-menu [role="alert"]')).toBeNull();
  });

  it("closes on Escape and returns focus to the button", async () => {
    mockApi(standard());
    await visit("/c/sunday-table/members");
    await open();
    const row = rows()[1];
    if (!(row instanceof HTMLAnchorElement)) throw new Error("Missing row link");
    row.focus();
    await interact(() => {
      row.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(menu()).toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger());
  });

  it("closes on an outside press", async () => {
    mockApi(standard());
    await visit("/c/sunday-table/members");
    await open();
    await interact(() => {
      element("h1", HTMLElement).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(menu()).toBeNull();
  });

  describe("on a phone", () => {
    let phone: boolean;
    const changes = new Set<() => void>();
    const resize = (next: boolean) => interact(() => {
      phone = next;
      for (const notify of changes) notify();
    });
    beforeEach(() => {
      phone = true;
      changes.clear();
      vi.stubGlobal("matchMedia", (query: string) => ({
        get matches() { return phone && query === "(max-width: 620px)"; },
        addEventListener: (_type: string, notify: () => void) => changes.add(notify),
        removeEventListener: (_type: string, notify: () => void) => changes.delete(notify),
      }));
    });
    const sheet = () => container.querySelector<HTMLDialogElement>("dialog#community-switcher-menu");

    it("keeps the other-community unread cue through a list failure and clears it when overview refresh fails", async () => {
      let overviewReads = 0;
      const refresh = Promise.withResolvers<Response>();
      mockApi((path) => {
        if (path === listPath) return new Response(null, { status: 500 });
        if (path === overviewPath) {
          if (++overviewReads === 2) return refresh.promise;
          if (overviewReads > 2) return new Response(null, { status: 500 });
        }
        return standard([waiting(grove, { unread: 3 })])(path);
      });
      await visit("/c/sunday-table/members");
      const description = () => document.getElementById(trigger().getAttribute("aria-describedby") ?? "")?.textContent;
      expect(description()).toBe("Unread items in another community");
      await open();
      expect(description()).toBe("Unread items in another community");
      await interact(() => refresh.resolve(Response.json([waiting(grove, { unread: 3 })])));
      const tryAgain = Array.from(sheet()?.querySelectorAll("button") ?? []).find((button) => button.textContent === "Try again");
      expect(tryAgain).toBeDefined();
      await interact(() => tryAgain?.click());
      expect(description()).toBeUndefined();
    });

    it("hands off from More to the same choices and restores focus to More", async () => {
      const fetcher = mockApi(standard());
      await visit("/c/sunday-table/members");
      const more = element(".community-mobile-nav > button", HTMLButtonElement);
      await interact(() => more.click());
      const switchButton = Array.from(container.querySelectorAll("#community-more button"))
        .find((button) => button.textContent?.includes("Switch Community"));
      expect(switchButton).toBeInstanceOf(HTMLButtonElement);
      await interact(() => { if (switchButton instanceof HTMLButtonElement) switchButton.click(); });
      expect(container.querySelector("#community-more")).toBeNull();
      expect(rows()).toHaveLength(3);
      expect(requests(fetcher, listPath)).toHaveLength(2);
      expect(more.getAttribute("aria-expanded")).toBe("false");
      await interact(() => { sheet()?.dispatchEvent(new Event("cancel", { cancelable: true })); });
      expect(sheet()).toBeNull();
      expect(document.activeElement).toBe(more);
    });

    it("is a sheet in the platform's palette, with the same choices", async () => {
      mockApi(standard([waiting(grove, { unread: 3 })]));
      await visit("/c/sunday-table/members");
      await open();
      expect(sheet()?.open).toBe(true);
      expect(sheet()?.closest("[data-theme]")?.getAttribute("data-theme")).toBe("grove");
      expect(rows().map((row) => row.getAttribute("aria-label"))).toEqual(["Sunday Table", "Morning Grove, 3 unread", "Quiet Hollow"]);
      expect(container.querySelectorAll("#community-switcher-menu .community-switcher-links a")).toHaveLength(3);
    });

    it("closes on Escape with focus back on the button, and when a community is chosen", async () => {
      mockApi(standard());
      const app = await visit("/c/sunday-table/members");
      await open();
      await interact(() => { sheet()?.dispatchEvent(new Event("cancel", { cancelable: true })); });
      expect(sheet()).toBeNull();
      expect(document.activeElement).toBe(trigger());
      await open();
      const target = rows()[1];
      if (!(target instanceof HTMLAnchorElement)) throw new Error("Missing row link");
      await interact(() => target.click());
      await act(() => Promise.resolve());
      expect(app.state.location.pathname).toBe("/c/morning-grove/members");
      expect(container.querySelector("dialog")).toBeNull();
    });

    it("leaves nothing open when the screen becomes wider, or narrow again", async () => {
      mockApi(standard());
      await visit("/c/sunday-table/members");
      await open();
      await resize(false);
      expect(menu()).toBeNull();
      await open();
      expect(menu()?.matches("div.menu-popover")).toBe(true);
      await resize(true);
      expect(menu()).toBeNull();
    });

    it("keeps focus in the sheet when a retry loads the list", async () => {
      let calls = 0;
      mockApi((path) => path === listPath && ++calls <= 2 ? new Response(null, { status: 500 }) : standard()(path));
      await visit("/c/sunday-table/members");
      await open();
      const again = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent === "Try again");
      await interact(() => {
        again?.focus();
        again?.click();
      });
      await act(() => Promise.resolve());
      expect(rows()).toHaveLength(3);
      expect(sheet()?.contains(document.activeElement)).toBe(true);
    });
  });

  it("explains an account with no communities and keeps the links", async () => {
    mockApi(() => Response.json([]));
    await visit("/communities");
    await open();
    expect(rows()).toHaveLength(0);
    expect(container.querySelector("#community-switcher-menu .hint")?.textContent).toBe("No communities yet.");
    expect(container.querySelectorAll("#community-switcher-menu .community-switcher-links a")).toHaveLength(3);
  });

  it("stops loading when the menu closes", async () => {
    const signals: Array<AbortSignal | null | undefined> = [];
    mockApi((path, options) => {
      if (path === listPath || path === overviewPath) {
        signals.push(options?.signal);
        return new Promise<Response>(() => undefined);
      }
      return standard()(path);
    });
    await visit("/c/sunday-table/members");
    expect(signals.map((signal) => signal?.aborted)).toEqual([false, false]);
    await interact(() => trigger().click());
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true, false, false]);
    await interact(() => trigger().click());
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true, true, true]);
  });

  it("starts afresh for a different account, never showing the previous account's communities", async () => {
    const next = Promise.withResolvers<Community[]>();
    let lists = 0;
    mockApi((path) => {
      if (path === listPath) return ++lists <= 2 ? Response.json([sunday, grove]) : next.promise.then((list) => Response.json(list));
      return Response.json([]);
    });
    let signIn: (email: string) => void = () => undefined;
    function Harness() {
      const [email, setEmail] = useState("first@example.test");
      signIn = setEmail;
      return <CommunitySwitcherProvider accountId={email} current={undefined}><CommunitySwitcher current={undefined} /></CommunitySwitcherProvider>;
    }
    const base = createRootRoute({ component: Harness });
    const app = createRouter({ routeTree: base, history: createMemoryHistory({ initialEntries: ["/"] }) });
    await interact(() => root.render(<RouterProvider router={app} />));
    await open();
    expect(rows().map((row) => row.querySelector(".community-switcher-row-name")?.textContent)).toEqual(["Sunday Table", "Morning Grove"]);
    await interact(() => trigger().click());
    await interact(() => signIn("second@example.test"));
    expect(menu()).toBeNull();
    await interact(() => trigger().click());
    expect(container.textContent).not.toContain("Sunday Table");
    expect(container.textContent).not.toContain("Morning Grove");
    expect(container.querySelector("#community-switcher-menu [role=status]")?.textContent).toBe("Loading communities");
    await interact(() => next.resolve([hollow]));
    await act(() => Promise.resolve());
    expect(rows().map((row) => row.querySelector(".community-switcher-row-name")?.textContent)).toEqual(["Quiet Hollow"]);
  });
});
