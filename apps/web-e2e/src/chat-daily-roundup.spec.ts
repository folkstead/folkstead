import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, invite, join, openFeature, setFeature, signUp } from "./fixtures.js";

test("the owner schedules a roundup and a member follows live agenda links at phone width", async ({ page, browser }) => {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await phone.newPage();
    const name = "Roundup Garden";
    const email = "roundup-viewer@example.test";
    await signUp(page, "roundup-owner@example.test");
    await createCommunity(page, name, "Roundup Owner");
    const community = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json()).find((item) => item.name === name);
    if (!community) throw new Error("Expected the community");
    const invitation = await invite(page, email);
    await signUp(member, email, new URL(invitation).pathname);
    await join(member, name, "Roundup Reader");

    const base = "/api/communities/" + community.id;
    const chat = "/c/" + community.slug + "/chat";
    const origin = new URL(page.url()).origin;
    // Use a nearby future time and the community's local day. Move the community's clock west if midnight is close.
    const now = new Date();
    const offset = now.getUTCHours() >= 22 ? -480 : 0;
    const timeZone = offset ? "Etc/GMT+8" : "UTC";
    if (timeZone !== community.timeZone) {
      const zone = await page.request.patch(base + "/settings/time-zone", { headers: { origin }, data: { timeZone, expectedTimeZone: community.timeZone } });
      await expect(zone).toBeOK();
    }
    await member.goto(chat);
    const card = member.getByRole("article", { name: "Daily roundup" });
    await expect(card).toHaveCount(0);

    await page.goto("/c/" + community.slug + "/admin/features");
    await openFeature(page, "Daily Roundup");
    await expect(page.getByRole("radio", { name: "Off", exact: true })).toBeChecked();
    await page.getByLabel("Posting hour").selectOption("0");
    await page.getByRole("button", { name: "Save posting hour", exact: true }).click();
    await expect(page.getByText("Posting hour saved.", { exact: true })).toBeVisible();
    await setFeature(page, community.slug, "Daily Roundup", "On");
    await expect(card.getByText("No meetups planned today")).toBeVisible();
    await card.getByRole("link", { name: "Propose a meetup" }).click();
    await expect(member).toHaveURL("/c/" + community.slug + "/meetups/new");
    await member.goto(chat);

    const localStart = new Date(now.getTime() + (offset + 30) * 60_000).toISOString().slice(0, 16);
    const proposal = await page.request.post(base + "/meetups", {
      headers: { origin, "idempotency-key": randomUUID() },
      data: { title: "Seed swap and winter planting workshop", description: "", localStart, planningZone: timeZone,
        utcOffsetMinutes: offset, durationMinutes: 60, mode: "in-person", location: "Greenhouse", meetingUrl: "" },
    });
    expect(proposal.status()).toBe(201);
    const idea = await page.request.post(base + "/activity-ideas", {
      headers: { origin, "idempotency-key": randomUUID() }, data: { title: "Garden workshop", description: "Share planting tips." },
    });
    expect(idea.status()).toBe(201);
    const quickInvite = await page.request.post(base + "/meetups/quick-invites", {
      headers: { origin, "idempotency-key": randomUUID() },
      data: { title: "A quick coffee", startAt: new Date(now.getTime() + 15 * 60_000).toISOString(), mode: "in-person", place: "Patio", address: "" },
    });
    expect(quickInvite.status()).toBe(201);
    await expect(card).toContainText("Proposed");
    await expect(card).toContainText("Greenhouse");
    await expect(card.getByRole("link", { name: "Garden workshop" })).toHaveAttribute("href", /\/meetups\/ideas\//);
    await expect(card.getByRole("heading", { name: "Quick Invites" })).toBeVisible();
    await card.getByRole("link", { name: /A quick coffee.*Patio/ }).click();
    await expect(member.getByRole("heading", { name: "A quick coffee", exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: /interested/i })).toBeVisible();
    await member.goto(chat);
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await card.getByRole("link", { name: /Seed swap and winter planting workshop/ }).click();
    await expect(member.getByRole("heading", { name: "Seed swap and winter planting workshop", exact: true })).toBeVisible();
  } finally {
    await phone.close();
  }
});
