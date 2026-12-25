import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

const viewports = [
  { label: "phone", width: 390, height: 844, mobile: true },
  { label: "desktop", width: 1280, height: 800, mobile: false },
] as const;

/** A wide image with two halves, so a crop has something to move over. */
function portrait() {
  return sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 56, g: 86, b: 60 } } })
    .composite([{ input: { create: { width: 400, height: 600, channels: 3, background: { r: 190, g: 120, b: 70 } } }, left: 400, top: 0 }])
    .png().toBuffer();
}

/** Waits until the avatar's photo has actually loaded rather than only being present. */
async function expectPhoto(avatar: Locator) {
  const image = avatar.locator("img");
  await expect(image).toHaveCount(1);
  await expect.poll(() => image.evaluate((element) => element instanceof HTMLImageElement && element.complete ? element.naturalWidth : 0)).toBeGreaterThan(0);
}

async function expectInitial(avatar: Locator, initials: string) {
  await expect(avatar.locator("img")).toHaveCount(0);
  await expect(avatar).toHaveText(initials);
}

async function openChat(page: Page) {
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
}

for (const viewport of viewports) {
  test(`a member adds, shows, and removes a profile photo (${viewport.label})`, async ({ page, browser }) => {
    test.setTimeout(150_000);
    const size = { width: viewport.width, height: viewport.height };
    await page.setViewportSize(size);
    const options = { viewport: size, isMobile: viewport.mobile, hasTouch: viewport.mobile };
    const contexts = [await browser.newContext(options), await browser.newContext(options)];
    try {
      const [a, b] = await Promise.all(contexts.map((context) => context.newPage()));
      if (!a || !b) throw new Error("Missing member pages");
      const tag = `ph-${viewport.label}`;
      const slug = `${tag}-circle`;
      await signUp(page, `${tag}-owner@example.test`);
      await createCommunity(page, `${tag} circle`, "Photo owner");
      const invitations = { a: await invite(page, `${tag}-a@example.test`), b: await invite(page, `${tag}-b@example.test`) };
      await signUp(a, `${tag}-a@example.test`, new URL(invitations.a).pathname);
      await join(a, `${tag} circle`, "Ana Author");
      await signUp(b, `${tag}-b@example.test`, new URL(invitations.b).pathname);
      await join(b, `${tag} circle`, "Ben Reader");

      // Add a photo with a crop, using the keyboard on the zoom slider.
      await a.goto(`/c/${slug}/profile`);
      const group = a.getByRole("group", { name: "Profile Photo", exact: true });
      await expectInitial(group.locator(".avatar"), "AA");
      await group.getByRole("button", { name: "Add photo", exact: true }).click();
      await a.getByLabel("Choose a profile photo").setInputFiles({ name: "ana.png", mimeType: "image/png", buffer: await portrait() });
      const crop = a.getByRole("dialog", { name: "Profile photo", exact: true });
      await expect(crop).toBeVisible();
      const save = crop.getByRole("button", { name: "Save photo", exact: true });
      await expect(save).toBeEnabled();
      const zoom = crop.getByLabel("Zoom", { exact: true });
      const before = await zoom.inputValue();
      await zoom.focus();
      for (let press = 0; press < 10; press += 1) await zoom.press("ArrowRight");
      expect(Number(await zoom.inputValue())).toBeGreaterThan(Number(before));
      const horizontal = crop.getByLabel("Horizontal position", { exact: true });
      await horizontal.focus();
      await horizontal.press("End");
      expect(await horizontal.inputValue()).toBe("100");
      if (viewport.mobile) {
        expect(await a.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        const box = await crop.boundingBox();
        expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= viewport.width).toBe(true);
      }
      await save.click();
      await expect(a.getByText("Profile photo saved.", { exact: true })).toBeVisible();
      await expect(crop).toBeHidden();
      await expectPhoto(group.locator(".avatar"));
      await expect(group.getByRole("button", { name: "Change photo", exact: true })).toBeVisible();

      // The directory and the full profile show it; a member without a photo still shows an initial.
      await a.goto(`/c/${slug}/members`);
      const directory = a.getByRole("list", { name: "Members", exact: true });
      const own = directory.getByRole("listitem").filter({ hasText: "Ana Author" });
      await expectPhoto(own.locator(".avatar"));
      await expectInitial(directory.getByRole("listitem").filter({ hasText: "Photo owner" }).locator(".avatar"), "PO");
      await own.getByRole("link").click();
      await expect(a.getByRole("heading", { name: "Ana Author", level: 1 })).toBeVisible();
      await expectPhoto(a.locator(".masthead .avatar"));

      // Chat: beside the message for another member and on the sender card. Their own messages show no avatar.
      await openChat(a);
      await a.getByLabel("Message", { exact: true }).fill("Hello with a face");
      await a.getByRole("button", { name: "Send", exact: true }).click();
      const mine = a.getByRole("article").filter({ hasText: "Hello with a face" });
      await expect(mine).toBeVisible();
      await expect(mine.locator(".avatar")).toHaveCount(0);

      await openChat(b);
      const theirs = b.getByRole("article").filter({ hasText: "Hello with a face" });
      const trigger = theirs.getByRole("button", { name: "View profile for Ana Author", exact: true });
      await expectPhoto(theirs.locator(".avatar"));
      await trigger.click();
      const card = b.getByRole("dialog", { name: "Ana Author", exact: true });
      await expect(card).toBeVisible();
      await expectPhoto(card.locator(".avatar"));
      await b.keyboard.press("Escape");
      await expect(card).toBeHidden();

      // Direct messages: the photo is beside the other member's message and, on phones, on the conversation's row.
      // Wider screens list conversations by name in the rail.
      await a.goto(`/c/${slug}/chat/messages/new`);
      await a.getByRole("button", { name: "Ben Reader", exact: true }).click();
      await a.getByLabel("Message", { exact: true }).fill("A private hello");
      await a.getByRole("button", { name: "Send", exact: true }).click();
      await expect(a.getByRole("article").filter({ hasText: "A private hello" })).toBeVisible();
      await b.goto(`/c/${slug}/chat/messages`);
      const row = b.getByRole("list", { name: "Conversations", exact: true }).getByRole("link", { name: /^Ana Author/ });
      if (viewport.mobile) {
        await expectPhoto(row.locator(".avatar"));
        await row.click();
      } else {
        await b.getByRole("navigation", { name: "Chat feeds" }).getByRole("link", { name: /^Ana Author/ }).click();
      }
      const privately = b.getByRole("article").filter({ hasText: "A private hello" });
      await expectPhoto(privately.locator(".avatar"));
      const conversationUrl = b.url();
      await b.goto(`/c/${slug}/chat`);
      await expect(b.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();

      // Remove it: the initial returns for the member and, after a reload, for the other member.
      await a.goto(`/c/${slug}/profile`);
      await group.getByRole("button", { name: "Remove photo", exact: true }).click();
      await expect(a.getByText("Profile photo removed.", { exact: true })).toBeVisible();
      await expectInitial(group.locator(".avatar"), "AA");
      await expect(group.getByRole("button", { name: "Add photo", exact: true })).toBeVisible();

      await b.reload();
      await expect(b.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      const reloaded = b.getByRole("article").filter({ hasText: "Hello with a face" });
      await expectInitial(reloaded.locator(".avatar"), "AA");
      if (viewport.mobile) {
        await b.goto(`/c/${slug}/chat/messages`);
        await expectInitial(row.locator(".avatar"), "AA");
      }
      await b.goto(conversationUrl);
      await expectInitial(privately.locator(".avatar"), "AA");
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
}

for (const width of [390, 320] as const) {
  test(`a private account photo stays apart from the membership photo (${width}px)`, async ({ page, browser }) => {
    test.setTimeout(120_000);
    const size = { width, height: 760 };
    await page.setViewportSize(size);
    const email = `private-photo-${width}@example.test`;
    await signUp(page, email);
    await createCommunity(page, `private photo ${width}`, "Pat");
    await page.goto("/account/details");
    const row = page.getByRole("button", { name: /Photo\s+(Leave out|Offer to copy)/ });
    await expect(row).toContainText("Leave out");
    await row.click();
    const sheet = page.getByRole("dialog");
    const save = sheet.getByRole("button", { name: "Save private photo", exact: true });
    await expect(save).toBeDisabled();
    const picture = { name: "me.png", mimeType: "image/png", buffer: await portrait() };
    await sheet.getByLabel("Choose a private photo").setInputFiles(picture);
    await expect(save).toBeEnabled();
    await sheet.getByRole("radio", { name: "Offer to copy this photo" }).check();

    // A failed upload keeps the choice, and the retry succeeds.
    await page.route("**/api/account/photo?*", (route) => route.fulfill({ status: 500, json: {} }));
    await save.click();
    await expect(sheet.getByRole("alert")).toContainText("Your previous photo is unchanged.");
    await page.unroute("**/api/account/photo?*");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await save.click();
    await expect(page.getByText("Private photo saved.", { exact: true })).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(row).toContainText("Offer to copy · Members can see it");
    const image = row.getByRole("img", { name: "Your private photo" });
    await expect.poll(() => image.evaluate((element) => element instanceof HTMLImageElement && element.complete ? element.naturalWidth : 0)).toBe(320);
    const address = await image.getAttribute("src");

    // A second device replaces it; the first cannot overwrite the newer photo.
    const context = await browser.newContext({ viewport: size, storageState: await page.context().storageState() });
    try {
      const second = await context.newPage();
      await row.click();
      await sheet.getByRole("radio", { name: "Leave out" }).check();
      await second.goto("/account/details");
      await second.getByRole("button", { name: /Photo\s+Offer to copy/ }).click();
      await second.getByRole("dialog").getByLabel("Choose a private photo").setInputFiles(picture);
      const secondSave = second.getByRole("dialog").getByRole("button", { name: "Save private photo", exact: true });
      await expect(secondSave).toBeEnabled();
      await secondSave.click();
      await expect(second.getByText("Private photo saved.", { exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
    await save.click();
    await expect(sheet.getByRole("alert")).toContainText("Your photo changed elsewhere.");
    await sheet.getByRole("button", { name: "Discard draft and reload" }).click();
    await expect(row).toContainText("Offer to copy");
    await expect(image).not.toHaveAttribute("src", address ?? "");

    // The membership photo was never set, and removing the private one leaves it that way.
    await page.goto(`/c/private-photo-${width}/profile`);
    const group = page.getByRole("group", { name: "Profile Photo", exact: true });
    await expectInitial(group.locator(".avatar"), "P");
    await page.goto("/account/details");
    await row.click();
    await sheet.getByRole("button", { name: "Remove photo", exact: true }).click();
    await page.getByRole("dialog", { name: "Remove photo?" }).getByRole("button", { name: "Remove photo", exact: true }).click();
    await expect(page.getByText("Photo removed.", { exact: true })).toBeVisible();
    await expect(row).toContainText("Leave out");
    await expect(row.getByRole("img", { name: "No photo" })).toBeVisible();
    await expect(row).toBeFocused();
  });
}
