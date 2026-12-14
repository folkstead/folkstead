import { expect, test } from "@playwright/test";
import { createCommunityWithApi, signUp, signUpWithForm } from "./fixtures.js";

const question = "How do I change my profile?";
const profileAnswer = "how-do-i-change-my-profile";
const privacyAnswer = "who-can-see-my-profile-answers";

test("a signed-out answer link returns to the same answer after sign-up", async ({ page }) => {
  await page.goto("/help#" + profileAnswer);
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  await expect(page.getByText(question, { exact: true })).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).searchParams.get("next")).toBe("/help#" + profileAnswer);
  await signUpWithForm(page, "help-new-member@example.test", "/help#" + profileAnswer);
  await expect(page).toHaveURL(new RegExp("/help#" + profileAnswer + "$"));
  await expect(page.getByText(question, { exact: true })).toBeFocused();
  await expect(page.getByRole("link", { name: "who can see your answers" })).toBeVisible();
});

test("account and community Help use the same topics and support keyboard answer links at phone width", async ({ page, browser }) => {
  await signUp(page, "help-owner@example.test");
  const community = await createCommunityWithApi(page, "Help Garden", "Olive Owner");
  await page.goto("/c/" + community.slug + "/home");

  const desktop = page.getByRole("navigation", { name: "Community", exact: true });
  await desktop.getByRole("link", { name: "Help", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Help", level: 1 })).toBeVisible();
  const topics = page.getByRole("navigation", { name: "Help topics" }).getByRole("link");
  await expect(topics).toHaveText(["Getting Started", "Meetups", "Making Plans", "Staying Connected", "Privacy and Safety", "Troubleshooting"]);
  await expect(desktop.getByRole("link", { name: "Help", exact: true })).toHaveAttribute("aria-current", "page");

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 640 });
    const mobile = page.getByRole("navigation", { name: "Community mobile" });
    const more = mobile.getByRole("button", { name: "More", exact: true });
    await more.press("Enter");
    const help = mobile.getByRole("link", { name: "Help", exact: true });
    await expect(help).toHaveAttribute("aria-current", "page");
    await help.press("Enter");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }

  await topics.getByText("Getting Started", { exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Getting Started", exact: true })).toBeFocused();
  const profile = page.getByText(question, { exact: true });
  await profile.press("Enter");
  await page.keyboard.press("Tab");
  const related = page.getByRole("link", { name: "who can see your answers" });
  await expect(related).toBeFocused();
  await related.press("Enter");
  await expect(page).toHaveURL(new RegExp("/c/" + community.slug + "/help#" + privacyAnswer + "$"));
  const privacy = page.getByText("Who can see my profile answers?", { exact: true });
  await expect(privacy).toBeFocused();
  await expect(privacy).toBeInViewport();
  await expect(page.getByRole("link", { name: "Link to this answer: Who can see my profile answers?" })).toHaveAttribute("href", "/c/" + community.slug + "/help#" + privacyAnswer);
  await page.reload();
  await expect(privacy).toBeFocused();
  await expect(page.getByText("A required answer can still be private.", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Account menu" }).press("Enter");
  await page.getByRole("link", { name: "Help", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/help$/);
  expect(new URL(page.url()).pathname).toBe("/help");
  await expect(topics).toHaveCount(6);
  await expect(page.getByRole("navigation", { name: "Community mobile" })).toHaveCount(0);

  const outsider = await browser.newContext();
  try {
    const outsiderPage = await outsider.newPage();
    await signUp(outsiderPage, "help-outsider@example.test", "/c/" + community.slug + "/help#" + privacyAnswer);
    await expect(outsiderPage.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(outsiderPage.getByRole("navigation", { name: "Help topics" })).toHaveCount(0);
    await outsiderPage.goto("/help#" + privacyAnswer);
    await expect(outsiderPage.getByText("Who can see my profile answers?", { exact: true })).toBeFocused();
  } finally {
    await outsider.close();
  }
});
