import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunity, invite, inviteWithApi, join, joinWithApi, signUp } from "./fixtures.js";

async function post(page: Page, path: string, data: object) {
  const response = await page.request.post(path, { data, headers: { origin: new URL(page.url()).origin, "idempotency-key": randomUUID() } });
  expect(response.ok()).toBe(true);
  return response;
}

test("an invited member retries a private photo on phone, shares it, and the desktop organizer moderates it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const baseURL = test.info().project.use.baseURL;
  if (!baseURL) throw new Error("Expected a Playwright baseURL");
  const mobile = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const newcomer = await browser.newContext({ baseURL });
  try {
    const phone = await mobile.newPage();
    const late = await newcomer.newPage();
    await signUp(page, "meetup-gallery-organizer@example.test");
    await createCommunity(page, "Gallery Garden", "Organizer");
    const invitation = await invite(page, "meetup-gallery-member@example.test");
    await signUp(phone, "meetup-gallery-member@example.test", new URL(invitation).pathname);
    await join(phone, "Gallery Garden", "Phone member");

    const community = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json()).find(({ name }) => name === "Gallery Garden");
    if (!community) throw new Error("Expected Gallery Garden");
    const meetups = `/api/communities/${community.id}/meetups`;
    const start = new Date(Math.ceil((Date.now() + 14_000) / 60_000) * 60_000);
    const created = await post(page, meetups, {
      title: "Seed table", description: "", localStart: start.toISOString().slice(0, 16), planningZone: "UTC",
      utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "The library",
    });
    const { id } = meetupWriteResultSchema.parse(await created.json());
    await post(page, `${meetups}/${id}/confirm`, { expectedVersion: 1 });
    const detail = `/c/${community.slug}/meetups/${id}`;
    await phone.goto(detail);
    const gallery = phone.getByRole("region", { name: "Meetup Photos" });
    await expect(gallery.getByText("You can add photos once this meetup starts.")).toBeVisible();
    const add = gallery.getByRole("button", { name: "Add photo", exact: true });
    await expect(add).toBeVisible({ timeout: 100_000 });
    await add.click();
    const data = await sharp({ create: { width: 200, height: 142, channels: 3, background: "#4e7861" } }).png().toBuffer();
    await gallery.getByLabel("Choose a photo").setInputFiles({ name: "synthetic.png", mimeType: "image/png", buffer: data });
    const share = gallery.getByRole("button", { name: "Share photo", exact: true });
    await expect(share).toBeDisabled();
    await gallery.getByRole("checkbox", { name: /Everyone recognizable/ }).check();
    await phone.route("**/meetups/" + id + "/photos", async (route) => {
      const committed = await route.fetch();
      expect(committed.status()).toBe(201);
      await route.abort();
    }, { times: 1 });
    await share.click();
    await expect(gallery.getByRole("alert")).toHaveText("The upload didn’t finish. Retry with the same photo.");
    await gallery.getByRole("button", { name: "Retry upload" }).click();
    await expect(gallery.getByText("1 photo", { exact: true })).toBeVisible();
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const thumb = gallery.getByRole("button", { name: /View photo from you/ });
    await thumb.click();
    let dialog = phone.getByRole("dialog", { name: /Photo from you/ });
    await expect(dialog).toBeVisible();
    const imageUrl = await dialog.locator("img").getAttribute("src");
    if (!imageUrl) throw new Error("Expected a protected image URL");
    expect((await phone.request.get(imageUrl)).headers()["content-type"]).toBe("image/webp");
    await phone.keyboard.press("Escape");
    await expect(thumb).toBeFocused();
    await thumb.click();
    dialog = phone.getByRole("dialog", { name: /Photo from you/ });
    await dialog.getByRole("button", { name: "Share in Community Chat" }).click();
    await dialog.getByRole("button", { name: "Send to Community Chat" }).click();
    await expect(dialog).toBeHidden();

    const chat = `/c/${community.slug}/chat`;
    await page.goto(chat);
    const sharedCard = page.locator(".chat-card").filter({ hasText: "Meetup photo" });
    await expect(sharedCard.getByRole("link", { name: "Seed table" })).toBeVisible();
    await signUp(late, "meetup-gallery-late@example.test");
    const afterStart = await inviteWithApi(page, community.id, "meetup-gallery-late@example.test");
    await joinWithApi(late, afterStart, "New member");
    await late.goto(chat);
    await expect(late.getByText("This photo is unavailable.", { exact: true })).toBeVisible();
    await expect(late.locator(".chat-card").filter({ hasText: "Meetup photo" }).locator("img, a")).toHaveCount(0);
    expect((await late.request.get(imageUrl)).status()).toBe(404);
    await late.goto(detail);
    await expect(late.getByRole("heading", { name: "Seed table" })).toBeVisible();
    await expect(late.getByRole("region", { name: "Meetup Photos" })).toHaveCount(0);

    await page.goto(detail);
    const organizerGallery = page.getByRole("region", { name: "Meetup Photos" });
    await organizerGallery.getByRole("button", { name: "Close uploads", exact: true }).click();
    await organizerGallery.getByRole("button", { name: "Close uploads", exact: true }).click();
    await expect(organizerGallery.getByText("Uploads closed", { exact: true })).toBeVisible();
    await organizerGallery.getByRole("button", { name: /View photo from Phone member/ }).click();
    const organizerDialog = page.getByRole("dialog", { name: /Photo from Phone member/ });
    await organizerDialog.getByRole("button", { name: "Report photo", exact: true }).click();
    await organizerDialog.getByLabel("Reason (optional)").fill("Please review this photo.");
    await organizerDialog.getByRole("button", { name: "Send report", exact: true }).click();
    await expect(organizerDialog.getByText("Report sent", { exact: true })).toBeVisible();
    await organizerDialog.getByRole("button", { name: "Remove photo", exact: true }).click();
    await organizerDialog.getByRole("button", { name: "Remove photo", exact: true }).click();
    await expect(organizerGallery.getByRole("heading", { name: "No photos yet" })).toBeVisible();
    expect((await phone.request.get(imageUrl)).status()).toBe(404);

    await page.goto(`/c/${community.slug}/admin/reports`);
    await page.getByRole("link", { name: /Organizer reported Phone member/ }).click();
    await expect(page.getByRole("heading", { name: "Reported Photo" })).toBeVisible();
    await expect(page.getByText("Please review this photo.", { exact: true })).toBeVisible();
    const evidence = page.getByAltText("The reported photo");
    await expect(evidence).toBeVisible();
    const evidenceUrl = await evidence.getAttribute("src");
    if (!evidenceUrl) throw new Error("Expected a protected evidence URL");
    const evidenceResponse = await page.request.get(evidenceUrl);
    expect(evidenceResponse.headers()["content-type"]).toBe("image/webp");
    expect(evidenceResponse.headers()["cache-control"]).toBe("private, no-store");
    expect((await late.request.get(evidenceUrl)).status()).toBe(404);
    await page.goto(chat);
    await expect(page.getByText("This photo is unavailable.", { exact: true })).toBeVisible();
  } finally {
    await newcomer.close();
    await mobile.close();
  }
});
