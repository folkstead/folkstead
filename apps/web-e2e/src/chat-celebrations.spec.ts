import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, fillDate, invite, join, openMessageActions, setFeature, signUp, waitForAnimations } from "./fixtures.js";

const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Zones spread across the day, so one of them is always inside the window below. */
const candidateZones = [
  "Pacific/Auckland", "Australia/Sydney", "Asia/Tokyo", "Asia/Kolkata", "Asia/Dubai", "Europe/Berlin",
  "Europe/London", "America/Sao_Paulo", "America/New_York", "America/Chicago", "America/Los_Angeles", "Pacific/Honolulu",
];

const localParts = (zone: string, at: Date) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(at).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
};

/**
 * The first candidate zone where it is now between 10:00 and 22:00. A celebration posts from 9:00 on its day, so any
 * hour in this window leaves the milestone due, and leaves the test's few minutes clear of both 9:00 and midnight.
 */
function zoneInDaytime(now: Date) {
  const zone = candidateZones.find((candidate) => {
    const { hour } = localParts(candidate, now);
    return hour >= 10 && hour < 22;
  });
  if (!zone) throw new Error("Expected a candidate zone between 10:00 and 22:00");
  return zone;
}

/** The local date in a zone, a number of days earlier. */
function daysBefore(zone: string, now: Date, days: number) {
  const [year, month, day] = localParts(zone, now).date.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) throw new Error("Expected a date");
  return new Date(Date.UTC(year, month - 1, day - days)).toISOString().slice(0, 10);
}

test("an owner turns on milestone celebrations, and a member's consent posts a card members react and reply to", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const memberContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  try {
    const member = await memberContext.newPage();
    const errors: string[] = [];
    for (const current of [page, member]) current.on("pageerror", (error) => errors.push(error.message));

    const communityName = "Celebration Garden";
    const field = "Sober Date";
    const memberName = "Dana Member";
    const memberEmail = "celebrations-member@example.test";
    const now = new Date();
    const zone = zoneInDaytime(now);
    const startDate = daysBefore(zone, now, 7);

    await signUp(page, "celebrations-owner@example.test");
    await createCommunity(page, communityName, "Celebration owner");
    const community = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json()).find((item) => item.name === communityName);
    if (!community) throw new Error("Expected the community");
    const invitation = await invite(page, memberEmail);

    // The community zone decides when the day starts, so the milestone is due at the time of the test.
    await page.goto(`/c/${community.slug}/admin/community-details`);
    const zoneForm = page.getByRole("form", { name: "Time Zone" });
    const city = zone.split("/").at(-1)?.replaceAll("_", " ") ?? zone;
    await zoneForm.getByRole("button", { name: /^Community time zone:/ }).click();
    const sheet = page.getByRole("dialog", { name: "Time Zone" });
    await waitForAnimations(sheet);
    await sheet.getByRole("searchbox", { name: "Search by city or region" }).fill(city);
    await sheet.getByRole("button", { name: new RegExp("^" + city) }).click();
    await zoneForm.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByText("Community time zone saved.", { exact: true })).toBeVisible();

    // A full-date field members can share with the community.
    await page.goto(`/c/${community.slug}/admin/profile-fields`);
    await page.getByRole("region", { name: "Widget Toolbox" }).getByRole("button", { name: "Add date", exact: true }).press("Enter");
    await fillDate(page, field, "full-date");

    // The owner turns the Celebrations feature on from Features, then picks the date on its Admin page, at phone width.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${community.slug}/admin`);
    await expect(page.getByRole("link", { name: /^Celebrations/ })).toHaveCount(0);
    await setFeature(page, community.slug, "Celebrations", "On");
    await page.goto(`/c/${community.slug}/admin`);
    await page.getByRole("link", { name: /^Celebrations/ }).click();
    await expect(page.getByRole("heading", { name: "Celebrations", exact: true, level: 1 })).toBeVisible();
    const celebrations = page.getByRole("form", { name: "Milestone Celebrations", exact: true });
    await expect(celebrations.getByRole("button", { name: "Save changes", exact: true })).toHaveCount(0);
    await celebrations.getByLabel("Celebrated date", { exact: true }).selectOption({ label: field });
    expect(await fitsWidth(page)).toBe(true);
    await celebrations.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByText("Milestone celebrations saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(celebrations.getByLabel("Celebrated date", { exact: true })).toHaveValue(/.+/);
    expect(await fitsWidth(page)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 900 });

    // A member shares a date whose first week ends today, without consenting to a celebration.
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, communityName, memberName);
    await member.goto(`/c/${community.slug}/profile`);
    const form = member.getByRole("form", { name: field, exact: true });
    await form.getByRole("button", { expanded: false }).first().click();
    await form.getByLabel(field, { exact: true }).fill(startDate);
    await form.getByRole("radio", { name: "Community members", exact: true }).check();
    await member.getByRole("button", { name: "Save and share", exact: true }).click();
    await expect(member.getByText(`${field} saved.`, { exact: true })).toBeVisible();
    const consent = member.getByRole("checkbox", { name: "Celebrate my milestones in Community Chat", exact: true });
    await expect(consent).not.toBeChecked();

    const congratulations = (current: Page) => current.getByRole("article").filter({ hasText: `Congratulations, ${memberName}!` });
    for (const current of [page, member]) {
      await current.goto(`/c/${community.slug}/chat`);
      await expect(current.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      await expect(current.getByText(`${memberName} joined the community.`, { exact: true })).toBeVisible();
      await expect(congratulations(current)).toHaveCount(0);
    }

    // Consent posts the card at once: it arms the timer, and the milestone is already due.
    await member.goto(`/c/${community.slug}/profile`);
    await expect(consent).not.toBeChecked();
    await consent.check();
    await expect(member.getByText("Celebration choice saved.", { exact: true })).toBeVisible();
    await expect(consent).toBeChecked();

    await page.reload();
    await member.goto(`/c/${community.slug}/chat`);
    const ownerCard = congratulations(page);
    const memberCard = congratulations(member);
    for (const card of [ownerCard, memberCard]) {
      // The card arrives when the API's timer fires, so allow it more than the default wait.
      await expect(card).toHaveCount(1, { timeout: 30_000 });
      await expect(card.getByText(`Congratulations, ${memberName}!`, { exact: true })).toBeVisible();
      await expect(card.getByText(`1 week since their ${field}`, { exact: true })).toBeVisible();
      await expect(card.getByText("Celebration", { exact: true }).first()).toBeVisible();
      await expect(card).not.toContainText(startDate);
    }

    // Members react to it and reply to it.
    const { sheet: reactionSheet } = await openMessageActions(ownerCard);
    await expect(reactionSheet.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await expect(reactionSheet.getByRole("button", { name: "Remove", exact: true })).toHaveCount(0);
    await reactionSheet.getByRole("button", { name: "Celebrate", exact: true }).click();
    await expect(ownerCard.getByRole("button", { name: "Celebrate, 1 reaction" })).toHaveAttribute("aria-pressed", "true");
    await expect(memberCard.getByRole("button", { name: "Celebrate, 1 reaction" })).toHaveAttribute("aria-pressed", "false");
    await (await openMessageActions(ownerCard)).sheet.getByRole("button", { name: "Reply", exact: true }).click();
    await page.getByLabel("Message", { exact: true }).fill("Well done, Dana.");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const reply = (current: Page) => current.getByRole("article").filter({ has: current.locator(".message-text").getByText("Well done, Dana.", { exact: true }) });
    for (const current of [page, member]) {
      await expect(reply(current)).toBeVisible();
      await expect(reply(current).locator(".chat-quote")).toHaveText(`Celebrating ${memberName}: 1 week`);
    }

    // The card fits a phone, with its reaction.
    await member.setViewportSize({ width: 390, height: 844 });
    await expect(memberCard).toBeVisible();
    await expect(memberCard.getByRole("button", { name: "Celebrate, 1 reaction" })).toBeVisible();
    expect(await fitsWidth(member)).toBe(true);
    await member.setViewportSize({ width: 1280, height: 720 });

    // Withdrawing consent keeps the card already posted and posts no more.
    await member.goto(`/c/${community.slug}/profile`);
    await expect(consent).toBeChecked();
    await consent.uncheck();
    await expect(member.getByText("Celebration choice saved.", { exact: true })).toBeVisible();
    await expect(consent).not.toBeChecked();
    await member.reload();
    await expect(consent).not.toBeChecked();
    for (const current of [page, member]) {
      await current.goto(`/c/${community.slug}/chat`);
      await expect(current.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      await expect(congratulations(current)).toHaveCount(1);
    }

    // Turning the feature off hides the card already posted, and the page leaves Admin; turning it on brings the card back.
    await setFeature(page, community.slug, "Celebrations", "Off");
    for (const current of [page, member]) {
      await current.goto(`/c/${community.slug}/chat`);
      await expect(current.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      await expect(congratulations(current)).toHaveCount(0);
    }
    await page.goto(`/c/${community.slug}/admin`);
    await expect(page.getByRole("link", { name: /^Celebrations/ })).toHaveCount(0);
    await setFeature(page, community.slug, "Celebrations", "On");
    for (const current of [page, member]) {
      await current.goto(`/c/${community.slug}/chat`);
      await expect(congratulations(current)).toHaveCount(1);
    }
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
  }
});
