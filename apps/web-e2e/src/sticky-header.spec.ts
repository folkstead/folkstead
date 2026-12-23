import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunity, createCommunityWithApi, inviteWithApi, joinWithApi, openCommunitySwitcher, signUp, waitForAnimations, waitForRouteToSettle } from "./fixtures.js";

/** Makes the page tall enough to scroll, whatever the community holds. */
async function makeTall(page: Page) {
  await page.addStyleTag({ content: "main > :last-child::after { content: ''; display: block; height: 2400px; }" });
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("Expected a visible element");
  return found;
}

/** Scrolls the window once the current navigation has settled, so the router's reset cannot undo it. */
async function scrollTo(page: Page, top: number) {
  await waitForRouteToSettle(page);
  await page.evaluate((value) => window.scrollTo(0, value), top);
}

async function fits(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

/** The offset of a node from the top of the document, which must not move when the bar shrinks. */
async function documentTop(locator: Locator) {
  return locator.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
}

async function scrollPadding(page: Page) {
  return page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop));
}

test("a short desktop viewport keeps the account menu actions in view as focus advances", async ({ page }) => {
  // A 1280 × 720 window at 200% browser zoom.
  await page.setViewportSize({ width: 640, height: 360 });
  await signUp(page, "sticky-account-menu@example.test");
  const account = page.getByRole("button", { name: "Account menu" });
  await account.press("Enter");
  const menu = page.locator("#account-menu");
  const version = menu.getByRole("button", { name: /^Open changelog, version / });
  const actions = await menu.getByRole("link").count() + await menu.getByRole("button").count();
  for (let index = 0; index < actions; index += 1) await page.keyboard.press("Tab");

  await expect(version).toBeFocused();
  await expect(version).toBeInViewport({ ratio: 1 });
  const menuBox = await box(menu);
  const versionBox = await box(version);
  expect(menuBox.y + menuBox.height - (versionBox.y + versionBox.height)).toBeGreaterThanOrEqual(5);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(account).toBeFocused();
});

test("on a desktop the bar shrinks to 44px, stays at the top, and docks the community tabs under it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  // Each repeat of this journey (--repeat-each) gets its own account, so repeats can run side by side.
  const repeat = test.info().repeatEachIndex;
  await signUp(page, "sticky-desktop" + (repeat === 0 ? "" : "-" + String(repeat + 1)) + "@example.test");
  await createCommunity(page, "Sticky Desktop", "Sticky owner");
  const tabs = page.getByRole("navigation", { name: "Community", exact: true });
  await tabs.getByRole("link", { name: "Meetups", exact: true }).click();
  const title = page.getByRole("heading", { name: "Meetups", exact: true });
  await expect(title).toBeVisible();
  await makeTall(page);

  const header = page.getByRole("banner");
  const shell = page.locator(".shell");
  const slot = page.locator(".topbar-slot");
  await expect(shell).not.toHaveAttribute("data-scrolled");
  const restingSlot = await box(slot);
  // The bar may have shrunk on the way here: the creation form is scrolled when it is submitted, and Playwright can
  // scroll the Meetups tab into view to click it. It takes 160ms to grow back after the scrolled state has gone.
  await expect.poll(async () => (await box(header)).height).toBe(restingSlot.height);
  const restingBar = await box(header);
  const restingTitle = await documentTop(title);
  expect(await scrollPadding(page)).toBeGreaterThanOrEqual(88);

  await scrollTo(page, 400);
  await expect(shell).toHaveAttribute("data-scrolled", "");
  await expect.poll(async () => (await box(header)).height).toBe(44);
  expect((await box(header)).y).toBe(0);
  // The slot keeps its height, so shrinking the bar moves nothing on the page.
  expect((await box(slot)).height).toBe(restingSlot.height);
  expect(await documentTop(title)).toBe(restingTitle);
  expect(await header.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");

  // The brand name folds away but still names the link.
  const brand = header.getByRole("link", { name: "folkstead", exact: true });
  await expect(brand).toBeVisible();
  await expect.poll(async () => (await box(brand.locator(".brand-name"))).width).toBeLessThanOrEqual(1);
  expect((await box(brand)).height).toBeGreaterThanOrEqual(44);
  expect((await box(brand)).width).toBeGreaterThanOrEqual(43.9);
  // Shrunk visuals keep full-size hit targets.
  for (const control of [
    header.getByRole("button", { name: "Account menu", exact: true }),
    header.getByRole("button", { name: /, switch community$/ }),
  ]) {
    const hit = await box(control);
    expect(hit.height).toBeGreaterThanOrEqual(43.9);
    expect(hit.width).toBeGreaterThanOrEqual(43.9);
  }
  await expect.poll(async () => (await box(brand.locator(".brand-mark"))).width).toBe(22);

  // The tabs dock directly under the compact bar and keep 44px targets.
  const tabBox = await box(tabs);
  expect(Math.abs(tabBox.y - 44)).toBeLessThanOrEqual(1);
  for (const link of await tabs.getByRole("link").all()) expect((await box(link)).height).toBeGreaterThanOrEqual(43.9);
  expect(await tabs.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  await expect(tabs.getByRole("link", { name: "Meetups", exact: true })).toHaveCSS("font-size", "14px");
  // The tabs sit below the bar in the stack, so the account menu still opens over them.
  await header.getByRole("button", { name: "Account menu", exact: true }).click();
  const menuBox = await box(page.locator("#account-menu"));
  const covered = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("#account-menu") !== null, { x: menuBox.x + 20, y: menuBox.y + 20 });
  expect(covered).toBe(true);
  await page.keyboard.press("Escape");

  // Between the thresholds the bar holds its state; near the top it grows back.
  await scrollTo(page, 10);
  await expect(shell).toHaveAttribute("data-scrolled", "");
  await scrollTo(page, 0);
  await expect(shell).not.toHaveAttribute("data-scrolled");
  await expect.poll(async () => (await box(header)).height).toBe(restingBar.height);

  // An anchor jump lands below the bar and the docked tabs.
  expect(await scrollPadding(page)).toBeGreaterThanOrEqual(88);
});

test("the header measures tabs that mount after entering a community in-app", async ({ page }) => {
  await page.setViewportSize({ width: 621, height: 760 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signUp(page, "sticky-enter-community@example.test");
  const community = await createCommunityWithApi(page, "Sticky Entry", "Sticky owner");
  await page.goto("/communities");
  await page.addStyleTag({ content: ":root { font-size: 150%; }" });
  const waiting = Promise.withResolvers<void>();
  const communityApi = `**/api/communities/${community.slug}`;
  await page.route(communityApi, async (route) => {
    await waiting.promise;
    await route.continue();
  });
  try {
    await page.getByRole("main").getByRole("link", { name: `Open ${community.name}`, exact: true }).press("Enter");
    await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");
  } finally {
    waiting.resolve();
  }
  await expect(page).toHaveURL(`/c/${community.slug}/home`);
  const tabs = page.getByRole("navigation", { name: "Community", exact: true });
  const header = page.getByRole("banner");
  await expect(tabs).toBeVisible();
  expect((await box(tabs)).height).toBeGreaterThan(44);
  await expect.poll(() => scrollPadding(page)).toBeGreaterThanOrEqual((await box(header)).height + (await box(tabs)).height + 7);
  await page.setViewportSize({ width: 1280, height: 760 });
  await expect.poll(() => scrollPadding(page)).toBeLessThanOrEqual((await box(header)).height + (await box(tabs)).height + 9);

  await page.setViewportSize({ width: 621, height: 760 });
  await tabs.getByRole("link", { name: "Admin", exact: true }).press("Enter");
  await page.getByRole("main").getByRole("link", { name: "Features", exact: true }).press("Enter");
  const title = page.getByRole("heading", { name: "Features", level: 1 });
  await expect(title).toBeVisible();
  await makeTall(page);
  await scrollTo(page, 400);
  const current = header.locator('.breadcrumb-current [aria-current="page"]');
  await expect(current).toHaveText("Features");
  const occupied = (await box(header)).height + (await box(tabs)).height;
  const edge = (await documentTop(title)) + (await box(title)).height - occupied;
  await scrollTo(page, edge - 3);
  await expect(current).toHaveCount(0);
  await scrollTo(page, edge + 3);
  await expect(current).toHaveText("Features");
});

test("on a phone a main page keeps its community and account, and a deeper page's title fades into its bar without moving anything", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await signUp(page, "sticky-phone@example.test");
  const community = await createCommunityWithApi(page, "Sticky Phone", "Phone owner");
  const header = page.getByRole("banner");
  const switcher = header.getByRole("button", { name: "Sticky Phone, switch community", exact: true });
  const account = header.getByRole("button", { name: "Account menu", exact: true });
  const tint = () => header.evaluate((element) => getComputedStyle(element).backgroundColor);

  await page.goto(`/c/${community.slug}/meetups`);
  await expect(page.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
  await makeTall(page);
  expect(await header.getByRole("button").all()).toHaveLength(2);
  await expect(header.getByRole("link")).toHaveCount(0);
  const resting = await tint();
  expect((await box(header)).height).toBe(52);
  await scrollTo(page, 600);
  // Scrolled, the bar turns to the page's color with a hairline, and holds the same two controls at the same size.
  await expect.poll(tint).not.toBe(resting);
  expect(await box(header)).toEqual({ x: 0, y: 0, width: 390, height: 52 });
  await expect(switcher).toBeVisible();
  await expect(account).toHaveText("PO");
  await expect(header.locator(".topbar-title")).toHaveCount(0);
  // The page's own action stays on the page.
  await expect(page.getByRole("main").getByRole("link", { name: "Propose a meetup", exact: true })).toHaveCount(1);

  await page.goto(`/c/${community.slug}/admin/features`);
  const title = page.getByRole("heading", { name: "Features", level: 1, exact: true });
  await expect(title).toBeVisible();
  await makeTall(page);
  await waitForRouteToSettle(page);
  const back = header.getByRole("link", { name: "Back to Admin", exact: true });
  const barTitle = header.locator(".topbar-title");
  await expect(back).toHaveText("Admin");
  await expect(switcher).toHaveCount(0);
  await expect(account).toHaveCount(0);
  await expect(barTitle).toHaveText("");
  // The empty title has no height yet, but its width is already kept for it.
  const layout = async () => {
    const { x, width } = await box(barTitle);
    return { bar: await box(header), back: await box(back), title: await documentTop(title), barTitle: { x, width } };
  };
  const before = await layout();
  await scrollTo(page, 600);
  await expect(barTitle).toHaveText("Features");
  await expect(barTitle).toHaveAttribute("aria-hidden", "true");
  expect(await layout()).toEqual(before);
  // The heading stays the one page title.
  await expect(page.getByRole("heading", { name: "Features", level: 1, exact: true })).toHaveCount(1);
  expect(await fits(page)).toBe(true);
  expect(await scrollPadding(page)).toBeGreaterThanOrEqual(52);
  await scrollTo(page, 0);
  await expect(barTitle).toHaveText("");

  await back.click();
  await expect(page).toHaveURL(`/c/${community.slug}/admin`);
  await expect(switcher).toBeVisible();
});

test("a direct nested Admin link has sticky ancestors on desktop and a named parent on phones", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signUp(page, `sticky-admin-${test.info().repeatEachIndex}@example.test`);
  const community = await createCommunityWithApi(page, "Sticky Neighborhood Gardening Society", "Sticky owner");
  const admin = `/c/${community.slug}/admin`;
  const detail = `${admin}/features/discussions`;
  for (const width of [1280, 621, 390, 320, 280]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(detail);
    const title = page.getByRole("heading", { name: "Discussions", exact: true, level: 1 });
    const trail = page.getByRole("navigation", { name: "Breadcrumb", exact: true });
    const phone = width <= 620;
    const current = page.getByRole("banner").locator(phone ? ".topbar-title > span" : '[aria-current="page"]');
    const parent = trail.getByRole("link", { name: "Back to Features", exact: true });
    await expect(title).toBeVisible();
    await expect(current).toHaveCount(0);
    await expect(trail.getByRole("link", { name: "Back to Admin", exact: true })).toHaveCount(phone ? 0 : 1);
    await expect(parent).toHaveAttribute("href", `${admin}/features`);
    await makeTall(page);
    await parent.focus();
    await scrollTo(page, 400);
    await expect(current).toHaveText("Discussions");
    await expect(parent).toBeFocused();
    expect(await fits(page)).toBe(true);
    expect((await box(parent)).height).toBeGreaterThanOrEqual(44);
    // The browser can adjust scroll anchoring when the compact desktop tabs lose a row.
    // Check focus against the settled position, after checking that it survived the transition.
    const scrolledPosition = await page.evaluate(() => window.scrollY);
    expect(scrolledPosition).toBeGreaterThan(0);
    await parent.evaluate((element) => element.blur());
    await parent.focus();
    await expect(parent).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolledPosition);
    if (phone) {
      expect((await box(page.getByRole("banner"))).height).toBe(52);
      await expect.poll(() => scrollPadding(page)).toBeGreaterThanOrEqual(60);
    }
    await parent.press("Enter");
    await expect(page).toHaveURL(`${admin}/features`);
    await page.goBack();
    await expect(title).toBeVisible();
    if (!phone) {
      const grandparent = trail.getByRole("link", { name: "Back to Admin", exact: true });
      await grandparent.press("Enter");
      await expect(page).toHaveURL(admin);
    }
  }

  // Enlarged text grows the bar, so the way back is never cut off, and an anchor still lands below it.
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(detail);
  await page.addStyleTag({ content: ":root { font-size: 32px; }" });
  await makeTall(page);
  await scrollTo(page, 400);
  const header = page.getByRole("banner");
  const back = header.getByRole("link", { name: "Back to Features", exact: true });
  const bar = await box(header);
  const label = await box(back.locator("span"));
  expect(label.y).toBeGreaterThanOrEqual(bar.y);
  expect(label.y + label.height).toBeLessThanOrEqual(bar.y + bar.height);
  expect(await back.locator("span").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await fits(page)).toBe(true);
  await expect.poll(() => scrollPadding(page)).toBeGreaterThanOrEqual(bar.height + 8);
});

test("at 320px with text at twice its size, a bar that grows never covers the masthead", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await signUp(page, "sticky-enlarged@example.test");
  // The longest way back beside an action.
  await page.goto("/communities/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.addStyleTag({ content: ":root { font-size: 200%; }" });
  await waitForRouteToSettle(page);
  const bar = await box(page.getByRole("banner"));
  expect(bar.height).toBeGreaterThan(52);
  expect((await box(page.locator(".topbar-slot"))).height).toBe(bar.height);
  expect((await box(page.locator(".masthead"))).y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(await fits(page)).toBe(true);
  // Members' fonts differ in width, so a word that just fits here must still wrap when it is wider.
  await page.addStyleTag({ content: "* { letter-spacing: .1em !important; }" });
  expect(await fits(page)).toBe(true);
});

/** A signed-in organizer's community with one meetup, whose title is too long for any header. */
async function openWithMeetup(page: Page, email: string, name: string) {
  await signUp(page, email);
  const community = await createCommunityWithApi(page, name, "Sticky owner");
  const title = "A very long walk by the river through the neighborhood gardens and around the public market before sunset";
  const base = `/api/communities/${community.id}/meetups`;
  const created = await page.request.post(base, {
    headers: { origin: new URL(page.url()).origin, "idempotency-key": randomUUID() },
    data: { title, localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Garden gate" },
  });
  expect(created.status()).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await created.json());
  return { community, title, base, id, meetup: `/c/${community.slug}/meetups/${id}` };
}

test("Meetup parent links fit long titles and respect the docked tabs", async ({ page }) => {
  const { community, title, meetup } = await openWithMeetup(page, "sticky-meetup@example.test", "Sticky Meetup Neighborhood Gardening Society");
  const edit = meetup + "/edit";
  const header = page.getByRole("banner");
  const trail = header.getByRole("navigation", { name: "Breadcrumb", exact: true });
  const list = trail.getByRole("link", { name: "Back to Meetups", exact: true });
  const editHeading = page.getByRole("heading", { name: "Edit Meetup", exact: true, level: 1 });
  const tabs = page.getByRole("navigation", { name: "Community", exact: true });

  for (const [width, enlarged] of [[1280, false], [621, false], [621, true], [390, false], [320, false]] as const) {
    await page.setViewportSize({ width, height: 760 });
    await page.goto(edit);
    await expect(editHeading).toBeVisible();
    if (enlarged) await page.addStyleTag({ content: ":root { font-size: 150%; }" });
    await makeTall(page);
    const desktop = width >= 621;
    const current = header.locator(desktop ? '[aria-current="page"]' : ".topbar-title > span");
    const parent = trail.getByRole("link", { name: "Back to " + (desktop ? "" : "Meetup: ") + title, exact: true });
    await expect(parent).toHaveAttribute("href", meetup);
    await expect(parent).toHaveText(desktop ? title : "Meetup");
    await expect(current).toHaveCount(0);
    await expect(list).toHaveCount(desktop ? 1 : 0);

    await scrollTo(page, 500);
    await expect(current).toHaveText("Edit Meetup");
    const barHeight = desktop ? 44 : 52;
    await expect.poll(async () => Math.round((await box(header)).height)).toBe(barHeight);
    if (enlarged) expect((await box(tabs)).height).toBeGreaterThan(44);
    const occupied = barHeight + (desktop ? (await box(tabs)).height : 0);
    await expect.poll(() => scrollPadding(page)).toBeGreaterThanOrEqual(occupied + 7);
    await page.getByRole("heading", { name: "Where", exact: true }).evaluate((element) => element.scrollIntoView());
    await expect.poll(async () => (await box(page.getByRole("heading", { name: "Where", exact: true }))).y).toBeGreaterThanOrEqual(occupied);
    const others = desktop ? [header.getByRole("button", { name: /switch community$/ }), header.getByRole("button", { name: "Account menu" })]
      : [header.getByRole("button", { name: "Refresh", exact: true })];
    for (const control of [parent, ...others]) {
      const hit = await box(control);
      expect(hit.height).toBeGreaterThanOrEqual(44);
      expect(hit.width).toBeGreaterThanOrEqual(44);
      expect(hit.x + hit.width).toBeLessThanOrEqual(width);
    }
    expect(await fits(page)).toBe(true);
    await parent.press("Enter");
    await expect(page).toHaveURL(meetup);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await page.goBack();
    await expect(editHeading).toBeVisible();
    if (desktop) {
      await expect(list).toHaveAttribute("href", `/c/${community.slug}/meetups?view=upcoming`);
      await list.press("Enter");
      await expect(page).toHaveURL(`/c/${community.slug}/meetups?view=upcoming`);
    }
  }
});

test("Meetup parent links clear when the meetup is withdrawn or the community changes", async ({ page }) => {
  const { community, title, base, id, meetup } = await openWithMeetup(page, "sticky-withdrawn@example.test", "Sticky Withdrawn Meetup");
  const other = await createCommunityWithApi(page, "Other sticky community", "Sticky owner");
  const edit = meetup + "/edit";
  const header = page.getByRole("banner");
  const trail = header.getByRole("navigation", { name: "Breadcrumb", exact: true });

  // Withdraw an already loaded resource and verify the same page clears its trail.
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 760 });
    for (const target of [meetup, edit]) {
      await page.goto(target);
      await expect(trail).toBeVisible();
      await makeTall(page);
      await scrollTo(page, 500);
      await expect(header.locator(width > 620 ? '[aria-current="page"]' : ".topbar-title > span")).toHaveText(target === edit ? "Edit Meetup" : title);
      const apiPath = `**${base}/${id}`;
      await page.route(apiPath, (route) => route.fulfill({ status: 404, json: { message: "Unavailable" } }));
      const unavailable = page.getByRole("heading", { name: "This page is unavailable.", level: 1 });
      // Live stream catch-up may detect the 404 and remove Refresh at any moment; otherwise press Refresh.
      const refresh = page.getByRole("button", { name: "Refresh", exact: true });
      const more = header.getByRole("button", { name: "More actions", exact: true });
      await expect(async () => {
        if (await unavailable.isVisible()) return;
        if (await more.isVisible()) {
          if (await more.getAttribute("aria-expanded") !== "true") await more.click({ timeout: 500 });
          await waitForAnimations(header.locator("#page-actions-menu"));
        }
        if (!(await unavailable.isVisible())) await refresh.click({ timeout: 500 });
      }).toPass({ intervals: [50] });
      await expect(unavailable).toBeVisible();
      // Nothing of the meetup is left in the header; the way out is Home.
      await expect(page.getByRole("link", { name: "Back to Home", exact: true })).toHaveAttribute("href", `/c/${community.slug}/home`);
      await expect(header).not.toContainText(title);
      await expect(header.getByRole("link", { name: "Back to Meetups", exact: true })).toHaveCount(0);
      await expect(header.getByRole("button", { name: "Refresh", exact: true })).toHaveCount(0);
      await expect(more).toHaveCount(0);
      await page.unroute(apiPath);
    }
  }
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto(edit);
  await expect(trail).toBeVisible();
  await (await openCommunitySwitcher(page)).getByRole("link", { name: other.name, exact: true }).click();
  await expect(page).toHaveURL(`/c/${other.slug}/meetups`);
  await expect(trail).toHaveCount(0);
});

test("at 320px a long community name truncates and both controls stay 44px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signUp(page, "sticky-narrow@example.test");
  const community = await createCommunityWithApi(page, "Sticky Narrow Neighborhood Gardening Society", "Narrow owner");
  await page.goto(`/c/${community.slug}/meetups`);
  const mobileNav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  await expect(page.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
  await makeTall(page);
  const header = page.getByRole("banner");
  for (const top of [0, 600]) {
    await scrollTo(page, top);
    expect(await fits(page)).toBe(true);
    expect((await box(header)).height).toBe(52);
    const name = header.locator(".community-switcher-name");
    expect(await name.evaluate((element) => element.scrollWidth > element.clientWidth), "the name is cut with an ellipsis").toBe(true);
    const switcher = await box(header.getByRole("button", { name: /, switch community$/ }));
    const account = await box(header.getByRole("button", { name: "Account menu", exact: true }));
    expect(switcher.x).toBeGreaterThanOrEqual(0);
    expect(switcher.x + switcher.width).toBeLessThanOrEqual(account.x);
    expect(account.x + account.width).toBeLessThanOrEqual(320);
    for (const control of [switcher, account]) {
      expect(control.height).toBeGreaterThanOrEqual(43.9);
      expect(control.width).toBeGreaterThanOrEqual(43.9);
    }
  }

  // The switcher's sheet still opens above the bottom bar from the sticky bar.
  const sheet = await openCommunitySwitcher(page);
  await expect(sheet).toHaveCSS("transform", "none");
  const sheetBox = await box(sheet);
  expect(Math.round(sheetBox.y + sheetBox.height)).toBe(640);
  const bar = await box(mobileNav);
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("#community-switcher-menu") !== null, { x: 24, y: bar.y + 12 });
  expect(hit).toBe(true);
  expect(await fits(page)).toBe(true);
});

test("a chat page keeps today's header: it scrolls away and hands nothing over", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await signUp(page, "sticky-chat@example.test");
  await createCommunity(page, "Sticky Chat", "Chat owner");
  await page.getByRole("navigation", { name: "Community mobile", exact: true }).getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page).toHaveURL(/\/c\/sticky-chat\/chat$/);
  await expect(page.getByRole("heading", { name: "Chat", exact: true })).toBeAttached();
  await page.addStyleTag({ content: "body { padding-bottom: 2400px; }" });
  const header = page.getByRole("banner");
  await expect(page.locator(".topbar-slot")).toHaveCSS("position", "static");
  const resting = await box(header);
  await scrollTo(page, 600);
  await expect.poll(async () => (await box(header)).y).toBeLessThan(0);
  expect((await box(header)).height).toBe(resting.height);
  await expect(header.locator(".topbar-title")).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Sticky Chat, switch community", exact: true })).toBeVisible();
});

test("on a phone Meetup, Tab goes from the skip link to the way back, the actions, and the page, and moves nothing", async ({ browser, page: organizer }) => {
  await organizer.setViewportSize({ width: 390, height: 700 });
  await signUp(organizer, "sticky-focus@example.test");
  const community = await createCommunityWithApi(organizer, "Sticky Focus", "Focus owner");
  const invitation = await inviteWithApi(organizer, community.id, "sticky-focus-member@example.test");
  const created = await organizer.request.post(`/api/communities/${community.id}/meetups`, {
    headers: { origin: new URL(organizer.url()).origin, "idempotency-key": randomUUID() },
    data: { title: "Garden walk", localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Garden gate" },
  });
  const { id } = meetupWriteResultSchema.parse(await created.json());

  const context = await browser.newContext({ viewport: { width: 390, height: 700 } });
  try {
    const member = await context.newPage();
    await signUp(member, "sticky-focus-member@example.test");
    await joinWithApi(member, invitation, "Focus member");

    // A member's one action stands in the bar. The organizer's several are its menu.
    for (const [page, name] of [[member, "Refresh"], [organizer, "More actions"]] as const) {
      await page.goto(`/c/${community.slug}/meetups/${id}`);
      await expect(page.getByRole("heading", { name: "Garden walk", exact: true })).toBeVisible();
      await makeTall(page);
      await waitForRouteToSettle(page);
      const header = page.getByRole("banner");
      const back = header.getByRole("link", { name: "Back to Meetups", exact: true });
      const action = header.getByRole("button", { name, exact: true });
      await page.keyboard.press("Tab");
      await expect(page.getByRole("link", { name: "Skip to content", exact: true })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(back).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(action).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.getByRole("main").locator(":focus")).toHaveCount(1);

      // A slow refresh keeps its icon until the spinner is due, after the shared delay.
      const answer = Promise.withResolvers<void>();
      // Every read waits, because the page also refreshes when its window gets the focus.
      const reading = `**/api/communities/${community.id}/meetups/${id}`;
      await page.route(reading, async (route) => {
        await answer.promise;
        await route.continue();
      });
      await action.click();
      if (name === "More actions") {
        await header.getByRole("button", { name: "Refresh", exact: true }).click();
        // The menu closes, and its button takes the focus and shows the wait.
        await expect(header.getByRole("button", { name: "Refresh", exact: true })).toHaveCount(0);
        await expect(action).toBeFocused();
      }
      await expect(action).toHaveAttribute("aria-busy", "true");
      const reveal = (selector: string) => action.locator(selector).evaluate((element) => {
        const { animationName, animationDelay } = getComputedStyle(element);
        return { animationName, animationDelay };
      });
      expect(await reveal("xpath=./*[name()='svg']")).toEqual({ animationName: "loading-hide", animationDelay: "0.2s" });
      expect(await reveal(".button-spinner")).toEqual({ animationName: "loading-reveal", animationDelay: "0.2s" });
      answer.resolve();
      await expect(action).not.toHaveAttribute("aria-busy");
      await page.unroute(reading);
      if (name === "More actions") await expect(action).toBeFocused();

      // The bar is always in view, so focus on it scrolls nothing.
      await scrollTo(page, 600);
      for (const control of [back, action]) {
        await control.focus();
        await expect(control).toBeFocused();
        expect(await page.evaluate(() => window.scrollY)).toBe(600);
      }
      await back.press("Enter");
      await expect(page).toHaveURL(new RegExp(`/c/${community.slug}/meetups`));
    }
  } finally {
    await context.close();
  }
});

test("on a desktop, keyboard focus on the bar and the docked tabs keeps the page where it is", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await signUp(page, "sticky-desktop-focus@example.test");
  await createCommunity(page, "Sticky Desktop Focus", "Desktop focus owner");
  const tabs = page.getByRole("navigation", { name: "Community", exact: true });
  await tabs.getByRole("link", { name: "Meetups", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
  await makeTall(page);
  await scrollTo(page, 600);
  await expect.poll(async () => (await box(page.getByRole("banner"))).height).toBe(44);
  for (const control of [page.getByRole("banner").getByRole("link", { name: "folkstead", exact: true }), tabs.getByRole("link", { name: "Discussions", exact: true })]) {
    await control.focus();
    await expect(control).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(600);
  }
});
