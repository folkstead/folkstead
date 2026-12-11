import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { createCommunity, signIn, signUp } from "./fixtures.js";

type Rgb = [number, number, number];

function displayMode(page: Page) {
  return page.getByRole("banner").getByRole("combobox", { name: "Display mode", exact: true });
}

function colorScheme(page: Page) {
  return page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
}

/** Resolves theme tokens to computed colors as seen from the given element. */
async function tokens(target: Locator) {
  return target.evaluate((element) => {
    const names = [
      "background", "foreground", "card", "field", "muted", "popover", "muted-foreground", "primary", "primary-foreground", "secondary",
      "border", "border-strong", "destructive", "destructive-surface", "success", "success-surface", "ring",
    ];
    const probe = document.createElement("span");
    element.append(probe);
    const result: Record<string, string> = {};
    for (const name of names) {
      probe.style.color = "var(--" + name + ")";
      result[name] = getComputedStyle(probe).color;
    }
    probe.remove();
    return result;
  });
}

function rgb(value: string | undefined): Rgb {
  const match = /^rgba?\((\d+), (\d+), (\d+)/.exec(value ?? "");
  if (!match) throw new Error("Expected a computed rgb color, received " + String(value));
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function luminance([red, green, blue]: Rgb) {
  const channel = (value: number) => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

function contrast(first: string | undefined, second: string | undefined) {
  const [one, two] = [luminance(rgb(first)), luminance(rgb(second))];
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

function expectReadable(colors: Record<string, string>, mode: "light" | "dark") {
  const text: [string, string][] = [
    ["foreground", "background"], ["foreground", "card"], ["foreground", "secondary"],
    ["muted-foreground", "background"], ["muted-foreground", "card"],
    ["primary", "background"], ["primary", "card"], ["primary", "secondary"], ["primary-foreground", "primary"],
    ["destructive", "card"], ["destructive", "background"], ["success", "card"], ["success", "background"],
    ["foreground", "muted"], ["foreground", "field"], ["muted-foreground", "muted"], ["primary", "muted"],
    ["destructive", "destructive-surface"], ["success", "success-surface"],
    ["muted-foreground", "secondary"], ["foreground", "destructive-surface"], ["muted-foreground", "destructive-surface"],
    ["primary", "destructive-surface"],
  ];
  for (const [foreground, background] of text) {
    expect(contrast(colors[foreground], colors[background]), mode + " " + foreground + " on " + background).toBeGreaterThanOrEqual(4.5);
  }
  for (const background of ["background", "card", "field"]) {
    expect(contrast(colors.ring, colors[background]), mode + " focus ring on " + background).toBeGreaterThanOrEqual(3);
  }
  for (const background of ["card", "field", "background"]) {
    expect(contrast(colors["border-strong"], colors[background]), mode + " control border on " + background).toBeGreaterThanOrEqual(3);
  }
  const backgroundIsDark = luminance(rgb(colors.background)) < 0.2;
  expect(backgroundIsDark, mode + " background").toBe(mode === "dark");
}

test("System follows the device until a choice is saved, and the saved choice applies before the app loads", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/sign-in");
  const control = displayMode(page);
  await expect(control).toHaveValue("system");
  await expect.poll(() => colorScheme(page)).toBe("light");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => colorScheme(page)).toBe("dark");

  await control.selectOption({ label: "Light" });
  await expect.poll(() => colorScheme(page)).toBe("light");
  await page.reload();
  await expect(displayMode(page)).toHaveValue("light");
  await expect.poll(() => colorScheme(page)).toBe("light");

  await displayMode(page).selectOption({ label: "Dark" });
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => colorScheme(page)).toBe("dark");

  // Without the application bundle, only the document's own startup can apply the saved mode.
  // The dev server injects styles from the bundle, so check the mode the stylesheet keys on.
  await page.route(/\/src\/main\.tsx/, (route) => route.abort());
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.mode)).toBe("dark");
  await page.unroute(/\/src\/main\.tsx/);
  await page.reload();

  await displayMode(page).selectOption({ label: "System" });
  await expect.poll(() => colorScheme(page)).toBe("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => colorScheme(page)).toBe("dark");
  await page.reload();
  await expect(displayMode(page)).toHaveValue("system");
});

test("Display mode falls back to System when browser storage is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() { throw new DOMException("Storage is disabled", "SecurityError"); },
    });
  });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/sign-in");
  await expect(displayMode(page)).toHaveValue("system");
  await expect.poll(() => colorScheme(page)).toBe("dark");

  await displayMode(page).selectOption({ label: "Light" });
  await expect.poll(() => colorScheme(page)).toBe("light");
  await expect(page.getByRole("heading", { name: "Your people are here." })).toBeVisible();

  await page.reload();
  await expect(displayMode(page)).toHaveValue("system");
  await expect.poll(() => colorScheme(page)).toBe("dark");
});

test("Dark mode covers signed-out and community pages with a shared palette and keeps saved community palettes", async ({ page }) => {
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

  await displayMode(page).selectOption({ label: "Dark" });
  await expect.poll(() => colorScheme(page)).toBe("dark");
  const darkShell = await tokens(shell);
  const darkCommunity = await tokens(community);
  expectReadable(darkShell, "dark");
  expectReadable(darkCommunity, "dark");
  expect(darkCommunity, "communities share the dark palette").toEqual(darkShell);

  const pageBackground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(luminance(rgb(pageBackground)) < 0.2 || pageBackground === "rgba(0, 0, 0, 0)").toBe(true);
  expect(luminance(rgb(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)))).toBeLessThan(0.2);

  // Keyboard focus stays visible against the dark surfaces.
  const control = displayMode(page);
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
  await displayMode(page).selectOption({ label: "Light" });
  await page.goto("/c/lantern-kitchen/home");
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  expect((await tokens(community)).primary).toBe(lightCommunity.primary);

  // The choice belongs to this browser, so it survives signing out and back in.
  await displayMode(page).selectOption({ label: "Dark" });
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(displayMode(page)).toHaveValue("dark");
  await expect.poll(() => colorScheme(page)).toBe("dark");
  expectReadable(await tokens(shell), "dark");
  await signIn(page, "display-mode-owner@example.test");
  await expect(page.getByRole("heading", { name: "Your Communities", exact: true })).toBeVisible();
  await expect(displayMode(page)).toHaveValue("dark");
  await expect.poll(() => colorScheme(page)).toBe("dark");
});

test("Display mode stays compact, operable, and focus-visible at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/sign-in");
  const control = displayMode(page);
  const wrapper = page.locator(".display-mode");
  const box = await wrapper.boundingBox();
  if (!box) throw new Error("Expected the display mode control to be present");
  expect(box.width).toBeLessThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);

  await control.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(control).toBeFocused();
  expect(await wrapper.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe("none");

  await control.selectOption({ label: "Dark" });
  await expect.poll(() => colorScheme(page)).toBe("dark");
});

test("the phone header keeps two rows with wide fonts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "display-mode-phone@example.test");
  await expect(page.getByRole("heading", { name: "Your Communities", exact: true })).toBeVisible();
  // Wide fallback fonts on some systems must not push the header onto a third row.
  await page.addStyleTag({ content: "body { font-family: Verdana, 'DejaVu Sans', sans-serif; font-size: 105%; }" });
  const header = page.getByRole("banner");
  const top = async (locator: Locator) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error("Expected a visible header item");
    return Math.round(box.y);
  };
  const brandRow = await top(header.getByRole("link", { name: "folkstead", exact: true }));
  expect(await top(page.locator(".display-mode"))).toBeLessThanOrEqual(brandRow + 8);
  const account = header.getByRole("navigation", { name: "Account", exact: true });
  const accountRow = await top(account.getByRole("link", { name: "Your Communities", exact: true }));
  expect(accountRow).toBeGreaterThan(brandRow);
  expect(await top(account.getByRole("button", { name: "Sign out", exact: true }))).toBe(accountRow);
});
