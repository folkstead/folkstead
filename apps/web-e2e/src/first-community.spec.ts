import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, invite, join, post, signUp } from "./fixtures.js";

test("a verified owner invites a member who joins and persists a conversation", async ({ page, browser }) => {
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const member = await memberContext.newPage();
    const consoleErrors: string[] = [];
    for (const browserPage of [page, member]) {
      browserPage.on("pageerror", (error) => { consoleErrors.push(error.message); });
    }
    const community = "The Sunday Table";
    const memberEmail = "member-journey@example.test";
    await signUp(page, "owner-journey@example.test");
    await expect(page.getByRole("heading", { name: "No communities yet" })).toBeVisible();
    await createCommunity(page, community, "Alex", { logo: true, retryCreation: true });
    const created = await page.request.get("/api/me/communities");
    expect(communitiesSchema.parse(await created.json()).filter(({ name }) => name === community)).toHaveLength(1);
    const invitation = await invite(page, memberEmail);
    await page.getByRole("link", { name: "Conversations", exact: true }).click();
    await page.getByLabel("Topic", { exact: true }).fill("Keep this draft on refresh");
    await member.goto(invitation);
    await expect(member.getByRole("heading", { name: "Your people are here." })).toBeVisible();
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, community, "Jamie");
    const header = member.getByRole("banner");
    await expect(header.getByRole("link", { name: "Your communities", exact: true })).toBeVisible();
    await expect(header.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    const debug = member.getByRole("button", { name: "Debug", exact: true });
    await expect(debug).toBeVisible();
    await expect(member.getByRole("link", { name: "Local test inbox", exact: true })).toHaveCount(0);
    await debug.click();
    await expect(member.getByRole("link", { name: "Local test inbox", exact: true })).toBeVisible();
    await member.keyboard.press("Escape");
    await expect(member.getByRole("link", { name: "Local test inbox", exact: true })).toHaveCount(0);
    await expect(member.getByRole("link", { name: "Invitations", exact: true })).toHaveCount(0);
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const topic = "What should we bring?";
    const message = '<script>alert("plain text")</script>';
    await post(member, topic, message);
    await expect(member.getByText(message, { exact: true })).toBeVisible();
    await expect(member.getByText("Jamie", { exact: true })).toBeVisible();
    const detailsPath = new URL(member.url()).pathname;
    await page.getByRole("link", { name: "Conversations", exact: true }).click();
    await expect(page.getByRole("link", { name: topic, exact: true })).toBeVisible();
    await expect(page.getByLabel("Topic", { exact: true })).toHaveValue("Keep this draft on refresh");

    await page.goto(detailsPath);
    await expect(page.getByRole("heading", { name: topic, exact: true })).toBeVisible();
    await page.getByLabel("Reply to this conversation").fill("I can bring bread.");
    await page.getByRole("button", { name: "Reply", exact: true }).click();
    await expect(page.getByText("I can bring bread.", { exact: true })).toBeVisible();
    await member.reload();
    await expect(member.getByText("I can bring bread.", { exact: true })).toBeVisible();
    await expect(member.getByText("Alex", { exact: true })).toBeVisible();

    await member.goto(invitation);
    await expect(member.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();
    await member.getByRole("link", { name: "Your communities", exact: true }).click();
    await member.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Your people are here." })).toBeVisible();
    await member.goto(detailsPath);
    await expect(member.getByRole("heading", { name: "Your people are here." })).toBeVisible();
    expect(consoleErrors).toEqual([]);
  } finally {
    await memberContext.close();
  }
});
