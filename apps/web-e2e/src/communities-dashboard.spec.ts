import { randomUUID } from "node:crypto";
import { expectSummaryLayout } from "./summary-layout.js";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { chatMessageSchema, chatReadPositionSchema } from "../../../libs/contracts/src/chat.js";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { memberAccessListSchema } from "#members/contracts";
import { backLink, createCommunity, createCommunityWithApi, goToYourCommunities, invite, inviteWithApi, join, joinWithApi, setFeature, signIn, signOut, signUp } from "./fixtures.js";

const dashboardPath = "/communities/dashboard";
const dashboardApi = "**/api/me/communities/dashboard";
const dashboardRequestUrl = "/api/me/communities/dashboard";
const hideTab = () => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
};
const showTab = () => {
  Reflect.deleteProperty(document, "visibilityState");
  document.dispatchEvent(new Event("visibilitychange"));
};
const schedule = { localStart: "2040-01-15T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
  durationMinutes: 60, mode: "in-person", location: "Private garden gate" };

async function propose(page: Page, communityName: string, title: string, hybrid = false) {
  const response = await page.request.get("/api/me/communities");
  const community = communitiesSchema.parse(await response.json()).find(({ name }) => name === communityName);
  if (!community) throw new Error("Expected dashboard fixture community");
  const communityPath = `/api/communities/${community.id}`;
  const origin = new URL(page.url()).origin;
  const headers = () => ({ origin, "idempotency-key": randomUUID() });
  const created = await page.request.post(`${communityPath}/meetups`, { headers: headers(), data: { ...schedule, title, ...(hybrid && { mode: "hybrid", meetingUrl: "https://example.test/join" }) } });
  expect(created.status()).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await created.json());
  return { id, path: `${communityPath}/meetups/${id}`, communityPath, slug: community.slug, headers };
}

/** Find a Meetup's detail link by the title text. */
function meetupRow(section: Locator, title: string) {
  return section.getByRole("link").filter({ has: section.page().getByText(title, { exact: true }) });
}

/**
 * The URLs of the requests to the dashboard API that the page makes from now on and lets finish. Development mounts the page
 * twice (StrictMode), and the first request is cancelled, so a cancelled request is not counted.
 */
function recordDashboardRequests(page: Page) {
  const urls: string[] = [];
  page.on("requestfinished", (request) => {
    if (request.url().includes(dashboardRequestUrl)) urls.push(new URL(request.url()).pathname);
  });
  return urls;
}

async function holdNextDashboardResponse(page: Page, path = dashboardApi) {
  const release = Promise.withResolvers<void>();
  const captured = Promise.withResolvers<void>();
  const completed = Promise.withResolvers<void>();
  await page.route(path, async (route) => {
    try {
      const saved = await route.fetch();
      expect(saved.ok()).toBe(true);
      captured.resolve();
      await release.promise;
      if (!route.request().failure()) await route.fulfill({ response: saved });
    } finally {
      completed.resolve();
    }
  }, { times: 1 });
  return { release: release.resolve, captured: captured.promise, completed: completed.promise };
}

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Tokyo" });

test("changes and removes a confirmed reply from a chip separate from the agenda link", async ({ page, browser }) => {
  // The journey creates two sessions and checks several writes against the live API.
  test.setTimeout(120_000);
  await signUp(page, "agenda-host@example.test");
  const community = await createCommunityWithApi(page, "Agenda Garden", "Olive");
  const meeting = await propose(page, community.name, "Garden walk");
  const invitation = await inviteWithApi(page, community.id, "agenda-member@example.test");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await context.newPage();
    await signUp(member, "agenda-member@example.test");
    await joinWithApi(member, invitation, "Mae");
    const read = async () => meetupDetailSchema.parse(await (await member.request.get(meeting.path)).json());
    const origin = new URL(member.url()).origin;
    expect((await member.request.put(meeting.path + "/rsvp", {
      headers: { origin, "idempotency-key": randomUUID() },
      data: { answer: "yes", participationMode: "in-person", declineReason: null, proposalRevision: 1, expectedRsvpVersion: 0 },
    })).status()).toBe(200);
    expect((await page.request.post(meeting.path + "/confirm", {
      headers: meeting.headers(), data: { expectedVersion: 1 },
    })).status()).toBe(200);

    await member.goto(dashboardPath);
    const section = member.getByRole("region", { name: "Your Week" });
    const link = meetupRow(section, "Garden walk");
    const chip = section.getByRole("button", { name: /^Change reply for Garden walk/ });
    const dialog = member.getByRole("dialog");
    await expect(link).toHaveAttribute("href", `/c/${community.slug}/meetups/${meeting.id}`);
    await expect(link.getByRole("button")).toHaveCount(0);
    await expect(chip).toHaveAccessibleName("Change reply for Garden walk (Going)");
    let opening = true;
    let openingRefreshes = 0;
    await member.route(dashboardApi, async (route) => {
      if (!opening) return route.fallback();
      openingRefreshes += 1;
      await route.fulfill({ status: 503 });
    });
    await chip.click();
    await expect(dialog).toHaveAccessibleName("Change Your Reply");
    await expect(dialog.getByRole("group").getByRole("button")).toHaveText(["Yes", "Maybe", "No", "Remove my reply"]);

    let interceptNextSave = true;
    let failNextRead = false;
    let cancelBeforeWrite = false;
    await member.route("**/dashboard-reply/*", async (route) => {
      if (interceptNextSave && route.request().method() === "PUT") {
        opening = false;
        interceptNextSave = false;
        const saved = await route.fetch();
        expect(saved.ok()).toBe(true);
        failNextRead = true;
        await route.fulfill({ response: saved });
        return;
      }
      if (failNextRead && route.request().method() === "GET") {
        failNextRead = false;
        await route.fulfill({ status: 503 });
        return;
      }
      if (cancelBeforeWrite && route.request().method() === "PUT") {
        const { version } = await read();
        expect((await page.request.post(meeting.path + "/cancel", {
          headers: meeting.headers(), data: { expectedVersion: version },
        })).status()).toBe(200);
      }
      await route.fallback();
    });
    await dialog.getByRole("button", { name: "Maybe", exact: true }).click();
    await expect(section.getByText("We couldn’t load the latest details.")).toBeVisible();
    expect(openingRefreshes).toBe(0);
    expect((await read()).ownRsvp.answer).toBe("maybe");
    await section.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(chip).toHaveAccessibleName("Change reply for Garden walk (Maybe)");
    await chip.click();
    await dialog.getByRole("button", { name: "Remove my reply" }).click();
    const reply = section.getByRole("button", { name: "Reply to Garden walk", exact: true });
    await expect(reply).toBeVisible();
    expect((await read()).ownRsvp.answer).toBeNull();
    await reply.click();
    await dialog.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(chip).toHaveAccessibleName("Change reply for Garden walk (Going)");
    await expect(member).toHaveURL(/\/communities\/dashboard$/);
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await chip.click();
    await expect(dialog).toBeVisible();
    cancelBeforeWrite = true;
    await dialog.getByRole("button", { name: "No", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(link).toHaveCount(0);
  } finally {
    await context.close();
  }
});

for (const when of ["opening", "saving"] as const) {
  test(`keeps the Agenda reschedule notice focused after ${when} on a stale revision`, async ({ page, browser }) => {
    test.setTimeout(120_000);
    await signUp(page, `stale-host-${when}@example.test`);
    const community = await createCommunityWithApi(page, "Agenda Garden", "Olive");
    const meeting = await propose(page, community.name, "Garden walk");
    const email = `stale-member-${when}@example.test`;
    const invitation = await inviteWithApi(page, community.id, email);
    const context = await browser.newContext();
    try {
      const member = await context.newPage();
      await signUp(member, email);
      await joinWithApi(member, invitation, "Mae");
      const origin = new URL(member.url()).origin;
      const headers = () => ({ origin, "idempotency-key": randomUUID() });
      const read = async () => meetupDetailSchema.parse(await (await member.request.get(meeting.path)).json());
      if (when === "saving") {
        expect((await member.request.put("/api/account/usual-times", {
          headers: headers(), data: { slots: [{ day: "sun", part: "morning" }], timeZone: "UTC" },
        })).ok()).toBe(true);
      }
      expect((await member.request.put(meeting.path + "/rsvp", {
        headers: headers(), data: { answer: "yes", participationMode: "in-person", declineReason: null, proposalRevision: 1, expectedRsvpVersion: 0 },
      })).ok()).toBe(true);
      expect((await page.request.post(meeting.path + "/confirm", {
        headers: meeting.headers(), data: { expectedVersion: 1 },
      })).ok()).toBe(true);
      await member.goto(dashboardPath);
      const section = member.getByRole("region", { name: "Your Week" });
      const chip = section.getByRole("button", { name: /^Change reply for Garden walk/ });
      const dialog = member.getByRole("dialog", { name: "Change Your Reply" });
      if (when === "saving") await chip.click();
      let moved = false;
      await member.route("**/dashboard-reply/*", async (route) => {
        if (!moved && route.request().method() === (when === "saving" ? "PUT" : "GET")) {
          moved = true;
          const { version } = await read();
          expect((await page.request.patch(meeting.path, {
            headers: meeting.headers(), data: { ...schedule, title: "Garden walk", localStart: "2040-01-15T10:30", expectedVersion: version },
          })).ok()).toBe(true);
        }
        await route.fallback();
      });
      if (when === "opening") await chip.click();
      else await dialog.getByRole("button", { name: "No", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(chip).toHaveCount(0);
      const rowLink = meetupRow(section, "Garden walk");
      if (when === "opening") await expect(rowLink.locator(".chip")).toHaveText("Reply");
      else await expect(rowLink).toHaveCount(0);
      const changed = member.getByText("This meetup changed. Check the details, then reply.", { exact: true });
      await expect(changed).toBeFocused();
      await expect(member.getByText("Reply saved.", { exact: true })).toHaveCount(0);
      expect((await read()).ownRsvp.answer).toBe(when === "saving" ? "yes" : null);
    } finally {
      await context.close();
    }
  });
}

test("keeps Your Week in place while checking the remembered community", async ({ page }) => {
  test.setTimeout(120_000);
  const name = "Long Neighborhood Garden Community for Friends and Neighbors";
  await signUp(page, "dashboard-return@example.test");
  const community = await createCommunityWithApi(page, name, "Garden owner");
  await page.goto(`/c/${community.slug}/home`);
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeAttached();
  const releaseList = Promise.withResolvers<void>();
  const failList = Promise.withResolvers<void>();
  let failing = false;
  await page.route("**/api/me/communities", async (route) => {
    if (failing) {
      await failList.promise;
      if (!route.request().failure()) await route.fulfill({ status: 503 });
    } else {
      await releaseList.promise;
      if (!route.request().failure()) await route.continue();
    }
  });
  const link = page.getByRole("link", { name: `Back to ${name}`, exact: true });
  const agenda = page.getByRole("region", { name: "Your Week", exact: true });
  const show = page.getByRole("group", { name: "Show", exact: true });
  const positions = async () => [(await show.boundingBox())?.y, (await agenda.boundingBox())?.y];
  const sizes = new Map<number, Awaited<ReturnType<typeof positions>>>();
  try {
    await page.goto(dashboardPath);
    await expect(agenda.getByRole("heading", { name: "No upcoming meetups" })).toBeVisible();
    await expect(link).toHaveCount(0);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      sizes.set(width, await positions());
    }
    releaseList.resolve();
    await expect(link).toBeVisible();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const box = await link.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      expect(await positions()).toEqual(sizes.get(width));
    }
    failing = true;
    await link.focus();
    const request = page.waitForRequest((item) => new URL(item.url()).pathname === "/api/me/communities");
    await page.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
    });
    await request;
    await expect(link).toBeFocused();
    expect(await positions()).toEqual(sizes.get(390));
    const failed = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/me/communities" && response.status() === 503);
    failList.resolve();
    await failed;
    await expect(link).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Your Week", level: 1 })).toBeFocused();
    expect(await positions()).toEqual(sizes.get(390));
  } finally {
    releaseList.resolve();
    failList.resolve();
  }
});

test("opens the private dashboard, recovers from failed refreshes and discards an old session response", async ({ page }) => {
  await page.goto(dashboardPath);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fcommunities%2Fdashboard$/);
  const owner = "dashboard-owner-browser@example.test";
  await signUp(page, owner, dashboardPath);
  await expect(page.getByRole("heading", { name: "Your Week", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Back to Your Communities", exact: true }).click();
  const communityName = "Dashboard Garden";
  await createCommunity(page, communityName, "Garden owner");
  await goToYourCommunities(page);
  const dashboard = page.getByRole("link", { name: "Open Your Week", exact: true });
  // Your Communities reads the dashboard for its preview, so record only once that page is up.
  await expect(dashboard).toBeVisible();
  const opened = recordDashboardRequests(page);
  await dashboard.press("Enter");
  await expect(page).toHaveTitle("Your Week · Folkstead");
  await backLink(page, "Back to Your Communities");
  const week = page.getByRole("region", { name: "Your Week", exact: true });
  await expect(week.getByRole("heading", { name: "No upcoming meetups", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Unread", exact: true }).getByText("You’re caught up.", { exact: true })).toBeVisible();
  await expect(page.getByText("You’re all caught up.", { exact: true })).toBeVisible();
  // Opening the page asks for the whole dashboard once.
  await expect.poll(() => opened).toEqual([dashboardRequestUrl]);

  const title = "Garden planning";
  const { id, path, slug, headers } = await propose(page, communityName, title);
  expect((await page.request.post(`${path}/confirm`, { headers: headers(), data: { expectedVersion: 1 } })).status()).toBe(200);

  await page.route(dashboardApi, (route) => route.fulfill({ status: 500 }), { times: 1 });
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  await refresh.click();
  // The page stays on screen, with one error and one way to try again.
  await expect(page.getByRole("alert")).toHaveText("We couldn’t refresh this page.");
  await expect(page.getByRole("alert")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toHaveCount(1);
  await expect(week.getByRole("heading", { name: "No upcoming meetups", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  const link = meetupRow(week, title);
  await expect(link.getByText(title, { exact: true })).toHaveCSS("font-size", "17px");
  await expect(week.getByText(communityName, { exact: true })).toBeVisible();
  await expect(week.locator("time")).toHaveAttribute("datetime", "2040-01-15T10:00:00.000Z");
  await expect(week.locator("time")).toHaveCSS("font-size", "13px");
  await expect(week.locator("time")).toHaveText(/7:00.*PM/);
  // Days are named in the viewer's zone (Tokyo), and each row wears its community's palette.
  await expect(week.getByRole("heading", { level: 3 })).toHaveText("Sunday Jan 15, 2040");
  await expect(week.getByRole("list", { name: "Sunday Jan 15, 2040", exact: true })).toBeVisible();
  await expect(link.locator(".community-mark")).toHaveAttribute("data-theme", "clay");
  await expect(link.locator(".community-mark .mark")).toHaveText("D");
  await expect(link.locator(".chip")).toHaveText("Organizing");
  await expect(link).toHaveAccessibleName(/^7:00.PM Garden planning Dashboard Garden Organizing$/);
  const titleBox = await link.locator(".item-title").boundingBox();
  const statusBox = await link.locator(".chip").boundingBox();
  expect(titleBox && statusBox && titleBox.y + titleBox.height <= statusBox.y).toBe(true);
  await expect(link.locator("time > small")).toHaveCSS("display", "inline-block");
  await expect(page.getByText("1 meetup coming up", { exact: true })).toBeVisible();
  await expect(link).toHaveAttribute("href", `/c/${slug}/meetups/${id}`);
  await link.press("Enter");
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  const updatedTitle = "Updated garden planning";
  expect((await page.request.patch(path, {
    headers: headers(), data: { ...schedule, title: updatedTitle, expectedVersion: 2 },
  })).status()).toBe(200);
  await page.goBack();
  const updatedLink = meetupRow(week, updatedTitle);
  await expect(updatedLink).toBeVisible();
  await expect(link).toHaveCount(0);
  expect(await page.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);

  // Hiding the tab cancels a refresh that is still loading, and showing it loads the page again.
  const interrupted = await holdNextDashboardResponse(page);
  try {
    const cancelled = page.waitForEvent("requestfailed", {
      predicate: (request) => request.url().endsWith("/api/me/communities/dashboard"),
      timeout: 5_000,
    });
    await refresh.click();
    await interrupted.captured;
    await page.evaluate(hideTab);
    await cancelled;
    await expect(page).toHaveURL(dashboardPath);
  } finally {
    interrupted.release();
    await interrupted.completed;
  }
  await expect(updatedLink).toHaveCount(0);
  await page.evaluate(showTab);
  await expect(updatedLink).toBeVisible();

  const oldSession = await holdNextDashboardResponse(page);
  const outsider = "dashboard-outsider-browser@example.test";
  try {
    await refresh.click();
    await oldSession.captured;
    // A refresh keeps what is on screen and marks it busy; nothing is replaced by a placeholder.
    await expect(updatedLink).toBeVisible();
    await expect(week).toHaveAttribute("aria-busy", "true");
    await expect(refresh).toHaveAttribute("aria-busy", "true");
    await expect(refresh).toBeDisabled();
    await signOut(page);
    await expect(page).toHaveURL(/\/sign-in$/);
    await signUp(page, outsider, dashboardPath);
    await expect(page.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();
  } finally {
    oldSession.release();
    await oldSession.completed;
  }
  await expect(updatedLink).toHaveCount(0);
  await page.goto(`/c/${slug}/meetups/${id}`);
  await expect(page.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await signIn(page, outsider);
  await expect(page).toHaveURL(/\/communities$/);
});

test("retries the whole dashboard once, resumes each feed, and removes links after suspension", async ({ page, browser }) => {
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const memberEmail = "dashboard-focus-member@example.test";
    const communityName = "Dashboard focus community";
    const title = "Proposal from the focus community";
    await signUp(page, "dashboard-focus-owner@example.test");
    await createCommunity(page, communityName, "Focus owner");
    const invitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, communityName, "Focus member");
    const { communityPath, slug, headers } = await propose(page, communityName, title);
    const announcementFeedPath = communityPath + "/chat/announcements";
    const chatFeedPath = communityPath + "/chat/community";
    async function post(feedPath: string, body: string) {
      const posted = await page.request.post(feedPath + "/messages", { headers: headers(), data: { body } });
      expect(posted.status()).toBe(201);
      return chatMessageSchema.parse(await posted.json());
    }
    const announcement = await post(announcementFeedPath, "The focus community has an update.");
    const chatMessage = await post(chatFeedPath, "The focus community chat has an update.");
    const unavailable = (route: Route) => route.fulfill({ status: 503 });
    const requests = recordDashboardRequests(member);
    await member.route(dashboardApi, unavailable);
    await member.goto(dashboardPath);
    // One request for the whole page, one error, one way to try again, and no section.
    await expect(member.getByRole("alert")).toHaveText("We couldn’t load Your Week.");
    await expect(member.getByRole("alert")).toHaveCount(1);
    const retry = member.getByRole("button", { name: "Try again", exact: true });
    await expect(retry).toHaveCount(1);
    await expect(member.getByRole("region", { name: "Your Week" })).toHaveCount(0);
    await expect.poll(() => requests).toEqual([dashboardRequestUrl]);
    await member.unroute(dashboardApi, unavailable);
    const pendingDashboard = await holdNextDashboardResponse(member);
    try {
      await retry.click();
      await pendingDashboard.captured;
      await expect(retry).toBeDisabled();
    } finally {
      pendingDashboard.release();
    }
    await pendingDashboard.completed;
    await expect.poll(() => requests).toEqual([dashboardRequestUrl, dashboardRequestUrl]);
    const week = member.getByRole("region", { name: "Your Week" });
    const link = meetupRow(week, title);
    await expect(link).toBeVisible();
    await expect(link.locator(".chip")).toHaveText("Reply");
    await expect(member.getByRole("alert")).toHaveCount(0);
    // One row for the community, which opens the first of its unread feeds.
    const unread = member.getByRole("region", { name: "Unread", exact: true });
    const announcementLink = unread.getByRole("link", { name: `${communityName} Announcements · Community Chat`, exact: true });
    const chatLink = unread.getByRole("link", { name: `${communityName} Community Chat`, exact: true });
    await expect(announcementLink).toHaveAttribute("href", `/c/${slug}/chat/announcements`);
    await expect(unread.getByRole("link")).toHaveCount(1);

    await announcementLink.press("Enter");
    await expect(member).toHaveURL(new RegExp(`/c/${slug}/chat/announcements$`));
    await expect(member.getByText("Unread", { exact: true })).toHaveCount(1);
    await expect(member.getByText("The focus community has an update.", { exact: true })).toBeVisible();
    await expect.poll(async () => chatReadPositionSchema.parse(await (await member.request.get(announcementFeedPath + "/read")).json()).sequence)
      .toBe(announcement.sequence);
    await member.goBack();
    await expect(chatLink).toHaveAttribute("href", `/c/${slug}/chat`);
    await expect(unread.getByRole("link")).toHaveCount(1);
    await chatLink.press("Enter");
    await expect(member).toHaveURL(new RegExp(`/c/${slug}/chat$`));
    await expect(member.getByRole("separator", { name: "New messages", exact: true })).toBeVisible();
    await expect(member.getByText("The focus community chat has an update.", { exact: true })).toBeVisible();
    await expect.poll(async () => chatReadPositionSchema.parse(await (await member.request.get(chatFeedPath + "/read")).json()).sequence)
      .toBe(chatMessage.sequence);
    await member.goBack();
    await expect(unread.getByText("You’re caught up.", { exact: true })).toBeVisible();
    await post(announcementFeedPath, "Another unread update.");
    await post(chatFeedPath, "Another unread chat update.");
    await member.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(announcementLink).toBeVisible();

    const response = await page.request.get(`${communityPath}/members/access`);
    const roster = memberAccessListSchema.parse(await response.json());
    const membership = roster.members.find(({ displayName }) => displayName === "Focus member");
    if (!membership) throw new Error("Expected dashboard fixture membership");
    expect((await page.request.patch(`${communityPath}/members/${membership.membershipId}/access`, {
      headers: headers(), data: { status: "suspended", expectedAccessVersion: membership.accessVersion },
    })).status()).toBe(200);
    await expect(link).toBeVisible();
    expect(await member.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      return document.visibilityState;
    })).toBe("visible");
    await expect(member.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();
    await expect(link).toHaveCount(0);
    await expect(unread.getByRole("link")).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});

test("keeps the time gutter aligned and nothing sideways with long names, filters to replies, and gives Unread its own column", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const memberEmail = "dashboard-agenda-member@example.test";
    const names = ["Dashboard Riverside Neighborhood Gardening and Supper Society", "Dashboard Walkers"];
    await signUp(page, "dashboard-agenda-owner@example.test");
    for (const [index, name] of names.entries()) {
      const community = await createCommunityWithApi(page, name, "Agenda owner");
      const invitation = await inviteWithApi(page, community.id, memberEmail);
      if (index === 0) await signUp(member, memberEmail);
      await joinWithApi(member, invitation, "Agenda member");
    }
    const [garden, walkers] = names;
    if (!garden || !walkers) throw new Error("Expected two community names");
    const longTitle = "A very long walk by the river through the neighborhood gardens and around the public market before sunset";
    const confirmed = await propose(page, walkers, longTitle);
    expect((await page.request.post(`${confirmed.path}/confirm`, { headers: confirmed.headers(), data: { expectedVersion: 1 } })).status()).toBe(200);
    const asked = await propose(page, garden, "Supper");
    expect((await page.request.post(`${asked.communityPath}/chat/community/messages`, { headers: asked.headers(), data: { body: "Bring a chair." } })).status()).toBe(201);

    await member.setViewportSize({ width: 320, height: 700 });
    await member.goto(dashboardPath);
    const week = member.getByRole("region", { name: "Your Week", exact: true });
    const unread = member.getByRole("region", { name: "Unread", exact: true });
    const rows = week.getByRole("link");
    await expect(rows).toHaveCount(2);
    const phrases = ["1 proposal needs your reply", "1 meetup coming up", "unread in 1 community"];
    await expectSummaryLayout(member, member.locator(".week-summary .summary-phrases"), phrases);
    await member.goto("/communities");
    await expectSummaryLayout(member, member.locator(".week-summary .summary-phrases"), phrases);
    await member.setViewportSize({ width: 320, height: 700 });
    await member.goto(dashboardPath);
    await expect(rows).toHaveCount(2);
    const fits = () => member.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    const gutters = async () => new Set(await rows.locator(".item-title").evaluateAll((titles) => titles.map((title) => title.getBoundingClientRect().x)));
    expect(await gutters()).toHaveProperty("size", 1);
    expect(await fits()).toBe(true);
    await expect(week.locator(".calendar-tile")).toHaveCount(0);
    for (const row of await member.locator(".dashboard-grid :is(a, button)").all()) expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    // Wider letters, as another system's font has, and text at twice its size.
    for (const content of ["* { letter-spacing: .08em !important; }", ":root { font-size: 200%; }"]) {
      const style = await member.addStyleTag({ content });
      expect(await gutters()).toHaveProperty("size", 1);
      expect(await fits(), content).toBe(true);
      await style.evaluate((element) => element.parentNode?.removeChild(element));
    }

    const show = member.getByRole("group", { name: "Show", exact: true });
    await show.getByRole("button", { name: "Needs reply 1 proposal", exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.locator(".chip")).toHaveText("Reply");
    await expect(rows).toContainText("Supper");
    await expect(unread).toHaveCount(0);
    await show.getByRole("button", { name: "Unread 1 community", exact: true }).click();
    await expect(week).toHaveCount(0);
    await expect(unread.getByRole("link", { name: `${garden} Community Chat`, exact: true })).toBeVisible();
    expect(await fits()).toBe(true);

    // Wider screens have no Unread view: it sits beside the agenda.
    await member.setViewportSize({ width: 1280, height: 800 });
    await expect(show.getByRole("button")).toHaveCount(2);
    const [left, right] = await Promise.all([week.boundingBox(), unread.boundingBox()]);
    if (!left || !right) throw new Error("Expected the agenda and Unread");
    expect(right.x).toBeGreaterThan(left.x + left.width);
    expect(Math.abs(right.y - left.y)).toBeLessThan(8);
  } finally {
    await memberContext.close();
  }
});

test("keeps only checked replies for this visit, including saves interrupted by hiding the tab", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 320, height: 720 } });
  try {
    const member = await context.newPage();
    const email = "week-replies@example.test";
    await signUp(page, "week-owner@example.test");
    await signUp(member, email);
    for (const name of ["Week North", "Week East"]) {
      const community = await createCommunityWithApi(page, name, "Owner");
      await joinWithApi(member, await inviteWithApi(page, community.id, email), "Member");
    }
    const north = await propose(page, "Week North", "Lunch", true);
    const east = await propose(page, "Week East", "Lunch");
    const sent: { url: string; key: string | undefined; body: string | null }[] = [];
    const stamps: (string | undefined)[] = [];
    member.on("request", (request) => {
      if (!request.url().includes("/dashboard-reply/")) return;
      stamps.push(request.headers()["x-folkstead-account"]);
      if (request.method() === "PUT") sent.push({ url: request.url(), key: request.headers()["idempotency-key"], body: request.postData() });
    });
    await member.goto(dashboardPath);
    const show = member.getByRole("button", { name: /^Needs reply/ });
    await show.click();
    const first = member.getByRole("group", { name: "Reply to Lunch in Week North" });
    const second = member.getByRole("group", { name: "Reply to Lunch in Week East" });
    const press = (row: Locator, name: string) => row.getByRole("button", { name, exact: true }).click();
    const dialog = member.getByRole("dialog");
    const hide = async () => {
      await member.evaluate(hideTab);
      await expect(member.getByText("Lunch", { exact: true })).toHaveCount(0);
      await expect(member.locator(".dashboard-reply")).toHaveCount(0);
      await expect(dialog).toHaveCount(0);
    };
    await press(first, "Yes");
    const online = dialog.getByRole("radio", { name: "Online" });
    await online.check();
    const rechecked = member.waitForResponse((response) => response.url().includes("/dashboard-reply/") && response.request().method() === "GET");
    await member.evaluate(() => { window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("focus")); });
    await rechecked;
    await expect(online).toBeChecked();
    await hide();
    await member.evaluate(showTab);
    await expect(first).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(sent).toHaveLength(0);
    await press(first, "Maybe");
    await dialog.getByRole("radio", { name: "Online" }).check();
    const interrupted = await holdNextDashboardResponse(member, "**/dashboard-reply/*");
    try {
      await press(dialog, "Save");
      await interrupted.captured;
      await hide();
    } finally {
      interrupted.release();
      await interrupted.completed;
    }
    await member.evaluate(showTab);
    await expect(first).toContainText("You said maybe");
    await expect(first).toContainText("Online");
    await expect(first).toContainText("Your name is on the attendee list.");
    await expect(show).toContainText("1");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toContain(north.path + "/dashboard-reply/");
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await member.route("**/dashboard-reply/*", (route) => route.abort("connectionreset"), { times: 1 });
    await press(second, "No");
    await expect(second).toContainText("Your reply may not have been saved.");
    await hide();
    await member.evaluate(showTab);
    await expect(second).toContainText("Your reply may not have been saved.");
    expect(sent).toHaveLength(2);
    await press(second, "Try again");
    await press(second, "The time doesn’t work");
    await expect(second).toContainText("You can’t go");
    await expect(second.getByRole("button", { name: "The time doesn’t work" })).toHaveCount(0);
    expect(sent[1]?.url).toContain(east.path + "/dashboard-reply/");
    expect(sent[1]?.key).toBeTruthy();
    expect(sent[2]).toEqual(sent[1]);
    expect(sent).toHaveLength(4);
    await expect(show).toHaveAccessibleName("Needs reply");
    await press(second, "Change");
    await press(dialog, "Remove my reply");
    await expect(show).toContainText("1");
    await expect(second).toContainText("Can you make it?");
    await press(second, "Yes");
    await expect(second).toContainText("You’re going");
    await expect(show).toHaveAccessibleName("Needs reply");
    await hide();
    await setFeature(page, north.slug, "Attendee Names", "Off");
    await member.route("**/dashboard-reply/*", (route) => route.fulfill({ status: 503 }), { times: 1 });
    await member.evaluate(showTab);
    await expect(member.getByRole("alert")).toHaveText("We couldn’t load Your Week.");
    await expect(member.getByText("Lunch", { exact: true })).toHaveCount(0);
    await member.getByRole("button", { name: "Try again" }).click();
    await expect(first).toContainText("You said maybe");
    await expect(first.getByRole("link")).toHaveCount(0);
    await expect(second).toContainText("You’re going");
    expect(stamps.every(Boolean)).toBe(true);
    expect(new Set(stamps).size).toBe(1);

    await page.goto("/c/" + north.slug + "/admin/features/meetups");
    await page.getByRole("radio", { name: "Off", exact: true }).check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByRole("button", { name: "Turn off Meetups" }).click();
    await expect(page.getByText("Meetups turned off.")).toBeVisible();
    await first.getByRole("button", { name: "Change" }).focus();
    await member.evaluate(() => { window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("focus")); });
    await expect(first).toHaveCount(0);
    await expect(show).toBeFocused();
    await hide();
    const roster = memberAccessListSchema.parse(await (await page.request.get(east.communityPath + "/members/access")).json());
    const viewer = roster.members.find(({ displayName }) => displayName === "Member");
    if (!viewer) throw new Error("Expected Week East member");
    expect((await page.request.patch(east.communityPath + "/members/" + viewer.membershipId + "/access", {
      headers: east.headers(), data: { status: "suspended", expectedAccessVersion: viewer.accessVersion },
    })).status()).toBe(200);
    await member.evaluate(showTab);
    await expect(member.getByRole("region", { name: "Your Week" }).getByRole("heading", { level: 3 })).toHaveText(/^No /);
    await expect(second).toHaveCount(0);
    expect(sent).toHaveLength(6);
  } finally {
    await context.close();
  }
});

test("a hidden dashboard drops an uncertain reply when another account signs in", async ({ page, browser }) => {
  const context = await browser.newContext();
  try {
    const member = await context.newPage();
    const email = "week-session@example.test";
    await signUp(page, "week-session-owner@example.test");
    await signUp(member, email);
    const community = await createCommunityWithApi(page, "Week session", "Owner");
    await joinWithApi(member, await inviteWithApi(page, community.id, email), "Member");
    await propose(page, community.name, "Private tea");
    await member.goto(dashboardPath);
    await member.getByRole("button", { name: /^Needs reply/ }).click();
    const sent: string[] = [];
    await member.route("**/dashboard-reply/*", (route) => {
      sent.push(route.request().method());
      return route.abort("connectionreset");
    });
    await member.getByRole("button", { name: "No", exact: true }).click();
    await expect(member.getByText("Your reply may not have been saved.")).toBeVisible();
    await member.evaluate(hideTab);
    await expect(member.getByText("Private tea")).toHaveCount(0);
    const other = await context.newPage();
    await other.goto("/communities");
    await signOut(other);
    await expect(other).toHaveURL(/\/sign-in$/);
    await signUp(other, "week-new-account@example.test");
    await member.evaluate(showTab);
    await expect(member.getByText("No communities yet")).toBeVisible();
    await expect(member.getByText("Private tea")).toHaveCount(0);
    await expect(member.getByRole("button", { name: "Try again" })).toHaveCount(0);
    expect(sent).toEqual(["PUT"]);
  } finally {
    await context.close();
  }
});
