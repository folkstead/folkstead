import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createCommunity, signUp } from "./fixtures.js";

function photo(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: { r: 56, g: 86, b: 60 } } }).jpeg().toBuffer();
}

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("a member attaches a photo, sends it with a caption, opens it full size, and closes it", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signUp(page, "chat-photo-owner@example.test");
  await createCommunity(page, "Photo Garden", "Photo owner");
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Chat actions", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add a photo", exact: true })).toBeVisible();
  await page.locator(".chat-composer input[type=file]").setInputFiles({ name: "trail.jpg", mimeType: "image/jpeg", buffer: await photo(1200, 800) });
  const draft = page.locator(".chat-photo-draft");
  await expect(draft).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove photo", exact: true })).toBeVisible();
  const caption = page.getByLabel("Message (optional)");
  await expect(caption).toHaveAttribute("placeholder", "Add a caption (optional)");
  await caption.fill("The view from the top");
  await page.getByRole("button", { name: "Send", exact: true }).click();

  const open = page.getByRole("button", { name: "Photo from Photo owner: The view from the top. Open full size" });
  await expect(open).toBeVisible();
  await expect(draft).toHaveCount(0);
  const box = await open.boundingBox();
  expect(box?.width).toBeGreaterThan(150);
  expect(Math.abs((box?.width ?? 0) / (box?.height ?? 1) - 1.5)).toBeLessThan(0.02);
  await expect(page.getByRole("article").filter({ has: open }).locator(".message-text")).toHaveText("The view from the top");

  const actions = page.getByRole("dialog", { name: "Message Actions", exact: true });
  await open.tap();
  const viewer = page.getByRole("dialog", { name: "Photo from Photo owner" });
  await expect(viewer).toBeVisible();
  await expect(actions).toHaveCount(0);
  await expect(viewer.getByText("The view from the top")).toBeVisible();
  await expect(viewer.getByRole("link", { name: "Save", exact: true })).toHaveAttribute("download", /.+/);
  const viewerBox = await viewer.boundingBox();
  expect(viewerBox?.width).toBeGreaterThanOrEqual(375);
  await expect(viewer.locator("img")).toBeVisible();
  const image = await page.request.get((await viewer.locator("img").getAttribute("src")) ?? "");
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toBe("image/webp");
  expect(image.headers()["cache-control"]).toContain("private");

  await viewer.getByRole("button", { name: "Close", exact: true }).click();
  await expect(viewer).toBeHidden();
  await expect(open).toBeFocused();

  // A pair of touch taps at the photo leaves bubble actions alone.
  const target = await open.boundingBox();
  if (!target) throw new Error("Expected the photo");
  const x = target.x + target.width / 2;
  const y = target.y + target.height / 2;
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
  await expect(actions).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await viewer.getByRole("button", { name: "Close", exact: true }).tap();

  await open.click();
  await expect(viewer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(open).toBeFocused();
});

test("a member who is not signed in cannot read a photo, and a photo over 8 MB is refused before sending", async ({ page, browser }) => {
  await signUp(page, "chat-photo-limit@example.test");
  await createCommunity(page, "Photo Limit Garden", "Limit owner");
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await page.locator(".chat-composer input[type=file]").setInputFiles({ name: "big.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(8 * 1024 * 1024 + 1) });
  await expect(page.getByRole("alert").filter({ hasText: "This photo is too large. Choose one under 8 MB." })).toBeVisible();
  await expect(page.locator(".chat-photo-draft")).toHaveCount(0);
  await page.locator(".chat-composer input[type=file]").setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: await photo(40, 40) });
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const open = page.getByRole("button", { name: "Photo from Limit owner. Open full size" });
  await expect(open).toBeVisible();
  const source = await open.locator("img").getAttribute("src");
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error("Expected a Playwright baseURL");
  const stranger = await browser.newContext({ baseURL });
  try {
    expect((await stranger.request.get(source ?? "")).status()).toBe(401);
  } finally {
    await stranger.close();
  }
});
