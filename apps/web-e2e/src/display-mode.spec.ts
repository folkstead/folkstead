import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { createCommunity, openAccountMenu, signIn, signOut, signUp } from "./fixtures.js";
import { accentTokens, chooseDisplayMode, contrast, displayMode, displayModeChoice, expectReadable, luminance, rgb, savedDisplayMode, tokens, withoutAccents } from "./theme.js";

function colorScheme(page: Page) {
  return page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
}

test("Light is the default on any device, and the saved choice applies before the app loads", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/sign-in");
  const control = displayMode(page);
  await expect(control).toHaveAccessibleName("Switch to dark mode");
  expect(await savedDisplayMode(page)).toBeNull();
  await expect.poll(() => colorScheme(page)).toBe("light");
  await expect.poll(() => page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute("content"))).toBe("#f6f3ec");

  // Device color scheme changes never choose the mode.
  await page.emulateMedia({ colorScheme: "light" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => colorScheme(page)).toBe("light");

  await control.click();
  await expect.poll(() => colorScheme(page)).toBe("dark");
  await expect(control).toHaveAccessibleName("Switch to light mode");
  await expect.poll(() => savedDisplayMode(page)).toBe("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await expect(displayMode(page)).toHaveAccessibleName("Switch to light mode");
  await expect.poll(() => colorScheme(page)).toBe("dark");
  expect(await savedDisplayMode(page)).toBe("dark");

  // Without the application bundle, only the document's own startup can apply the saved mode.
  // The dev server injects styles from the bundle, so check the mode the stylesheet keys on.
  await page.route(/\/src\/main\.tsx/, (route) => route.abort());
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.mode)).toBe("dark");
  await page.unroute(/\/src\/main\.tsx/);
  await page.reload();
  await expect(displayMode(page)).toHaveAccessibleName("Switch to light mode");

  await displayMode(page).click();
  await expect.poll(() => colorScheme(page)).toBe("light");
  await expect.poll(() => savedDisplayMode(page)).toBe("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect.poll(() => colorScheme(page)).toBe("light");

  // Another tab's choice applies here too.
  const other = await page.context().newPage();
  await other.goto("/sign-in");
  await chooseDisplayMode(other, "dark");
  await expect.poll(() => colorScheme(page)).toBe("dark");
  await expect(displayMode(page)).toHaveAccessibleName("Switch to light mode");
  await other.close();
});

test("Display mode still switches when browser storage is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() { throw new DOMException("Storage is disabled", "SecurityError"); },
    });
  });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/sign-in");
  await expect(displayMode(page)).toHaveAccessibleName("Switch to dark mode");
  await expect.poll(() => colorScheme(page)).toBe("light");

  await displayMode(page).click();
  await expect.poll(() => colorScheme(page)).toBe("dark");
  await expect(displayMode(page)).toHaveAccessibleName("Switch to light mode");
  await expect(page.getByRole("heading", { name: "Your people are here." })).toBeVisible();

  await page.reload();
  await expect(displayMode(page)).toHaveAccessibleName("Switch to dark mode");
  await expect.poll(() => colorScheme(page)).toBe("light");
});

test("Dark mode covers signed-out and community pages, keeps the shell on Grove, and gives each community its own dark palette", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await signUp(page, "display-mode-owner@example.test");
  await createCommunity(page, "Lantern Kitchen", "Kitchen host");
  await page.goto("/c/lantern-kitchen/home");
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();

  const shell = page.locator("html");
  const community = page.locator(".community-view");
  const lightShell = await tokens(shell);
  const lightCommunity = await tokens(community);
  expectReadable(lightShell, "light");
  expectReadable(lightCommunity, "light");
  expect(lightCommunity.primary, "the saved Clay palette applies in light mode").not.toBe(lightShell.primary);

  await chooseDisplayMode(page, "dark");
  await expect.poll(() => colorScheme(page)).toBe("dark");
  const darkShell = await tokens(shell);
  const darkCommunity = await tokens(community);
  expectReadable(darkShell, "dark");
  expectReadable(darkCommunity, "dark");
  expect(withoutAccents(darkCommunity), "neutrals are shared in dark mode").toEqual(withoutAccents(darkShell));
  expect(withoutAccents(lightCommunity), "neutrals are shared in light mode").toEqual(withoutAccents(lightShell));
  expect(darkShell.primary, "the shell uses dark Grove").toBe("rgb(159, 204, 163)");
  expect(darkCommunity.primary, "the saved Clay palette applies in dark mode").toBe("rgb(228, 167, 140)");
  expect(darkCommunity.primary, "dark Clay is its own variant").not.toBe(lightCommunity.primary);
  for (const name of accentTokens) expect(darkCommunity[name], "dark Clay " + name).not.toBe(darkShell[name]);

  const pageBackground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(luminance(rgb(pageBackground)) < 0.2 || pageBackground === "rgba(0, 0, 0, 0)").toBe(true);
  expect(luminance(rgb(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)))).toBeLessThan(0.2);

  // Keyboard focus stays visible against the dark surfaces.
  await expect(displayMode(page)).toHaveCount(0);
  const control = page.getByRole("banner").getByRole("button", { name: "Account menu", exact: true });
  await control.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(control).toBeFocused();
  const focus = await control.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth), color: style.outlineColor };
  });
  expect(focus.style).not.toBe("none");
  expect(focus.width).toBeGreaterThanOrEqual(2);
  expect(contrast(focus.color, darkShell.card)).toBeGreaterThanOrEqual(3);

  // Changing the display mode leaves the saved community palette untouched.
  await page.goto("/c/lantern-kitchen/admin/appearance");
  await expect(page.getByRole("radio", { name: "Clay" })).toBeChecked();
  await expect.poll(() => colorScheme(page)).toBe("dark");
  await chooseDisplayMode(page, "light");
  await page.goto("/c/lantern-kitchen/home");
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  expect((await tokens(community)).primary).toBe(lightCommunity.primary);

  // The choice belongs to this browser, so it survives signing out and back in.
  await chooseDisplayMode(page, "dark");
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in/);
  expect(await savedDisplayMode(page)).toBe("dark");
  await expect(displayMode(page)).toHaveAccessibleName("Switch to light mode");
  await expect.poll(() => colorScheme(page)).toBe("dark");
  expectReadable(await tokens(shell), "dark");
  await signIn(page, "display-mode-owner@example.test");
  await expect(page.getByRole("heading", { name: "Your Communities", level: 1, exact: true })).toBeVisible();
  expect(await savedDisplayMode(page)).toBe("dark");
  await openAccountMenu(page);
  await expect(displayModeChoice(page, "dark")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => colorScheme(page)).toBe("dark");
});

test("Display mode is an icon button that stays compact, keyboard-operable, and focus-visible at every width", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/sign-in");
  const control = displayMode(page);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 700 });
    const box = await control.boundingBox();
    if (!box) throw new Error("Expected the display mode control to be present");
    expect(box.width).toBe(44);
    expect(box.height).toBe(44);
    await expect(control).toHaveText("");
    await expect(control.locator("svg")).toBeVisible();
    // Debug sits immediately to the left of the display mode button.
    const debug = await page.getByRole("banner").getByRole("button", { name: "Debug", exact: true }).boundingBox();
    if (!debug) throw new Error("Expected the Debug menu in development builds");
    expect(debug.x + debug.width).toBeLessThanOrEqual(box.x);
    expect(box.x - (debug.x + debug.width)).toBeLessThanOrEqual(8);
  }

  await control.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(control).toBeFocused();
  expect(await control.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe("none");

  await page.keyboard.press("Enter");
  await expect.poll(() => colorScheme(page)).toBe("dark");
  await expect.poll(() => savedDisplayMode(page)).toBe("dark");
  await expect(control).toBeFocused();
  await page.keyboard.press("Space");
  await expect.poll(() => colorScheme(page)).toBe("light");
  await expect.poll(() => savedDisplayMode(page)).toBe("light");
});

test("the phone header stays on one row with wide fonts", async ({ page }) => {
  await signUp(page, "display-mode-phone@example.test");
  await expect(page.getByRole("heading", { name: "Your Communities", level: 1, exact: true })).toBeVisible();
  // Wide fallback fonts on some systems must not push the header onto a second row.
  await page.addStyleTag({ content: "body { font-family: Verdana, 'DejaVu Sans', sans-serif; font-size: 105%; }" });
  const header = page.getByRole("banner");
  const top = async (locator: Locator) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error("Expected a visible header item");
    return Math.round(box.y);
  };
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const brandRow = await top(header.getByRole("link", { name: "folkstead", exact: true }));
    expect(Math.abs(await top(header.getByRole("button", { name: "Account menu", exact: true })) - brandRow)).toBeLessThanOrEqual(8);
    expect((await header.boundingBox())?.height ?? 0).toBeLessThanOrEqual(60);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  // The account menu holds Light and Dark, each a full-size target.
  await openAccountMenu(page);
  for (const mode of ["light", "dark"] as const) {
    const box = await displayModeChoice(page, mode).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.9);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  }
  await displayModeChoice(page, "dark").click();
  await expect.poll(() => colorScheme(page)).toBe("dark");
  await expect(displayModeChoice(page, "dark")).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
