import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { createCommunity, invite, join, signIn, signUp } from "./fixtures.js";

async function fillDate(page: Page, name: string, format: "month-day" | "full-date") {
  const editor = page.getByRole("region", { name: "Property Inspector", exact: true });
  await expect(editor.getByRole("heading", { name: "Add Date Field", exact: true })).toBeVisible();
  await editor.getByLabel("Field name", { exact: true }).fill(name);
  await editor.getByLabel("Date format", { exact: true }).selectOption(format);
  await editor.getByRole("button", { name: "Add field", exact: true }).click();
}

async function dragWidget(page: Page, source: Locator, target: Locator, expectDropTarget = true) {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("The drag source or target is outside the layout.");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 16 });
  if (expectDropTarget) await expect(target).toHaveAttribute("data-drop-target", "true");
  await page.mouse.up();
}

async function moveDate(page: Page, name: string, destination: string) {
  const row = page.getByRole("listitem", { name, exact: true });
  await row.getByRole("button", { name: "Edit " + name, exact: true }).click();
  const editor = page.getByRole("region", { name: "Property Inspector", exact: true });
  await editor.getByLabel("Move to", { exact: true }).selectOption({ label: destination });
  await editor.getByRole("button", { name: "Move", exact: true }).press("Enter");
  await expect(page.getByRole("button", { name: "Edit " + name, exact: true })).toBeFocused();
}

async function saveSettings(page: Page) {
  const [response] = await Promise.all([
    page.waitForResponse((request) => request.request().method() === "PUT" && request.url().endsWith("/profile-dates/settings")),
    page.getByRole("button", { name: "Save changes", exact: true }).click(),
  ]);
  expect(response.status()).toBe(200);
  await expect(page.getByText("Profile Dates settings saved.", { exact: true })).toBeVisible();
}

test("owners arrange profile dates and members share them independently within each community", async ({ page, browser }) => {
  const memberContext = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  try {
    await page.setViewportSize({ width: 1280, height: 1200 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const member = await memberContext.newPage();
    const ownerEmail = "dates-owner@example.test";
    const memberEmail = "dates-member@example.test";
    await signUp(page, ownerEmail);
    await createCommunity(page, "North Dates", "North owner");
    const invitation = await invite(page, memberEmail);
    const adminLink = page.getByRole("link", { name: "Admin", exact: true });
    await expect(adminLink).toBeVisible();
    await adminLink.click();
    const adminPath = new URL(page.url()).pathname;
    expect(adminPath).toBe("/c/north-dates/admin");
    await expect(page.getByRole("heading", { name: "Admin", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "Profile Fields", exact: true }).click();
    const settingsPath = adminPath + "/profile-fields";
    await expect(page).toHaveURL(new RegExp(`${settingsPath}$`));
    await expect(page.getByRole("heading", { name: "Profile Fields", level: 1 })).toBeVisible();
    const legacySettingsPath = "/c/north-dates/settings/profile-dates";
    await page.goto(legacySettingsPath);
    await expect(page).toHaveURL(new RegExp(`${settingsPath}$`));
    const mode = page.getByLabel("Profile Dates mode", { exact: true });
    await expect(mode).toHaveValue("off");
    await mode.selectOption({ label: "Member-Controlled Sharing" });
    const toolbox = page.getByRole("region", { name: "Widget Toolbox" });
    const inspector = page.getByRole("region", { name: "Property Inspector" });
    const mainList = page.getByRole("region", { name: "Main List", exact: true });
    const mainEnd = mainList.locator("[data-date-drop-end]");
    const dateTool = toolbox.getByRole("button", { name: "Add date", exact: true });
    await dateTool.press("Enter");
    await expect(inspector.getByLabel("Field name", { exact: true })).toBeFocused();
    await fillDate(page, "Birthday", "month-day");
    await dragWidget(page, dateTool, mainEnd);
    await expect(inspector.getByText("Main List", { exact: true })).toBeVisible();
    await fillDate(page, "Sober Date", "full-date");

    const preview = page.getByRole("complementary", { name: "Sample Member View", exact: true });
    const previewFields = preview.getByText(/^(Birthday|Sober Date)$/);
    await expect(previewFields).toHaveText(["Birthday", "Sober Date"]);
    await page.getByRole("button", { name: "Move Sober Date up", exact: true }).press("Enter");
    await expect(page.getByRole("button", { name: "Edit Sober Date", exact: true })).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "Sober Date moved to position 1." })).toBeAttached();
    await expect(previewFields).toHaveText(["Sober Date", "Birthday"]);
    const canvas = page.getByRole("region", { name: "Date Fields and Sections", exact: true });
    await canvas.evaluate(async (element) => {
      await Promise.allSettled(element.getAnimations({ subtree: true }).map((animation) => animation.finished));
      const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "animate");
      const animate: unknown = descriptor?.value;
      if (!descriptor || typeof animate !== "function") throw new Error("Web Animations API unavailable");
      Object.defineProperty(Element.prototype, "animate", { ...descriptor,
        value: function (this: Element, ...args: Parameters<Element["animate"]>) {
          const animation: unknown = Reflect.apply(animate, this, args);
          if (animation instanceof Animation && element.contains(this) && this.classList.contains("date-field-row")) animation.pause();
          return animation;
        },
      });
      element.addEventListener("restore-animation", () => { Object.defineProperty(Element.prototype, "animate", descriptor); }, { once: true });
    });
    const birthdayHandle = page.getByTitle("Drag Birthday", { exact: true });
    await dragWidget(page, birthdayHandle, page.getByRole("listitem", { name: "Sober Date", exact: true }));
    await expect(previewFields).toHaveText(["Birthday", "Sober Date"]);
    const shiftedRow = canvas.getByRole("listitem", { name: "Sober Date", exact: true }).locator(".date-field-row");
    expect(await shiftedRow.evaluate(async (row) => {
      await Promise.all(row.getAnimations().map((animation) => animation.ready));
      return getComputedStyle(row).transform;
    })).not.toBe("none");
    await canvas.evaluate((element) => element.getAnimations({ subtree: true }).forEach((animation) => animation.finish()));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await dragWidget(page, birthdayHandle, mainEnd);
    await expect(previewFields).toHaveText(["Sober Date", "Birthday"]);
    expect(await shiftedRow.evaluate((row) => row.getAnimations())).toHaveLength(0);
    await canvas.dispatchEvent("restore-animation");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await dragWidget(page, birthdayHandle, page.getByRole("heading", { name: "Profile Fields", level: 1 }), false);
    await expect(page.getByRole("status").filter({ hasText: "Drag ended. Layout unchanged." })).toBeAttached();
    await expect(previewFields).toHaveText(["Sober Date", "Birthday"]);

    await page.getByRole("button", { name: "Add section", exact: true }).click();
    const sectionName = page.getByLabel("Section name", { exact: true });
    await expect(sectionName).toBeFocused();
    await sectionName.fill("Milestones");
    await page.getByRole("button", { name: "Add subsection", exact: true }).click();
    const subsectionName = page.getByLabel("Subsection name", { exact: true });
    await expect(subsectionName).toBeFocused();
    await subsectionName.fill("Recovery");
    const recovery = page.getByRole("region", { name: "Recovery", exact: true });
    const addToRecovery = recovery.getByRole("button", { name: "Add widget to Recovery", exact: true });
    const addDateToRecovery = recovery.getByRole("button", { name: "Date", exact: true });
    await addToRecovery.press("Enter");
    await expect(addDateToRecovery).toBeFocused();
    await addDateToRecovery.press("Escape");
    await expect(addToRecovery).toBeFocused();
    await expect(addDateToRecovery).toHaveCount(0);
    await addToRecovery.press("Enter");
    await addDateToRecovery.press("Enter");
    await expect(inspector.getByLabel("Field name", { exact: true })).toBeFocused();
    await expect(inspector.getByText("Milestones / Recovery", { exact: true })).toBeVisible();
    await expect(recovery.getByRole("listitem", { name: "Pending date widget" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeDisabled();
    await inspector.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
    await expect(addToRecovery).toBeFocused();
    const milestones = page.getByRole("region", { name: "Milestones", exact: true });
    await dragWidget(page, birthdayHandle, milestones.locator(":scope > [data-date-drop-end]"));
    await expect(milestones.getByRole("listitem", { name: "Birthday" })).toBeVisible();
    await moveDate(page, "Sober Date", "Milestones / Recovery");
    await expect(preview.getByRole("heading", { name: "Recovery", exact: true })).toBeVisible();
    await saveSettings(page);

    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, "North Dates", "North member");
    await expect(member.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
    for (const path of [adminPath, settingsPath, legacySettingsPath]) {
      await member.goto(path);
      await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    }
    await member.goto("/communities");
    await member.getByRole("link", { name: "North Dates", exact: true }).click();
    await member.getByRole("link", { name: "Members", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Members", level: 1 })).toBeVisible();
    await expect(member.getByText(/2 members in North Dates\./)).toBeVisible();
    await expect(member.getByRole("link", { name: "North member (You)", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "North owner", exact: true })).toBeVisible();
    await member.getByRole("link", { name: "North member (You)", exact: true }).click();
    await expect(member.getByRole("heading", { name: "North member", exact: true })).toBeVisible();
    await member.getByRole("link", { name: "Back to Members", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Members", level: 1 })).toBeVisible();
    await member.getByRole("link", { name: "Profile", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Milestones", level: 2 })).toBeVisible();
    await expect(member.getByRole("heading", { name: "Recovery", level: 3 })).toBeVisible();
    const northProfile = new URL(member.url()).pathname;
    const birthdayMonth = member.getByLabel("Birthday month", { exact: true });
    const birthdayDay = member.getByLabel("Birthday day", { exact: true });
    const soberForm = member.getByRole("form", { name: "Sober Date", exact: true });
    const soberDate = soberForm.getByLabel("Sober Date", { exact: true });
    const birthdaySharing = member.getByRole("form", { name: "Birthday", exact: true })
      .getByRole("checkbox", { name: "Members of this community", exact: true });
    const soberSharing = soberForm.getByRole("checkbox", { name: "Members of this community", exact: true });
    await birthdayMonth.selectOption("02");
    await birthdayDay.selectOption("29");
    await expect(birthdaySharing).not.toBeChecked();
    await birthdaySharing.check();
    await member.getByRole("button", { name: "Save Birthday", exact: true }).click();
    await expect(member.getByText("Birthday saved.", { exact: true })).toBeVisible();
    await soberDate.fill("2020-03-06");
    await expect(soberSharing).not.toBeChecked();
    await member.getByRole("button", { name: "Save Sober Date", exact: true }).click();
    await expect(member.getByText("Sober Date saved.", { exact: true })).toBeVisible();
    await member.getByRole("button", { name: "Copy profile link", exact: true }).click();
    await expect(member.getByText("Profile link copied.", { exact: true })).toBeVisible();
    const sharedLink = new URL(await member.evaluate(() => navigator.clipboard.readText()));
    expect(sharedLink.pathname).toMatch(/^\/c\/[^/]+\/members\/[a-f\d-]+$/);
    expect(sharedLink.search).toBe("");
    await page.goto(sharedLink.pathname);
    await expect(page.getByRole("heading", { name: "North member", exact: true })).toBeVisible();
    await expect(page.getByText("February 29", { exact: true })).toBeVisible();
    await expect(page.getByText("Sober Date", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Recovery", exact: true })).toHaveCount(0);
    await soberSharing.check();

    await page.goto(settingsPath);
    await mode.selectOption({ label: "Private Only" });
    await expect(page.getByText(/Saving Off or Private Only clears existing sharing choices/)).toBeVisible();
    await expect(canvas).toBeVisible();
    await saveSettings(page);
    await page.goto(sharedLink.pathname);
    await expect(page.getByText("No Profile Dates are shared with this community.", { exact: true })).toBeVisible();
    await expect(page.getByText("February 29", { exact: true })).toHaveCount(0);
    const refreshDates = member.getByRole("button", { name: "Refresh", exact: true });
    await refreshDates.click();
    await expect(birthdayDay).toHaveValue("29");
    await expect(birthdaySharing).toHaveCount(0);
    await expect(soberForm.getByText("Only me", { exact: true })).toBeVisible();
    await birthdayDay.selectOption("28");
    await member.getByRole("button", { name: "Save Birthday", exact: true }).click();
    await expect(member.getByText("Birthday saved.", { exact: true })).toBeVisible();

    await page.goto(settingsPath);
    await mode.selectOption({ label: "Member-Controlled Sharing" });
    await saveSettings(page);
    await refreshDates.click();
    await expect(soberSharing).not.toBeChecked();
    await soberForm.getByRole("button", { name: "Use latest version with my draft", exact: true }).click();
    await expect(soberSharing).not.toBeChecked();
    await expect(soberForm.getByRole("button", { name: "Save Sober Date", exact: true })).toBeDisabled();
    await expect(birthdayDay).toHaveValue("28");
    await expect(birthdaySharing).not.toBeChecked();
    await page.goto(sharedLink.pathname);
    await expect(page.getByText("No Profile Dates are shared with this community.", { exact: true })).toBeVisible();
    await birthdaySharing.check();
    await member.getByRole("button", { name: "Save Birthday", exact: true }).click();
    await expect(member.getByText("Birthday saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("February 28", { exact: true })).toBeVisible();
    await expect(page.getByText("Sober Date", { exact: true })).toHaveCount(0);

    await page.goto(settingsPath);
    await mode.selectOption({ label: "Off" });
    await saveSettings(page);
    await page.goto(sharedLink.pathname);
    await expect(page.getByText("No Profile Dates are shared with this community.", { exact: true })).toBeVisible();
    await expect(page.getByText("February 28", { exact: true })).toHaveCount(0);
    await member.reload();
    await expect(member.getByRole("heading", { name: "Manage saved dates", exact: true })).toBeVisible();
    await expect(member.getByText("February 28", { exact: true })).toBeVisible();

    await page.goto(settingsPath);
    await mode.selectOption({ label: "Member-Controlled Sharing" });
    await saveSettings(page);
    await member.reload();
    await expect(birthdayMonth).toHaveValue("02");
    await expect(birthdayDay).toHaveValue("28");
    await expect(birthdaySharing).not.toBeChecked();
    await expect(soberDate).toHaveValue("2020-03-06");
    await page.goto(sharedLink.pathname);
    await expect(page.getByText("No Profile Dates are shared with this community.", { exact: true })).toBeVisible();

    await page.getByRole("link", { name: "Your Communities", exact: true }).click();
    await createCommunity(page, "South Dates", "South owner");
    await member.goto(await invite(page, memberEmail));
    await join(member, "South Dates", "South member");
    await member.getByRole("link", { name: "Members", exact: true }).click();
    await expect(member.getByText(/2 members in South Dates\./)).toBeVisible();
    await expect(member.getByRole("link", { name: "South member (You)", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "South owner", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "North member (You)", exact: true })).toHaveCount(0);
    await member.getByRole("link", { name: "Profile", exact: true }).click();
    await expect(member.getByText("Profile Dates are turned off in this community.", { exact: true })).toBeVisible();
    await expect(birthdayMonth).toHaveCount(0);
    const sharedMembership = sharedLink.pathname.split("/").at(-1);
    const wrongCommunityProfile = new URL(member.url()).pathname.replace(/\/profile$/, "/members/" + sharedMembership);
    await member.goto(wrongCommunityProfile);
    await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await member.goto(northProfile);
    await expect(birthdayMonth).toHaveValue("02");

    await page.goto(settingsPath);
    await page.getByRole("button", { name: "Edit Birthday", exact: true }).click();
    await page.getByRole("button", { name: "Archive Birthday", exact: true }).click();
    await saveSettings(page);
    await member.reload();
    await expect(member.getByRole("heading", { name: "Manage saved dates", exact: true })).toBeVisible();
    await member.getByRole("button", { name: "Delete Birthday", exact: true }).click();
    await expect(member.getByText("Birthday deleted.", { exact: true })).toBeVisible();
    await expect(member.getByRole("heading", { name: "Manage saved dates", exact: true })).toBeHidden();
    await page.getByRole("button", { name: "Restore Birthday", exact: true }).click();
    await saveSettings(page);
    await member.reload();
    await expect(birthdayMonth).toHaveValue("");
    await expect(birthdayDay).toHaveValue("");

    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    for (const path of [adminPath, settingsPath]) {
      await page.goto(path);
      await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
      expect(new URL(page.url()).searchParams.get("next")).toBe(path);
    }
    await page.goto(sharedLink.pathname);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get("next")).toBe(sharedLink.pathname);
    await signIn(page, ownerEmail);
    await expect(page.getByRole("heading", { name: "North member", exact: true })).toBeVisible();
  } finally {
    await memberContext.close();
  }
});
