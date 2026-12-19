import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { communitySwitcherButton, createCommunity, createCommunityWithApi, goToYourCommunities, openAccountMenu, openCommunitySwitcher, signUp, waitForRouteToSettle } from "./fixtures.js";

test("mobile community navigation stays reachable and reserves content space", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await signUp(page, "mobile-nav-owner@example.test");
  await createCommunity(page, "Mobile Garden", "Garden owner");
  await expect(page).toHaveTitle("Members & Invitations · Mobile Garden · Folkstead");
  await goToYourCommunities(page);
  await expect(page).toHaveTitle("Your Communities · Folkstead");
  await page.getByRole("main").getByRole("link", { name: "Mobile Garden", exact: true }).click();
  await expect(page).toHaveTitle("Home · Mobile Garden · Folkstead");

  // The account menu opens above the toast and the bottom bar, and the header never scrolls sideways.
  const menu = await openAccountMenu(page);
  const layers = await page.evaluate(() => {
    const popover = document.querySelector("#account-menu");
    const toast = document.querySelector(".toast");
    if (!popover || !toast) throw new Error("Expected the menu and the toast");
    return { popover: Number(getComputedStyle(popover).zIndex), toast: Number(getComputedStyle(toast).zIndex) };
  });
  expect(layers.popover).toBeGreaterThan(layers.toast);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // The skip link is the first stop on a fresh page and moves focus into the content.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content", exact: true });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main h1")).toBeFocused();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.closest("nav")?.getAttribute("aria-label") ?? null)).toBeNull();
  await expect(page).toHaveURL(/\/c\/mobile-garden\/home$/);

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

  // The shell toast floats, never intercepts a tap, and clears the bottom bar. Check its styles, not its text,
  // so this does not race the timer that clears the message.
  const toast = await page.locator(".toast").evaluate((element) => {
    const style = getComputedStyle(element);
    return { position: style.position, pointerEvents: style.pointerEvents, bottom: Number.parseFloat(style.bottom) };
  });
  const barHeight = await nav.evaluate((element) => element.getBoundingClientRect().height);
  expect(toast.position).toBe("fixed");
  expect(toast.pointerEvents).toBe("none");
  expect(toast.bottom).toBeGreaterThanOrEqual(barHeight);

  await home.press("Enter");
  await expect(page).toHaveURL(/\/c\/mobile-garden\/home$/);
  await expect(home).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Propose a meetup", exact: true })).toBeVisible();
  // Home keeps loading below the fold, so scroll again until the last action sits clear of the bar.
  await expect.poll(async () => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const inviteBox = await page.getByRole("link", { name: "Invite someone", exact: true }).boundingBox();
    const homeBarBox = await nav.boundingBox();
    if (!inviteBox || !homeBarBox) throw new Error("Expected the navigation and Home actions to be visible.");
    return inviteBox.y + inviteBox.height - homeBarBox.y;
  }).toBeLessThanOrEqual(0);

  await more.click();
  await expect(nav.getByRole("link", { name: "Members", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Profile", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Admin", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Discussions", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Invitations", exact: true })).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(nav.getByRole("link", { name: "Profile", exact: true })).toBeHidden();
  await expect(more).toBeFocused();

  const chat = nav.getByRole("link", { name: "Chat", exact: true });
  // A slow navigation shows the progress line and marks the content busy, then both clear.
  await page.route("**/api/session", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  }, { times: 1 });
  await chat.click();
  await expect(page.locator(".route-progress")).toBeVisible();
  await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");
  await expect(page.locator(".route-progress")).toHaveCount(0);
  await expect(page.getByRole("main")).not.toHaveAttribute("aria-busy");
  await expect(page).toHaveURL(/\/c\/mobile-garden\/chat$/);
  await expect(page.getByRole("heading", { name: "Chat", exact: true })).toBeVisible();
  // The new page is announced and the chosen tab keeps focus.
  await expect(page.locator(".shell > p.sr-only[role=status]")).toHaveText("Chat");
  await expect(chat).toBeFocused();

  await more.click();
  await nav.getByRole("link", { name: "Discussions", exact: true }).click();
  await expect(page).toHaveURL(/\/c\/mobile-garden\/conversations$/);
  await expect(page.getByRole("heading", { name: "Discussions", exact: true })).toBeVisible();
  // At phone width the top bar's switcher names the community; the page eyebrow stays in the DOM for assistive technology.
  await expect(communitySwitcherButton(page)).toHaveAccessibleName("Mobile Garden, switch community");
  await expect(page.locator(".community-switcher-name")).toHaveText("Mobile Garden");
  await expect(page.locator(".community-switcher-name")).toBeVisible();
  const eyebrow = page.locator(".intro .eyebrow", { hasText: "Mobile Garden" });
  await expect(eyebrow).toHaveCount(1);
  expect((await eyebrow.boundingBox())?.width).toBeLessThanOrEqual(1);
  await expect(page.getByRole("heading", { name: "Start a Discussion" })).toBeVisible();
  await page.getByLabel("Topic", { exact: true }).fill("Existing Discussion");
  await page.getByLabel("Your message", { exact: true }).fill("This topic is already here.");
  await page.getByRole("button", { name: "Post discussion", exact: true }).click();
  await page.getByLabel("Topic", { exact: true }).fill("Keep my draft");
  await page.getByRole("link", { name: "Browse discussions", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Recent Discussions", exact: true })).toBeFocused();
  await page.getByRole("link", { name: "Start a discussion", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Start a Discussion", exact: true })).toBeFocused();
  await expect(page.getByLabel("Topic", { exact: true })).toHaveValue("Keep my draft");
  await more.click();
  await expect(nav.getByRole("link", { name: "Discussions", exact: true })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await waitForRouteToSettle(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const barBox = await nav.boundingBox();
  const submitBox = await page.getByRole("button", { name: "Post discussion" }).boundingBox();
  if (!barBox || !submitBox) throw new Error("Expected the navigation and post button to be visible.");
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(barBox.y + barBox.height).toBe(geometry.viewport);
  expect(submitBox.y + submitBox.height).toBeLessThanOrEqual(barBox.y);

  // The bottom bar follows the page, so Tab goes through the page before it.
  await home.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("main").locator(":focus")).toHaveCount(1);
  await page.getByRole("link", { name: "Start a discussion", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("region", { name: "Recent Discussions" }).getByRole("button", { name: "Refresh", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Existing Discussion", exact: true })).toBeFocused();

  await page.setViewportSize({ width: 320, height: 250 });
  await more.click();
  const members = nav.getByRole("link", { name: "Members", exact: true });
  await members.scrollIntoViewIfNeeded();
  await expect(members).toBeInViewport({ ratio: 1 });
  await expect(members).toHaveCSS("font-size", "16px");
  await members.press("Escape");
  await expect(more).toBeFocused();
  await more.press("Enter");
  await nav.getByRole("link", { name: "Profile", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/c\/mobile-garden\/profile$/);
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toHaveAttribute("data-status", "active");
  // The current item must not be marked by colour alone.
  await more.click();
  const currentItem = await nav.getByRole("link", { name: "Profile", exact: true }).evaluate((element) => {
    const style = getComputedStyle(element);
    return { weight: Number(style.fontWeight), background: style.backgroundColor };
  });
  expect(currentItem.weight).toBeGreaterThanOrEqual(700);
  expect(currentItem.background).not.toBe("rgba(0, 0, 0, 0)");
  await page.keyboard.press("Escape");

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

/** The page can be used again: nothing is modal over it, and it scrolls. */
async function expectUsablePage(page: Page) {
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("html")).toHaveCSS("overflow-y", "visible");
  expect(await page.evaluate(() => document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)?.closest("main, header, nav") !== null)).toBe(true);
}

async function bottomOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Expected a visible element");
  return box.y + box.height;
}

test("a small phone's More sheet scrolls to its last row, clear of the home indicator, and leaves the page as it was", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 400 });
  await signUp(page, "more-sheet-owner@example.test");
  const community = await createCommunityWithApi(page, "More Sheet Garden", "Garden owner");
  await page.goto(`/c/${community.slug}/home`);
  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  const more = nav.getByRole("button", { name: "More", exact: true });
  await expect(page.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
  await waitForRouteToSettle(page);
  await page.evaluate(() => window.scrollTo(0, 120));

  await more.click();
  const sheet = page.getByRole("dialog", { name: "More", exact: true });
  await expect(sheet).toHaveCSS("transform", "none");
  // An owner with every area on has the most rows there are.
  await expect(sheet.getByRole("link")).toHaveText(["Discussions", "Members", "Profile", "Admin", "Help"]);
  expect(Math.round(await bottomOf(sheet))).toBe(400);
  expect((await sheet.boundingBox())?.height ?? 400).toBeLessThanOrEqual(400 * 0.78 + 1);
  for (const row of await sheet.getByRole("link").all()) expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(51.9);
  // Text twice as large makes the list longer than the sheet. A browser has no home indicator, so its inset is set here.
  await page.addStyleTag({ content: ":root { font-size: 200% !important; } .sheet { --dialog-padding-end: 34px !important; }" });
  expect(await sheet.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const last = sheet.getByRole("link", { name: "Help", exact: true });
  await sheet.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await bottomOf(last)).toBeLessThanOrEqual(400 - 33);
  // Close stays at the top of the sheet however far the list is scrolled, and the last row can be reached with the keyboard.
  await expect(sheet.getByRole("button", { name: "Close", exact: true })).toBeInViewport({ ratio: 1 });
  await sheet.evaluate((element) => { element.scrollTop = 0; });
  await page.keyboard.press("Shift+Tab");
  await last.focus();
  await expect(last).toBeInViewport({ ratio: 1 });
  // The page behind holds still.
  const held = await page.evaluate(() => window.scrollY);
  await page.mouse.move(160, 20);
  await page.mouse.wheel(0, 400);
  await page.mouse.move(160, 350);
  await page.mouse.wheel(0, 800);
  await expect.poll(() => sheet.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1)).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(held);
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(more).toBeFocused();
  await expectUsablePage(page);
});

test("an open sheet goes with its page: going back, a wider screen, another community and signing out leave nothing behind", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await signUp(page, "sheet-leaves@example.test");
  const first = await createCommunityWithApi(page, "Sheet First", "Sheet owner");
  const second = await createCommunityWithApi(page, "Sheet Second", "Sheet owner");
  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  const more = nav.getByRole("button", { name: "More", exact: true });
  const sheet = page.getByRole("dialog");
  await page.goto(`/c/${first.slug}/home`);
  await nav.getByRole("link", { name: "Meetups", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();

  // The browser's own Back.
  await more.click();
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(`/c/${first.slug}/home`);
  await expectUsablePage(page);
  await page.goForward();
  await expect(page).toHaveURL(`/c/${first.slug}/meetups`);
  await expectUsablePage(page);

  // Across the width where phones end, with each sheet, and back.
  for (const open of [() => more.click(), async () => { await openCommunitySwitcher(page); }]) {
    await open();
    await expect(sheet).toBeVisible();
    await page.setViewportSize({ width: 640, height: 700 });
    await expectUsablePage(page);
    await page.setViewportSize({ width: 390, height: 700 });
    await expectUsablePage(page);
  }

  await (await openCommunitySwitcher(page)).getByRole("link", { name: second.name, exact: true }).click();
  await expect(page).toHaveURL(`/c/${second.slug}/meetups`);
  await expect(page.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
  await expectUsablePage(page);

  // Signed out in another tab while More is open here.
  await more.click();
  await expect(sheet).toBeVisible();
  await page.context().clearCookies();
  await sheet.getByRole("link", { name: "Profile", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await expectUsablePage(page);
});
