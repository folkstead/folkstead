import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, hideJoinMonth, fillDate, invite, join, saveInspector, signUp } from "./fixtures.js";

const field = "Sober Date";
const noScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function chooseRecipient(page: Page, name: string) {
  const form = page.getByRole("form", { name: field, exact: true });
  await form.getByRole("radio", { name: "Selected members" }).check();
  const open = form.getByRole("button", { name: "Choose members", exact: true });
  await open.click();
  await expect(form.getByRole("group", { name: "Choose who can see " + field })).toBeFocused();
  await form.getByRole("checkbox", { name }).check();
  await form.getByRole("button", { name: "Done", exact: true }).click();
  await expect(open).toBeFocused();
  return form;
}

async function saveField(page: Page) {
  await page.getByRole("form", { name: field }).getByRole("button", { name: /^Save / }).click();
  await expect(page.getByText(field + " saved.", { exact: true })).toBeVisible();
}

test("members share a date with selected members and the owner's policy controls it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const sharerContext = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const recipientContext = await browser.newContext();
  try {
    await page.setViewportSize({ width: 1280, height: 1000 });
    const sharer = await sharerContext.newPage();
    const recipient = await recipientContext.newPage();
    await sharer.setViewportSize({ width: 1280, height: 1000 });
    await recipient.setViewportSize({ width: 1280, height: 1000 });

    await signUp(page, "circle-owner@example.test");
    await createCommunity(page, "Circle Dates", "Circle owner");
    const sharerInvitation = await invite(page, "circle-sharer@example.test");
    const recipientInvitation = await invite(page, "circle-recipient@example.test");
    await page.goto("/c/circle-dates/admin/profile-fields");
    await page.getByRole("region", { name: "Widget Toolbox" }).getByRole("button", { name: "Add date", exact: true }).press("Enter");
    await fillDate(page, field, "full-date");
    const inspector = page.getByRole("dialog");
    await page.getByRole("button", { name: "Edit " + field, exact: true }).click();
    await inspector.getByLabel("Sharing options", { exact: true }).selectOption({ label: "Only Me or Selected Members" });
    await saveInspector(page);

    await signUp(sharer, "circle-sharer@example.test", new URL(sharerInvitation).pathname);
    await join(sharer, "Circle Dates", "Sam Sharer");
    await signUp(recipient, "circle-recipient@example.test", new URL(recipientInvitation).pathname);
    await join(recipient, "Circle Dates", "Rae Recipient");

    await sharer.goto("/c/circle-dates/profile");
    await hideJoinMonth(sharer);
    const form = sharer.getByRole("form", { name: field, exact: true });
    await form.getByRole("button", { expanded: false }).first().click();
    const audience = form.getByRole("radio", { name: "Selected members" });
    await expect(form.getByRole("radio")).toHaveCount(2);
    await form.getByLabel(field, { exact: true }).fill("2020-03-06");
    await audience.check();
    await expect(form.getByText("Choose at least one member or select Only me.")).toBeVisible();
    await chooseRecipient(sharer, "Rae Recipient");
    await saveField(sharer);
    const pills = sharer.getByRole("list", { name: "Selected members for " + field });
    await form.getByRole("button", { expanded: false }).first().click();
    await expect(pills.getByText("Rae Recipient", { exact: true })).toBeVisible();

    await sharer.getByRole("button", { name: "Copy profile link", exact: true }).click();
    await expect(sharer.getByText("Profile link copied.", { exact: true })).toBeVisible();
    const link = new URL(await sharer.evaluate(() => navigator.clipboard.readText())).pathname;
    await sharer.goto("/c/circle-dates/profile/view");
    await expect(sharer.getByRole("heading", { name: "Sam Sharer", level: 1 })).toBeVisible();
    await expect(sharer.getByText("March 6, 2020", { exact: true })).toHaveCount(0);
    await expect(sharer.getByText("Rae Recipient", { exact: true })).toHaveCount(0);
    await sharer.getByRole("link", { name: "Edit Profile", exact: true }).click();
    await form.getByRole("button", { expanded: false }).first().click();
    await expect(pills.getByText("Rae Recipient", { exact: true })).toBeVisible();
    await recipient.goto(link);
    await expect(recipient.getByText(field, { exact: true })).toBeVisible();
    await expect(recipient.getByText("March 6, 2020", { exact: true })).toBeVisible();
    await expect(recipient.getByText("Shared with selected members", { exact: true })).toBeVisible();
    await page.goto(link);
    await expect(page.getByRole("heading", { name: "Sam Sharer", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Nothing shared with you yet", exact: true })).toBeVisible();
    await expect(page.getByText(field, { exact: true })).toHaveCount(0);

    await sharer.getByRole("button", { name: "Remove Rae Recipient", exact: true }).click();
    await expect(form.getByRole("button", { name: "Save for selected members" })).toBeDisabled();
    await form.getByRole("radio", { name: "Only me" }).check();
    await saveField(sharer);
    await recipient.reload();
    await expect(recipient.getByRole("heading", { name: "Nothing shared with you yet", exact: true })).toBeVisible();
    await sharer.reload();
    await form.getByRole("button", { expanded: false }).first().click();
    await chooseRecipient(sharer, "Rae Recipient");
    await saveField(sharer);
    await recipient.reload();
    await expect(recipient.getByText("March 6, 2020", { exact: true })).toBeVisible();

    await page.goto("/c/circle-dates/admin/members-and-invitations");
    const access = page.getByRole("region", { name: "Member Access", exact: true });
    await access.getByRole("button", { name: "Manage Rae Recipient", exact: true }).click();
    await access.getByRole("button", { name: "Suspend access", exact: true }).click();
    await access.getByRole("button", { name: "Confirm suspension", exact: true }).click();
    await expect(page.getByText("Rae Recipient’s access suspended.", { exact: true })).toBeVisible();
    await access.getByRole("button", { name: "Suspended", exact: true }).click();
    await access.getByRole("button", { name: "Manage Rae Recipient", exact: true }).click();
    await access.getByRole("button", { name: "Restore access", exact: true }).click();
    await access.getByRole("button", { name: "Confirm restoration", exact: true }).click();
    await expect(page.getByText("Rae Recipient’s access restored.", { exact: true })).toBeVisible();
    await recipient.goto(link);
    await expect(recipient.getByRole("heading", { name: "Nothing shared with you yet", exact: true })).toBeVisible();
    await sharer.reload();
    await form.getByRole("button", { expanded: false }).first().click();
    await expect(form.getByRole("radio", { name: "Only me" })).toBeChecked();
    await expect(sharer.getByRole("list", { name: "Selected members for " + field })).toHaveCount(0);

    await sharer.setViewportSize({ width: 390, height: 844 });
    const phoneForm = await chooseRecipient(sharer, "Rae Recipient");
    await saveField(sharer);
    await form.getByRole("button", { expanded: false }).first().click();
    await expect(phoneForm.getByRole("radio", { name: "Selected members" })).toBeChecked();
    await phoneForm.getByRole("button", { name: "Choose members", exact: true }).click();
    expect(await noScroll(sharer)).toBe(true);
    for (const target of [
      phoneForm.getByRole("button", { name: "Choose members", exact: true }),
      phoneForm.getByRole("checkbox", { name: "Rae Recipient" }).locator(".."),
      phoneForm.getByRole("button", { name: "Remove Rae Recipient", exact: true }),
    ]) {
      expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    const save = phoneForm.getByRole("button", { name: /^Save / });
    await save.scrollIntoViewIfNeeded();
    const bar = await sharer.locator(".community-mobile-nav").boundingBox();
    const saveBox = await save.boundingBox();
    expect(saveBox && bar && saveBox.y + saveBox.height <= bar.y).toBe(true);

    await recipient.setViewportSize({ width: 390, height: 844 });
    await recipient.goto("/c/circle-dates/members");
    await expect(recipient.getByRole("link", { name: "Rae Recipient (You)", exact: true })).toBeVisible();
    expect(await recipient.locator(".member-list .avatar").count()).toBe(3);
    expect(await noScroll(recipient)).toBe(true);

    await page.goto("/c/circle-dates/admin/profile-fields");
    await page.getByRole("button", { name: "Edit " + field, exact: true }).click();
    const sharing = inspector.getByLabel("Sharing options", { exact: true });
    await sharing.selectOption({ label: "Only Me" });
    await expect(sharing).toHaveAccessibleDescription("Saving Only Me clears existing sharing choices for this field.");
    await saveInspector(page);
    await recipient.goto(link);
    await expect(recipient.getByRole("heading", { name: "Nothing shared with you yet", exact: true })).toBeVisible();
    await sharer.setViewportSize({ width: 1280, height: 1000 });
    await sharer.reload();
    await form.getByRole("button", { expanded: false }).first().click();
    await expect(sharer.getByRole("form", { name: field, exact: true }).getByLabel(field, { exact: true })).toHaveValue("2020-03-06");
    await expect(sharer.getByRole("form", { name: field, exact: true }).getByText("Only me", { exact: true })).toBeVisible();
  } finally {
    await sharerContext.close();
    await recipientContext.close();
  }
});
