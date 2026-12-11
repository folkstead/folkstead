import { expect, test } from "@playwright/test";
import { signUp } from "./fixtures.js";

test("the header version opens the changelog built from git history", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/sign-in");
  const trigger = page.getByRole("banner").getByRole("button", { name: /^Open changelog, version / });
  await expect(trigger).toBeVisible();
  expect((await trigger.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

  await signUp(page, "changelog-reader@example.test");
  await expect(page.getByRole("heading", { name: "Your Communities", level: 1, exact: true })).toBeVisible();
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveText(/^v\d+\.\d+\.\d+/);
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Changelog", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close changelog", exact: true })).toBeFocused();
  await expect(dialog.getByRole("region", { name: "Release history" })).not.toBeFocused();

  const first = dialog.getByRole("article").filter({ has: page.getByRole("heading", { name: "v0.0.0", level: 3, exact: true }) });
  await expect(first.getByText("Initial commit", { exact: true })).toBeVisible();
  const commit = first.getByRole("link", { name: "Commit ad6d013 (opens in a new tab)", exact: true });
  await expect(commit).toHaveAttribute("href", "https://github.com/folkstead/folkstead/commit/ad6d0133ef63235e1efee10df3711623ef905676");
  await expect(commit).toHaveAttribute("target", "_blank");
  await expect(commit).toHaveAttribute("rel", "noopener noreferrer");
  const pull = dialog.getByRole("link", { name: "PR #53 (opens in a new tab)", exact: true });
  await expect(pull).toHaveAttribute("href", "https://github.com/folkstead/folkstead/pull/53");

  // The dialog fits the phone viewport and nothing scrolls the page sideways.
  const box = await dialog.boundingBox();
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
  expect((box?.y ?? -1)).toBeGreaterThanOrEqual(0);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(812);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

  // On a desktop it is wide and tall, 960px by 86% of the viewport.
  await page.setViewportSize({ width: 1280, height: 800 });
  const wide = await dialog.boundingBox();
  expect(Math.round(wide?.width ?? 0)).toBe(960);
  expect(Math.round(wide?.height ?? 0)).toBe(Math.round(800 * 0.86));
  await page.setViewportSize({ width: 375, height: 812 });

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await dialog.getByRole("button", { name: "Close changelog", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});
