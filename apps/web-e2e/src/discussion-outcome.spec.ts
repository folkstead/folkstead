import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, invite, join, post, signUp } from "./fixtures.js";

const memberReply = "Saturday morning works best for the garden.";

test("the topic author marks, replaces, and clears an outcome that members can find on a phone", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const member = await context.newPage();
    const memberEmail = "outcome-member@example.test";
    await signUp(page, "outcome-owner@example.test");
    await createCommunity(page, "Outcome Garden", "Outcome owner");
    const invitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, "Outcome Garden", "Outcome member");
    await post(page, "When do we plant?", "Pick a day for planting.");
    const topicUrl = new URL(page.url()).pathname;
    const topicId = topicUrl.split("/").at(-1);
    if (!topicId) throw new Error("Expected a topic ID");

    await member.goto(topicUrl);
    await member.getByLabel("Reply to this discussion").fill(memberReply);
    await member.getByRole("button", { name: "Reply", exact: true }).click();
    await expect(member.getByText("Reply posted.", { exact: true })).toBeVisible();

    const rows = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
    const row = rows.find(({ name }) => name === "Outcome Garden");
    if (!row) throw new Error("Expected the community");
    const origin = new URL(page.url()).origin;
    for (let index = 1; index <= 21; index += 1) {
      const created = await page.request.post(`/api/communities/${row.id}/threads/${topicId}/replies`, {
        headers: { origin, "idempotency-key": randomUUID() }, data: { body: "Seed reply " + index },
      });
      expect(created.status()).toBe(201);
    }

    await member.reload();
    await expect(member.getByRole("heading", { name: "Replies", exact: true })).toBeVisible();
    // In the page, not the header: the community switcher is named for "Outcome Garden".
    await expect(member.getByRole("main").getByRole("button", { name: /outcome/i })).toHaveCount(0);

    await page.goto(topicUrl);
    await page.getByRole("button", { name: "Load more replies", exact: true }).click();
    const target = page.getByRole("listitem").filter({ hasText: memberReply });
    await expect(target).toBeVisible();
    await target.getByRole("button", { name: "Mark as outcome", exact: true }).click();
    await expect(page.getByText("Outcome marked.", { exact: true })).toBeVisible();
    await expect(target).toBeFocused();
    const section = page.getByRole("region", { name: "Outcome", exact: true });
    await expect(section.getByText("Outcome member", { exact: true })).toBeVisible();
    await expect(section.getByText(memberReply, { exact: true })).toBeVisible();

    await member.reload();
    const memberSection = member.getByRole("region", { name: "Outcome", exact: true });
    await expect(memberSection).toBeVisible();
    // In the page, not the header: the community switcher is named for "Outcome Garden".
    await expect(member.getByRole("main").getByRole("button", { name: /outcome/i })).toHaveCount(0);
    const [sectionBox, repliesBox] = await Promise.all([
      member.getByRole("heading", { name: "Outcome", exact: true }).boundingBox(),
      member.getByRole("heading", { name: "Replies", exact: true }).boundingBox(),
    ]);
    if (!sectionBox || !repliesBox) throw new Error("Expected both headings");
    expect(sectionBox.y).toBeLessThan(repliesBox.y);
    const memberTarget = member.getByRole("listitem").filter({ hasText: memberReply });
    await expect(memberTarget).toHaveCount(0);
    await memberSection.getByRole("button", { name: "View in replies", exact: true }).click();
    await expect(memberTarget).toBeFocused();
    await expect(memberTarget).toBeInViewport();
    await expect(memberTarget.getByText("Outcome", { exact: true })).toBeVisible();
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= 390)).toBe(true);

    await member.evaluate(() => window.scrollTo(0, 0));
    const composer = member.getByRole("region", { name: "Write a reply" });
    const replyField = member.getByLabel("Reply to this discussion");
    const replyButton = member.getByRole("button", { name: "Reply", exact: true });
    await expect(replyField).toHaveCount(1);
    await expect(replyButton).toBeInViewport({ ratio: 1 });
    const composerBox = await composer.boundingBox();
    const navBox = await member.getByRole("navigation", { name: "Community mobile" }).boundingBox();
    if (!composerBox || !navBox) throw new Error("Expected the reply composer above the navigation");
    expect(composerBox.y + composerBox.height).toBeLessThanOrEqual(navBox.y);
    await replyField.fill("Count me in.");
    await member.evaluate(() => {
      const viewport = window.visualViewport;
      if (!viewport) throw new Error("Expected a visual viewport");
      Object.defineProperty(viewport, "height", { configurable: true, value: viewport.height - 300 });
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect(composer).toHaveAttribute("data-in-page", "");
    await expect(replyField).toBeFocused();
    await expect(replyField).toHaveValue("Count me in.");
    let failNextPost = true;
    await member.route("**/api/communities/*/threads/*/replies", async (route) => {
      if (route.request().method() !== "POST" || !failNextPost) return route.fallback();
      failNextPost = false;
      await route.fulfill({ status: 503 });
    });
    await replyButton.click();
    await expect(composer.getByText("Please try again.", { exact: false })).toBeVisible();
    await expect(replyField).toHaveValue("Count me in.");
    await replyButton.click();
    await member.evaluate(() => {
      const viewport = window.visualViewport;
      if (!viewport) throw new Error("Expected a visual viewport");
      Reflect.deleteProperty(viewport, "height");
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect(member.getByText("Reply posted.", { exact: true })).toBeVisible();
    await expect(member.getByText("Count me in.", { exact: true })).toBeVisible();

    const newest = page.getByRole("listitem").filter({ hasText: "Seed reply 21" });
    await newest.getByRole("button", { name: "Make this the outcome", exact: true }).click();
    await expect(page.getByText("Outcome replaced.", { exact: true })).toBeVisible();
    await expect(newest).toBeFocused();
    await expect(section.getByText("Seed reply 21", { exact: true })).toBeVisible();
    await expect(section.getByText(memberReply, { exact: true })).toHaveCount(0);

    await section.getByRole("button", { name: "Clear outcome", exact: true }).click();
    await expect(page.getByText("Outcome cleared.", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Outcome", exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Replies", exact: true })).toBeFocused();
  } finally {
    await context.close();
  }
});
