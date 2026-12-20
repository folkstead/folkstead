import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupPrioritiesSchema, meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { communityHomeSchema } from "#communities/contracts";
import { createCommunity, fillStart, goToYourCommunities, invite, join, signUp, waitForRouteToSettle } from "./fixtures.js";
import { tokens } from "./theme.js";

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Tokyo" });

const schedule = { localStart: "2040-01-15T10:00", planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Garden gate" };

async function resolve(page: Page, name: string) {
  const communities = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
  const community = communities.find((entry) => entry.name === name);
  if (!community) throw new Error("Expected community " + name);
  return community;
}

/** Meetup writes go through the API so each journey spends its time on what members see. */
function meetups(page: Page, communityId: string) {
  const base = `/api/communities/${communityId}/meetups`;
  const headers = () => ({ origin: new URL(page.url()).origin, "idempotency-key": randomUUID() });
  async function detail(id: string) {
    return meetupDetailSchema.parse(await (await page.request.get(`${base}/${id}`)).json());
  }
  return {
    base,
    async propose(title: string) {
      const created = await page.request.post(base, { headers: headers(), data: { ...schedule, title } });
      expect(created.status()).toBe(201);
      return meetupWriteResultSchema.parse(await created.json()).id;
    },
    async reschedule(id: string, localStart: string, durationMinutes: number) {
      const current = await detail(id);
      const response = await page.request.patch(`${base}/${id}`, {
        headers: headers(), data: { ...schedule, title: current.title, localStart, durationMinutes, expectedVersion: current.version },
      });
      expect(response.status()).toBe(200);
    },
    async transition(id: string, action: "confirm" | "cancel") {
      const response = await page.request.post(`${base}/${id}/${action}`, { headers: headers(), data: { expectedVersion: (await detail(id)).version } });
      expect(response.status()).toBe(200);
    },
    async reply(id: string, answer: "yes" | "no") {
      const current = await detail(id);
      const response = await page.request.put(`${base}/${id}/rsvp`, {
        headers: headers(),
        data: { proposalRevision: current.proposalRevision, expectedRsvpVersion: current.ownRsvp.version, answer, participationMode: null, declineReason: null },
      });
      expect(response.status()).toBe(200);
    },
  };
}

const updatesRegion = (page: Page) => page.getByRole("region", { name: "Updates to Your Meetups", exact: true });
const noOverflow = (page: Page) => page.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth);

test("Home shows a reschedule only to members who replied, and dismissal agrees with Meetups", async ({ page, browser }) => {
  // Three accounts and two communities are set up before the first assertion. It takes about 12s on a free
  // machine and 40s on a two-core runner with four workers, so the default 45s limit left no margin.
  test.setTimeout(120_000);
  const eligibleContext = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Tokyo" });
  const bystanderContext = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Tokyo" });
  try {
    const eligible = await eligibleContext.newPage();
    const bystander = await bystanderContext.newPage();
    const eligibleEmail = "updates-eligible@example.test";
    const bystanderEmail = "updates-bystander@example.test";
    await signUp(page, "updates-owner@example.test");
    await createCommunity(page, "Updates Garden", "Garden owner");
    const gardenInvitations = [await invite(page, eligibleEmail), await invite(page, bystanderEmail)];
    await goToYourCommunities(page);
    await createCommunity(page, "Updates Orchard", "Orchard owner");
    const orchardInvitation = await invite(page, eligibleEmail);
    await signUp(eligible, eligibleEmail, new URL(gardenInvitations[0] ?? "").pathname);
    await join(eligible, "Updates Garden", "Garden eligible");
    await eligible.goto(new URL(orchardInvitation).pathname);
    await join(eligible, "Updates Orchard", "Orchard eligible");
    await signUp(bystander, bystanderEmail, new URL(gardenInvitations[1] ?? "").pathname);
    await join(bystander, "Updates Garden", "Garden bystander");

    const garden = await resolve(page, "Updates Garden");
    const orchard = await resolve(eligible, "Updates Orchard");
    const walkTitle = "Garden walk along the river with a deliberately long title";
    const owner = meetups(page, garden.id);
    const walk = await owner.propose(walkTitle);
    await owner.propose("Garden supper");
    await meetups(eligible, garden.id).reply(walk, "yes");
    await meetups(bystander, garden.id).reply(walk, "no");

    const home = `/c/${garden.slug}/home`;
    await eligible.goto(home);
    await expect(eligible.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    await expect(updatesRegion(eligible)).toHaveCount(0);

    await owner.reschedule(walk, "2040-01-16T10:00", 90);
    await eligible.reload();
    const updates = updatesRegion(eligible);
    await expect(updates.getByText("Schedule updated", { exact: true })).toBeVisible();
    await expect(updates.getByRole("link", { name: walkTitle, exact: true })).toHaveAttribute("href", `/c/${garden.slug}/meetups/${walk}`);
    await expect(updates.locator("dl > div")).toHaveCount(2);
    await expect(updates.locator("dl > div").first()).toContainText("Previously");
    await expect(updates.locator("dl > div").first().locator("time")).toHaveAttribute("datetime", "2040-01-15T10:00:00.000Z");
    await expect(updates.locator("dl > div").first()).toContainText("60 minutes");
    await expect(updates.locator("dl > div").last()).toContainText("Now");
    await expect(updates.locator("dl > div").last().locator("time")).toHaveAttribute("datetime", "2040-01-16T10:00:00.000Z");
    await expect(updates.locator("dl > div").last()).toContainText("90 minutes");
    await expect(updates.getByRole("link", { name: /^RSVP again/ })).toBeVisible();
    await expect(eligible.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: walkTitle, exact: false })).toBeVisible();
    const dismiss = updates.getByRole("button", { name: `Dismiss change for ${walkTitle}`, exact: true });
    const box = await dismiss.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(await noOverflow(eligible)).toBe(true);

    // Only members who replied Yes or Maybe receive it, and only in this community.
    await bystander.goto(home);
    await expect(bystander.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    await expect(updatesRegion(bystander)).toHaveCount(0);
    const bystanderHome = await bystander.request.get(`/api/communities/${garden.id}/home`);
    const meetupsEntry = communityHomeSchema.parse(await bystanderHome.json()).areas.find(({ id }) => id === "meetups");
    expect(meetupPrioritiesSchema.parse(meetupsEntry?.data).changeNotices).toEqual([]);
    await page.goto(home);
    await expect(page.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    await expect(updatesRegion(page)).toHaveCount(0);
    await eligible.goto(`/c/${orchard.slug}/home`);
    await expect(eligible.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    await expect(updatesRegion(eligible)).toHaveCount(0);

    // Meetups shows the same notice.
    await eligible.goto(`/c/${garden.slug}/meetups`);
    const changes = eligible.getByRole("region", { name: "Meetup Changes", exact: true });
    await expect(changes.getByRole("article")).toHaveCount(1);
    await expect(changes.locator("dl > div").first().locator("time")).toHaveAttribute("datetime", "2040-01-15T10:00:00.000Z");
    await expect(changes.locator("dl > div").last().locator("time")).toHaveAttribute("datetime", "2040-01-16T10:00:00.000Z");

    // Replying again updates the card on both surfaces.
    await eligible.goto(home);
    await updates.getByRole("link", { name: /^RSVP again/ }).press("Enter");
    await expect(eligible.getByRole("heading", { name: walkTitle, exact: true })).toBeVisible();
    await eligible.getByRole("group", { name: "Can you make it?", exact: true }).getByText("Yes", { exact: true }).click();
    await eligible.getByRole("button", { name: "Save RSVP", exact: true }).click();
    await expect(eligible.getByRole("button", { name: "Clear RSVP", exact: true })).toBeVisible();
    await eligible.goto(home);
    await expect(updates.getByText("No new RSVP is needed.", { exact: true })).toBeVisible();
    await expect(updates.getByRole("link", { name: /^RSVP again/ })).toHaveCount(0);
    await expect(eligible.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: walkTitle, exact: false })).toHaveCount(0);
    await eligible.goto(`/c/${garden.slug}/meetups`);
    await expect(changes.getByText("No new RSVP is needed.", { exact: true })).toBeVisible();

    // Dismissing on Home clears Meetups.
    await eligible.goto(home);
    const homeDismiss = updates.getByRole("button", { name: `Dismiss change for ${walkTitle}`, exact: true });
    await homeDismiss.focus();
    await homeDismiss.press("Enter");
    await expect(eligible.getByText("Meetup change dismissed.", { exact: true })).toBeVisible();
    await expect(updates).toHaveCount(0);
    await expect(eligible.getByRole("heading", { name: "Next Meetup", exact: true })).toBeFocused();
    await eligible.goto(`/c/${garden.slug}/meetups`);
    await expect(eligible.getByRole("heading", { name: "Upcoming Meetups", exact: true })).toBeVisible();
    await expect(changes).toHaveCount(0);
    await eligible.goto(home);
    await expect(eligible.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    await expect(updates).toHaveCount(0);

    // A dismissal does not hide a later change, and dismissing on Meetups clears Home.
    await owner.reschedule(walk, "2040-01-17T10:00", 120);
    await eligible.reload();
    await expect(updates.getByText("Schedule updated", { exact: true })).toBeVisible();
    await eligible.goto(`/c/${garden.slug}/meetups`);
    await changes.getByRole("button", { name: `Dismiss change for ${walkTitle}`, exact: true }).click();
    await expect(changes).toHaveCount(0);
    await eligible.goto(home);
    await expect(eligible.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    await expect(updates).toHaveCount(0);
  } finally {
    await eligibleContext.close();
    await bystanderContext.close();
  }
});

test("a Yes that fits the member's usual times stands when the meetup moves within the day", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Tokyo" })));
  try {
    const [fits, asked] = await Promise.all(contexts.map((context) => context.newPage()));
    if (!fits || !asked) throw new Error("Expected two member pages");
    await signUp(page, "carried-owner@example.test");
    await createCommunity(page, "Carried Garden", "Garden owner");
    for (const [member, name] of [[fits, "fits"], [asked, "asked"]] as const) {
      const email = `carried-${name}@example.test`;
      const invitation = await invite(page, email);
      await signUp(member, email, new URL(invitation).pathname);
      await join(member, "Carried Garden", "Garden " + name);
    }
    // The meetup is on a Sunday in UTC. Its new time is Sunday evening in Tokyo, where both members are.
    await fits.goto("/account/usual-times");
    await fits.getByRole("group", { name: "Usual free times", exact: true }).getByRole("button", { name: "Sunday evening", exact: true }).click();
    await fits.getByRole("button", { name: "Save times", exact: true }).click();
    await expect(fits.getByText("Usual times saved.", { exact: true })).toBeVisible();

    const garden = await resolve(page, "Carried Garden");
    const owner = meetups(page, garden.id);
    const walk = await owner.propose("Garden walk");
    for (const member of [fits, asked]) await meetups(member, garden.id).reply(walk, "yes");
    await owner.transition(walk, "confirm");

    // The organizer is told only that some replies may be kept.
    await page.goto(`/c/${garden.slug}/meetups/${walk}/edit`);
    await fillStart(page, "2040-01-15T11:00");
    await expect(page.getByText(/Some Yes replies may be kept/)).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.locator(".masthead").getByText("Proposed", { exact: true })).toBeVisible();

    for (const width of [390, 320]) {
      for (const member of [fits, asked]) await member.setViewportSize({ width, height: 844 });
      for (const [path, name] of [["home", "Updates to Your Meetups"], ["meetups", "Meetup Changes"]] as const) {
        await fits.goto(`/c/${garden.slug}/${path}`);
        const kept = fits.getByRole("region", { name, exact: true });
        await expect(kept.getByText("Your Yes still stands.", { exact: true })).toBeVisible();
        await expect(kept.getByRole("link", { name: /^RSVP again/ })).toHaveCount(0);
        expect(await noOverflow(fits)).toBe(true);
        await asked.goto(`/c/${garden.slug}/${path}`);
        const again = asked.getByRole("region", { name, exact: true });
        await expect(again.getByRole("link", { name: /^RSVP again/ })).toBeVisible();
        await expect(again.getByText("Your Yes still stands.", { exact: true })).toHaveCount(0);
      }
    }
    await fits.goto(`/c/${garden.slug}/meetups/${walk}`);
    await expect(fits.getByText("Your reply: Yes · In person", { exact: true })).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("a cancellation stays discoverable on Home after the meetup leaves Next Meetup", async ({ page, browser }) => {
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Tokyo" });
  try {
    const member = await memberContext.newPage();
    const memberEmail = "updates-meadow-member@example.test";
    await signUp(page, "updates-meadow-owner@example.test");
    await createCommunity(page, "Updates Meadow", "Meadow owner");
    const invitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, "Updates Meadow", "Meadow member");
    const meadow = await resolve(page, "Updates Meadow");
    const owner = meetups(page, meadow.id);
    const picnic = await owner.propose("Meadow picnic");
    await meetups(member, meadow.id).reply(picnic, "yes");
    await owner.transition(picnic, "confirm");

    const home = `/c/${meadow.slug}/home`;
    await member.goto(home);
    const next = member.getByRole("region", { name: "Next Meetup", exact: true });
    await expect(next.getByText("Meadow picnic", { exact: true })).toBeVisible();
    await expect(updatesRegion(member)).toHaveCount(0);

    await owner.transition(picnic, "cancel");
    await member.reload();
    await expect(next.getByText("No upcoming meetups are confirmed.", { exact: true })).toBeVisible();
    await expect(next.getByText("Meadow picnic", { exact: true })).toHaveCount(0);
    const updates = updatesRegion(member);
    await expect(updates.getByText("Cancelled", { exact: true })).toBeVisible();
    const link = updates.getByRole("link", { name: "Meadow picnic", exact: true });
    await expect(link).toBeVisible();
    await expect(updates.getByRole("link", { name: /^RSVP again/ })).toHaveCount(0);
    await expect(updates.locator("dl")).toHaveCount(0);

    await member.setViewportSize({ width: 320, height: 640 });
    expect(await noOverflow(member)).toBe(true);
    const dismiss = updates.getByRole("button", { name: "Dismiss change for Meadow picnic", exact: true });
    for (const target of [link, dismiss]) {
      const box = await target.boundingBox();
      expect((box?.x ?? -1)).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
    }
    await member.setViewportSize({ width: 390, height: 844 });

    await link.press("Enter");
    await expect(member.getByRole("heading", { name: "Meadow picnic", exact: true })).toBeVisible();
    await expect(member.getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: "Save RSVP", exact: true })).toHaveCount(0);
    await member.goto(home);

    await member.route("**/change-notice/dismiss", (route) => route.fulfill({ status: 500 }), { times: 1 });
    await dismiss.click();
    await expect(updates.getByRole("alert")).toHaveText("We couldn’t dismiss this meetup change. Try again.");
    await expect(link).toBeVisible();
    await dismiss.click();
    await expect(updates).toHaveCount(0);

    await member.goto(`/c/${meadow.slug}/meetups`);
    const card = member.getByRole("article").filter({ hasText: "Meadow picnic" });
    await expect(card.getByText("Cancelled", { exact: true })).toBeVisible();
  } finally {
    await memberContext.close();
  }
});

test("Meetups screens hold their layout at desktop and phone widths", async ({ page }) => {
  await signUp(page, "updates-layout-owner@example.test");
  await createCommunity(page, "Updates Layout", "Layout owner");
  const layout = await resolve(page, "Updates Layout");
  const base = `/c/${layout.slug}/meetups`;

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(base + "/new");
  await expect(page.getByRole("heading", { name: "Propose a Meetup", exact: true })).toBeVisible();
  const date = await page.getByLabel("Date", { exact: true }).boundingBox();
  const starts = await page.getByLabel("Starts", { exact: true }).boundingBox();
  const duration = await page.getByRole("button", { name: "1 hr", exact: true }).boundingBox();
  const zone = await page.getByRole("button", { name: /^Time zone / }).boundingBox();
  if (!date || !starts || !duration || !zone) throw new Error("Expected the schedule fields to be visible");
  expect(Math.abs(date.y - starts.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(date.height - starts.height)).toBeLessThanOrEqual(1);
  expect(duration.y).toBeGreaterThan(date.y + date.height);
  expect(zone.y).toBeGreaterThan(duration.y + duration.height);
  await page.getByLabel("Title", { exact: true }).fill("A layout check meetup with a very long title that keeps going well past one line");
  await fillStart(page, "2040-02-10T10:00");
  await page.getByRole("group", { name: "How people take part" }).getByText("Both", { exact: true }).click();
  await page.getByLabel("Location", { exact: true }).fill("Library reading room");
  await page.getByLabel("Meeting URL", { exact: true }).fill("https://example.test/layout-room");
  await page.getByRole("button", { name: "Propose meetup", exact: true }).click();
  await page.getByRole("button", { name: "Confirm meetup", exact: true }).click();
  await expect(page.getByRole("button", { name: "Download calendar file", exact: true })).toBeVisible();

  const share = await page.getByRole("button", { name: "Share in Community Chat", exact: true }).boundingBox();
  const download = await page.getByRole("button", { name: "Download calendar file", exact: true }).boundingBox();
  const edit = await page.getByRole("link", { name: "Edit meetup", exact: true }).boundingBox();
  const cancel = await page.getByRole("button", { name: "Cancel meetup", exact: true }).boundingBox();
  if (!share || !download || !edit || !cancel) throw new Error("Expected the Meetup actions to be visible");
  expect(Math.abs(share.y - download.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(edit.y - cancel.y)).toBeLessThanOrEqual(1);
  const detailPath = new URL(page.url()).pathname;

  await page.setViewportSize({ width: 320, height: 640 });
  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  for (const path of [base, detailPath, detailPath + "/edit"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await noOverflow(page), path).toBe(true);
  }
  await page.goto(detailPath);
  await expect(page.getByRole("button", { name: "Cancel meetup", exact: true })).toBeVisible();
  await waitForRouteToSettle(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const last = await page.locator("main .panel").last().boundingBox();
  const bar = await nav.boundingBox();
  if (!last || !bar) throw new Error("Expected the last panel and the navigation to be visible");
  expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
});

test("featured meetup titles lead sections while linked community titles keep their weight", async ({ page }) => {
  await signUp(page, "hierarchy-owner@example.test");
  await createCommunity(page, "Hierarchy Garden", "Owner");
  const community = await resolve(page, "Hierarchy Garden");
  const events = meetups(page, community.id);
  const id = await events.propose("Garden gathering");
  await events.transition(id, "confirm");
  await page.goto(`/c/${community.slug}/home`);
  const next = page.getByRole("region", { name: "Next Meetup", exact: true });
  const category = next.getByRole("heading", { name: "Next Meetup", level: 2, exact: true });
  const title = next.getByRole("heading", { name: "Garden gathering", level: 3, exact: true });
  const section = page.getByRole("heading", { name: "Needs Your Reply", exact: true });
  for (const label of [category, section]) {
    await expect(label).toHaveCSS("font-size", "12px");
    await expect(label).toHaveCSS("font-weight", "700");
    await expect(label).toHaveCSS("text-transform", "uppercase");
    await expect(label.locator("svg")).toHaveCount(0);
  }
  await expect(next).toHaveCSS("border-radius", "22px");
  await expect(next).toHaveCSS("border-top-width", "1px");
  await expect(next.locator("time")).toHaveCSS("font-size", "16px");
  await expect(next.locator("time")).toHaveCSS("font-variant-numeric", "normal");
  await expect(title).toHaveCSS("font-size", "24px");
  await expect(title).toHaveCSS("font-weight", "700");
  await page.goto(`/c/${community.slug}/meetups`);
  const confirmed = page.getByRole("heading", { name: "Next Confirmed Meetup", level: 2, exact: true });
  await expect(confirmed).toHaveCSS("font-size", "12px");
  await expect(confirmed.locator("svg")).toHaveCount(0);
  const featured = page.locator(".meetup-next");
  const featuredTitle = featured.getByRole("heading", { name: "Garden gathering" });
  await expect(featured).toHaveCSS("border-top-width", "1px");
  await expect(featured.locator("time")).toHaveCSS("font-size", "16px");
  await expect(featured.locator("time")).toHaveCSS("font-variant-numeric", "normal");
  await expect(featuredTitle).toHaveCSS("font-size", "24px");
  await expect(featuredTitle.getByRole("link")).toHaveCSS("font-weight", "700");
  const colors = await tokens(featured);
  await expect(featuredTitle.getByRole("link")).toHaveCSS("color", colors.foreground ?? "");

  await page.goto(`/c/${community.slug}/meetups/${id}`);
  const month = page.locator(".calendar-tile-month");
  await expect(month).toHaveCSS("background-color", colors.primary ?? "");
  await expect(month).toHaveCSS("color", colors["primary-foreground"] ?? "");

  // At 320px an error thickens the edge and adds a line, but neither its own text nor the next field shifts sideways.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`/c/${community.slug}/meetups/new`);
  const titleField = page.getByLabel("Title", { exact: true });
  const fields = [titleField, page.getByLabel("Description (optional)", { exact: true })];
  const line = () => Promise.all(fields.map((field) => field.evaluate((element) => {
    const { left, width } = element.getBoundingClientRect();
    const { borderLeftWidth, paddingLeft } = getComputedStyle(element);
    return { left, width, borderLeftWidth, paddingLeft };
  })));
  await expect(titleField).toBeVisible();
  const before = await line();
  expect(before[0]).toEqual(before[1]);
  await page.getByRole("button", { name: "Propose meetup", exact: true }).click();
  await expect(page.getByText("Enter a title.", { exact: true })).toBeVisible();
  expect(await line()).toEqual(before);
  expect(await noOverflow(page)).toBe(true);

  // No page has a long heading, a count, and a short link together yet, so fill a real one out.
  const crowded = await page.locator(".section-heading").first().evaluate((row) => {
    const heading = row.querySelector("h2");
    if (!heading) throw new Error("Expected a section heading");
    heading.textContent = "Upcoming Meetups From Every Community";
    const count = document.createElement("span");
    count.className = "section-heading-count";
    count.textContent = "12";
    const link = document.createElement("a");
    link.href = "#all";
    link.textContent = "All";
    row.append(count, link);
    const box = (element: Element) => {
      const { top, right, bottom, left, width, height } = element.getBoundingClientRect();
      return { top, right, bottom, left, width, height };
    };
    return { row: box(row), heading: box(heading), count: box(count), link: box(link) };
  });
  expect(crowded.count.top).toBeGreaterThanOrEqual(crowded.heading.bottom - 1);
  expect(crowded.count.left).toBeGreaterThanOrEqual(crowded.row.left);
  expect(crowded.link.width).toBeGreaterThanOrEqual(44);
  expect(crowded.link.height).toBeGreaterThanOrEqual(44);
  expect(crowded.link.right).toBeLessThanOrEqual(crowded.row.right + 0.5);
  await page.setViewportSize({ width: 1280, height: 720 });
  await goToYourCommunities(page);
  const dashboard = page.getByRole("link", { name: "Communities Dashboard", exact: true });
  await expect(dashboard.locator(".item-title")).toHaveCSS("font-size", "17px");
  await expect(dashboard).toHaveCSS("row-gap", "4px");
  const card = page.locator(".community-card").getByRole("heading", { name: "Hierarchy Garden" });
  await expect(card).toHaveCSS("font-size", "17px");
  await expect(card).toHaveCSS("font-weight", "600");
  await expect(card.getByRole("link")).toHaveCSS("font-weight", "600");
  await expect(card.getByRole("link")).toHaveCSS("font-size", "17px");
});
