import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { createCommunity, goToYourCommunities, invite, join, signUp } from "./fixtures.js";
import { chooseDisplayMode, contrast, expectReadable, forgetDisplayMode, savedDisplayMode, tokens, withoutAccents } from "./theme.js";

const lightInk = "rgb(54, 73, 97)";
const darkInk = "rgb(168, 195, 228)";
const lightClay = "rgb(121, 70, 53)";
const darkClay = "rgb(228, 167, 140)";
const darkAmber = "rgb(233, 164, 95)";
const darkGrove = "rgb(159, 204, 163)";
const themeNames = ["Grove", "Clay", "Ink", "Tide", "Plum", "Berry", "Ochre", "Amber", "Olive", "Slate"];

test("creation keeps the current action visible and accepts the default theme", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 680 });
  await signUp(page, "creation-default-theme@example.test");
  await page.getByRole("link", { name: "Create a community", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Create a Community", exact: true })).toBeVisible({ timeout: 15_000 });
  const next = page.getByRole("button", { name: "Continue", exact: true });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 680 });
    await expect(next).toBeInViewport();
  }
  await page.getByLabel("Community name (required)").fill("Default Theme Room");
  await page.getByLabel("What brings you together?").fill("Making things together.");
  await page.getByLabel(/Your name in this community/).fill("Owner");
  await next.click();
  await expect(page.getByRole("radio", { name: "Grove", exact: true })).toBeChecked();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 680 });
    await expect(next).toBeInViewport();
  }
  await next.click();
  const create = page.getByRole("button", { name: "Create community", exact: true });
  await page.setViewportSize({ width: 1280, height: 680 });
  await expect(page.getByRole("region", { name: "Community creation actions" })).toHaveCSS("position", "static");
  const guidelines = page.getByLabel(/Community guidelines/);
  const back = page.getByRole("button", { name: "Back", exact: true });
  const count = page.getByRole("status").filter({ hasText: "1 field needs attention" });
  const position = async () => Promise.all([back.boundingBox(), create.boundingBox()]);
  const draft = "Ask permission before sharing anyone's story.";
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 680 });
    await expect(create).toBeInViewport();
    const before = await position();
    await create.click();
    await expect(guidelines).toBeFocused();
    await expect(count).toBeVisible();
    await expect.poll(position).toEqual(before);
    await guidelines.fill(draft);
    await expect(count).toBeHidden();
    await expect.poll(position).toEqual(before);
    await guidelines.clear();
  }
  await guidelines.fill(draft);
  await back.click();
  await next.click();
  await expect(guidelines).toHaveValue(draft);
  await create.click();
  await expect(page.getByRole("heading", { name: "Default Theme Room is ready.", exact: true })).toBeVisible();
  await expect(page.locator(".community-view")).toHaveAttribute("data-theme", "grove");
});

function root(page: Page) {
  return page.locator("html");
}

async function outline(target: Locator) {
  return target.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth), color: style.outlineColor };
  });
}

test("a saved theme reaches each viewer in their own mode and stays in its community", async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await signUp(page, "themes-owner@example.test");
  await createCommunity(page, "Palette Room", "Owner");
  const invitation = await invite(page, "themes-member@example.test");
  await page.goto("/communities");
  await createCommunity(page, "Other Room", "Owner");

  const context = await browser.newContext({ colorScheme: "dark" });
  try {
    const member = await context.newPage();
    await signUp(member, "themes-member@example.test", new URL(invitation).pathname);
    await join(member, "Palette Room", "Guest");
    const memberFrame = member.locator(".community-view");
    await expect(memberFrame).toHaveAttribute("data-theme", "clay");
    // A dark device still starts in Light until the member chooses Dark.
    await expect(root(member)).toHaveAttribute("data-mode", "light");
    expect((await tokens(memberFrame)).primary).toBe(lightClay);
    await chooseDisplayMode(member, "dark");
    expect((await tokens(memberFrame)).primary).toBe(darkClay);
    await expect(root(member)).toHaveAttribute("data-mode", "dark");

    await page.goto("/c/palette-room/admin/appearance");
    const frame = page.locator(".community-view");
    await page.getByRole("radio", { name: "Ink", exact: true }).check();
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(frame).toHaveAttribute("data-theme", "ink");
    expect((await tokens(frame)).primary).toBe(lightInk);
    expectReadable(await tokens(frame), "light");

    await member.reload();
    await expect(memberFrame).toHaveAttribute("data-theme", "ink");
    const memberColors = await tokens(memberFrame);
    expect(memberColors.primary).toBe(darkInk);
    expectReadable(memberColors, "dark");
    expect(withoutAccents(memberColors)).toEqual(withoutAccents(await tokens(root(member))));
    expect(await savedDisplayMode(member)).toBe("dark");
    await chooseDisplayMode(member, "light");
    await expect.poll(async () => (await tokens(memberFrame)).primary).toBe(lightInk);
  } finally {
    await context.close();
  }

  await page.goto("/c/other-room/home");
  const other = page.locator(".community-view");
  await expect(other).toHaveAttribute("data-theme", "clay");
  expect((await tokens(other)).primary).toBe(lightClay);
  await chooseDisplayMode(page, "dark");
  await expect.poll(async () => (await tokens(other)).primary).toBe(darkClay);
  await page.goto("/c/palette-room/home");
  await expect.poll(async () => (await tokens(page.locator(".community-view"))).primary).toBe(darkInk);

  await goToYourCommunities(page);
  const palette = page.locator(".community-rows > li").filter({ hasText: "Palette Room" });
  const otherCard = page.locator(".community-rows > li").filter({ hasText: "Other Room" });
  await expect(palette).toHaveAttribute("data-theme", "ink");
  expect((await tokens(palette)).primary).toBe(darkInk);
  expect((await tokens(otherCard)).primary).toBe(darkClay);
  expect((await tokens(root(page))).primary).toBe(darkGrove);
});

test("text and keyboard focus stay readable in every palette and mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await signUp(page, "themes-focus@example.test");
  await createCommunity(page, "Focus Room", "Owner");
  await page.goto("/c/focus-room/admin/appearance");
  const frame = page.locator(".community-view");
  const primaries: string[] = [];
  for (const theme of [...themeNames.filter((name) => name !== "Clay"), "Clay"]) {
    await page.getByRole("radio", { name: theme, exact: true }).check();
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(frame).toHaveAttribute("data-theme", theme.toLowerCase());
    for (const mode of ["Light", "Dark"]) {
      await chooseDisplayMode(page, mode === "Dark" ? "dark" : "light");
      const colors = await tokens(frame);
      expectReadable(colors, mode === "Dark" ? "dark" : "light");
      primaries.push(colors.primary ?? "");

      const back = page.getByRole("navigation", { name: "Breadcrumb", exact: true }).getByRole("link", { name: "Back to Admin", exact: true });
      await back.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(back).toBeFocused();
      const link = await outline(back);
      const headerColors = await tokens(root(page));
      expect(link.style).not.toBe("none");
      expect(link.width).toBeGreaterThanOrEqual(2);
      expect(link.color).toBe(headerColors.ring);
      expect(contrast(link.color, headerColors.background)).toBeGreaterThanOrEqual(3);

      const radio = page.getByRole("radio", { name: theme, exact: true });
      await radio.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(radio).toBeFocused();
      const option = await outline(radio.locator("xpath=following-sibling::*[1]"));
      expect(option.style).not.toBe("none");
      expect(option.width).toBeGreaterThanOrEqual(2);
      expect(contrast(option.color, colors.card)).toBeGreaterThanOrEqual(3);
    }
  }
  expect(new Set(primaries).size).toBe(themeNames.length * 2);
});

test("owners preview each theme in Light and Dark without changing the page or their display mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await signUp(page, "themes-preview@example.test");
  await createCommunity(page, "Preview Room", "Owner");
  await page.goto("/c/preview-room/admin/appearance");
  const main = page.getByRole("main");
  const frame = page.locator(".community-view");
  const preview = main.getByRole("complementary", { name: "Preview", exact: true });
  await expect(main.locator(".masthead")).toHaveCount(1);
  await expect(main.locator(".masthead:not([data-plain])")).toHaveCount(0);
  const modes = main.getByRole("group", { name: "Preview mode", exact: true });
  const save = page.getByRole("button", { name: "Save changes", exact: true });
  const shellBefore = await tokens(root(page));
  const frameBefore = await tokens(frame);
  await expect(modes.getByRole("button", { name: "Light", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(preview).toHaveAttribute("data-mode", "light");
  await expect(save).toHaveCount(0);
  for (const viewer of ["Light", "Dark"]) {
    await chooseDisplayMode(page, viewer === "Dark" ? "dark" : "light");
    await expect.poll(async () => {
      const edge = await modes.getByRole("button", { pressed: true }).evaluate((element) => getComputedStyle(element).borderTopColor);
      const track = await modes.evaluate((element) => getComputedStyle(element).backgroundColor);
      return contrast(edge, track);
    }, { message: viewer + " pressed segment edge" }).toBeGreaterThanOrEqual(3);
  }
  await forgetDisplayMode(page);

  const primaries: string[] = [];
  for (const theme of themeNames) {
    await page.getByRole("radio", { name: theme, exact: true }).check();
    for (const mode of ["Light", "Dark"] as const) {
      const value = mode.toLowerCase();
      await modes.getByRole("button", { name: mode, exact: true }).click();
      await expect(preview).toHaveAttribute("data-theme", theme.toLowerCase());
      await expect(preview).toHaveAttribute("data-mode", value);
      const colors = await tokens(preview);
      expectReadable(colors, mode === "Dark" ? "dark" : "light");
      await expect(preview).toHaveCSS("color-scheme", value);
      await expect(preview).toHaveCSS("background-color", colors.background ?? "");
      await expect(preview).toHaveCSS("color", colors.foreground ?? "");
      await expect(preview).toHaveCSS("border-top-color", colors.primary ?? "");
      await expect(preview.locator(".appearance-sample-identity")).toBeVisible();
      const month = preview.locator(".calendar-tile-month");
      await expect(month).toHaveCSS("background-color", colors.primary ?? "");
      await expect(month).toHaveCSS("color", colors["primary-foreground"] ?? "");
      await expect(preview.locator(".calendar-tile-day")).toHaveCSS("color", colors.foreground ?? "");
      const filled = preview.locator(".button--primary");
      await expect(filled).toHaveCSS("background-color", colors.primary ?? "");
      await expect(filled).toHaveCSS("color", colors["primary-foreground"] ?? "");
      primaries.push(colors.primary ?? "");
      if (theme === "Clay" && mode === "Dark") expect(colors.primary).toBe(darkClay);
      if (theme === "Amber" && mode === "Dark") expect(colors.primary).toBe(darkAmber);
    }
  }
  expect(new Set(primaries).size).toBe(themeNames.length * 2);

  // The preview is currently Dark on an unsaved theme; nothing around it moved.
  await expect(root(page)).toHaveAttribute("data-mode", "light");
  expect(await savedDisplayMode(page)).toBeNull();
  expect(await tokens(root(page))).toEqual(shellBefore);
  expect(await tokens(frame)).toEqual(frameBefore);
  await expect(frame).toHaveAttribute("data-theme", "clay");

  await page.getByRole("radio", { name: "Clay", exact: true }).check();
  await expect(save).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("radio", { name: "Clay", exact: true })).toBeChecked();
  await expect(modes.getByRole("button", { name: "Light", exact: true })).toHaveAttribute("aria-pressed", "true");

  await chooseDisplayMode(page, "dark");
  await expect(preview).toHaveAttribute("data-mode", "dark");
  await modes.getByRole("button", { name: "Light", exact: true }).click();
  await expect(preview).toHaveAttribute("data-mode", "light");
  expectReadable(await tokens(preview), "light");
  await expect(root(page)).toHaveAttribute("data-mode", "dark");
  expect((await tokens(frame)).primary).toBe(darkClay);

  await expect(preview.getByRole("button")).toHaveCount(0);
  await expect(preview.getByRole("link")).toHaveCount(0);
});
