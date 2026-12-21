import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, hideJoinMonth, fillChoice, fillDate, invite, join, saveInspector, saveSettings, signUp } from "./fixtures.js";

const field = "Volunteer interests";
const confirmation = "Community members";
const settingsPath = "/c/volunteer-circle/admin/profile-fields";
const noScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shownChoices = (page: Page) => page.locator(".profile-facts .choice-list li");

async function saveChoice(page: Page, message: string) {
  await page.getByRole("form", { name: field }).getByRole("button", { name: /^Save / }).click();
  await expect(page.getByText(message, { exact: true })).toBeVisible();
}

test("owners add a Choice field and members publish their choices only after confirming", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const memberContext = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const viewerContext = await browser.newContext();
  const outsiderContext = await browser.newContext();
  try {
    await page.setViewportSize({ width: 1280, height: 1100 });
    const member = await memberContext.newPage();
    const viewer = await viewerContext.newPage();
    const outsider = await outsiderContext.newPage();
    for (const other of [member, viewer, outsider]) await other.setViewportSize({ width: 1280, height: 1100 });

    await signUp(outsider, "vol-outsider@example.test");
    await createCommunity(outsider, "Other Circle", "Olive owner");
    await signUp(page, "vol-owner@example.test");
    await createCommunity(page, "Volunteer Circle", "Vera owner");
    const memberInvitation = await invite(page, "vol-member@example.test");
    const viewerInvitation = await invite(page, "vol-viewer@example.test");

    // 1. The owner adds the field. Community Visible is fixed text for a Choice field and never offered for a date.
    await page.goto(settingsPath);
    const toolbox = page.getByRole("region", { name: "Widget Toolbox" });
    const inspector = page.getByRole("dialog");
    await expect(toolbox.getByRole("button", { name: /^Add (date|text|link|choice)$/ })).toHaveText([/Date/, /Text/, /Link/, /Choice/]);
    await toolbox.getByRole("button", { name: "Add choice", exact: true }).press("Enter");
    await expect(inspector.getByRole("heading", { name: "Add Choice Field", exact: true })).toBeVisible();
    await expect(inspector.getByText("Community Visible", { exact: true })).toBeVisible();
    await expect(inspector.getByLabel("Sharing options", { exact: true })).toHaveCount(0);
    await fillChoice(page, field, ["Can host", "Can drive", "Can set up"]);
    // Saving closes the Choice inspector before the settings refresh re-enables the toolbox.
    const addDate = toolbox.getByRole("button", { name: "Add date", exact: true });
    await expect(addDate).toBeEnabled();
    await addDate.press("Enter");
    const dateSharing = inspector.getByLabel("Sharing options", { exact: true });
    await expect(dateSharing.locator("option")).toHaveText([
      "Only Me", "Only Me or Selected Members", "Only Me or Community Members", "Only Me, Selected Members, or Community Members",
    ]);
    await expect(inspector.getByText("Community Visible", { exact: true })).toHaveCount(0);
    await fillDate(page, "Anniversary", "month-day");
    await expect(page.getByRole("button", { name: "Edit " + field, exact: true })).toContainText("Choice · Community Visible");

    await signUp(member, "vol-member@example.test", new URL(memberInvitation).pathname);
    await join(member, "Volunteer Circle", "Mia Member");
    await signUp(viewer, "vol-viewer@example.test", new URL(viewerInvitation).pathname);
    await join(viewer, "Volunteer Circle", "Vic Viewer");

    // 2. The audience is stated before the options, and an unconfirmed save is a private draft.
    await member.goto("/c/volunteer-circle/profile");
    await hideJoinMonth(member);
    const form = member.getByRole("form", { name: field, exact: true });
    await form.getByRole("button", { expanded: false }).first().click();
    const group = form.getByRole("group", { name: field, exact: true });
    await expect(group).toHaveAccessibleDescription(/Only me by default/);
    const audienceBox = await form.getByText("Only me by default").boundingBox();
    const firstOptionBox = await form.getByRole("checkbox", { name: "Can host", exact: true }).boundingBox();
    expect((audienceBox?.y ?? Number.POSITIVE_INFINITY)).toBeLessThan(firstOptionBox?.y ?? 0);
    await expect(form.getByRole("radio", { name: confirmation, exact: true })).toBeDisabled();
    await form.getByRole("checkbox", { name: "Can host", exact: true }).check();
    await form.getByRole("checkbox", { name: "Can set up", exact: true }).check();
    await expect(form.getByRole("radio", { name: confirmation, exact: true })).not.toBeChecked();
    await expect(form.getByText("Unsaved → Only me", { exact: true })).toBeVisible();
    await saveChoice(member, field + " saved as a draft.");
    await expect(form.getByText("Saved · Only me", { exact: true })).toBeVisible();

    await member.getByRole("button", { name: "Copy profile link", exact: true }).click();
    await expect(member.getByText("Profile link copied.", { exact: true })).toBeVisible();
    const link = new URL(await member.evaluate(() => navigator.clipboard.readText())).pathname;
    for (const reader of [viewer, page]) {
      await reader.goto(link);
      await expect(reader.getByRole("heading", { name: "Mia Member", level: 1 })).toBeVisible();
      await expect(reader.getByRole("heading", { name: "Nothing shared with you yet", exact: true })).toBeVisible();
    }

    // 3. A reopened draft stays unconfirmed until the member confirms it.
    await member.goto("/c/volunteer-circle/profile");
    await form.getByRole("button", { expanded: false }).first().click();
    await expect(form.getByRole("checkbox", { name: "Can host", exact: true })).toBeChecked();
    await expect(form.getByRole("checkbox", { name: "Can set up", exact: true })).toBeChecked();
    await expect(form.getByRole("radio", { name: confirmation, exact: true })).not.toBeChecked();
    await form.getByRole("radio", { name: confirmation, exact: true }).check();
    await expect(form.getByText("Unsaved → Community members", { exact: true })).toBeVisible();
    await saveChoice(member, field + " saved and shown on your profile.");
    await expect(form.getByText("Saved · Community members", { exact: true })).toBeVisible();
    for (const reader of [viewer, page]) {
      await reader.reload();
      await expect(shownChoices(reader)).toHaveText(["Can host", "Can set up"]);
    }

    // 4. Changing the choices resets the confirmation, and saving without it hides the value.
    await form.getByRole("button", { expanded: false }).first().click();
    await form.getByRole("checkbox", { name: "Can drive", exact: true }).check();
    await expect(form.getByRole("radio", { name: confirmation, exact: true })).not.toBeChecked();
    await expect(form.getByText("Saving privately hides the old value from Community members. Choose an audience again to share the edit.", { exact: true })).toBeVisible();
    await saveChoice(member, field + " saved as a draft.");
    await viewer.reload();
    await expect(viewer.getByRole("heading", { name: "Nothing shared with you yet", exact: true })).toBeVisible();
    await form.getByRole("button", { expanded: false }).first().click();
    await form.getByRole("radio", { name: confirmation, exact: true }).check();
    await saveChoice(member, field + " saved and shown on your profile.");
    await viewer.reload();
    await expect(shownChoices(viewer)).toHaveText(["Can host", "Can drive", "Can set up"]);

    // 5. Removing an option drops it for members and renaming another keeps what was published.
    await page.goto(settingsPath);
    await page.getByRole("button", { name: "Edit " + field, exact: true }).click();
    await inspector.getByRole("button", { name: "Remove Can drive", exact: true }).click();
    await expect(inspector.getByText("Saving removes “Can drive” from members’ profiles.", { exact: true })).toBeVisible();
    await inspector.getByLabel("Option 2", { exact: true }).fill("Can help set up");
    await saveInspector(page);
    await viewer.reload();
    await expect(shownChoices(viewer)).toHaveText(["Can host", "Can help set up"]);

    // 6. Archiving hides the value, the member can still see it privately, and restoring brings back a draft.
    await page.getByRole("button", { name: "Edit " + field, exact: true }).click();
    await page.getByRole("button", { name: "Archive " + field, exact: true }).click();
    await saveSettings(page);
    await viewer.reload();
    await expect(viewer.getByRole("heading", { name: "Nothing shared with you yet", exact: true })).toBeVisible();
    await member.reload();
    await expect(member.getByRole("heading", { name: "Manage Saved Details", exact: true })).toBeVisible();
    await expect(member.getByText("Can host, Can help set up", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Restore " + field, exact: true }).click();
    await saveSettings(page);
    await member.reload();
    await expect(member.getByRole("form", { name: field, exact: true }).getByText("Saved · Only me", { exact: true })).toBeVisible();
    await form.getByRole("button", { expanded: false }).first().click();
    await expect(member.getByRole("form", { name: field, exact: true }).getByRole("radio", { name: confirmation, exact: true })).not.toBeChecked();
    await viewer.reload();
    await expect(viewer.getByRole("heading", { name: "Nothing shared with you yet", exact: true })).toBeVisible();

    // 7. Someone with no membership here, even in another community, gets nothing.
    await outsider.goto(link);
    await expect(outsider.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();

    // 8. On a phone nothing scrolls sideways, rows are touch targets, and Save clears the bottom bar.
    await member.setViewportSize({ width: 390, height: 844 });
    await member.goto("/c/volunteer-circle/profile");
    const phoneForm = member.getByRole("form", { name: field, exact: true });
    await form.getByRole("button", { expanded: false }).first().click();
    await expect(phoneForm).toBeVisible();
    expect(await noScroll(member)).toBe(true);
    for (const name of ["Can host", "Can help set up", confirmation]) {
      const row = phoneForm.getByRole(name === confirmation ? "radio" : "checkbox", { name, exact: true }).locator("xpath=ancestor::label");
      expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    const save = phoneForm.getByRole("button", { name: /^Save / });
    await save.scrollIntoViewIfNeeded();
    const bar = await member.locator(".community-mobile-nav").boundingBox();
    const saveBox = await save.boundingBox();
    expect(saveBox && bar && saveBox.y + saveBox.height <= bar.y).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(settingsPath);
    await page.getByRole("button", { name: "Edit " + field, exact: true }).click();
    await expect(inspector.getByLabel("Option 1", { exact: true })).toBeVisible();
    expect(await noScroll(page)).toBe(true);
    await expect(inspector.getByRole("button", { name: "Add option", exact: true })).toBeVisible();
  } finally {
    await memberContext.close();
    await viewerContext.close();
    await outsiderContext.close();
  }
});
