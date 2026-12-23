import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { communitySwitcherButton, createCommunity, createCommunityWithApi, goToYourCommunities, openAccountMenu, openCommunitySwitcher, openMore, signUp, waitForRouteToSettle } from "./fixtures.js";

test("mobile community navigation stays reachable and reserves content space", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await signUp(page, "mobile-nav-owner@example.test");
  await createCommunity(page, "Mobile Garden", "Garden owner");
  await expect(page).toHaveTitle("Members & Invitations · Mobile Garden · Folkstead");
  await goToYourCommunities(page);
  await expect(page).toHaveTitle("Your Communities · Folkstead");
  await page.getByRole("main").getByRole("link", { name: "Open Mobile Garden", exact: true }).click();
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
  await expect(page.getByRole("region", { name: "Next Meetup", exact: true }).getByRole("link", { name: "Propose a meetup", exact: true })).toBeVisible();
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

  // A busy community has enough unread Chat messages to display the capped badge.
  await page.route("**/api/communities/*/chat/unread", (route) => route.fulfill({ json: { announcements: 3, community: 120 } }));
  const discussions = nav.getByRole("link", { name: "Discussions", exact: true });
  await discussions.click();
  await expect(discussions).toHaveAttribute("aria-current", "page");
  await expect(more).not.toHaveAttribute("data-status", "active");
  await expect(page).toHaveURL(/\/c\/mobile-garden\/conversations$/);
  await expect(page.getByRole("heading", { name: "Discussions", exact: true })).toBeVisible();
  // At phone width the top bar's switcher names the community; the page eyebrow stays in the DOM for assistive technology.
  await expect(communitySwitcherButton(page)).toHaveAccessibleName("Mobile Garden, switch community");
  await expect(page.locator(".community-switcher-name")).toHaveText("Mobile Garden");
  await expect(page.locator(".community-switcher-name")).toBeVisible();
  const eyebrow = page.locator(".intro .eyebrow", { hasText: "Mobile Garden" });
  await expect(eyebrow).toHaveCount(1);
  expect((await eyebrow.boundingBox())?.width).toBeLessThanOrEqual(1);
  const tray = page.getByRole("region", { name: "Start a Discussion" });
  const start = tray.getByRole("button", { name: "Start a discussion", exact: true });
  const sheet = page.getByRole("dialog", { name: "Start a Discussion" });
  const topic = sheet.getByLabel("Topic", { exact: true });
  const post = sheet.getByRole("button", { name: "Post discussion", exact: true });
  await expect(page.getByRole("heading", { name: "No discussions yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Post discussion" })).toHaveCount(0);
  await start.click();
  await expect(sheet.getByRole("button", { name: "Close" })).toBeFocused();
  await topic.fill("Existing Discussion");
  await sheet.getByLabel("Your message", { exact: true }).fill("This topic is already here.");
  await expect(page.getByRole("button", { name: "Post discussion" })).toHaveCount(1);
  const failure = Promise.withResolvers<void>();
  let failNextPost = true;
  await page.route("**/api/communities/*/threads", async (route) => {
    if (route.request().method() !== "POST" || !failNextPost) return route.fallback();
    failNextPost = false;
    await failure.promise;
    await route.fulfill({ status: 503 });
  });
  try {
    await post.click();
    await expect(post).toBeDisabled();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(start).toBeFocused();
  } finally {
    failure.resolve();
  }
  await expect(tray.getByText("Please try again.", { exact: false })).toBeVisible();
  await expect(start).toBeFocused();
  await start.click();
  await expect(sheet.getByText("Please try again.", { exact: false })).toBeVisible();
  await expect(topic).toHaveValue("Existing Discussion");
  await post.click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Recent Discussions", exact: true })).toBeFocused();

  await start.click();
  await topic.fill("Keep my draft");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(start).toBeFocused();
  await start.press("Enter");
  await expect(topic).toHaveValue("Keep my draft");
  await topic.focus();
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    if (!viewport) throw new Error("Expected a visual viewport.");
    Object.defineProperty(viewport, "height", { configurable: true, value: viewport.height - 180 });
    viewport.dispatchEvent(new Event("resize"));
  });
  await expect(sheet).toHaveCSS("bottom", "180px");
  await expect(topic).toBeFocused();
  await expect.poll(() => bottomOf(post)).toBeLessThanOrEqual(320);
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    if (!viewport) throw new Error("Expected a visual viewport.");
    Reflect.deleteProperty(viewport, "height");
    viewport.dispatchEvent(new Event("resize"));
  });
  await page.setViewportSize({ width: 700, height: 500 });
  const inlineTopic = page.getByLabel("Topic", { exact: true });
  await expect(sheet).toHaveCount(0);
  await expect(inlineTopic).toHaveValue("Keep my draft");
  await page.getByRole("heading", { name: "Discussions", exact: true }).focus();
  await page.setViewportSize({ width: 320, height: 500 });
  await expect(start).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Discussions", exact: true })).toBeFocused();
  await start.click();
  await expect(topic).toHaveValue("Keep my draft");
  await sheet.getByRole("button", { name: "Close" }).click();
  const badge = chat.locator(".unread-count");
  await expect(chat).toHaveAccessibleDescription("123 unread in Chat");
  await expect(badge).toHaveText("99+");
  const fallbackFont = await page.addStyleTag({ content: ".community-mobile-nav { --font-sans: Arial, sans-serif; }" });
  const label = discussions.locator("span");
  await expect.poll(() => label.evaluate((span) => {
    const text = document.createRange();
    text.selectNodeContents(span);
    return text.getClientRects().length;
  })).toBe(1);
  await fallbackFont.evaluate((style) => style.parentNode?.removeChild(style));

  const enlargedText = await page.addStyleTag({ content: ":root { font-size: 200% !important; }" });
  await expect.poll(() => nav.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(barHeight);
  const glyph = chat.locator("svg path").first();
  await expect.poll(async () => {
    const box = await glyph.boundingBox();
    if (!box) throw new Error("Expected the Chat icon to be visible.");
    // Include the badge's 2px ring and the icon stroke.
    return box.y - await bottomOf(badge);
  }).toBeGreaterThanOrEqual(3);
  await expect(badge).toBeInViewport({ ratio: 1 });
  const targets = nav.locator(":scope > :is(a, button)");
  await expect(targets).toHaveCount(5);
  for (const target of await targets.all()) {
    const box = await target.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await waitForRouteToSettle(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const barBox = await nav.boundingBox();
  const trayBox = await tray.boundingBox();
  if (!barBox || !trayBox) throw new Error("Expected the navigation and tray to be visible.");
  expect(barBox.y + barBox.height).toBe(geometry.viewport);
  expect(trayBox.y + trayBox.height).toBeLessThanOrEqual(barBox.y);
  await expect(start).toBeInViewport({ ratio: 1 });

  await enlargedText.evaluate((style) => style.parentNode?.removeChild(style));

  // The bottom bar follows the page, so Tab goes through the page before it.
  await home.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("main").locator(":focus")).toHaveCount(1);
  await page.getByRole("region", { name: "Recent Discussions" }).getByRole("button", { name: "Refresh", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Existing Discussion", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(start).toBeFocused();

  await page.setViewportSize({ width: 320, height: 250 });
  await openMore(page);
  const members = nav.getByRole("link", { name: "Members", exact: true });
  await members.scrollIntoViewIfNeeded();
  await expect(members).toBeInViewport({ ratio: 1 });
  await expect(members).toHaveCSS("font-size", "16px");
  await members.press("Escape");
  await expect(more).toBeFocused();
  await more.press("Enter");
  await nav.getByRole("link", { name: "Profile", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/c\/mobile-garden\/profile\/view$/);
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toHaveAttribute("data-status", "active");
  // The current item must not be marked by colour alone.
  await openMore(page);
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

/** Gives the page the bottom inset of a phone with a home indicator, as `env(safe-area-inset-bottom)` reports it. */
async function addHomeIndicator(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: 34 } });
  expect(await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.paddingBottom = "env(safe-area-inset-bottom)";
    document.body.append(probe);
    const inset = getComputedStyle(probe).paddingBottom;
    probe.remove();
    return inset;
  })).toBe("34px");
}

async function bottomOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Expected a visible element");
  return box.y + box.height;
}

test("a small phone's More sheet scrolls to its last row, clear of the home indicator, and leaves the page as it was", async ({ page }) => {
  const height = 360;
  await page.setViewportSize({ width: 320, height });
  await signUp(page, "more-sheet-owner@example.test");
  const community = await createCommunityWithApi(page, "More Sheet Garden", "Garden owner");
  await page.goto(`/c/${community.slug}/home`);
  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  const more = nav.getByRole("button", { name: "More", exact: true });
  await expect(page.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
  await waitForRouteToSettle(page);
  await page.evaluate(() => window.scrollTo(0, 120));

  const sheet = await openMore(page);
  // An owner with every area on has the most rows there are.
  const switchAction = sheet.getByRole("button", { name: "Switch Community", exact: true });
  await expect(switchAction).toHaveAccessibleDescription(community.name);
  await expect(sheet.locator(".sheet-rows > li").first().getByRole("button", { name: "Switch Community" })).toBeVisible();
  await expect(sheet.getByRole("link")).toHaveText(["Members", "Profile", "Admin", "Help"]);
  expect(Math.round(await bottomOf(sheet))).toBe(height);
  expect((await sheet.boundingBox())?.height ?? height).toBeLessThanOrEqual(height * 0.78 + 1);
  for (const row of await sheet.getByRole("link").all()) expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(51.9);
  // Text twice as large makes the list longer than the sheet.
  await addHomeIndicator(page);
  await page.addStyleTag({ content: ":root { font-size: 200% !important; }" });
  expect(await sheet.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const last = sheet.getByRole("link", { name: "Help", exact: true });
  await sheet.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await bottomOf(last)).toBeLessThanOrEqual(height - 33);
  // Close stays at the top of the sheet however far the list is scrolled, and the last row can be reached with the keyboard.
  await expect(sheet.getByRole("button", { name: "Close", exact: true })).toBeInViewport({ ratio: 1 });
  await sheet.evaluate((element) => { element.scrollTop = 0; });
  await page.keyboard.press("Shift+Tab");
  await last.focus();
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(await bottomOf(last), "focus brings the last row clear of the home indicator").toBeLessThanOrEqual(height - 33);
  // The page behind holds still.
  const held = await page.evaluate(() => window.scrollY);
  await page.mouse.move(160, 20);
  await page.mouse.wheel(0, 400);
  await page.mouse.move(160, height - 50);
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
  const saved = await page.request.patch(`/api/communities/${second.id}/settings/navigation`, {
    headers: { origin: new URL(page.url()).origin },
    data: { order: ["profile", "meetups", "chat", "discussions", "members"], expectedOrder: ["meetups", "chat", "discussions", "members", "profile"] },
  });
  expect(saved.ok()).toBe(true);
  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  const sheet = page.getByRole("dialog");
  await page.goto(`/c/${first.slug}/home`);
  await nav.getByRole("link", { name: "Meetups", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();

  // The browser's own Back.
  await openMore(page);
  await page.goBack();
  await expect(page).toHaveURL(`/c/${first.slug}/home`);
  await expect(page.locator(".home-about")).toBeVisible();
  await expectUsablePage(page);
  await page.goForward();
  await expect(page).toHaveURL(`/c/${first.slug}/meetups`);
  await expectUsablePage(page);

  // Across the width where phones end, with each sheet, and back.
  for (const open of [() => openMore(page), () => openCommunitySwitcher(page)]) {
    await open();
    await expect(sheet).toBeVisible();
    await page.setViewportSize({ width: 640, height: 700 });
    await expectUsablePage(page);
    await page.setViewportSize({ width: 390, height: 700 });
    await expectUsablePage(page);
  }

  await (await openCommunitySwitcher(page)).getByRole("link", { name: second.name, exact: true }).click();
  await expect(page).toHaveURL(`/c/${second.slug}/meetups`);
  await expect(nav.locator(":scope > a > span:not(.unread-count)")).toHaveText(["Home", "Profile", "Meetups", "Chat"]);
  // Both communities' pages have this heading, so it alone does not say the second one has loaded.
  await expect(page.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
  await waitForRouteToSettle(page);
  await expectUsablePage(page);

  // Signed out in another tab while More is open here. Coming back to this one refreshes the page, which finds the session gone.
  // Nothing is pressed in the sheet, because a refresh of the page's own can close it first.
  await openMore(page);
  await page.context().clearCookies();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  await expectUsablePage(page);
});

test("without a tab bar, the toast, an update notice, focus and the page's end clear a tray above the home indicator", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await signUp(page, "tray-inset@example.test");
  await page.goto("/communities");
  await expect(page.getByRole("heading", { name: "Your Communities", level: 1 })).toBeVisible();
  await expect(page.locator(".community-mobile-nav")).toHaveCount(0);
  await addHomeIndicator(page);
  // No page without a tab bar has a tray yet, so this one gets a tray's markup and the height `Tray` would share.
  const places = await page.evaluate(() => {
    const main = document.querySelector("main");
    const toast = document.querySelector<HTMLElement>(".toast");
    if (!main || !toast) throw new Error("Expected the page and the toast");
    main.insertAdjacentHTML("beforeend", `<div id="focus-spacer" style="height: 1500px"></div><button id="control">Control</button><div style="height: 300px"></div>
      <div class="live-update"><div class="notice">New updates</div></div><p id="end">The end</p><section class="tray">Decision</section>`);
    toast.textContent = "Saved.";
    const tray = document.querySelector(".tray");
    const notice = document.querySelector(".live-update");
    const control = document.querySelector<HTMLElement>("#control");
    const spacer = document.querySelector<HTMLElement>("#focus-spacer");
    const end = document.querySelector("#end");
    if (!tray || !notice || !control || !spacer || !end) throw new Error("Expected the added elements");
    document.documentElement.style.setProperty("--tray-height", `${tray.getBoundingClientRect().height}px`);
    const bottom = (element: Element) => element.getBoundingClientRect().bottom;
    window.scrollTo(0, 0);
    const overlay = { toast: bottom(toast), notice: bottom(notice) };
    // Align the synthetic target to whole CSS pixels, like Chromium's scroll offsets.
    const controlBottom = bottom(control);
    spacer.style.height = `${spacer.offsetHeight + Math.ceil(controlBottom) - controlBottom}px`;
    control.scrollIntoView({ block: "nearest" });
    const focused = bottom(control);
    window.scrollTo(0, document.documentElement.scrollHeight);
    const box = tray.getBoundingClientRect();
    return { ...overlay, focused, end: bottom(end), trayTop: box.top, trayBottom: box.bottom };
  });
  expect(places.trayBottom, "the tray itself clears the home indicator").toBeLessThanOrEqual(700 - 34);
  for (const name of ["toast", "notice", "focused", "end"] as const) expect(places[name], name).toBeLessThanOrEqual(places.trayTop);
});

test("the page behind a sheet holds still at every width, and does not jump where scrollbars take room", async ({ playwright, baseURL }) => {
  // Playwright hides scrollbars unless asked not to.
  const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    const page = await browser.newPage({ baseURL: baseURL ?? "", viewport: { width: 600, height: 500 } });
    await signUp(page, "sheet-scrollbar@example.test");
    const community = await createCommunityWithApi(page, "Sheet Scrollbar", "Scrollbar owner");
    await page.goto(`/c/${community.slug}/home`);
    await expect(page.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    const width = () => page.evaluate(() => document.querySelector("main")?.getBoundingClientRect().width);
    const more = page.getByRole("button", { name: "More", exact: true });
    const filler = await page.addStyleTag({ content: "main > :last-child { margin-bottom: 1500px; }" });
    expect(await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth), "the scrollbar takes room").toBeGreaterThan(0);
    const scrolling = await width();
    await more.click();
    await expect(page.locator("html")).toHaveCSS("overflow-y", "hidden");
    expect(await width()).toBe(scrolling);
    await page.keyboard.press("Escape");
    // A page too short for a scrollbar gets no empty space for one.
    await filler.evaluate((style) => { if (style instanceof Element) style.remove(); });
    await page.setViewportSize({ width: 600, height: 4000 });
    expect(await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth)).toBe(0);
    const short = await width();
    await more.click();
    expect(await width()).toBe(short);
    await page.keyboard.press("Escape");
    // Wider screens have no sheet in the shell yet, so one is added as `Sheet` renders it.
    await page.setViewportSize({ width: 1000, height: 500 });
    await page.addStyleTag({ content: "main > :last-child { margin-bottom: 1500px; }" });
    await page.evaluate(() => {
      document.body.insertAdjacentHTML("beforeend", `<dialog class="confirm-dialog sheet">A short list</dialog>`);
      document.querySelector<HTMLDialogElement>("body > dialog.sheet")?.showModal();
    });
    await page.mouse.move(40, 300);
    await page.mouse.wheel(0, 600);
    await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator("html")).toHaveCSS("overflow-y", "hidden");
  } finally {
    await browser.close();
  }
});
