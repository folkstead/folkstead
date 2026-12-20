import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

declare global {
  interface Window { __chatTones?: number }
}

// The player announces each tone on window, so the test counts tones without hearing them.
async function countTones(page: Page) {
  await page.addInitScript(() => {
    window.__chatTones = 0;
    window.addEventListener("folkstead:chat-sound", () => { window.__chatTones = (window.__chatTones ?? 0) + 1; });
  });
}

const tones = (page: Page) => page.evaluate(() => window.__chatTones ?? 0);
// One tone, then five quiet seconds on the device. Waiting it out shows later arrivals are judged on their own.
const quietPeriod = 5_200;

async function openChat(page: Page) {
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
}

async function send(page: Page, body: string) {
  await page.getByLabel("Message", { exact: true }).fill(body);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(body, { exact: true })).toBeVisible();
}

test("another member's message plays one tone, own messages and the Off switch stay quiet", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const birch = await context.newPage();
    await countTones(page);
    const communityName = "Sound Garden";
    const email = "sounds-birch@example.test";
    await signUp(page, "sounds-owner@example.test");
    await createCommunity(page, communityName, "Garden owner");
    await signUp(birch, email, new URL(await invite(page, email)).pathname);
    await join(birch, communityName, "Birch");
    await openChat(page);
    await openChat(birch);

    // Nothing plays before the owner has used the page; a click is that first use.
    await page.getByRole("heading", { name: "Community Chat", exact: true }).click();
    await send(birch, "First hello");
    await expect(page.getByText("First hello", { exact: true })).toBeVisible();
    await expect.poll(() => tones(page)).toBe(1);

    // The owner's own message makes no sound for the owner.
    await page.waitForTimeout(quietPeriod);
    await send(page, "My own note");
    await send(birch, "Second hello");
    await expect.poll(() => tones(page)).toBe(2);
    await expect(page.getByText("Second hello", { exact: true })).toBeVisible();

    // Off on this device silences later arrivals, even after the quiet period.
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("link", { name: "Notifications", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
    await page.getByRole("switch", { name: "Play sounds on this device" }).uncheck();
    await expect(page.getByText("Chat sounds turned off.", { exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
    await page.waitForTimeout(quietPeriod);
    await send(birch, "Third hello");
    await expect(page.getByText("Third hello", { exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    expect(await tones(page)).toBe(2);
  } finally {
    await context.close();
  }
});

test("the Notifications page fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signUp(page, "sounds-phone@example.test", "/account/notifications");
  await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Play sounds on this device" })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
