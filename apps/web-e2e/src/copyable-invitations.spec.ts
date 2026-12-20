import { expect, test } from "@playwright/test";
import { generatedInvitationSchema } from "#invitations/contracts";
import { createCommunity, join, signUp } from "./fixtures.js";

test("owner generates, recovers, rotates and copies a scoped invitation", async ({ page, browser }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 320, height: 844 });
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const member = await memberContext.newPage();
    const memberEmail = "copyable-recipient@example.test";
    const communityName = "CopyableGardenNeighborhoodSupportVolunteersAndFriends";
    await signUp(page, "copyable-owner@example.test");
    await expect(page.getByRole("heading", { name: "No communities yet" })).toBeVisible();
    await createCommunity(page, communityName, "Owner");
    let droppedUrl = "";
    await page.route("**/api/communities/*/invitations/generate", async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      droppedUrl = generatedInvitationSchema.parse(await response.json()).url;
      await route.abort("failed");
    }, { times: 1 });
    await page.getByLabel(/Member’s email address/).fill(memberEmail);
    await page.getByRole("button", { name: "Generate invite", exact: true }).press("Enter");
    await expect(page.getByRole("alert")).toContainText(/revoke/i);
    await page.reload();
    await expect(page.getByText("Link generated", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Invitation message")).toHaveCount(0);
    const revoke = page.getByRole("button", { name: "Revoke invitation for " + memberEmail, exact: true });
    const confirm = page.getByRole("button", { name: "Confirm revocation", exact: true });
    const cancel = page.getByRole("button", { name: "Cancel", exact: true });
    await revoke.click();
    await expect(page.getByText(`Revoke the invitation for ${memberEmail}? Its link will stop working.`, { exact: true })).toBeVisible();
    await expect(cancel).toBeFocused();
    await cancel.press("Enter");
    await expect(revoke).toBeFocused();
    await expect(confirm).toBeHidden();
    await expect(page.getByText("Link generated", { exact: true })).toBeVisible();
    await revoke.press("Enter");
    await confirm.click();
    await expect(page.getByText("Invitation revoked.")).toBeVisible();
    await page.getByLabel(/Member’s email address/).fill(memberEmail);
    await page.getByRole("button", { name: "Generate invite", exact: true }).press("Enter");
    const replacementMessage = page.getByLabel("Invitation message");
    const message = (await replacementMessage.inputValue()).replaceAll("\r\n", "\n");
    const replacementUrl = message.match(/Join: (\S+)/)?.[1];
    if (!droppedUrl || !replacementUrl || replacementUrl === droppedUrl) throw new Error("Expected a replacement invitation URL");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.getByRole("button", { name: "Copy invitation", exact: true }).press("Enter");
    await expect.poll(async () => (await page.evaluate(() => navigator.clipboard.readText())).replaceAll("\r\n", "\n")).toBe(message);
    await page.getByRole("button", { name: "Dismiss", exact: true }).press("Enter");
    await expect(replacementMessage).toHaveCount(0);
    await page.addStyleTag({ content: ".member-access .segmented > button { font-size: 1.25rem; }" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    await signUp(member, memberEmail);
    await member.waitForURL("**/communities");
    await member.goto(droppedUrl);
    await expect(member.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();
    await member.goto(replacementUrl);
    await member.setViewportSize({ width: 320, height: 700 });
    const enlarged = await member.addStyleTag({ content: "html { font-size: 200%; --font-sans: Verdana, sans-serif; }" });
    await expect(member.getByRole("button", { name: "Join community" })).toBeVisible();
    await expect.poll(() => member.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await enlarged.evaluate((style) => { if (style instanceof Element) style.remove(); });
    await join(member, communityName, "Recipient");
  } finally {
    await memberContext.close();
  }
});
