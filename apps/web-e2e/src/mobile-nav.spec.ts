import { expect, test } from "@playwright/test";
import { communitySwitcherButton, createCommunity, goToYourCommunities, openAccountMenu, signUp, waitForRouteToSettle } from "./fixtures.js";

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
  await waitForRouteToSettle(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const barBox = await nav.boundingBox();
  const submitBox = await page.getByRole("button", { name: "Post discussion" }).boundingBox();
  if (!barBox || !submitBox) throw new Error("Expected the navigation and post button to be visible.");
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(barBox.y + barBox.height).toBe(geometry.viewport);
  expect(submitBox.y + submitBox.height).toBeLessThanOrEqual(barBox.y);

  // The bottom bar follows the page, so Tab goes through the page before it. Leaving More closes it.
  await home.focus();
  await expect(more).toHaveAttribute("aria-expanded", "false");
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
  await expect(members).toBeInViewport({ ratio: 1 });
  await expect(members).toHaveCSS("font-size", "15px");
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
