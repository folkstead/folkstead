import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { openAccountMenu } from "./fixtures.js";

type Rgb = [number, number, number];

export const accentTokens = ["primary", "primary-foreground", "secondary", "ring"] as const;

export function withoutAccents(colors: Record<string, string>) {
  return Object.fromEntries(Object.entries(colors).filter(([name]) => !accentTokens.some((accent) => accent === name)));
}

/** The header's display mode toggle, named for the mode it switches to. Signed in, the account menu has the choice instead. */
export function displayMode(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: /^Switch to (light|dark) mode$/ });
}

/** The display mode this browser has saved, or null while it follows the device. */
export function savedDisplayMode(page: Page) {
  return page.evaluate(() => localStorage.getItem("folkstead.display-mode"));
}

/** The account menu's Light and Dark buttons. Open the menu first. */
export function displayModeChoice(page: Page, mode: "light" | "dark") {
  return page.locator("#account-menu").getByRole("group", { name: "Display mode", exact: true })
    .getByRole("button", { name: mode === "dark" ? "Dark" : "Light", exact: true });
}

/** Chooses a mode, in the account menu or with the signed-out header's toggle, then checks the page shows it and the browser saved it. */
export async function chooseDisplayMode(page: Page, mode: "light" | "dark") {
  const html = page.locator("html");
  const account = page.getByRole("banner").getByRole("button", { name: "Account menu", exact: true });
  await expect(account.or(displayMode(page))).toBeVisible();
  if (await account.isVisible()) {
    await openAccountMenu(page);
    await displayModeChoice(page, mode).click();
    await expect(displayModeChoice(page, mode)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(page.locator("#account-menu")).toHaveCount(0);
  } else {
    // Before any choice the page shows Light without saving it; switch away and back to save it.
    if (await html.getAttribute("data-mode") === mode && await savedDisplayMode(page) !== mode) {
      await displayMode(page).click();
      await expect(html).not.toHaveAttribute("data-mode", mode);
    }
    if (await html.getAttribute("data-mode") !== mode) await displayMode(page).click();
    await expect(displayMode(page)).toHaveAccessibleName(mode === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }
  await expect(html).toHaveAttribute("data-mode", mode);
  await expect.poll(() => savedDisplayMode(page)).toBe(mode);
}

/** Forgets the saved choice so the page returns to the Light default. */
export async function forgetDisplayMode(page: Page) {
  await page.evaluate(() => localStorage.removeItem("folkstead.display-mode"));
  await page.reload();
}

/** Resolves theme tokens to computed colors as seen from the given element. */
export async function tokens(target: Locator) {
  return target.evaluate((element) => {
    const names = [
      "background", "foreground", "card", "field", "muted", "popover", "raised", "muted-foreground", "primary", "primary-foreground", "secondary",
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

export function rgb(value: string | undefined): Rgb {
  const match = /^rgba?\((\d+), (\d+), (\d+)/.exec(value ?? "");
  if (!match) throw new Error("Expected a computed rgb color, received " + String(value));
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function luminance([red, green, blue]: Rgb) {
  const channel = (value: number) => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

export function contrast(first: string | undefined, second: string | undefined) {
  const [one, two] = [luminance(rgb(first)), luminance(rgb(second))];
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

export function expectReadable(colors: Record<string, string>, mode: "light" | "dark") {
  const text: [string, string][] = [
    ["foreground", "background"], ["foreground", "card"], ["foreground", "secondary"],
    ["muted-foreground", "background"], ["muted-foreground", "card"],
    ["primary", "background"], ["primary", "card"], ["primary", "secondary"], ["primary-foreground", "primary"],
    ["destructive", "card"], ["destructive", "background"], ["success", "card"], ["success", "background"],
    ["foreground", "muted"], ["foreground", "field"], ["muted-foreground", "muted"], ["primary", "muted"],
    ["destructive", "destructive-surface"], ["success", "success-surface"],
    ["muted-foreground", "secondary"], ["foreground", "popover"], ["primary", "popover"], ["foreground", "destructive-surface"], ["muted-foreground", "destructive-surface"],
    ["destructive", "field"], ["destructive", "muted"], ["destructive", "secondary"], ["destructive", "popover"], ["success", "secondary"],
    ["primary", "destructive-surface"], ["foreground", "raised"], ["muted-foreground", "raised"],
  ];
  for (const [foreground, background] of text) {
    expect(contrast(colors[foreground], colors[background]), mode + " " + foreground + " on " + background).toBeGreaterThanOrEqual(4.5);
  }
  for (const background of ["background", "card", "field", "secondary", "muted", "raised"]) {
    expect(contrast(colors.ring, colors[background]), mode + " focus ring on " + background).toBeGreaterThanOrEqual(3);
  }
  for (const background of ["card", "field", "background"]) {
    expect(contrast(colors["border-strong"], colors[background]), mode + " control border on " + background).toBeGreaterThanOrEqual(3);
  }
  const backgroundIsDark = luminance(rgb(colors.background)) < 0.2;
  expect(backgroundIsDark, mode + " background").toBe(mode === "dark");
}
