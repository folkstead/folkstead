import { expect, test } from "@playwright/test";
import { openAccountMenu, signUp } from "./fixtures.js";

test("the account menu version opens the changelog built from git history", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signUp(page, "changelog-reader@example.test");

  const menu = await openAccountMenu(page);
  const version = menu.getByRole("link", { name: /^Changelog, version / });
  await expect(version).toHaveText(/^Folkstead v\d+\.\d+\.\d+/);
  await version.click();
  await expect(page).toHaveURL(/\/changelog$/);
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveTitle("Changelog · Folkstead");
  await expect(page.getByRole("heading", { name: "Changelog", level: 1, exact: true })).toBeVisible();

  const first = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "v0.0.0", exact: true }) });
  await expect(first.getByText("Initial commit", { exact: true })).toBeVisible();
  const commit = first.getByRole("link", { name: "Commit ad6d013 (opens in a new tab)", exact: true });
  await expect(commit).toHaveAttribute("href", "https://github.com/folkstead/folkstead/commit/ad6d0133ef63235e1efee10df3711623ef905676");
  await expect(commit).toHaveAttribute("target", "_blank");
  await expect(commit).toHaveAttribute("rel", "noopener noreferrer");

  const pull = page.getByRole("link", { name: "PR #53 (opens in a new tab)", exact: true });
  await expect(pull).toHaveAttribute("href", "https://github.com/folkstead/folkstead/pull/53");

  // Long subjects wrap rather than scroll the page sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
