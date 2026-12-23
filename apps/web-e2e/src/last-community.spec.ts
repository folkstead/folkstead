import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { communitySwitcherButton, createCommunity, invite, join, signIn, signOut, signUp } from "./fixtures.js";

const storageKey = "folkstead.last-community.v1";

function remembered(page: Page) {
  return page.evaluate((key) => window.localStorage.getItem(key), storageKey);
}

test("a launch opens the last community, and stops once the membership ends", async ({ page, browser }) => {
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const memberEmail = "launch-member@example.test";
    await signUp(page, "launch-owner@example.test");
    await createCommunity(page, "Launch Circle", "Launch owner");
    const invitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, "Launch Circle", "Neighbor");

    // Opening any page inside the community records it; a launch then returns to its Home.
    await member.goto("/c/launch-circle/chat");
    await expect(member.getByRole("heading", { name: "Chat", exact: true })).toBeVisible();
    await member.goto("/");
    await expect(member).toHaveURL(/\/c\/launch-circle\/home$/);
    await expect(member.getByText(/Good (?:morning|afternoon|evening), Neighbor$/)).toBeVisible();

    // The header brand is not a launch.
    await member.getByRole("banner").getByRole("link", { name: "folkstead", exact: true }).click();
    await expect(member).toHaveURL(/\/communities$/);
    await expect(member.getByRole("heading", { name: "Your Communities", level: 1 })).toBeVisible();
    await member.getByRole("link", { name: /^Open Launch Circle/ }).press("Enter");
    await expect(member).toHaveURL(/\/c\/launch-circle\/home$/);
    await member.getByRole("link", { name: "About Launch Circle", exact: true }).click();
    await expect(member.getByRole("heading", { name: "About", exact: true, level: 1 })).toBeVisible();
    await member.goBack();
    await expect(member).toHaveURL(/\/c\/launch-circle\/home$/);
    await member.getByRole("banner").getByRole("link", { name: "folkstead", exact: true }).click();
    await member.getByRole("link", { name: "Open Your Week", exact: true }).click();
    await member.getByRole("link", { name: "Back to Launch Circle", exact: true }).click();
    await expect(member).toHaveURL(/\/c\/launch-circle\/home$/);

    // Once the membership ends, the next launch opens Your Communities without an error, and forgets the community.
    await page.goto("/c/launch-circle/admin/members-and-invitations");
    const access = page.getByRole("region", { name: "Member Access", exact: true });
    await access.getByRole("button", { name: "Manage Neighbor", exact: true }).click();
    await access.getByRole("button", { name: "Suspend access", exact: true }).click();
    await access.getByRole("button", { name: "Confirm suspension", exact: true }).click();
    await expect(page.getByText("Neighbor’s access suspended.", { exact: true })).toBeVisible();
    await member.goto("/");
    await expect(member).toHaveURL(/\/communities$/);
    await expect(member.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();
    await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toHaveCount(0);
    expect(await remembered(member)).toBeNull();
    await member.goto("/communities/dashboard");
    await expect(member.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "Back to Launch Circle", exact: true })).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});

test("signing out forgets the community, so another account's sign-in opens Your Communities", async ({ page }) => {
  const firstEmail = "launch-first@example.test";
  const secondEmail = "launch-second@example.test";
  await signUp(page, firstEmail);
  await createCommunity(page, "First Launch", "First owner");
  await page.goto("/");
  await expect(page).toHaveURL(/\/c\/first-launch\/home$/);
  expect(await remembered(page)).not.toBeNull();
  await signOut(page);
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  expect(await remembered(page)).toBeNull();

  await signUp(page, secondEmail);
  await expect(page).toHaveURL(/\/communities$/);
  await expect(communitySwitcherButton(page)).toBeVisible();
  await signOut(page);
  await signIn(page, firstEmail);
  await expect(page).toHaveURL(/\/communities$/);
});
