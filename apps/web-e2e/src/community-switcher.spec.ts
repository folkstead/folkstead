import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { communitiesOverviewSchema } from "#communities/contracts";
import { communitySwitcherButton, createCommunity, createCommunityWithApi, expectUnclippedFocusRing, goToYourCommunities, invite, inviteWithApi, join, joinWithApi, openAccountMenu, openCommunitySwitcher, openMore, signIn, signOut, signUp } from "./fixtures.js";

const north = "Switch North";
const south = "Extraordinarily Long Neighborhood Gardening And Potluck Society";

test("Profile follows the open membership through the switcher and sign-in", async ({ page, browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const member = await context.newPage();
    const email = "switch-profile-member@example.test";
    await signUp(page, "switch-profile-owner@example.test");
    await signUp(member, email);
    const first = await createCommunityWithApi(page, "Profile North", "North owner");
    const second = await createCommunityWithApi(page, "Profile South", "South owner");
    await joinWithApi(member, await inviteWithApi(page, first.id, email), "North member");
    await joinWithApi(member, await inviteWithApi(page, second.id, email), "South member");
    const origin = new URL(page.url()).origin;
    const secondFeature = `/api/communities/${second.id}/features/members-directory`;
    expect((await page.request.patch(secondFeature, { headers: { origin }, data: { mode: "off", expectedMode: "on" } })).ok()).toBe(true);

    await member.goto("/communities");
    await expect((await openAccountMenu(member)).getByRole("link", { name: "Profile", exact: true })).toHaveCount(0);
    await member.goto(`/c/${first.slug}/home`);
    const links = (await openAccountMenu(member)).getByRole("link");
    await expect(links.first()).toHaveText("Profile");
    await links.first().click();
    await expect(member.getByRole("heading", { level: 1, name: "North member" })).toBeVisible();
    await expect(member.locator("#account-menu")).toHaveCount(0);

    const more = member.getByRole("button", { name: "More", exact: true });
    await expect(more).toHaveAttribute("data-status", "active");
    const moreProfile = (await openMore(member)).getByRole("link", { name: "Profile", exact: true });
    await expect(moreProfile).toHaveAttribute("aria-current", "page");
    await member.keyboard.press("Escape");
    await member.getByRole("link", { name: "Edit Profile", exact: true }).click();
    await expect(member.getByRole("heading", { level: 1, name: "Edit Profile" })).toBeVisible();
    await expect(more).not.toHaveAttribute("data-status", "active");
    await member.goBack();
    await expect(member.getByRole("heading", { level: 1, name: "North member" })).toBeVisible();

    const reads: string[] = [];
    member.on("request", (request) => {
      if (request.method() === "GET") reads.push(new URL(request.url()).pathname);
    });
    await (await openCommunitySwitcher(member)).getByRole("link", { name: second.name, exact: true }).click();
    const secondView = `/c/${second.slug}/profile/view`;
    await expect(member).toHaveURL(new RegExp(secondView + "$"));
    await expect(member.getByRole("heading", { level: 1, name: "South member" })).toBeVisible();
    await expect(member.getByText("North member", { exact: true })).toHaveCount(0);
    expect(reads).toContain(`/api/communities/${second.id}/profile-view`);
    expect(reads).not.toContain(`/api/communities/${second.id}/members`);
    expect(reads).not.toContain(`/api/communities/${second.id}/profile-dates/me`);

    await (await openAccountMenu(member)).getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(member.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(member.getByText("South member", { exact: true })).toHaveCount(0);
    await member.goto(secondView);
    await signIn(member, email);
    await expect(member).toHaveURL(new RegExp(secondView + "$"));
    await expect(member.getByRole("heading", { level: 1, name: "South member" })).toBeVisible();

    await page.goto(`/c/${second.slug}/admin/members-and-invitations`);
    await page.getByRole("button", { name: "Manage South member", exact: true }).click();
    await page.getByRole("button", { name: "Suspend access", exact: true }).click();
    await page.getByRole("button", { name: "Confirm suspension", exact: true }).click();
    await expect(page.getByText("South member’s access suspended.", { exact: true })).toBeVisible();
    await member.reload();
    await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(member.getByText("South member", { exact: true })).toHaveCount(0);
    await member.goto(`/c/${first.slug}/profile/view`);
    await expect(member.getByRole("heading", { level: 1, name: "North member" })).toBeVisible();
  } finally {
    await context.close();
  }
});

async function fitsHorizontally(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

// The gap from the trigger to the next control in the header, which on Chat is Search Messages on a phone, and the chevron's distance from the trigger's right edge.
async function switcherRoom(page: Page) {
  return page.evaluate(() => {
    const button = document.querySelector(".community-switcher-trigger");
    const chevron = document.querySelector(".community-switcher-trigger :is(.chevron, .community-switcher-chevron)");
    const actions = document.querySelector(".topbar > .bar-button") ?? document.querySelector(".topbar-actions");
    if (!button || !chevron || !actions) throw new Error("Expected the switcher and the header actions");
    const box = button.getBoundingClientRect();
    return {
      gap: actions.getBoundingClientRect().left - box.right,
      chevronInset: box.right - chevron.getBoundingClientRect().right,
    };
  });
}

// The left edge of the "Your Communities" label, the centre of its icon, and the same two for the first community row.
async function linkAlignment(menu: Locator) {
  return menu.evaluate((element) => {
    const link = Array.from(element.querySelectorAll(".community-switcher-links a")).find((a) => a.textContent === "Your Communities");
    const row = element.querySelector(".community-switcher-row");
    const icon = link?.querySelector("svg");
    const mark = row?.querySelector(".mark");
    const name = row?.querySelector(".community-switcher-row-name");
    if (!link || !row || !icon || !mark || !name) throw new Error("Expected a link with an icon and a community row");
    const range = document.createRange();
    range.selectNodeContents(link.lastChild ?? link);
    const centre = (box: DOMRect) => box.left + box.width / 2;
    return {
      linkLabel: range.getBoundingClientRect().left,
      rowLabel: name.getBoundingClientRect().left,
      iconCentre: centre(icon.getBoundingClientRect()),
      markCentre: centre(mark.getBoundingClientRect()),
    };
  });
}

function expectAligned(measured: { linkLabel: number; rowLabel: number; iconCentre: number; markCentre: number }) {
  expect(Math.abs(measured.linkLabel - measured.rowLabel), JSON.stringify(measured)).toBeLessThanOrEqual(1);
  expect(Math.abs(measured.iconCentre - measured.markCentre), JSON.stringify(measured)).toBeLessThanOrEqual(1);
}

async function expectCommunityRowFocus(page: Page, menu: Locator) {
  const rows = menu.getByRole("list").getByRole("link");
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
    await page.keyboard.press("Tab");
    await expectUnclippedFocusRing(row, "ul");
  }
}

test("a member of two communities switches between them from the header on desktop and on a phone", async ({ page, browser }) => {
  // Three accounts and two communities set up through the app: about 22 seconds alone, past 45 on a busy runner.
  test.setTimeout(90_000);
  const memberContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const outsiderContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const outsider = await outsiderContext.newPage();
    const renderWarnings: string[] = [];
    member.on("console", (message) => {
      if (message.type() === "error" && message.text().includes("Cannot update a component") && message.text().includes("while rendering")) {
        renderWarnings.push(message.text());
      }
    });
    const composer = member.getByLabel("Message", { exact: true });
    const chatFeeds = member.getByRole("navigation", { name: "Chat feeds" });
    const memberEmail = "switcher-member@example.test";
    await signUp(page, "switcher-owner@example.test");
    await createCommunity(page, north, "North owner");
    const northInvitation = await invite(page, memberEmail);
    await goToYourCommunities(page);
    await createCommunity(page, south, "South owner");
    const southInvitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(northInvitation).pathname);
    await join(member, north, "North member");
    await member.setViewportSize({ width: 320, height: 740 });
    const one = await openCommunitySwitcher(member);
    await expect(one.getByRole("list").getByRole("link")).toHaveCount(1);
    await expect(one.getByRole("link", { name: north, exact: true })).toHaveAttribute("aria-current", "true");
    await expect(communitySwitcherButton(member)).not.toHaveAttribute("aria-describedby");
    await member.keyboard.press("Escape");
    await member.setViewportSize({ width: 1280, height: 800 });
    await member.goto(southInvitation);
    await join(member, south, "South member");

    const owned = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
    const northCommunity = owned.find(({ name }) => name === north);
    const southCommunity = owned.find(({ name }) => name === south);
    if (!northCommunity || !southCommunity) throw new Error("Expected both communities");
    const northSlug = northCommunity.slug;
    const southSlug = southCommunity.slug;

    // Desktop: from the top of Announcements in one community to the top of Chat in the other, with an unread count.
    await member.goto(`/c/${southSlug}/chat/announcements`);
    await expect(member.getByRole("heading", { name: "Chat", exact: true })).toBeVisible();
    await expect(chatFeeds.getByRole("group", { name: "Direct Messages" })).toBeVisible();
    const origin = new URL(page.url()).origin;
    const posted = await page.request.post(`/api/communities/${northCommunity.id}/chat/community/messages`, {
      headers: { origin, "idempotency-key": randomUUID() },
      data: { body: "Fresh news from the north." },
    });
    expect(posted.status()).toBe(201);

    const trigger = communitySwitcherButton(member);
    for (const width of [320, 390]) {
      await member.setViewportSize({ width, height: 844 });
      await expect(trigger).toHaveAccessibleDescription("Unread items in another community");
      await expect(trigger.locator(".community-switcher-unread")).toBeVisible();
      await expect(trigger.locator(".community-switcher-chevron")).toBeVisible();
      const inside = await trigger.evaluate((button) => {
        const box = button.getBoundingClientRect();
        return [".community-switcher-unread", ".community-switcher-chevron"].every((selector) => {
          const indicator = button.querySelector(selector)?.getBoundingClientRect();
          return indicator !== undefined && indicator.width > 0 && indicator.left >= box.left && indicator.right <= box.right;
        });
      });
      expect(inside, `both indicators fit at ${width}px`).toBe(true);
      expect(await fitsHorizontally(member)).toBe(true);
      await openCommunitySwitcher(member);
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await member.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
    }
    await member.setViewportSize({ width: 1280, height: 800 });
    // Crossing the phone breakpoint replaces the trigger, which keeps its name, so wait for the new bar before measuring.
    const banner = member.getByRole("banner");
    await expect(banner).toHaveAttribute("data-bar", "wide");
    await expect(trigger).toHaveAccessibleName(`${south}, switch community`);
    expect((await trigger.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const menu = await openCommunitySwitcher(member);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(trigger).toHaveAttribute("aria-controls", "community-switcher-menu");
    const current = menu.getByRole("link", { name: south, exact: true });
    await expect(current).toHaveAttribute("aria-current", "true");
    const northRow = menu.getByRole("link", { name: `${north}, 1 unread`, exact: true });
    await expect(northRow).toBeVisible();
    await expect(northRow.locator(".unread-count")).toHaveText("1");
    await expect(northRow).toHaveAttribute("href", `/c/${northSlug}/chat`);
    for (const link of await menu.getByRole("link").all()) {
      // Sub-pixel layout can report 43.99998 for a 44px row.
      expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(43.9);
    }
    const [menuBox, triggerBox] = [await menu.boundingBox(), await trigger.boundingBox()];
    // The pill is a fixed 18rem whatever the name, and the menu lines up with it edge to edge.
    expect(Math.round(triggerBox?.width ?? 0)).toBe(288);
    expect(Math.abs((menuBox?.width ?? 0) - (triggerBox?.width ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((menuBox?.x ?? -100) - (triggerBox?.x ?? 0))).toBeLessThanOrEqual(1);
    expect(menuBox?.y ?? 0).toBeGreaterThanOrEqual((triggerBox?.y ?? 0) + (triggerBox?.height ?? 0));
    expectAligned(await linkAlignment(menu));
    await expect(menu.getByRole("link", { name: "Your Week", exact: true })).toHaveAttribute("href", "/communities/dashboard");
    await expect(menu.getByRole("link", { name: "Your Communities", exact: true })).toHaveAttribute("href", "/communities");
    await expect(menu.getByRole("link", { name: "Create a community", exact: true })).toHaveAttribute("href", "/communities/new");
    await expectCommunityRowFocus(member, menu);

    await member.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await openCommunitySwitcher(member);
    await northRow.click();
    await expect(member).toHaveURL(new RegExp(`/c/${northSlug}/chat$`));
    await expect(menu).toHaveCount(0);
    await expect(trigger).toHaveAccessibleName(`${north}, switch community`);
    // A short name does not shrink the pill.
    expect(Math.round((await trigger.boundingBox())?.width ?? 0)).toBe(288);
    await expect(member.getByText("Fresh news from the north.", { exact: true })).toBeVisible();
    await expect(chatFeeds.getByRole("group", { name: "Direct Messages" })).toBeVisible();
    await composer.fill("Unsent desktop draft in North");

    // Reading the message cleared its count; the current community is marked, and the way back is one more choice.
    const again = await openCommunitySwitcher(member);
    await expect(again.getByRole("link", { name: north, exact: true })).toHaveAttribute("aria-current", "true");
    await expect(again.getByRole("link", { name: south, exact: true })).toHaveAttribute("href", `/c/${southSlug}/chat`);
    await expect(again.locator(".unread-count")).toHaveCount(0);
    await again.getByRole("link", { name: south, exact: true }).click();
    await expect(member).toHaveURL(new RegExp(`/c/${southSlug}/chat$`));
    await expect(composer).toHaveValue("");

    // The account menu opens the list directly, including when the brand is hidden on a phone.
    await member.setViewportSize({ width: 390, height: 844 });
    await expect(banner).toHaveAttribute("data-bar", "place");
    const accountMenu = await openAccountMenu(member);
    await expect(accountMenu).toContainText(memberEmail);
    await expect(accountMenu.getByRole("link", { name: "Your Week", exact: true })).toHaveCount(0);
    await expect(accountMenu.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    await accountMenu.getByRole("link", { name: "Your Communities", exact: true }).click();
    await expect(member).toHaveURL(/\/communities$/);
    await expect(accountMenu).toHaveCount(0);
    await member.goBack();
    await expect(member).toHaveURL(new RegExp(`/c/${southSlug}/chat$`));

    // Just above the phone breakpoint the pill gives way before the header overflows.
    for (const width of [621, 700, 800]) {
      await member.setViewportSize({ width, height: 800 });
      await expect(banner).toHaveAttribute("data-bar", "wide");
      await expect(trigger).toBeVisible();
      expect(await fitsHorizontally(member), `the header overflows at ${width}px`).toBe(true);
      expect((await trigger.boundingBox())?.width ?? 0).toBeLessThanOrEqual(288.5);
    }

    // Phone: the header stays on one row with a very long name, and the list opens as a sheet above the bottom bar.
    await member.setViewportSize({ width: 360, height: 740 });
    await expect(banner).toHaveAttribute("data-bar", "place");
    await expect(chatFeeds.getByRole("link", { name: /^Direct Messages/ })).toBeVisible();
    await composer.fill("Unsent phone draft in South");
    await expect(trigger).toBeVisible();
    expect(await fitsHorizontally(member)).toBe(true);
    expect((await banner.boundingBox())?.height ?? 0).toBeLessThanOrEqual(60);
    const name = member.locator(".community-switcher-name");
    expect(await name.evaluate((element) => element.scrollWidth > element.clientWidth), "a long name is cut with an ellipsis").toBe(true);
    const phoneTrigger = await trigger.boundingBox();
    const account = await banner.getByRole("button", { name: "Account menu", exact: true }).boundingBox();
    expect((phoneTrigger?.x ?? 0) + (phoneTrigger?.width ?? 0)).toBeLessThanOrEqual(account?.x ?? 0);
    const narrow = await switcherRoom(member);
    expect(narrow.gap, `at 360px the trigger leaves room to spare (${JSON.stringify(narrow)})`).toBeLessThanOrEqual(6);

    const sheet = await openCommunitySwitcher(member);
    expect(await fitsHorizontally(member)).toBe(true);
    const viewport = member.viewportSize();
    const sheetBox = await sheet.boundingBox();
    expect(sheetBox?.x).toBe(0);
    expect(Math.round(sheetBox?.width ?? 0)).toBe(viewport?.width);
    expect(Math.round((sheetBox?.y ?? 0) + (sheetBox?.height ?? 0))).toBe(viewport?.height);
    expect(sheetBox?.height ?? 0).toBeLessThanOrEqual((viewport?.height ?? 0) * 0.78 + 1);
    // The bottom bar is under the sheet: a point inside the bar hits the sheet.
    const bar = await member.getByRole("navigation", { name: "Community mobile", exact: true }).boundingBox();
    const hit = await member.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("#community-switcher-menu") !== null, { x: 24, y: (bar?.y ?? 0) + 12 });
    expect(hit).toBe(true);
    for (const link of await sheet.getByRole("link").all()) {
      expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(43.9);
    }
    expectAligned(await linkAlignment(sheet));
    // The current community says so in words, next to its tint and its check mark.
    await expect(sheet.getByRole("link", { name: south, exact: true })).toHaveAccessibleDescription("Current community");
    const sheetNorth = sheet.getByRole("link", { name: north, exact: true });
    await expect(sheetNorth).toBeVisible();
    await expectCommunityRowFocus(member, sheet);
    // A press on the dimmed page closes it, and focus goes back to the pill.
    await member.mouse.click(180, 20);
    await expect(sheet).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // The dimmed page covers the pill: tapping it closes the sheet once, and it stays closed.
    await openCommunitySwitcher(member);
    const pill = await trigger.boundingBox();
    // A real touch tap: the click is aimed after the pointerdown has had its effect, as on a phone.
    const touch = await memberContext.newCDPSession(member);
    const point = [{ x: (pill?.x ?? 0) + (pill?.width ?? 0) / 2, y: (pill?.y ?? 0) + (pill?.height ?? 0) / 2 }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await touch.detach();
    await expect(member.locator("#community-switcher-menu")).toHaveCount(0);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await member.waitForTimeout(300);
    await expect(member.locator("#community-switcher-menu")).toHaveCount(0);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    await openCommunitySwitcher(member);
    await sheetNorth.click();
    await expect(member).toHaveURL(new RegExp(`/c/${northSlug}/chat$`));
    await expect(composer).toHaveValue("");
    expect(renderWarnings).toEqual([]);
    await expect(member.locator("#community-switcher-menu")).toHaveCount(0);
    await expect(trigger).toHaveAccessibleName(`${north}, switch community`);
    expect(await fitsHorizontally(member)).toBe(true);

    // The trigger is as wide as its name needs, with the chevron at its right end, so a name that fits is never cut.
    await member.setViewportSize({ width: 390, height: 844 });
    await expect(name).toHaveText(north);
    expect(await name.evaluate((element) => element.scrollWidth <= element.clientWidth), "a name that fits is shown whole").toBe(true);
    const room = await switcherRoom(member);
    expect(room.gap).toBeGreaterThanOrEqual(0);
    expect(room.chevronInset, `at 390px the chevron is not at the trigger's right end (${JSON.stringify(room)})`).toBeLessThanOrEqual(12);
    expect(await fitsHorizontally(member)).toBe(true);

    const southPost = await page.request.post(`/api/communities/${southCommunity.id}/chat/community/messages`, {
      headers: { origin, "idempotency-key": randomUUID() },
      data: { body: "Fresh news from the south." },
    });
    expect(southPost.status()).toBe(201);
    const overview = "**/api/me/communities/overview";
    for (const width of [320, 390]) {
      await member.setViewportSize({ width, height: 844 });
      await member.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(trigger).toHaveAccessibleDescription("Unread items in another community");
      const measure = () => trigger.evaluate((button) => ({
        pill: button.getBoundingClientRect().width,
        chevron: button.querySelector(".community-switcher-chevron")?.getBoundingClientRect().left,
      }));
      const before = await measure();
      await member.route(overview, (route) => route.fulfill({ status: 500 }));
      await member.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(trigger.locator(".community-switcher-unread")).toHaveCount(0);
      await expect(trigger).not.toHaveAttribute("aria-describedby");
      expect(await measure()).toEqual(before);
      await member.unroute(overview);
    }

    // Another account sees none of these communities, and no counts for them.
    await signUp(outsider, "switcher-outsider@example.test");
    const outsiderMenu = await openCommunitySwitcher(outsider);
    await expect(outsiderMenu.getByText("No communities yet.", { exact: true })).toBeVisible();
    await expect(outsiderMenu).not.toContainText(north);
    await expect(outsiderMenu).not.toContainText("Neighborhood");
    expect(communitiesOverviewSchema.parse(await (await outsider.request.get("/api/me/communities/overview")).json())).toEqual([]);
  } finally {
    await memberContext.close();
    await outsiderContext.close();
  }
});

test("the second community shows the switching hint at 320 pixels after leaving a detail page", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await signUp(page, "switcher-prompt-owner@example.test");
  await createCommunityWithApi(page, "First Prompt Community", "First owner");
  const second = await createCommunityWithApi(page, "Second Prompt Community", "Second owner");
  let claims = 0;
  page.on("request", (request) => { if (request.url().endsWith("/switching-prompt")) claims++; });
  await page.goto(`/c/${second.slug}/setup`);
  await expect(page.getByRole("heading", { name: "You’re all set.", level: 1 })).toBeVisible();
  const hint = page.getByText("You’re now in Second Prompt Community. Switch communities from its name at the top.", { exact: true });
  await expect(hint).toHaveCount(0);
  expect(claims).toBe(0);
  await page.getByRole("link", { name: "Go to Home", exact: true }).click();
  await expect(hint).toBeVisible();
  expect(await hint.evaluate((toast) => {
    const bounds = toast.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= window.innerWidth && toast.scrollWidth <= toast.clientWidth;
  })).toBe(true);
});

test("Home keeps the switching hint across focus and access checks", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "switcher-focus-owner@example.test");
  await createCommunityWithApi(page, "First Focus Garden", "First owner");
  const second = await createCommunityWithApi(page, "Second Focus Garden", "Second owner");
  await page.addInitScript(() => {
    let focused = false;
    let hidden = false;
    document.hasFocus = () => focused;
    Object.defineProperty(document, "visibilityState", { get: () => hidden ? "hidden" : "visible" });
    window.addEventListener("test-home-focus", () => {
      hidden = false;
      focused = true;
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    window.addEventListener("test-home-hide", () => {
      hidden = true;
      focused = false;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    window.addEventListener("test-home-blur", () => {
      focused = false;
      window.dispatchEvent(new Event("blur"));
    });
  });
  const consumed = Promise.withResolvers<boolean>();
  const allowReply = Promise.withResolvers<void>();
  let claims = 0;
  await page.route(`**/api/me/communities/${second.id}/switching-prompt`, async (route) => {
    claims++;
    const response = await route.fetch();
    consumed.resolve(response.ok());
    await allowReply.promise;
    await route.fulfill({ response });
  });
  try {
    await page.goto(`/c/${second.slug}/home`);
    await expect(page.locator(".home-greeting")).toBeVisible();
    expect(claims).toBe(0);
    const hint = page.getByText("You’re now in Second Focus Garden. Switch communities from its name at the top.", { exact: true });
    const post = page.waitForRequest((request) => request.url().endsWith("/switching-prompt"));
    const changeFocus = (event: string) => page.evaluate((name) => window.dispatchEvent(new Event(name)), event);
    await changeFocus("test-home-focus");
    await post;
    expect(await consumed.promise).toBe(true);

    await changeFocus("test-home-hide");
    const checking = page.getByRole("status").filter({ hasText: "Checking community access" });
    await expect(checking).toBeVisible();
    await expect(hint).toHaveCount(0);
    allowReply.resolve();
    await changeFocus("test-home-focus");
    await expect(hint).toBeVisible();
    expect(claims).toBe(1);

    await changeFocus("test-home-blur");
    await expect(checking).toBeVisible();
    await expect(hint).toHaveCount(0);
    await changeFocus("test-home-focus");
    await expect(hint).toBeVisible();
  } finally {
    allowReply.resolve();
  }
});

test("a second invitation saves the switching hint until setup ends and shows it once", async ({ page, browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await context.newPage();
    const email = "switch-second-invitation@example.test";
    await signUp(page, "switch-second-invitation-owner@example.test");
    const first = await createCommunityWithApi(page, "First Invitation Garden", "First owner");
    const second = await createCommunityWithApi(page, "Second Invitation Garden", "Second owner");
    await signUp(member, email);
    await joinWithApi(member, await inviteWithApi(page, first.id, email), "First member");
    await member.goto(await inviteWithApi(page, second.id, email));
    await member.getByLabel(/Your name here/).fill("Second member");
    await member.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
    await member.getByRole("button", { name: "Join community" }).click();
    await expect(member).toHaveURL(/\/c\/second-invitation-garden\/setup$/);
    let claims = 0;
    member.on("request", (request) => { if (request.url().endsWith("/switching-prompt")) claims++; });
    const hint = member.getByText("You’re now in Second Invitation Garden. Switch communities from its name at the top.", { exact: true });
    await expect(hint).toHaveCount(0);
    // Walk the steps in the app, so the hint has to last from the first step to Home without a reload.
    for (const title of ["Profile Photo", "Profile Details", "Usual Times", "Notifications"]) {
      await expect(member.getByRole("heading", { name: title, level: 1 })).toBeVisible();
      await expect(hint).toHaveCount(0);
      await member.getByRole("button", { name: "Skip", exact: true }).click();
    }
    await expect(member.getByRole("heading", { name: "You’re all set.", level: 1 })).toBeVisible();
    await expect(hint).toHaveCount(0);
    expect(claims).toBe(0);
    await member.getByRole("link", { name: "Go to Home", exact: true }).click();
    await expect(hint).toBeVisible();
    expect(claims).toBe(1);
    await expect(communitySwitcherButton(member)).toHaveAccessibleName("Second Invitation Garden, switch community");
    const homeUrl = member.url();
    await signOut(member);
    await expect(member.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(hint).toHaveCount(0);
    await member.goto(homeUrl);
    await signIn(member, email);
    await expect(member).toHaveURL(homeUrl);
    await expect(member.locator(".home-greeting")).toBeVisible();
    await expect(hint).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("an owner keeps Admin when switching between communities they own", async ({ page }) => {
  await signUp(page, "switcher-admin-owner@example.test");
  await createCommunity(page, "Admin First", "First owner");
  await goToYourCommunities(page);
  await createCommunity(page, "Admin Second", "Second owner");
  await expect(page).toHaveURL(/\/c\/admin-second\/admin\/members-and-invitations$/);
  await expect(page.getByText("You’re now in Admin Second. Switch communities from its name at the top.", { exact: true })).toBeVisible();
  const menu = await openCommunitySwitcher(page);
  await expect(menu.getByRole("link", { name: "Admin Second", exact: true })).toHaveAttribute("aria-current", "true");
  await menu.getByRole("link", { name: "Admin First", exact: true }).click();
  await expect(page).toHaveURL(/\/c\/admin-first\/admin$/);
  await expect(communitySwitcherButton(page)).toHaveAccessibleName("Admin First, switch community");
});

test("replies needed agree on Your Communities, in the switcher, and on the dashboard, beyond what the dashboard lists", async ({ page, browser }) => {
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await memberContext.newPage();
    const memberEmail = "replies-member@example.test";
    await signUp(page, "replies-owner@example.test");
    await signUp(member, memberEmail);
    const origin = new URL(page.url()).origin;
    for (const [name, proposals] of [["Replies Busy", 21], ["Replies Calm", 1], ["Replies Quiet", 0]] as const) {
      const community = await createCommunityWithApi(page, name, "Owner");
      await joinWithApi(member, await inviteWithApi(page, community.id, memberEmail), "Member");
      for (let n = 1; n <= proposals; n++) {
        const created = await page.request.post(`/api/communities/${community.id}/meetups`, {
          headers: { origin, "idempotency-key": randomUUID() },
          data: { title: `Proposal ${n}`, localStart: "2040-01-15T10:00", planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Garden gate" },
        });
        expect(created.status()).toBe(201);
      }
    }

    await member.goto("/communities");
    await expect(member.getByText("22 proposals need your reply", { exact: true })).toBeVisible();
    const rows = member.getByRole("region", { name: "Your Communities", exact: true });
    await expect(rows.getByRole("link", { name: "Open Replies Busy", exact: true })).toHaveAccessibleDescription("21 proposals need your reply");
    await expect(rows.getByRole("link", { name: "Open Replies Calm", exact: true })).toHaveAccessibleDescription("1 proposal needs your reply");
    await expect(rows.getByRole("link", { name: "Open Replies Quiet", exact: true })).not.toHaveAccessibleDescription(/proposals? needs? your reply/);
    await expect(member.getByRole("region", { name: "Your Week", exact: true }).getByRole("listitem")).toHaveCount(2);
    await member.getByRole("link", { name: "Open Your Week", exact: true }).click();
    await expect(member.getByRole("button", { name: /^Needs reply/ })).toContainText("22");

    await member.goto("/c/replies-calm/home");
    const sheet = await openCommunitySwitcher(member);
    await expect(sheet.getByRole("link", { name: "Your Week", exact: true })).toHaveAccessibleDescription("22 proposals need your reply across communities");
    await expect(sheet.getByRole("link", { name: "Replies Busy", exact: true })).toHaveAccessibleDescription("21 proposals need your reply");
    await expect(sheet.getByRole("link", { name: "Replies Calm", exact: true })).toHaveAccessibleDescription("Current community \u00b7 1 proposal needs your reply");

    // Nine communities with long names, which the browser is told of here, fit a small phone on both surfaces.
    const listed = communitiesSchema.parse(await (await member.request.get("/api/me/communities")).json());
    const calm = listed.find(({ name }) => name === "Replies Calm");
    if (!calm) throw new Error("Expected the community");
    await sheet.getByRole("link", { name: "Your Week", exact: true }).click();
    const needs = member.getByRole("button", { name: /^Needs reply/ });
    await needs.click();
    const week = member.getByRole("region", { name: "Your Week", exact: true });
    const busy = week.getByRole("group", { name: /in Replies Busy$/ }).first();
    await expect(week.getByRole("listitem")).toHaveCount(20);
    await busy.getByRole("button", { name: "Yes", exact: true }).dblclick();
    await expect(needs).toContainText("21");
    await expect(week.getByRole("listitem")).toHaveCount(21);
    await expect(week.getByRole("button", { name: "Change" })).toHaveCount(1);
    await expect(week.getByText("Showing the next 20 of 21.", { exact: false })).toBeVisible();

    await member.goto("/communities/dashboard");
    await expect(needs).toContainText("21");
    await needs.click();
    await expect(week.getByRole("listitem")).toHaveCount(20);
    await expect(week.getByRole("button", { name: "Change" })).toHaveCount(0);
    await member.goto("/c/replies-calm/home");
    const after = await openCommunitySwitcher(member);
    await expect(after.getByRole("link", { name: "Your Week", exact: true })).toHaveAccessibleDescription(/^21 /);
    await expect(after.getByRole("link", { name: "Replies Busy", exact: true })).toHaveAccessibleDescription(/^20 /);

    const nine = [calm, ...Array.from({ length: 8 }, (_, n) => ({
      ...calm, id: randomUUID(), slug: `long-${n}`, name: `Neighborhood gardeners and bakers society ${n}`,
      membership: { ...calm.membership, displayName: `Featherstonehaugh Cholmondeley ${n}` },
    }))];
    await member.route("**/api/me/communities", (route) => route.fulfill({ json: nine }));
    await member.setViewportSize({ width: 320, height: 640 });
    await member.goto("/communities");
    await expect(rows.getByRole("link")).toHaveCount(10);
    expect(await fitsHorizontally(member)).toBe(true);
    const title = rows.locator(".item-title").nth(1);
    await expect(title).toHaveText("Open Neighborhood gardeners and bakers society 0");
    expect(await title.evaluate((element) => element.scrollWidth <= element.clientWidth
      && element.clientHeight > parseFloat(getComputedStyle(element).lineHeight)), "a long name wraps without clipping").toBe(true);
    await rows.getByRole("link", { name: "Create a community", exact: true }).scrollIntoViewIfNeeded();
    await expect(rows.getByRole("link", { name: "Create a community", exact: true })).toBeInViewport();
    await member.goto("/c/replies-calm/home");
    const long = await openCommunitySwitcher(member);
    expect(await fitsHorizontally(member)).toBe(true);
    const name = long.locator(".community-switcher-row-name").nth(1);
    expect(await name.evaluate((element) => element.scrollWidth > element.clientWidth), "a long name is cut with an ellipsis").toBe(true);
    const last = long.getByRole("link", { name: "Create a community", exact: true });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
  } finally {
    await memberContext.close();
  }
});
