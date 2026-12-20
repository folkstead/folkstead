import { randomUUID } from "node:crypto";
import { expectSummaryLayout } from "./summary-layout.js";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { chatMessageSchema, chatReadPositionSchema } from "../../../libs/contracts/src/chat.js";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { memberAccessListSchema } from "#members/contracts";
import { backLink, createCommunity, createCommunityWithApi, goToYourCommunities, invite, inviteWithApi, join, joinWithApi, signIn, signOut, signUp } from "./fixtures.js";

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

async function propose(page: Page, communityName: string, title: string) {
  const response = await page.request.get("/api/me/communities");
  const community = communitiesSchema.parse(await response.json()).find(({ name }) => name === communityName);
  if (!community) throw new Error("Expected dashboard fixture community");
  const communityPath = `/api/communities/${community.id}`;
  const origin = new URL(page.url()).origin;
  const headers = () => ({ origin, "idempotency-key": randomUUID() });
  const created = await page.request.post(`${communityPath}/meetups`, { headers: headers(), data: { ...schedule, title } });
  expect(created.status()).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await created.json());
  return { id, path: `${communityPath}/meetups/${id}`, communityPath, slug: community.slug, headers };
}

/** A meetup row is one link holding its time, title, community and the member's reply; find it by its title text. */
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

test("opens the private dashboard, recovers from failed refreshes and discards an old session response", async ({ page }) => {
  await page.goto(dashboardPath);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fcommunities%2Fdashboard$/);
  const owner = "dashboard-owner-browser@example.test";
  await signUp(page, owner, dashboardPath);
  await expect(page.getByRole("heading", { name: "Communities Dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Back to Your Communities", exact: true }).click();
  const communityName = "Dashboard Garden";
  await createCommunity(page, communityName, "Garden owner");
  await goToYourCommunities(page);
  const dashboard = page.getByRole("link", { name: "Open dashboard", exact: true });
  // Your Communities reads the dashboard for its preview, so record only once that page is up.
  await expect(dashboard).toBeVisible();
  const opened = recordDashboardRequests(page);
  await dashboard.press("Enter");
  await expect(page).toHaveTitle("Communities Dashboard · Folkstead");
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
    await expect(member.getByRole("alert")).toHaveText("We couldn’t load your dashboard.");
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
