import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import type { MutableRefObject } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { BarActions } from "./bar-actions";
import { container, element, first, home, interact, meetupApi, meetupFixture, meetupId, mockApi, root, second, visit, visitAnother } from "./journey-harness";
import { router } from "./router";

/* The phone's bars, on the real routes. Wider screens' bar is covered by the journeys that open each page. */

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 620px)", addEventListener: () => undefined, removeEventListener: () => undefined }));
});

const bar = () => element("header.topbar", HTMLElement);
const back = () => container.querySelector<HTMLElement>(".topbar-back");
const account = () => container.querySelector<HTMLButtonElement>('header button[aria-label="Account menu"]');
const main = () => container.querySelector("main")?.textContent ?? "";

/** Answers for two communities, with every other request left to `rest`. */
function communities(rest: (path: string) => Response | Promise<Response> = () => Response.json(home())) {
  return mockApi((path) => {
    for (const community of [first, second]) {
      if (path === "/api/communities/" + community.slug) return Response.json(community);
    }
    return rest(path);
  });
}

it("shows only the community and the member's initials on a main page", async () => {
  communities();
  await visit("/c/sunday-table/home");
  expect(bar().dataset.bar).toBe("place");
  expect(bar().dataset.theme).toBe("clay");
  expect(container.querySelector("header .community-switcher-name")?.textContent).toBe("Sunday Table");
  expect(account()?.textContent).toBe("NT");
  expect(bar().querySelectorAll("button")).toHaveLength(2);
  expect(container.querySelector("header a, header .topbar-title")).toBeNull();
});

it("puts Search Messages between the community and the account on Chat, and takes it away with the page", async () => {
  vi.stubGlobal("EventSource", class { close() {} addEventListener() {} });
  communities((path) => {
    if (path.includes("/chat/community/messages")) return Response.json({
      items: [], hasOlder: false, hasNewer: false, changeCursor: 0, feedHead: 0, viewerMembershipId: first.id, readSequence: 0, firstUnreadSequence: null, unreadCount: 0,
    });
    return path.endsWith("/home") ? Response.json(home()) : Response.json({ items: [], nextCursor: null, changeCursor: 0 });
  });
  const app = await visit("/c/sunday-table/chat");
  expect(bar().dataset.bar).toBe("place");
  const controls = [...bar().querySelectorAll("button, a")].map((item) => item.getAttribute("aria-label"));
  expect(controls).toEqual([expect.stringContaining("switch community"), "Search Messages", "Account menu"]);
  expect(element('header a[aria-label="Search Messages"]', HTMLAnchorElement).getAttribute("href")).toBe("/c/sunday-table/chat/search");
  // One Search on the page: the phone's panel header leaves it to the bar.
  expect(container.querySelectorAll('[aria-label="Search Messages"]')).toHaveLength(1);
  await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: "sunday-table" } }); });
  expect(container.querySelector('[aria-label="Search Messages"]')).toBeNull();
});

it("shows only the way back and the page's action on a deeper page", async () => {
  // A member who can neither edit nor cancel the Meetup has only Refresh.
  const fetcher = communities((path) => Response.json(path === meetupApi ? { ...meetupFixture, canEdit: false, canCancel: false } : []));
  await visit("/c/sunday-table/meetups/" + meetupId);
  expect(bar().dataset.bar).toBe("detail");
  expect(back()?.textContent).toBe("Meetups");
  expect(back()?.getAttribute("aria-label")).toBe("Back to Meetups");
  expect(account()).toBeNull();
  expect(container.querySelector("header .community-switcher")).toBeNull();
  expect(container.querySelector("main .back-link, main .page-header-actions")).toBeNull();
  const reads = () => fetcher.mock.calls.filter(([path]) => path === meetupApi).length;
  const before = reads();
  await interact(() => element('header button[aria-label="Refresh"]', HTMLButtonElement).click());
  expect(reads()).toBe(before + 1);
  expect(container.querySelector("header .topbar-title")?.getAttribute("aria-hidden")).toBe("true");
});

it("waits for a visible place bar and keeps the switching hint after a refetch", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  let pending = true;
  const claim = Promise.withResolvers<Response>();
  const path = `/api/me/communities/${first.id}/switching-prompt`;
  const fetcher = mockApi((url) => {
    if (url === path) {
      pending = false;
      return claim.promise;
    }
    if (url === "/api/communities/" + first.slug) return Response.json({ ...first, switchingPromptPending: pending || undefined });
    if (url === meetupApi) return Response.json(meetupFixture);
    return Response.json(home());
  });
  const claims = () => fetcher.mock.calls.filter(([url]) => url === path).length;
  const app = await visit("/c/sunday-table/meetups/" + meetupId);
  expect(bar().dataset.bar).toBe("detail");
  visibility.mockReturnValue("visible");
  await interact(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(claims()).toBe(0);

  visibility.mockReturnValue("hidden");
  await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: first.slug } }); });
  await vi.waitFor(() => expect(bar().dataset.bar).toBe("place"));
  expect(bar().dataset.bar).toBe("place");
  await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 0)); });
  expect(claims()).toBe(0);

  visibility.mockReturnValue("visible");
  await interact(() => document.dispatchEvent(new Event("visibilitychange")));
  await vi.waitFor(() => expect(claims()).toBe(1));
  const views = () => fetcher.mock.calls.filter(([url]) => url === "/api/communities/" + first.slug).length;
  const before = views();
  await interact(() => { void app.invalidate(); });
  await vi.waitFor(() => expect(views()).toBeGreaterThan(before));
  await interact(() => claim.resolve(Response.json({ show: true })));
  expect(container.querySelector(".toast")?.textContent).toContain("You’re now in Sunday Table.");
  await interact(() => { void app.invalidate(); });
  expect(container.querySelector(".toast")?.textContent).toContain("You’re now in Sunday Table.");
  expect(claims()).toBe(1);
});

it("shows the brand and a person, never initials, outside a community", async () => {
  mockApi(() => Response.json([first]));
  await visit("/communities");
  expect(bar().dataset.bar).toBe("brand");
  expect(container.querySelector("header .brand")?.textContent).toBe("folkstead");
  expect(account()?.querySelector("svg")).not.toBeNull();
  expect(account()?.textContent).toBe("");
});

it("leaves nothing of the last community in the bar after a switch or after signing out", async () => {
  communities((path) => path === meetupApi ? Response.json(meetupFixture) : Response.json(home()));
  const app = await visit("/c/sunday-table/meetups/" + meetupId);
  expect(container.querySelector("header .topbar-title")?.textContent).toBe(meetupFixture.title);
  await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: second.slug } }); });
  expect(bar().textContent).toBe("MMorning GroveNG");
  expect(bar().dataset.theme).toBe(second.theme);
  await interact(() => { void app.navigate({ to: "/sign-in" }); });
  expect(bar().dataset.bar).toBe("brand");
  expect(bar().dataset.theme).toBeUndefined();
  expect(bar().textContent).toBe("folkstead");
  expect(account()).toBeNull();
});

it("holds several actions in one More actions menu and returns focus to its button", async () => {
  mockApi(() => Response.json(null, { status: 500 }));
  const chosen = vi.fn();
  const refs: MutableRefObject<HTMLButtonElement | null> = { current: null };
  const actions = [
    { label: "Message", icon: "chat", onSelect: () => undefined },
    { label: "Block", icon: "block", onSelect: chosen, controlRef: refs },
  ] as const;
  const app = createRouter({ routeTree: createRootRoute({ component: () => <BarActions actions={actions} /> }), history: createMemoryHistory() });
  await interact(() => root.render(<RouterProvider router={app} />));
  const trigger = element('button[aria-label="More actions"]', HTMLButtonElement);
  expect(refs.current).toBe(trigger);
  act(() => trigger.click());
  const items = Array.from(container.querySelectorAll<HTMLButtonElement>("#page-actions-menu button"));
  expect(items.map((item) => item.textContent)).toEqual(["Message", "Block"]);
  act(() => items[1]?.click());
  expect(chosen).toHaveBeenCalledTimes(1);
  expect(container.querySelector("#page-actions-menu")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it("keeps an action's icon until its spinner is due", async () => {
  const app = createRouter({ routeTree: createRootRoute({ component: () => <BarActions actions={[{ label: "Refresh", icon: "refresh", pending: true, onSelect: () => undefined }]} /> }), history: createMemoryHistory() });
  await interact(() => root.render(<RouterProvider router={app} />));
  const refresh = element('button[aria-label="Refresh"]', HTMLButtonElement);
  expect(refresh.querySelector(":scope > svg")).not.toBeNull();
  // The stylesheet reveals every .button-spinner after --loading-delay.
  expect(refresh.querySelector(":scope > .button-spinner")).not.toBeNull();
});

it("drops the account settings return with the page it opened, even when the next page cannot be shown", async () => {
  let firstLoads = true;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return firstLoads ? Response.json(first) : Response.json(null, { status: 500 });
    if (path === "/api/communities/" + second.slug) return Response.json(second);
    if (path === "/api/account/usual-times") return Response.json({ slots: [], reminder: null });
    return path.endsWith("/threads/" + meetupId) ? Response.json(null, { status: 500 }) : Response.json(home());
  });
  const app = await visitAnother("/c/sunday-table/home");
  const openStep = async () => {
    await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: first.slug } }); });
    await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
    await interact(() => element('#account-menu a[href="/account/usual-times"]', HTMLAnchorElement).click());
    expect(back()?.getAttribute("aria-label")).toBe("Back to Home");
    expect(back()?.getAttribute("href")).toBe("/c/sunday-table/home");
  };
  const elsewhere = "/c/" + second.slug;
  for (const path of [elsewhere + "/nothing-here", elsewhere + "/conversations/" + meetupId]) {
    await openStep();
    await interact(() => { void app.navigate({ href: path }); });
    expect(back()?.getAttribute("aria-label"), path).toBe("Back to Home");
    expect(back()?.getAttribute("href"), path).toBe(elsewhere + "/home");
  }
  // A main page has no way back at all.
  await openStep();
  await interact(() => { void app.navigate({ href: elsewhere + "/home" }); });
  expect(back()).toBeNull();
  // The step itself fails before its community loads.
  await openStep();
  firstLoads = false;
  await interact(() => { void app.navigate({ to: "/c/$slug/profile", params: { slug: first.slug }, state: { setupReturn: { slug: first.slug } } }); });
  expect(main()).toContain("We couldn’t load this page.");
  expect(back()?.getAttribute("aria-label")).toBe("Back to Your Communities");
});

/*
 * Every route the app has, read from the router, so a page added later is checked too. Each fails in three ways, before and
 * after its community loads, and must still offer a way out that names nothing the page held.
 */
const routes = Object.keys(router.routesByPath).map((path) => path
  .replace("$slug", first.slug).replace("$token", "a-token").replace(/\$[A-Za-z]+/g, meetupId));
const failures = {
  unavailable: () => Response.json({ message: "Recipe exchange" }, { status: 404 }),
  failed: () => Response.json({ message: "Recipe exchange" }, { status: 500 }),
  offline: () => Promise.reject(new TypeError("Failed to fetch")),
};

it.each(Object.entries(failures))("offers a way out of every %s page without naming what was there", async (_kind, fail) => {
  for (const communityLoads of [false, true]) {
    for (const path of routes) {
      mockApi((request) => communityLoads && request === "/api/communities/" + first.slug ? Response.json(first) : fail());
      const app = await visitAnother(path);
      // The first visit also downloads the page's code, which takes real time on a busy machine.
      const deadline = Date.now() + 10_000;
      // The community's frame has no page of its own, so only its bar can show.
      const shown = path === "/c/" + first.slug ? "header :is(a, button)" : "main h1";
      for (let turn = 0; (turn < 50 && app.state.status === "pending") || (!container.querySelector(shown) && Date.now() < deadline); turn += 1) {
        await act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
      }
      const wayOut = back() ?? container.querySelector('header :is(.brand, .community-switcher-trigger)');
      expect(wayOut, path).not.toBeNull();
      if (!communityLoads) expect(container.textContent, path).not.toContain(first.name);
      expect(main(), path).not.toContain("Recipe exchange");
      const title = container.querySelector("main h1")?.textContent;
      if (title === "This page is unavailable." || title === "We couldn\u2019t load this page.") {
        const inCommunity = communityLoads && path.startsWith("/c/") && !path.endsWith("/home");
        expect(back()?.getAttribute("aria-label"), path).toBe(inCommunity ? "Back to Home" : "Back to Your Communities");
        expect(bar().textContent, path).toBe(inCommunity ? "Home" + title : "Your Communities" + title);
        expect(main(), path).not.toContain(first.name);
      }
    }
  }
}, 60_000);
