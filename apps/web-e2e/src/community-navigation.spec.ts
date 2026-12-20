import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";

const sizes = [
  { name: "320px", viewport: { width: 320, height: 640 }, narrow: true },
  { name: "desktop", viewport: { width: 1280, height: 800 }, narrow: false },
] as const;

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Presses Tab until the target has focus, so the journey needs no mouse and no scripted focus. */
async function tabTo(page: Page, target: Locator, presses = 60) {
  for (let count = 0; count < presses; count++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

const order = (page: Page) => page.locator("ol.navigation-list .navigation-name").allTextContents();
const placement = (page: Page, area: string) => page.locator(`ol.navigation-list li[data-area="${area}"] .navigation-placement`);
const moveButton = (page: Page, label: string, direction: "up" | "down") => page.getByRole("button", { name: `Move ${label} ${direction}`, exact: true });

for (const { name, viewport, narrow } of sizes) {
  test(`an owner arranges the tabs from the keyboard and members follow, at ${name}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const tag = narrow ? "narrow" : "wide";
    const slug = "navigation-" + tag;
    const options = { viewport, ...(narrow ? { isMobile: true, hasTouch: true } : {}) };
    const ownerContext = await browser.newContext(options);
    const memberContext = await browser.newContext(options);
    try {
      const owner = await ownerContext.newPage();
      const member = await memberContext.newPage();
      await signUp(owner, `navigation-owner-${tag}@example.test`);
      await signUp(member, `navigation-member-${tag}@example.test`);
      const community = await createCommunityWithApi(owner, "Navigation " + tag, "Olive Owner");
      expect(community.slug).toBe(slug);
      expect(community.tabOrder).toEqual([]);
      await joinWithApi(member, await inviteWithApi(owner, community.id, `navigation-member-${tag}@example.test`), "Pat Member");

      await owner.goto(`/c/${slug}/admin`);
      await owner.getByRole("main").getByRole("link", { name: "Navigation", exact: true }).click();
      await expect(owner.getByRole("heading", { name: "Navigation", exact: true, level: 1 })).toBeVisible();
      await expect.poll(() => order(owner)).toEqual(["Home", "Meetups", "Chat", "Discussions", "Members", "Profile", "Admin"]);
      await expect(placement(owner, "profile")).toHaveText("Under More");
      const bar = owner.getByRole("list", { name: "Phone bar", exact: true });
      await expect(bar.getByRole("listitem")).toHaveText(["Home", "Meetups", "Chat", "Discussions", "More"]);
      await expect(owner.getByText("Under More: Members, Profile, Help.", { exact: true })).toBeVisible();
      if (narrow) expect(await noSidewaysScroll(owner)).toBe(true);

      // Every move target is at least 44px square.
      for (const button of await owner.locator("ol.navigation-list .move-controls button").all()) {
        const box = await button.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }

      // Keyboard only: Tab to Move Profile up, then Enter moves it four places and focus stays with it.
      const status = owner.locator("form .sr-only[role=status]");
      await tabTo(owner, moveButton(owner, "Profile", "up"));
      const steps = [
        { position: 4, where: "Under More." },
        { position: 3, where: "On the phone bar." },
        { position: 2, where: "On the phone bar." },
        { position: 1, where: "On the phone bar." },
      ];
      for (const [index, { position, where }] of steps.entries()) {
        await owner.keyboard.press("Enter");
        await expect(status).toHaveText(`Profile moved up. Position ${position} of 5. ${where}`);
        // At the top the Move up button is disabled, so focus lands on Move down.
        await expect(moveButton(owner, "Profile", index === steps.length - 1 ? "down" : "up")).toBeFocused();
        await expect(placement(owner, "profile")).toHaveText(where === "Under More." ? "Under More" : "Phone bar");
      }
      expect(await order(owner)).toEqual(["Home", "Profile", "Meetups", "Chat", "Discussions", "Members", "Admin"]);
      await expect(bar.getByRole("listitem")).toHaveText(["Home", "Profile", "Meetups", "Chat", "More"]);
      await expect(owner.getByText("Under More: Discussions, Members, Help.", { exact: true })).toBeVisible();
      await expect(placement(owner, "discussions")).toHaveText("Under More");
      expect(await noSidewaysScroll(owner)).toBe(true);

      await tabTo(owner, owner.getByRole("button", { name: "Save changes", exact: true }));
      await owner.keyboard.press("Enter");
      await expect(owner.getByText("Navigation saved.", { exact: true })).toBeVisible();
      await expect(owner.getByRole("button", { name: "Save changes", exact: true })).toHaveCount(0);
      await expect.poll(() => order(owner)).toEqual(["Home", "Profile", "Meetups", "Chat", "Discussions", "Members", "Admin"]);

      // Members see the new order in the bar that applies at this width.
      await member.goto(`/c/${slug}/home`);
      if (narrow) {
        const mobile = member.getByRole("navigation", { name: "Community mobile", exact: true });
        await expect(mobile.locator(":scope > a")).toHaveText(["Home", "Profile", "Meetups", "Chat"]);
        await mobile.getByRole("button", { name: "More", exact: true }).click();
        await expect(mobile.locator("#community-more a")).toHaveText(["Discussions", "Members", "Help"]);
        await owner.goto(`/c/${slug}/home`);
        const ownerMobile = owner.getByRole("navigation", { name: "Community mobile", exact: true });
        await ownerMobile.getByRole("button", { name: "More", exact: true }).click();
        await expect(ownerMobile.locator("#community-more a")).toHaveText(["Discussions", "Members", "Admin", "Help"]);
      } else {
        await expect(member.getByRole("navigation", { name: "Community", exact: true }).getByRole("link")).toHaveText(["Home", "Profile", "Meetups", "Chat", "Discussions", "Members", "Help"]);
        await owner.goto(`/c/${slug}/home`);
        await expect(owner.getByRole("navigation", { name: "Community", exact: true }).getByRole("link")).toHaveText(["Home", "Profile", "Meetups", "Chat", "Discussions", "Members", "Admin", "Help"]);
      }
    } finally {
      await ownerContext.close();
      await memberContext.close();
    }
  });
}

test("an owner drags a tab by its handle to a new place on a wide screen", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  await signUp(page, "navigation-drag@example.test");
  const community = await createCommunityWithApi(page, "Navigation drag", "Olive Owner");
  await page.goto(`/c/${community.slug}/admin/navigation`);
  await expect(page.getByRole("heading", { name: "Navigation", exact: true, level: 1 })).toBeVisible();
  const save = page.getByRole("button", { name: "Save changes", exact: true });
  await expect(save).toHaveCount(0);

  const handle = (area: string) => page.locator(`ol.navigation-list li[data-area="${area}"] .navigation-handle`);
  const from = await handle("profile").boundingBox();
  const to = await page.locator('ol.navigation-list li[data-area="meetups"]').boundingBox();
  if (!from || !to) throw new Error("Expected the rows to be laid out");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 - 20, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + 4, { steps: 25 });
  await page.mouse.up();

  await expect(page.locator("form .sr-only[role=status]")).toHaveText(/^Profile moved\. Position 1 of 5\. On the phone bar\.$/);
  await expect.poll(() => order(page)).toEqual(["Home", "Profile", "Meetups", "Chat", "Discussions", "Members", "Admin"]);
  await expect(save).toBeEnabled();
  await expect(page.getByRole("list", { name: "Phone bar", exact: true }).getByRole("listitem")).toHaveText(["Home", "Profile", "Meetups", "Chat", "More"]);
  // The rows stay where they were dropped.
  await page.waitForTimeout(500);
  expect(await order(page)).toEqual(["Home", "Profile", "Meetups", "Chat", "Discussions", "Members", "Admin"]);

  // Dragging down: Profile goes below Discussions.
  const down = await handle("profile").boundingBox();
  const below = await page.locator('ol.navigation-list li[data-area="discussions"]').boundingBox();
  if (!down || !below) throw new Error("Expected the rows to be laid out");
  await page.mouse.move(down.x + down.width / 2, down.y + down.height / 2);
  await page.mouse.down();
  await page.mouse.move(down.x + down.width / 2, down.y + down.height / 2 + 20, { steps: 5 });
  await page.mouse.move(below.x + below.width / 2, below.y + below.height - 4, { steps: 25 });
  await page.mouse.up();
  await expect.poll(() => order(page)).toEqual(["Home", "Meetups", "Chat", "Discussions", "Profile", "Members", "Admin"]);
  await expect(save).toBeEnabled();

  // Back where it was dropped, then saved: the arrangement survives a reload.
  const again = await handle("profile").boundingBox();
  const top = await page.locator('ol.navigation-list li[data-area="meetups"]').boundingBox();
  if (!again || !top) throw new Error("Expected the rows to be laid out");
  await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
  await page.mouse.down();
  await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2 - 20, { steps: 5 });
  await page.mouse.move(top.x + top.width / 2, top.y + 4, { steps: 25 });
  await page.mouse.up();
  await expect.poll(() => order(page)).toEqual(["Home", "Profile", "Meetups", "Chat", "Discussions", "Members", "Admin"]);
  await save.click();
  await expect(page.getByText("Navigation saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect.poll(() => order(page)).toEqual(["Home", "Profile", "Meetups", "Chat", "Discussions", "Members", "Admin"]);
  expect(problems).toEqual([]);
});

test("dragging a handle by touch at 320px moves the tab and does not scroll the page", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 320, height: 420 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await signUp(page, "navigation-touch@example.test");
    const community = await createCommunityWithApi(page, "Navigation touch", "Olive Owner");
    await page.goto(`/c/${community.slug}/admin/navigation`);
    await expect(page.getByRole("heading", { name: "Navigation", exact: true, level: 1 })).toBeVisible();
    const scrollable = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 40);
    expect(scrollable).toBe(true);
    const handle = page.locator('ol.navigation-list li[data-area="chat"] .navigation-handle');
    const target = page.locator('ol.navigation-list li[data-area="meetups"]');
    // Center in the viewport. scrollIntoView centers in the smaller scrollport
    // that reserves room for the save tray, leaving the drop near the top edge.
    await handle.evaluate((element) => {
      const box = element.getBoundingClientRect();
      window.scrollBy({ top: box.top + box.height / 2 - window.innerHeight / 2, behavior: "instant" });
    });
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const from = await handle.boundingBox();
    const to = await target.boundingBox();
    if (!from || !to) throw new Error("Expected the rows to be laid out");
    const x = from.x + from.width / 2;
    const touch = await context.newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) => touch.send("Input.dispatchTouchEvent", {
      type, touchPoints: type === "touchEnd" || y === undefined ? [] : [{ x, y }],
    });
    const startY = from.y + from.height / 2;
    const endY = to.y + 4;
    await send("touchStart", startY);
    // A touch drag begins after a short hold, (the library's touch activation delay).
    await page.waitForTimeout(400);
    for (let step = 1; step <= 20; step++) await send("touchMove", startY + ((endY - startY) * step) / 20);
    const scrollDuring = await page.evaluate(() => window.scrollY);
    await send("touchEnd");
    expect(scrollDuring).toBe(scrollBefore);
    await expect.poll(() => order(page)).toEqual(["Home", "Chat", "Meetups", "Discussions", "Members", "Profile", "Admin"]);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeEnabled();
  } finally {
    await context.close();
  }
});
