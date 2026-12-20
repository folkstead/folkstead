import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { communitiesSchema, currentTimeZoneName } from "../../../libs/contracts/src/community.js";
import { createCommunity, invite, join, setFeature, signUp, waitForAnimations } from "./fixtures.js";

const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("an owner sets the community time zone and turns join notices off on the Features page, and a new member's join posts no notice", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const memberContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const laterContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  try {
    const member = await memberContext.newPage();
    const later = await laterContext.newPage();
    const errors: string[] = [];
    for (const current of [page, member, later]) current.on("pageerror", (error) => errors.push(error.message));

    const name = "Notice Garden";
    const memberEmail = "automatic-posts-member@example.test";
    const laterEmail = "automatic-posts-later@example.test";
    await signUp(page, "automatic-posts-owner@example.test");
    await createCommunity(page, name, "Notice owner");
    const community = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json()).find((item) => item.name === name);
    if (!community) throw new Error("Expected the community");
    // The create form sends the device zone, so a new community never starts without one.
    expect(community.timeZone).not.toBe("");

    // The owner sets the zone at phone width, where the opener and its hint must fit.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${community.slug}/admin/community-details`);
    const zoneForm = page.getByRole("form", { name: "Time Zone" });
    const zone = zoneForm.getByRole("button", { name: /^Community time zone:/ });
    await expect(zoneForm.getByRole("heading", { name: "Time Zone", exact: true })).toBeVisible();
    const city = currentTimeZoneName(community.timeZone).replaceAll("_", " ").split("/").at(-1);
    await expect(zone).toHaveText("Community time zone: " + city);
    await expect(zoneForm.getByText("Decides when a day starts for Chat’s scheduled posts, and is the starting zone for new Meetups.")).toBeVisible();
    await expect(zoneForm.getByRole("button", { name: "Save changes", exact: true })).toBeDisabled();
    expect(await fitsWidth(page)).toBe(true);
    await zone.click();
    const sheet = page.getByRole("dialog", { name: "Time Zone" });
    await waitForAnimations(sheet);
    await sheet.getByRole("searchbox", { name: "Search by city or region" }).fill("Auckland");
    await sheet.getByRole("button", { name: /^Auckland/ }).click();
    await expect(zone).toBeFocused();
    await zoneForm.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByText("Community time zone saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(zone).toHaveText("Community time zone: Auckland");
    expect(await fitsWidth(page)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 720 });

    // A new Meetup starts in that zone, not the device zone.
    await page.goto(`/c/${community.slug}/meetups/new`);
    await expect(page.getByRole("button", { name: "Time zone Auckland, the community’s zone", exact: true })).toBeVisible();

    // A member joins while join notices are on, and the owner sees the notice.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`/c/${community.slug}/admin/members-and-invitations`);
    const firstInvitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(firstInvitation).pathname);
    await join(member, name, "Early member");
    const notice = (current: Page, who: string) => current.getByText(`${who} joined the community.`, { exact: true });
    await page.goto(`/c/${community.slug}/chat`);
    await expect(notice(page, "Early member")).toBeVisible();

    // The owner turns join notices off from the Features page, at phone width. The old notice is hidden, not deleted.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${community.slug}/admin/automatic-posts`);
    await expect(page).toHaveURL(new RegExp(`/c/${community.slug}/admin/features$`));
    await expect(page.getByRole("heading", { name: "Features", exact: true, level: 1 })).toBeVisible();
    expect(await fitsWidth(page)).toBe(true);
    await setFeature(page, community.slug, "Join Notices", "Off");
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`/c/${community.slug}/chat`);
    await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
    await expect(notice(page, "Early member")).toHaveCount(0);

    // A member who joins now is not announced, to themselves or to the owner.
    await page.goto(`/c/${community.slug}/admin/members-and-invitations`);
    const secondInvitation = await invite(page, laterEmail);
    await signUp(later, laterEmail, new URL(secondInvitation).pathname);
    await join(later, name, "Quiet member");
    for (const current of [later, page]) {
      await current.goto(`/c/${community.slug}/chat`);
      await expect(current.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      await expect(notice(current, "Quiet member")).toHaveCount(0);
      await expect(notice(current, "Early member")).toHaveCount(0);
    }

    // Turning it back on returns the notice that was hidden, and posts none for the member who joined meanwhile.
    await setFeature(page, community.slug, "Join Notices", "On");
    for (const current of [later, page]) {
      await current.goto(`/c/${community.slug}/chat`);
      await expect(notice(current, "Early member")).toBeVisible();
      await expect(notice(current, "Quiet member")).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
    await laterContext.close();
  }
});
