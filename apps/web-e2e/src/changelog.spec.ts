import { expect, test } from "@playwright/test";
import { signUp } from "./fixtures.js";

test("the account menu's version opens the changelog built from git history", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signUp(page, "changelog-reader@example.test");
  await expect(page.getByRole("heading", { name: "Your Communities", level: 1, exact: true })).toBeVisible();
  // The header carries no version of its own; the account menu holds it.
  await expect(page.getByRole("banner").getByRole("button", { name: /^Open changelog, version / })).toHaveCount(0);

  const account = page.getByRole("banner").getByRole("button", { name: "Account menu", exact: true });
  await account.click();
  const version = page.locator("#account-menu").getByRole("button", { name: /^Open changelog, version / });
  await expect(version).toHaveText(/^Folkstead v\d+\.\d+\.\d+/);
  // Measure after the menu's entrance settles: its translate leaves the button at fractional positions,
  // where a box built from page coordinates can report 43.99998px for a 44px target.
  await page.locator("#account-menu").evaluate(async (menu) => {
    await Promise.allSettled(menu.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
  expect(await version.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await version.click();
  await expect(page.locator("#account-menu")).toHaveCount(0);
  const dialog = page.getByRole("dialog", { name: "Changelog", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Changelog", level: 2 })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close changelog", exact: true })).toBeFocused();
  await expect(dialog.getByRole("region", { name: "Release history" })).not.toBeFocused();

  const first = dialog.getByRole("article").filter({ has: page.getByRole("heading", { name: "v0.0.0", level: 3, exact: true }) });
  const note = first.getByText("Initial commit", { exact: true });
  await expect(note).toBeVisible();
  await expect(note).toHaveCSS("font-size", "16px");
  await expect(first.getByRole("heading", { level: 3 })).toHaveCSS("font-size", "17px");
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

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(account).toBeFocused();
  await expect(account).toHaveAttribute("aria-expanded", "false");

  // On a desktop the dialog is wide and tall, 960px by 86% of the viewport.
  await page.setViewportSize({ width: 1280, height: 800 });
  await account.click();
  await version.click();
  await expect(dialog).toBeVisible();
  const wide = await dialog.boundingBox();
  expect(Math.round(wide?.width ?? 0)).toBe(960);
  expect(Math.round(wide?.height ?? 0)).toBe(Math.round(800 * 0.86));
  const noteMeasure = await note.evaluate((item) => {
    const style = getComputedStyle(item);
    const canvas = document.createElement("canvas").getContext("2d");
    if (!canvas) throw new Error("Expected a canvas to measure the note font");
    canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return { width: item.getBoundingClientRect().width, limit: 65 * canvas.measureText("0").width };
  });
  expect(noteMeasure.width).toBeLessThanOrEqual(noteMeasure.limit);
  await dialog.getByRole("button", { name: "Close changelog", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(account).toBeFocused();
});
