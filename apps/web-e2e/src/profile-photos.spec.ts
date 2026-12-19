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
      await expectPhoto(a.locator(".profile-header .avatar"));

      // Chat: beside their own message, and beside it for another member, including on the sender card.
      await openChat(a);
      await a.getByLabel("Message", { exact: true }).fill("Hello with a face");
      await a.getByRole("button", { name: "Send", exact: true }).click();
      const mine = a.getByRole("article").filter({ hasText: "Hello with a face" });
      await expectPhoto(mine.locator(".avatar"));

      await openChat(b);
      const theirs = b.getByRole("article").filter({ hasText: "Hello with a face" });
      const trigger = theirs.getByRole("button", { name: "View profile for Ana Author", exact: true });
      await expectPhoto(trigger.locator(".avatar"));
      await trigger.click();
      const card = b.getByRole("dialog", { name: "Ana Author", exact: true });
      await expect(card).toBeVisible();
      await expectPhoto(card.locator(".avatar"));
      await b.keyboard.press("Escape");
      await expect(card).toBeHidden();

      // Remove it: the initial returns for the member and, after a reload, for the other member.
      await a.goto(`/c/${slug}/profile`);
      await group.getByRole("button", { name: "Remove photo", exact: true }).click();
      await expect(a.getByText("Profile photo removed.", { exact: true })).toBeVisible();
      await expectInitial(group.locator(".avatar"), "AA");
      await expect(group.getByRole("button", { name: "Add photo", exact: true })).toBeVisible();

      await b.reload();
      await expect(b.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      const reloaded = b.getByRole("article").filter({ hasText: "Hello with a face" });
      await expectInitial(reloaded.getByRole("button", { name: "View profile for Ana Author", exact: true }).locator(".avatar"), "AA");
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
}
