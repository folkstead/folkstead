import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Locator, Page, Route } from "@playwright/test";
import { z } from "zod";
import { chatMessageSchema } from "../../../libs/contracts/src/chat.js";
import { meetupSeriesProposalPreviewSchema, meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { memberAccessListSchema } from "#members/contracts";
import { createCommunityWithApi, inviteWithApi, joinWithApi, openMore, signUp, waitForAnimations, waitForRouteToSettle } from "./fixtures.js";

/** The pages with nothing above them. Every other page must name its parent, so one added later without a parent fails here. */
const placePages = [
  "/c/$slug/home", "/c/$slug/meetups", "/c/$slug/conversations", "/c/$slug/members", "/c/$slug/profile", "/c/$slug/profile/view", "/c/$slug/admin",
  // Chat's feeds share the place bar above Chat's own header.
  "/c/$slug/chat", "/c/$slug/chat/announcements", "/c/$slug/chat/messages",
];
const brandPages = ["/communities", "/invitations/$token", "/dev/demo", "/dev/inbox"];
const signedOutPages = ["/sign-in", "/sign-up", "/forgot-password", "/reset-password", "/terms", "/privacy", "/account-deletion"];
/** Addresses that show no page of their own. */
const redirects = ["/", "/staff", "/c/$slug/welcome", "/c/$slug/invitations", "/c/$slug/settings/profile-dates"];
/** The frame around a community's pages. Nothing links to it, and it draws the place bar with no page inside. */
const frames = ["/c/$slug"];
const loadedMeetupTitle = "Confirmed garden walk";
const pagesWithTrays = [
  "/c/$slug/meetups", "/c/$slug/meetups/new", "/c/$slug/meetups/$meetupId/edit",
  "/c/$slug/meetups/quick-invites", "/c/$slug/meetups/quick-invites/new",
  "/c/$slug/meetups/ideas", "/c/$slug/meetups/ideas/new", "/c/$slug/conversations",
];

/** Every route the running app has. */
async function routePaths(page: Page) {
  return z.string().array().min(1).parse(await page.evaluate(() => {
    const router: unknown = Reflect.get(window, "__TSR_ROUTER__");
    const routes: unknown = typeof router === "object" && router !== null ? Reflect.get(router, "routesByPath") : undefined;
    return typeof routes === "object" && routes !== null ? Object.keys(routes) : [];
  })).map((path) => path.replace(/(.)\/$/, "$1"));
}

/** What a phone's bar offers, and anything that would scroll sideways, repeat the way back, or be hard to tap. */
async function inspect(page: Page) {
  await waitForRouteToSettle(page);
  const heading = page.locator("main h1");
  await expect(heading).toHaveCount(1);
  const title = await heading.textContent();
  await waitForAnimations(page.locator("header.topbar"));
  return {
    shown: title !== "This page is unavailable." && title !== "We couldn’t load this page.",
    ...await page.evaluate(() => {
      const visible = (selector: string) => [...document.querySelectorAll(selector)].filter((element) => element.getClientRects().length > 0);
      const bar = document.querySelector("header.topbar");
      const bottomBar = document.querySelector(".community-mobile-nav")?.getBoundingClientRect();
      const tray = visible("main .tray");
      const ways: Record<string, string> = { ".topbar-back": "back", ".community-switcher-trigger": "community", ".brand": "brand" };
      return {
        waysOut: Object.entries(ways).flatMap(([selector, name]) => visible("header " + selector).map(() => name)),
        backInPage: visible("main .back-link").length,
        height: bar?.getBoundingClientRect().height,
        singleFeature: visible("main .featured-surface").length <= 1,
        singleTray: tray.length <= 1,
        trayClearsBar: tray.every((element) => {
          const box = element.getBoundingClientRect();
          return box.top >= (bar?.getBoundingClientRect().bottom ?? 0)
            && box.bottom <= (bottomBar?.top ?? window.innerHeight)
            && box.left >= 0 && box.right <= window.innerWidth;
        }),
        small: visible("header.topbar :is(a, button), .community-mobile-nav :is(a, button), .chat-feeds a, .tray :is(a, button)").filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width < 43.9 || box.height < 43.9;
        }).map((element) => element.getAttribute("aria-label") ?? element.textContent),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    }),
  };
}

/** StrictMode may cancel the first read and start another. Hold all reads until the loading assertion finishes. */
async function openWithLoadedMeetup(page: Page, address: string, api: string, meetup: Locator) {
  const release = Promise.withResolvers<void>();
  const hold = async (route: Route) => {
    await release.promise;
    await route.fallback();
  };
  await page.route(api, hold);
  const requested = page.waitForRequest(api, { timeout: 10_000 });
  const opening = page.goto(address);
  try {
    await requested;
    await expect(meetup).toHaveCount(0);
  } finally {
    release.resolve();
    await opening;
  }
  await expect(meetup).toBeVisible();
  await page.unroute(api, hold);
}

const sound = (wayOut: "back" | "community" | "brand") => ({
  shown: true, waysOut: [wayOut], backInPage: 0, height: 52, singleFeature: true, singleTray: true, trayClearsBar: true, small: [], overflow: 0,
});

test("at 320px every page fits with one title, one way out, and room for its actions", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/sign-in");
  const paths = await routePaths(page);
  for (const path of signedOutPages) {
    await page.goto(path);
    expect(await inspect(page), path).toEqual(sound("brand"));
  }

  const [alderContext, birchContext] = [await browser.newContext(), await browser.newContext()];
  try {
    const [alder, birch] = [await alderContext.newPage(), await birchContext.newPage()];
    // The owner is also on the staff, so the staff pages load.
    await signUp(page, "page-bars-staff@example.test");
    const community = await createCommunityWithApi(page, "Page Bars Neighborhood Gardening Society", "Bars owner");
    for (const [member, name] of [[alder, "Alder"], [birch, "Birch"]] as const) {
      const email = `page-bars-${name.toLowerCase()}@example.test`;
      await signUp(member, email);
      await joinWithApi(member, await inviteWithApi(page, community.id, email), name);
    }
    const api = `/api/communities/${community.id}`;
    const write = async (from: Page, path: string, data: object, method: "post" | "put" = "post"): Promise<unknown> => {
      const response = await from.request[method](api + path, { headers: { origin: new URL(page.url()).origin, "idempotency-key": randomUUID() }, data });
      expect(response.status(), path).toBeLessThan(300);
      return response.status() === 204 ? undefined : response.json();
    };
    const id = (created: unknown) => meetupWriteResultSchema.parse(created).id;
    const report = async (author: Page, reporter: Page) => {
      const message = chatMessageSchema.parse(await write(author, "/chat/community/messages", { body: "A message to look at." }));
      return id(await write(reporter, `/chat/community/messages/${message.id}/reports`, { expectedMessageVersion: message.version }));
    };

    // These two are off in a new community, and their pages are unavailable until they are on.
    for (const feature of ["daily-tip", "celebrations"]) {
      const response = await page.request.patch(`${api}/features/${feature}`, { headers: { origin: new URL(page.url()).origin }, data: { mode: "on", expectedMode: "off" } });
      expect(response.status(), feature).toBeLessThan(300);
    }

    const when = { planningZone: "America/New_York", durationMinutes: 60, mode: "in-person" };
    const meetup = { ...when, title: "Garden walk", localStart: "2040-01-15T15:00", utcOffsetMinutes: -300, location: "Garden gate" };
    const series = { ...meetup, title: "Weekly walk", frequency: "weekly", endDate: "2040-02-12" };
    const { revision } = meetupSeriesProposalPreviewSchema.parse(await write(page, "/meetups/series/preview", series));
    const occurrence = id(await write(page, "/meetups/series", { ...series, revision }));
    const { seriesId } = z.object({ seriesId: z.uuid() }).parse(await (await page.request.get(`${api}/meetups/${occurrence}`)).json());
    const confirmed = id(await write(page, "/meetups", { ...meetup, title: loadedMeetupTitle }));
    await write(page, `/meetups/${confirmed}/confirm`, { expectedVersion: 1 });
    const pageId = randomUUID();
    await write(page, "/settings/pages", { revision: 0, pages: [{ id: pageId, title: "House rules", body: "Close the gate." }] }, "put");
    const roster = memberAccessListSchema.parse(await (await page.request.get(`${api}/members/access`)).json());
    const membershipId = roster.members.find(({ displayName }) => displayName === "Alder")?.membershipId;
    const ids = {
      $meetupId: id(await write(page, "/meetups", meetup)),
      $seriesId: seriesId,
      $ballotId: id(await write(page, "/meetup-ballots", { ...when, title: "Garden supper", description: "",
        options: [{ localStart: "2040-01-15T15:00", utcOffsetMinutes: -300 }, { localStart: "2040-01-16T15:00", utcOffsetMinutes: -300 }] })),
      $ideaId: id(await write(page, "/activity-ideas", { title: "Seed swap", description: "" })),
      $inviteId: id(await write(page, "/meetups/quick-invites", { title: "Coffee", startAt: new Date(Date.now() + 3_600_000).toISOString(), mode: "in-person", place: "Patio", address: "" })),
      $threadId: id(await write(page, "/threads", { title: "Tool library", body: "What should we lend?" })),
      $membershipId: membershipId,
      $conversationId: id(await write(page, "/direct-messages", { memberId: membershipId })),
      $pageId: pageId,
      $featureId: "discussions",
      $communityId: community.id,
      $token: new URL(await inviteWithApi(page, community.id, "page-bars-guest@example.test")).pathname.split("/").at(-1),
    };
    // Reports about the only owner go to the staff, and the others to the community's admins.
    const reports = { staff: await report(page, alder), community: await report(alder, birch) };

    for (const path of paths) {
      if ([...signedOutPages, ...redirects, ...frames].includes(path)) continue;
      const address = Object.entries(ids).reduce((address, [param, value]) => address.replace(param, value ?? "missing"), path)
        .replace("$slug", community.slug).replace("$reportId", path.startsWith("/staff") ? reports.staff : reports.community);
      expect(address, "every route parameter has real data here").not.toContain("$");
      await test.step(path, async () => {
        if (path === "/c/$slug/home") await openWithLoadedMeetup(page, address, `**${api}/home`,
          page.getByRole("heading", { name: loadedMeetupTitle, exact: true }));
        else if (path === "/communities/dashboard") {
          const agenda = page.locator(".dashboard-week");
          await openWithLoadedMeetup(page, address, "**/api/me/communities/dashboard",
            agenda.locator(`.agenda a[href="/c/${community.slug}/meetups/${confirmed}"]`));
          await expect(agenda.getByRole("button")).toHaveCount(0);
        } else await page.goto(address);
        if (pagesWithTrays.includes(path)) await expect(page.locator("main .tray")).toBeVisible();
        if (path === "/c/$slug/meetups/$meetupId") {
          const tray = page.getByRole("region", { name: "Confirm meetup", exact: true });
          await expect(tray.getByRole("button", { name: "Confirm meetup", exact: true })).toBeVisible();
        }
        const wayOut = placePages.includes(path) ? "community" : brandPages.includes(path) ? "brand" : "back";
        expect.soft(await inspect(page), path).toEqual(sound(wayOut));
      });
    }
    await alder.setViewportSize({ width: 320, height: 700 });
    const otherCommunity = await createCommunityWithApi(page, "Page Bars Second Garden", "Second bars owner");
    await joinWithApi(alder, await inviteWithApi(page, otherCommunity.id, "page-bars-alder@example.test"), "Alder in the second garden");
    await test.step("a member's Meetup reply tray", async () => {
      await alder.goto(`/c/${community.slug}/meetups/${ids.$meetupId}`);
      const reply = alder.getByRole("region", { name: "Your reply", exact: true });
      for (const name of ["Yes", "Maybe", "No"]) await expect(reply.getByRole("button", { name, exact: true })).toBeVisible();
      expect(await inspect(alder)).toEqual(sound("back"));
      const more = await openMore(alder);
      await more.getByRole("button", { name: "Switch Community", exact: true }).click();
      const switcher = alder.getByRole("dialog", { name: "Your Communities", exact: true });
      await expect(more).toHaveCount(0);
      const currentCommunity = switcher.getByRole("link", { name: community.name });
      await expect(currentCommunity).toHaveAttribute("aria-current", "true");
      await expect(currentCommunity).toHaveAttribute("href", `/c/${community.slug}/meetups`);
      await alder.keyboard.press("Escape");
      await expect(alder.getByRole("button", { name: "More", exact: true })).toBeFocused();
      await expect(reply).toBeVisible();
      await expect(alder.getByRole("link", { name: "Back to Meetups", exact: true })).toBeVisible();
      await (await openMore(alder)).getByRole("button", { name: "Switch Community", exact: true }).click();
      await switcher.getByRole("link", { name: otherCommunity.name }).click();
      await expect(alder).toHaveURL(new RegExp(`/c/${otherCommunity.slug}/meetups$`));
      await expect(switcher).toHaveCount(0);
      await expect(alder.getByRole("heading", { name: "Meetups", level: 1, exact: true })).toBeVisible();
    });
    await test.step("a member's ballot save tray", async () => {
      await alder.goto(`/c/${community.slug}/meetups/ballots/${ids.$ballotId}`);
      const vote = alder.getByRole("region", { name: "Save your times", exact: true });
      await expect(vote.getByRole("button", { name: "Save my times", exact: true })).toBeVisible();
      expect(await inspect(alder)).toEqual(sound("back"));
    });
  } finally {
    await Promise.all([alderContext.close(), birchContext.close()]);
  }
});

test("Meetup planning links and create trays leave room on a short phone", async ({ page, browser }) => {
  await signUp(page, "page-bars-planning-owner@example.test");
  const community = await createCommunityWithApi(page, "Page Bars Planning", "Planning owner");
  const api = `/api/communities/${community.id}`;
  const headers = { origin: new URL(page.url()).origin };
  const schedule = { planningZone: "America/New_York", durationMinutes: 60, mode: "in-person" };
  const first = { localStart: "2040-01-15T15:00", utcOffsetMinutes: -300 };
  const proposal = await page.request.post(api + "/meetups", {
    headers: { ...headers, "idempotency-key": randomUUID() },
    data: { ...schedule, ...first, title: "Garden walk", location: "Garden gate" },
  });
  expect(proposal.status()).toBe(201);
  const { id: meetupId } = meetupWriteResultSchema.parse(await proposal.json());
  const ballot = await page.request.post(api + "/meetup-ballots", {
    headers: { ...headers, "idempotency-key": randomUUID() },
    data: { ...schedule, title: "Garden supper", description: "", options: [first, { ...first, localStart: "2040-01-16T15:00" }] },
  });
  expect(ballot.status()).toBe(201);

  const alder = await browser.newPage();
  try {
    const email = "page-bars-planning-member@example.test";
    await signUp(alder, email);
    await joinWithApi(alder, await inviteWithApi(page, community.id, email), "Alder");
    const root = `/c/${community.slug}`;
    const meetups = root + "/meetups";
    await alder.setViewportSize({ width: 320, height: 400 });
    // Opening the live stream refreshes the ballots. Hold it so only the explicit retry clears the error.
    await alder.route(`**${api}/events`, () => undefined);
    let ballotsFail = true;
    await alder.route(`**${api}/meetup-ballots`, (route) => ballotsFail
      ? route.fulfill({ status: 500 })
      : route.continue());
    await alder.goto(meetups);
    const tray = alder.getByRole("region", { name: "Propose a meetup" });
    const create = tray.getByRole("link", { name: "Propose a meetup" });
    const planning = alder.getByRole("navigation", { name: "Plan a meetup" });
    for (const [label, path] of [["Quick Invites", "quick-invites"], ["Find a Time", "find-a-time"], ["Activity Ideas", "ideas"]] as const) {
      await expect(planning.getByRole("link", { name: label, exact: true })).toHaveAttribute("href", `${meetups}/${path}`);
    }
    await expect(create).toHaveAttribute("href", meetups + "/new");
    await alder.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await alder.addStyleTag({ content: ".community-mobile-nav { padding-bottom: 34px; }" });
    for (const width of [320, 390]) {
      await alder.setViewportSize({ width, height: 400 });
      expect(await planning.evaluate((nav) => nav.scrollWidth <= nav.clientWidth)).toBe(true);
      expect(await alder.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    const expectCreateTray = async (name: string) => {
      const action = alder.getByRole("region", { name, exact: true });
      await expect(action).toHaveCSS("position", "fixed");
      await expect.poll(() => action.evaluate((element) => {
        const button = element.querySelector(".button");
        const nav = document.querySelector(".community-mobile-nav");
        const box = element.getBoundingClientRect();
        return !!button && !!nav && box.bottom < nav.getBoundingClientRect().top
          && box.left < 20 && box.right > document.documentElement.clientWidth - 20
          && button.getBoundingClientRect().width >= element.clientWidth - 32
          && parseFloat(document.documentElement.style.getPropertyValue("--tray-height")) === box.height;
      })).toBe(true);
    };
    await expectCreateTray("Propose a meetup");
    await alder.evaluate(() => { document.documentElement.style.removeProperty("font-size"); });
    const retry = alder.getByRole("button", { name: "Try again", exact: true });
    await retry.focus();
    await expect(retry).toBeFocused();
    ballotsFail = false;
    await retry.press("Enter", { timeout: 5_000 });
    await expect(alder.getByRole("region", { name: "Needs Your Reply" })).toBeVisible();
    const choice = alder.getByRole("link", { name: /Garden supper.*Choose/ });
    await expect(choice).toBeVisible();
    const refresh = alder.getByRole("button", { name: "Refresh", exact: true });
    // Start with the last control behind the tray. Moving focus must bring it clear.
    const wasCovered = await refresh.evaluate((element) => {
      const top = document.querySelector("main .tray")?.getBoundingClientRect().top ?? 0;
      window.scrollBy(0, element.getBoundingClientRect().top - top - 5);
      if (!(element instanceof HTMLElement)) throw new Error("Expected a focusable refresh control");
      const covered = element.getBoundingClientRect().bottom > top;
      element.focus({ preventScroll: true });
      return covered;
    });
    expect(wasCovered).toBe(true);
    await expect(refresh).toBeFocused();
    await expect.poll(async () => {
      const [control, action] = await Promise.all([refresh.boundingBox(), tray.boundingBox()]);
      return !!control && !!action && control.y + control.height <= action.y;
    }).toBe(true);
    await alder.getByRole("link", { name: "Past", exact: true }).click();
    await expect(create).toHaveCount(0);
    for (const [path, name] of [["meetups/quick-invites", "Create a quick invite"],
      ["meetups/ideas", "Create an activity idea"], ["conversations", "Start a Discussion"]] as const) {
      await alder.goto(`${root}/${path}`);
      await alder.addStyleTag({ content: ".community-mobile-nav { padding-bottom: 34px; }" });
      await expectCreateTray(name);
    }
    await alder.setViewportSize({ width: 1280, height: 720 });
    await alder.goto(meetups);
    await expect(alder.getByRole("link", { name: "Propose a meetup", exact: true })).toBeVisible();
    await expect(tray).toHaveCount(0);
    const off = await page.request.patch(`${api}/features/find-a-time`, {
      headers, data: { mode: "off", expectedMode: "on" },
    });
    expect(off.ok()).toBe(true);
    await alder.reload();
    await expect(planning.getByRole("link")).toHaveCount(2);
    await expect(planning.getByRole("link", { name: "Quick Invites" })).toBeVisible();
    await expect(planning.getByRole("link", { name: "Activity Ideas" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 400 });
    await page.goto(meetups);
    await expect(page.locator(`.agenda a[href="${meetups}/${meetupId}"]`)).toContainText("Organizing");
  } finally {
    await alder.close();
  }
});
