import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("an owner sets the community time zone and turns join notices off, and a new member's join posts no notice", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const memberContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  try {
    const member = await memberContext.newPage();
    const errors: string[] = [];
    for (const current of [page, member]) current.on("pageerror", (error) => errors.push(error.message));

    const name = "Notice Garden";
    const memberEmail = "automatic-posts-member@example.test";
    await signUp(page, "automatic-posts-owner@example.test");
    await createCommunity(page, name, "Notice owner");
    const community = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json()).find((item) => item.name === name);
    if (!community) throw new Error("Expected the community");
    // The create form sends the device zone, so a new community never starts without one.
    expect(community.timeZone).not.toBe("");

    // The owner sets the zone at phone width, where the select and its hint must fit.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${community.slug}/admin/community-details`);
    const zoneForm = page.getByRole("form", { name: "Time Zone" });
    const zone = zoneForm.getByLabel("Community time zone", { exact: true });
    await expect(zoneForm.getByRole("heading", { name: "Time Zone", exact: true })).toBeVisible();
    await expect(zone).toHaveValue(community.timeZone);
    await expect(zoneForm.getByText("Decides when a day starts for Chat’s scheduled posts, and is the starting zone for new Meetups.")).toBeVisible();
    await expect(zoneForm.getByRole("button", { name: "Save changes", exact: true })).toBeDisabled();
    expect(await fitsWidth(page)).toBe(true);
    await zone.selectOption("Pacific/Auckland");
    await zoneForm.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByText("Community time zone saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(zone).toHaveValue("Pacific/Auckland");
    expect(await fitsWidth(page)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 720 });

    // A new Meetup starts in that zone, not the device zone.
    await page.goto(`/c/${community.slug}/meetups/new`);
    await expect(page.getByLabel("Planning zone", { exact: true })).toHaveValue("Pacific/Auckland");

    // The owner turns join notices off from the Admin menu, at phone width.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${community.slug}/admin`);
    await page.getByRole("link", { name: /^Automatic Posts/ }).click();
    await expect(page.getByRole("heading", { name: "Automatic Posts", exact: true })).toBeVisible();
    const joinNotices = page.getByRole("group", { name: "Join notices", exact: true });
    const attendanceNotices = page.getByRole("group", { name: "Attendance notices", exact: true });
    const save = page.getByRole("form", { name: "Automatic Posts", exact: true }).getByRole("button", { name: "Save changes", exact: true });
    await expect(joinNotices.getByRole("radio", { name: "On", exact: true })).toBeChecked();
    await expect(attendanceNotices.getByRole("radio", { name: "On", exact: true })).toBeChecked();
    await expect(page.getByText("Posts a notice in Community Chat when someone joins.", { exact: true })).toBeVisible();
    await expect(page.getByText("Posts a notice when someone says Yes to a Meetup. It names them only if they chose to share their attendance.", { exact: true })).toBeVisible();
    await expect(page.getByText("Turning a notice off stops new ones. Notices already posted stay.", { exact: true })).toBeVisible();
    await expect(save).toBeDisabled();
    expect(await fitsWidth(page)).toBe(true);
    await joinNotices.getByRole("radio", { name: "Off", exact: true }).check();
    await save.click();
    await expect(page.getByText("Automatic posts saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(joinNotices.getByRole("radio", { name: "Off", exact: true })).toBeChecked();
    await expect(attendanceNotices.getByRole("radio", { name: "On", exact: true })).toBeChecked();
    expect(await fitsWidth(page)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 720 });

    // A member who joins now is not announced, to themselves or to the owner.
    await page.goto(`/c/${community.slug}/admin/members-and-invitations`);
    const invitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, name, "Quiet member");
    for (const current of [member, page]) {
      await current.goto(`/c/${community.slug}/chat`);
      await expect(current.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      await expect(current.getByText("No messages yet", { exact: true })).toBeVisible();
      await expect(current.getByText("Quiet member joined the community.", { exact: true })).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
  }
});
