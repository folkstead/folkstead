import { expect, test } from "@playwright/test";
import { createCommunity, signUp } from "./fixtures.js";

test("mobile community navigation stays reachable and reserves content space", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await signUp(page, "mobile-nav-owner@example.test");
  await createCommunity(page, "Mobile Garden", "Garden owner");

  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  const more = nav.getByRole("button", { name: "More", exact: true });
  await expect(nav).toBeVisible();
  const home = nav.getByRole("link", { name: "Home", exact: true });
  await expect(home).toBeVisible();
  await expect(nav.getByRole("link", { name: "Meetups", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Chat", exact: true })).toBeVisible();

  const geometry = await nav.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { bottom: box.bottom, viewport: window.innerHeight };
  });
  expect(geometry.bottom).toBe(geometry.viewport);

  await home.press("Enter");
  await expect(page).toHaveURL(/\/c\/mobile-garden\/home$/);
  await expect(home).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Propose a meetup", exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const inviteBox = await page.getByRole("link", { name: "Invite someone", exact: true }).boundingBox();
  const homeBarBox = await nav.boundingBox();
  if (!inviteBox || !homeBarBox) throw new Error("Expected the navigation and Home actions to be visible.");
  expect(inviteBox.y + inviteBox.height).toBeLessThanOrEqual(homeBarBox.y);

  await more.click();
  await expect(nav.getByRole("link", { name: "Members", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Profile", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Admin", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Conversations", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Invitations", exact: true })).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(nav.getByRole("link", { name: "Profile", exact: true })).toBeHidden();
  await expect(more).toBeFocused();

  await nav.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page).toHaveURL(/\/c\/mobile-garden\/chat$/);
  await expect(page.getByRole("heading", { name: "Chat", exact: true })).toBeVisible();

  await more.click();
  await nav.getByRole("link", { name: "Conversations", exact: true }).click();
  await expect(page).toHaveURL(/\/c\/mobile-garden\/conversations$/);
  await expect(page.getByRole("heading", { name: "Start a conversation" })).toBeVisible();
  await more.click();
  await expect(nav.getByRole("link", { name: "Conversations", exact: true })).toHaveAttribute("aria-current", "page");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const barBox = await nav.boundingBox();
  const submitBox = await page.getByRole("button", { name: "Post conversation" }).boundingBox();
  if (!barBox || !submitBox) throw new Error("Expected the navigation and post button to be visible.");
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(barBox.y + barBox.height).toBe(geometry.viewport);
  expect(submitBox.y + submitBox.height).toBeLessThanOrEqual(barBox.y);

  await nav.getByRole("link", { name: "Admin", exact: true }).press("Tab");
  await expect(page.getByLabel("Topic", { exact: true })).toBeFocused();
  await expect(more).toHaveAttribute("aria-expanded", "false");

  await page.setViewportSize({ width: 320, height: 250 });
  await more.click();
  const members = nav.getByRole("link", { name: "Members", exact: true });
  await expect(members).toBeInViewport({ ratio: 1 });
  await nav.getByRole("link", { name: "Profile", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/c\/mobile-garden\/profile$/);
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toHaveAttribute("data-status", "active");

  await page.setViewportSize({ width: 900, height: 640 });
  await expect(nav).toBeHidden();
  const desktopNav = page.getByRole("navigation", { name: "Community", exact: true });
  await expect(desktopNav.getByRole("link", { name: "Profile" })).toBeVisible();
  await expect(desktopNav.getByRole("link", { name: "Admin" })).toBeVisible();
  await expect(desktopNav.getByRole("link", { name: "Invitations" })).toHaveCount(0);
  await desktopNav.getByRole("link", { name: "Admin" }).click();
  await page.getByRole("link", { name: "Members & Invitations", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Members & Invitations", exact: true })).toBeVisible();
});
