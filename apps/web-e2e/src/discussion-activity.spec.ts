import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { breadcrumbLink, createCommunity, invite, join, post, signUp } from "./fixtures.js";

function rowFor(page: Page, title: string) {
  return page.getByRole("article").filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

async function reply(page: Page, title: string, body: string) {
  await page.getByRole("link", { name: "Discussions", exact: true }).click();
  await page.getByRole("link", { name: title, exact: true }).click();
  await page.getByLabel("Reply to this discussion").fill(body);
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(page.getByText("Reply posted.", { exact: true })).toBeVisible();
  await expect(page.getByText(body, { exact: true })).toBeVisible();
}

test("a reply moves its discussion to the top and Refresh keeps the draft and focus", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const member = await context.newPage();
    const memberEmail = "activity-member@example.test";
    await signUp(page, "activity-owner@example.test");
    await createCommunity(page, "Activity room", "Owner");
    const invitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, "Activity room", "Member");

    await post(page, "Older topic", "Posted first.");
    await post(page, "Newer topic", "Posted second.");
    await page.getByRole("link", { name: "Discussions", exact: true }).click();
    await expect(page.getByRole("article").first()).toContainText("Newer topic");
    await expect(rowFor(page, "Older topic")).toContainText("No replies yet · Started");

    await reply(page, "Older topic", "First reply.");
    await (await breadcrumbLink(page, "Back to Discussions")).click();
    await expect(page.getByRole("article").first()).toContainText("Older topic");
    await expect(page.getByRole("article").first()).toContainText(/1 reply · Last reply/);

    // The member loads the list, starts a draft, and parks focus on Refresh.
    const nav = member.getByRole("navigation", { name: "Community mobile", exact: true });
    await nav.getByRole("link", { name: "Discussions", exact: true }).click();
    await expect(member.getByRole("article").first()).toContainText("Older topic");
    const start = member.getByRole("button", { name: "Start a discussion", exact: true });
    const sheet = member.getByRole("dialog", { name: "Start a Discussion" });
    await start.click();
    await sheet.getByLabel("Topic", { exact: true }).fill("My half-written topic");
    await sheet.getByRole("button", { name: "Close" }).click();
    const refresh = member.getByRole("button", { name: "Refresh", exact: true });
    await refresh.focus();

    await reply(page, "Newer topic", "Second reply.");
    await refresh.click();
    await expect(member.getByRole("article").first()).toContainText("Newer topic");
    await expect(member.getByRole("article").first()).toContainText(/1 reply · Last reply/);
    await expect(refresh).toBeFocused();
    await expect(member.getByRole("status").filter({ hasText: "Discussions updated." })).toHaveCount(1);
    await start.click();
    await expect(sheet.getByLabel("Topic", { exact: true })).toHaveValue("My half-written topic");
    await sheet.getByRole("button", { name: "Close" }).click();

    // Phone width: no horizontal overflow, and the title leads each row.
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const row = member.getByRole("article").first();
    const [title, meta] = await Promise.all([row.getByRole("link").boundingBox(), row.locator(".meta").boundingBox()]);
    if (!title || !meta) throw new Error("Expected the row title and meta line");
    expect(title.y).toBeLessThan(meta.y);
  } finally {
    await context.close();
  }
});
