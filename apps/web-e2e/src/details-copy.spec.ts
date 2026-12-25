import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { communitySchema } from "../../../libs/contracts/src/community.js";
import { profileDateSettingsSchema } from "#profile-dates/contracts";
import { createCommunityWithApi, guidelines, inviteWithApi, signUp } from "./fixtures.js";

const origin = () => ({ origin: new URL(test.info().project.use.baseURL ?? "").origin });
const warning = "Using the same details in more than one community can let people recognize you in both.";
const image = (green: number) => sharp({ create: { width: 320, height: 320, channels: 3, background: { r: 40, g: green, b: 60 } } }).webp().toBuffer();

async function saveDetails(page: Page) {
  const details = await page.request.put("/api/account/details", { headers: origin(), data: { expectedRevision: 0, details: {
    displayName: { value: "Sam Lee", preference: "suggest" },
    aboutMe: { value: "I grow herbs on my balcony.", preference: "community" },
    interests: { value: "Bread making", preference: "private" },
    town: { value: "North Shore", preference: "skip" },
    website: null,
    birthday: { value: "04-23", preference: "private" },
  } } });
  expect(details.status()).toBe(200);
  const photo = await page.request.put("/api/account/photo?x=0&y=0&size=1&preference=community&expectedRevision=0", {
    headers: { ...origin(), "content-type": "image/webp", "idempotency-key": randomUUID() }, data: await image(150),
  });
  expect(photo.status()).toBe(200);
}

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const profile = async (page: Page, path: string) => {
  const communities = communitySchema.array().parse(await (await page.request.get("/api/me/communities")).json());
  const community = communities.find((item) => path.includes("/" + item.slug + "/"));
  if (!community) throw new Error("Expected the community at " + path);
  return (await page.request.get("/api/communities/" + community.id + "/profile-dates/me")).text();
};

for (const width of [390, 320]) {
  test(`Join and Create copy only what the member confirms (${width}px)`, async ({ page, browser }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height: 760 });
    const context = await browser.newContext({ viewport: { width, height: 760 } });
    try {
      const owner = await context.newPage();
      await signUp(owner, `copy-owner-${width}@example.test`);
      const room = await createCommunityWithApi(owner, `Copy room ${width}`, "Owner");
      const email = `copy-member-${width}@example.test`;
      const invitation = await inviteWithApi(owner, room.id, email);

      await signUp(page, email);
      await saveDetails(page);
      await page.goto(invitation);
      const name = page.getByLabel("Your name here");
      await expect(name).toHaveValue("Sam Lee");
      await expect(page.getByText("From Your Details. You can change it.")).toBeVisible();
      await expect(page.getByText(warning)).toBeVisible();
      await name.fill("Sam at the Table");
      await page.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
      await page.getByRole("button", { name: "Join community" }).click();

      await expect(page.getByRole("heading", { name: "Start from your details" })).toBeVisible();
      await expect(page.getByText(warning)).toHaveCount(0);
      expect(await fits(page)).toBe(true);
      const path = new URL(page.url()).pathname;
      // Nothing is in the community before the member confirms.
      expect(await profile(page, path)).not.toContain("herbs");
      await expect(page.getByRole("checkbox", { name: "About Me", exact: true })).toBeChecked();
      await expect(page.getByRole("checkbox", { name: "Town or Region", exact: true })).not.toBeChecked();
      await expect(page.getByRole("checkbox", { name: "Share with community members: About Me" })).not.toBeChecked();
      await page.getByRole("checkbox", { name: "Share with community members: About Me" }).check();
      await page.getByRole("button", { name: "Edit About Me" }).click();
      const sheet = page.getByRole("dialog");
      await sheet.getByRole("textbox").fill("I make pasta.");
      await sheet.getByRole("button", { name: "Use in review" }).click();
      // An edited value needs confirming again.
      await expect(page.getByRole("checkbox", { name: "Share with community members: About Me" })).not.toBeChecked();
      await page.getByRole("checkbox", { name: "Share with community members: About Me" }).check();
      await expect(page.getByText("4 to copy · 2 visible to members")).toBeVisible();

      // The owner changes a field during the review: it is left out and nothing is saved.
      const settings = profileDateSettingsSchema.parse(
        await (await owner.request.get(`/api/communities/${room.id}/profile-dates/settings`)).json());
      expect((await owner.request.put(`/api/communities/${room.id}/profile-dates/settings`, { headers: origin(), data: {
        expectedRevision: settings.revision, layout: settings.layout,
        fields: settings.fields.map((field) => field.name === "Interests" ? { ...field, helpText: "What do you sell?" } : field),
      } })).status()).toBe(200);
      await page.getByRole("button", { name: "Copy selected details" }).click();
      await expect(page.getByRole("alert")).toContainText("The owner changed Interests. We left it out.");
      expect(await profile(page, path)).not.toContain("pasta");

      // A failed photo keeps what was already copied, and the retry adds only the photo.
      await page.route("**/members/me/photo?*", (route) => route.fulfill({ status: 500, json: {} }), { times: 1 });
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(page.getByRole("alert")).toContainText("Your details were copied, but your photo wasn’t.");
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(page).toHaveURL(/\/setup$/);
      const saved = await profile(page, path);
      expect(saved).toContain("I make pasta.");
      expect(saved).toContain("04-23");
      expect(saved).not.toContain("North Shore");
      expect(saved).not.toContain("Bread making");
      expect(saved).toMatch(/"photoVersion":"/);

      // Replacing the private original leaves the community's copy as it was.
      const version = /"photoVersion":"([^"]+)"/.exec(saved)?.[1];
      expect((await page.request.put("/api/account/photo?x=0&y=0&size=1&preference=community&expectedRevision=1", {
        headers: { ...origin(), "content-type": "image/webp", "idempotency-key": randomUUID() }, data: await image(20),
      })).status()).toBe(200);
      expect(await profile(page, path)).toContain(String(version));

      // Creating prefills the preferred name, never the community's, and starting fresh copies nothing.
      await page.goto("/communities/new");
      await expect(page.getByLabel(/Community name/)).toHaveValue("");
      await expect(page.getByLabel(/Your name in this community/)).toHaveValue("Sam Lee");
      await expect(page.getByText(warning)).toBeVisible();
      await page.getByLabel(/Community name/).fill(`Mine ${width}`);
      await page.getByLabel("What brings you together?").fill("Neighbors.");
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByLabel(/Community guidelines/).fill(guidelines);
      await page.getByRole("button", { name: "Create community", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Start from your details" })).toBeVisible();
      expect(await fits(page)).toBe(true);
      await page.getByRole("button", { name: "Start fresh with just my name" }).last().click();
      await page.getByRole("dialog").getByRole("button", { name: "Start fresh", exact: true }).click();
      await expect(page.getByRole("heading", { name: `Mine ${width} is ready.` })).toBeVisible();
      const mine = await profile(page, new URL(page.url()).pathname);
      expect(mine).not.toContain("herbs");
      expect(mine).toContain('"photoVersion":null');
    } finally {
      await context.close();
    }
  });
}

test("a lost response or a changed photo is reported, never copied twice or unseen", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext();
  try {
    const owner = await context.newPage();
    await signUp(owner, "copy-owner-lost@example.test");
    const room = await createCommunityWithApi(owner, "Lost room", "Owner");
    const email = "copy-member-lost@example.test";
    const invitation = await inviteWithApi(owner, room.id, email);
    await signUp(page, email);
    await saveDetails(page);
    await page.goto(invitation);
    await page.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
    await page.getByRole("button", { name: "Join community" }).click();
    await expect(page.getByRole("heading", { name: "Start from your details" })).toBeVisible();
    const path = new URL(page.url()).pathname;

    const nothingHere = page.getByText("Nothing from your details is here yet.");
    await expect(nothingHere).toBeVisible();
    const alert = page.getByRole("alert");
    const failRecheck = () => page.route("**/profile-defaults", (route) =>
      route.request().method() === "GET" ? route.fulfill({ status: 500, json: {} }) : route.fallback(), { times: 1 });

    // A lost photo upload with no fields to copy, then a failed recheck: neither says what was saved.
    const fields = ["About Me", "Interests", "Birthday"].map((label) => page.getByRole("checkbox", { name: label, exact: true }));
    for (const field of fields) await field.uncheck();
    await page.route("**/members/me/photo?*", (route) => route.abort(), { times: 1 });
    await page.getByRole("button", { name: "Copy selected details" }).click();
    await expect(alert).toContainText("We couldn’t confirm the copy.");
    await failRecheck();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(alert).toContainText("We couldn’t confirm the copy.");
    await expect(alert).not.toContainText("nothing else was shared");
    for (const field of fields) await field.check();

    // The fields are saved, but the answer never arrives.
    // No use count: the recheck before this retry passes through the same route.
    await page.route("**/profile-defaults", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await route.fetch();
      await route.abort();
    });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("alert")).toContainText("We couldn’t confirm the copy.");
    // The answer was lost, so the page cannot say what is there.
    await expect(nothingHere).toHaveCount(0);
    await page.unroute("**/profile-defaults");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("alert")).toContainText("Already on your profile: About Me, Interests, and Birthday.");
    await expect(page.getByRole("alert")).toContainText("in Edit Profile.");
    await expect(page.getByRole("alert")).not.toContainText("The owner changed");

    // The same with the fields already copied.
    await page.route("**/members/me/photo?*", (route) => route.abort(), { times: 1 });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(alert).toContainText("We couldn’t confirm your photo.");
    await expect(alert).not.toContainText("wasn’t");
    await failRecheck();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(alert).toContainText("We couldn’t confirm the copy.");
    await expect(alert).not.toContainText("wasn’t");

    const replace = async (revision: number) => expect((await page.request.put(
      `/api/account/photo?x=0&y=0&size=1&preference=community&expectedRevision=${revision}`,
      { headers: { ...origin(), "content-type": "image/webp", "idempotency-key": randomUUID() }, data: await image(20 + revision) },
    )).status()).toBe(200);
    await replace(1);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("alert")).toContainText("Your photo changed in Your Details.");
    await expect(page.getByRole("checkbox", { name: "Photo", exact: true })).not.toBeChecked();
    expect(await profile(page, path)).toContain('"photoVersion":null');

    await page.getByRole("checkbox", { name: "Photo", exact: true }).check();
    expect((await page.request.delete("/api/account/photo?expectedRevision=2", { headers: origin() })).ok()).toBe(true);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("alert")).toContainText("Your photo was removed from Your Details");
    await expect(page.getByRole("alert")).not.toContainText("remaining");
    await expect(page.getByRole("alert").locator("..")).toBeFocused();
    // Town was left unticked at first, so it is still on offer.
    await expect(page.getByRole("checkbox", { name: "Town or Region", exact: true })).not.toBeChecked();
    await page.getByRole("button", { name: "Finish without copying more" }).last().click();
    await expect(page).toHaveURL(/\/setup$/);
  } finally {
    await context.close();
  }
});
