import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { communitiesOverviewSchema } from "#communities/contracts";
import { createCommunity, invite, join, post, signOut, signUp } from "./fixtures.js";

test("Your Details starts blank and never follows a different account on the same browser", async ({ page }) => {
  const open = async () => {
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("link", { name: "Your Details", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Your Details" })).toBeVisible();
  };
  await signUp(page, "first-details@example.test");
  await open();
  const name = page.getByRole("button", { name: /^Preferred display name/ });
  await expect(name).toContainText("Not added");
  await name.click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("textbox").fill("Private nickname");
  await sheet.getByRole("radio", { name: "Suggest this name" }).check();
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(name).toContainText("Private nickname");
  await page.reload();
  await expect(name).toContainText("Suggest my name");
  const website = page.getByRole("button", { name: /^Website/ });
  await website.click();
  await sheet.getByRole("textbox").fill("http://example.org");
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet.getByRole("alert")).toContainText("https://");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Keep editing" })).toBeFocused();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(website).toBeFocused();
  const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 56, g: 86, b: 60 } } }).png().toBuffer();
  await page.getByRole("button", { name: /Photo\s+Leave out/ }).click();
  await sheet.getByLabel("Choose a private photo").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png });
  await sheet.getByRole("button", { name: "Save private photo" }).click();
  const photo = page.getByRole("img", { name: "Your private photo" });
  await expect(photo).toBeVisible();
  const address = await photo.getAttribute("src");
  if (!address) throw new Error("Expected the private photo's address");
  expect((await page.request.get(address)).status()).toBe(200);
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in/);
  expect((await page.request.get(address)).status()).toBe(401);
  await signUp(page, "next-details@example.test");
  await open();
  await expect(name).toContainText("Not added");
  await expect(page.getByText("Private nickname")).toHaveCount(0);
  await expect(photo).toHaveCount(0);
  expect((await page.request.get(address)).status()).toBe(404);
});

test("two memberships use independent names and an unrelated account gets no community access", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const memberContext = await browser.newContext();
  const outsiderContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const outsider = await outsiderContext.newPage();
    const memberEmail = "member-isolation@example.test";
    await signUp(page, "owner-isolation@example.test");
    await signUp(member, memberEmail);
    await signUp(outsider, "outsider-isolation@example.test");

    const first = "North Room";
    const second = "South Room";
    await createCommunity(page, first, "North owner");
    const firstLink = await invite(page, memberEmail);
    await outsider.goto(firstLink);
    await expect(outsider.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();
    await expect(outsider.getByText(first, { exact: true })).toHaveCount(0);
    await member.goto(firstLink);
    await join(member, first, "North member");
    await post(member, "North private topic", "Only this room can read this.");
    const firstThread = new URL(member.url()).pathname;

    await page.goto("/communities");
    await createCommunity(page, second, "South owner");
    await member.goto(await invite(page, memberEmail));
    await join(member, second, "South member");
    await post(member, "South private topic", "A separate conversation.");
    await expect(member.getByText("South member", { exact: true })).toBeVisible();
    await expect(member.getByText("North member", { exact: true })).toHaveCount(0);
    await expect(member.getByText("North private topic", { exact: true })).toHaveCount(0);

    const accountCommunities = await member.request.get("/api/me/communities");
    expect(accountCommunities.status()).toBe(200);
    const rows = communitiesSchema.parse(await accountCommunities.json());
    const north = rows.find((item) => item.name === first);
    const south = rows.find((item) => item.name === second);
    if (!north || !south) throw new Error("Expected two independently authorized memberships");
    expect(north.membership.displayName).toBe("North member");
    expect(south.membership.displayName).toBe("South member");
    // Their names differ, so each row says its own. The overview names only these two communities.
    const overview = communitiesOverviewSchema.parse(await (await member.request.get("/api/me/communities/overview")).json());
    expect(overview.map(({ communityId }) => communityId).sort()).toEqual([north.id, south.id].sort());
    await member.goto("/communities");
    await expect(member.getByRole("link", { name: `Open ${first}`, exact: true })).toHaveAccessibleDescription(/Your name here is North member\.$/);
    await expect(member.getByRole("link", { name: `Open ${second}`, exact: true })).toHaveAccessibleDescription(/Your name here is South member\.$/);
    expect(communitiesOverviewSchema.parse(await (await outsider.request.get("/api/me/communities/overview")).json())).toEqual([]);
    const threadId = firstThread.split("/").at(-1);
    if (!threadId) throw new Error("Expected a private thread ID");

    expect((await member.request.get("/api/communities/" + south.id + "/threads/" + threadId)).status()).toBe(404);
    expect((await member.request.get("/api/communities/" + north.id + "/invitations")).status()).toBe(404);
    for (const id of [north.id, south.id]) {
      expect((await outsider.request.get("/api/communities/" + id + "/threads")).status()).toBe(404);
      const rejected = await outsider.request.post("/api/communities/" + id + "/threads", {
        headers: { origin: new URL(outsider.url()).origin, "idempotency-key": randomUUID() },
        data: { title: "Unauthorized topic", body: "This must not persist." },
      });
      expect(rejected.status()).toBe(404);
    }
    await outsider.goto(firstThread);
    await expect(outsider.getByRole("heading", { name: "This page is unavailable." })).toBeVisible();
    await expect(outsider.getByText("Only this room can read this.", { exact: true })).toHaveCount(0);
    await outsider.goto("/communities");
    await expect(outsider.getByRole("heading", { name: "No communities yet" })).toBeVisible();
  } finally {
    await memberContext.close();
    await outsiderContext.close();
  }
});
