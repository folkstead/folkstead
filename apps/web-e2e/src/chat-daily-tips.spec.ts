import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, invite, join, openFeature, setFeature, signUp } from "./fixtures.js";

test("the owner enables a replacement Daily Tip and a member opens the active library at phone width", async ({ page, browser }) => {
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await memberContext.newPage();
    const name = "Tip Garden";
    const email = "daily-tip-viewer@example.test";
    const text = "Make room at the table for a new member.";
    await signUp(page, "daily-tip-owner@example.test");
    await createCommunity(page, name, "Tip Owner");
    const community = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json()).find((item) => item.name === name);
    if (!community) throw new Error("Expected the community");
    const invitation = await invite(page, email);
    await signUp(member, email, new URL(invitation).pathname);
    await join(member, name, "Tip Reader");

    const chat = `/c/${community.slug}/chat`;
    await member.goto(chat);
    await expect(member.getByRole("heading", { name: "Community Chat", exact: true }).first()).toBeVisible();
    const card = member.getByRole("article", { name: "Daily Tip" });
    await expect(card).toHaveCount(0);

    await page.goto(`/c/${community.slug}/admin/features`);
    await openFeature(page, "Daily Tip");
    await expect(page.getByRole("radio", { name: "Off", exact: true })).toBeChecked();
    await page.getByLabel("Replacement tips").fill(text);
    await page.getByRole("button", { name: "Save tips", exact: true }).click();
    await expect(page.getByText("Daily tips saved.", { exact: true })).toBeVisible();

    // The member stays in Community Chat while the owner changes the switch.
    await setFeature(page, community.slug, "Daily Tip", "On");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText(text);
    await expect(card.getByRole("button")).toHaveCount(0);
    await card.getByRole("link", { name: "Show all" }).click();
    await expect(member.getByRole("heading", { name: "Daily Tips", exact: true })).toBeVisible();
    await expect(member.getByText(text, { exact: true })).toBeVisible();
    await expect(member.getByText("Belong to more than one community?", { exact: false })).toHaveCount(0);
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await member.getByRole("link", { name: "Back to Community Chat" }).click();
    await expect(card).toHaveCount(1);

    await setFeature(page, community.slug, "Daily Tip", "Off");
    await member.reload();
    await expect(card).toHaveCount(0);
    await setFeature(page, community.slug, "Daily Tip", "On");
    await member.reload();
    await expect(card).toHaveCount(1);
  } finally {
    await memberContext.close();
  }
});
