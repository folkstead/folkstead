import { expect, test } from "@playwright/test";
import { openAccountMenu, signUp } from "./fixtures.js";

const current = "1.0.0";
const release = (version: string, note: string) => ({ version, date: "2026-11-30", changes: [note], commitSha: "ad6d0133ef63235e1efee10df3711623ef905676" });
const releases = [release("1.10.0", "Release notes 1"), release("1.2.0", "Release notes 2"), release(current, "Release notes 3"), release("0.9.9", "Release notes 4")];

test("a newer release waits for unsaved input and other dialogs, then refreshes the current URL on confirmation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let served = releases.slice(2);
  await page.route("**/changelog.json", (route) => route.fulfill({ json: served }));
  const update = page.getByRole("dialog", { name: "A new version is available", exact: true });
  const check = async () => {
    const response = page.waitForResponse("**/changelog.json");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await response;
  };

  await signUp(page, "release-update@example.test");
  await expect(page.getByRole("heading", { name: "Your Communities", level: 1, exact: true })).toBeVisible();
  await page.goto("/communities/new");
  const name = page.getByLabel("Community name (required)", { exact: true });
  await expect(name).toBeVisible();
  await check();
  await expect(update).toBeHidden();

  // Nothing newer than this version, then a release newer than it while the form holds input.
  await name.fill("Unsaved update check");
  served = releases;
  await check();
  await expect(update).toBeHidden();
  await expect(name).toHaveValue("Unsaved update check");

  // Another open dialog also holds the prompt back.
  await name.fill("");
  await expect(update).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(update).toBeHidden();
  // A signed-in phone's header has no version button; the account menu's version opens the same changelog.
  await (await openAccountMenu(page)).getByRole("button", { name: /^Open changelog, version / }).click();
  const history = page.getByRole("dialog", { name: "Changelog", exact: true });
  await expect(history).toBeVisible();
  served = [release("1.11.0", "Release notes 0"), ...releases];
  await check();
  await expect(update).toBeHidden();
  await history.getByRole("button", { name: "Close changelog" }).click();
  await expect(update).toBeVisible();

  // Only the newer releases, newest first, within the phone viewport.
  await expect(update.getByRole("heading", { name: "A new version is available", level: 2 })).toBeVisible();
  await expect(update.getByRole("heading", { level: 3 })).toHaveText(["v1.11.0", "v1.10.0", "v1.2.0"]);
  const note = update.getByText("Release notes 0", { exact: true });
  await expect(note).toBeVisible();
  await expect(note).toHaveCSS("font-size", "16px");
  await expect(update.getByRole("button", { name: "OK, refresh", exact: true })).toBeFocused();
  await expect(update.getByRole("region", { name: "What changed" })).not.toBeFocused();
  await expect(update.getByText("Release notes 3")).toHaveCount(0);
  const box = await update.boundingBox();
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
  expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
  // Three short releases: the dialog fits its content instead of filling the 86% cap.
  expect(box?.height ?? Infinity).toBeLessThan(844 * 0.86);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  // On a desktop it is as wide as the changelog, and still only as tall as its content.
  await page.setViewportSize({ width: 1280, height: 800 });
  const wide = await update.boundingBox();
  expect(Math.round(wide?.width ?? 0)).toBe(960);
  expect(wide?.height ?? Infinity).toBeLessThan(800 * 0.86);
  await page.setViewportSize({ width: 390, height: 844 });

  // Escape dismisses it for 1.11.0 only.
  await page.keyboard.press("Escape");
  await expect(update).toBeHidden();
  await check();
  await expect(update).toBeHidden();
  // The account menu opened from Your Communities. Reopen the form before testing refresh.
  await page.getByRole("link", { name: "Create a community", exact: true }).click();
  await expect(page).toHaveURL(/\/communities\/new$/);
  await expect(name).toBeVisible();
  served = [release("1.12.0", "Release notes 00"), ...served];
  await check();
  await expect(update.getByRole("heading", { level: 3 })).toHaveText(["v1.12.0", "v1.11.0", "v1.10.0", "v1.2.0"]);

  served = releases.slice(2);
  const navigation = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame());
  await update.getByRole("button", { name: "OK, refresh", exact: true }).click();
  await navigation;
  await expect(page).toHaveURL(/\/communities\/new$/);
  await expect(name).toBeVisible();
  expect(await page.evaluate(() => performance.getEntriesByType("navigation").map((entry) => entry instanceof PerformanceNavigationTiming ? entry.type : ""))).toEqual(["reload"]);
  await expect(update).toBeHidden();
});
