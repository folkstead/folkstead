import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { memberAccessListSchema } from "../../../libs/contracts/src/members.js";
import { createCommunity, invite, join, signIn, signUp } from "./fixtures.js";

const dashboardPath = "/communities/dashboard";
const dashboardApi = "**/api/me/communities/dashboard";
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

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Tokyo" });

test("opens a private meetup overview, retries a failed refresh and discards an old session response", async ({ page }) => {
  await page.goto(dashboardPath);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fcommunities%2Fdashboard$/);
  const owner = "dashboard-owner-browser@example.test";
  await signUp(page, owner, dashboardPath);
  await expect(page.getByRole("heading", { name: "Communities Dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();

  await page.getByRole("main").getByRole("link", { name: "Your Communities", exact: true }).click();
  const communityName = "Dashboard Garden";
  await createCommunity(page, communityName, "Garden owner");
  await page.getByRole("link", { name: "Your Communities", exact: true }).click();
  const dashboard = page.getByRole("link", { name: "Communities Dashboard", exact: true });
  await dashboard.press("Enter");
  const upcoming = page.getByRole("region", { name: "Upcoming Meetups", exact: true });
  const needsReply = page.getByRole("region", { name: "Needs Your Reply", exact: true });
  await expect(upcoming.getByText("No upcoming meetups.", { exact: true })).toBeVisible();
  await expect(needsReply.getByText("No meetups need your reply.", { exact: true })).toBeVisible();

  const title = "Garden planning";
  const { id, path, slug, headers } = await propose(page, communityName, title);
  expect((await page.request.post(`${path}/confirm`, { headers: headers(), data: { expectedVersion: 1 } })).status()).toBe(200);

  await page.route(dashboardApi, (route) => route.fulfill({ status: 500 }), { times: 1 });
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  await refresh.click();
  await expect(page.getByRole("alert")).toContainText("We couldn’t load the dashboard.");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  const link = upcoming.getByRole("link", { name: title, exact: true });
  await expect(upcoming.getByText(communityName, { exact: true })).toBeVisible();
  await expect(upcoming.locator("time")).toHaveAttribute("datetime", "2040-01-15T10:00:00.000Z");
  await expect(upcoming.locator("time")).toHaveText(/7:00.*PM/);
  await expect(link).toHaveAttribute("href", `/c/${slug}/meetups/${id}`);
  await link.press("Enter");
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  const updatedTitle = "Updated garden planning";
  expect((await page.request.patch(path, {
    headers: headers(), data: { ...schedule, title: updatedTitle, expectedVersion: 2 },
  })).status()).toBe(200);
  await page.goBack();
  const updatedLink = upcoming.getByRole("link", { name: updatedTitle, exact: true });
  await expect(updatedLink).toBeVisible();
  await expect(link).toHaveCount(0);
  expect(await page.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);

  const delayed = Promise.withResolvers<void>();
  const captured = Promise.withResolvers<void>();
  const completed = Promise.withResolvers<void>();
  await page.route(dashboardApi, async (route) => {
    try {
      const saved = await route.fetch();
      expect(saved.ok()).toBe(true);
      captured.resolve();
      await delayed.promise;
      await route.fulfill({ response: saved });
    } finally {
      completed.resolve();
    }
  }, { times: 1 });
  const outsider = "dashboard-outsider-browser@example.test";
  try {
    await refresh.click();
    await captured.promise;
    await expect(updatedLink).toHaveCount(0);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await signUp(page, outsider, dashboardPath);
    await expect(page.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();
  } finally {
    delayed.resolve();
  }
  await completed.promise;
  await expect(updatedLink).toHaveCount(0);
  await page.goto(`/c/${slug}/meetups/${id}`);
  await expect(page.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await signIn(page, outsider);
  await expect(page).toHaveURL(/\/communities$/);
});

test("removes meetup links after membership suspension when a still-visible dashboard window regains focus", async ({ page, browser }) => {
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
    const { communityPath, headers } = await propose(page, communityName, title);
    await member.goto(dashboardPath);
    const link = member.getByRole("region", { name: "Needs Your Reply" }).getByRole("link", { name: title });
    await expect(link).toBeVisible();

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
  } finally {
    await memberContext.close();
  }
});
