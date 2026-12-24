import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { breadcrumbLink, createCommunity, createCommunityWithApi, fillDate, goToYourCommunities, inSampleView, invite, join, saveInspector, saveSettings, signIn, signOut, signUp, waitForAnimations } from "./fixtures.js";

test("Your Details guards a partial Birthday but closes without prompting after both choices are reset", async ({ page }) => {
  await signUp(page, "birthday-draft@example.test", "/account/details");
  const birthday = page.getByRole("button", { name: /^Birthday/ });
  await birthday.click();
  const sheet = page.getByRole("dialog", { name: "Birthday", exact: true });
  const month = sheet.getByLabel("Month");
  await month.selectOption("02");
  await page.keyboard.press("Escape");
  const keep = page.getByRole("button", { name: "Keep editing" });
  await expect(keep).toBeFocused();
  await keep.click();
  await expect(month).toHaveValue("02");
  await month.selectOption("");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(birthday).toBeFocused();
});

test("Your Details keeps Birthday private, detects stale edits and clears the saved date", async ({ page }) => {
  await signUp(page, "birthday-details@example.test");
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/account/details");
  const birthday = page.getByRole("button", { name: /^Birthday/ });
  await expect(birthday).toContainText("Only me");
  await birthday.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("radio", { name: "Only me" })).toBeChecked();
  await expect(sheet.getByRole("radio")).toHaveCount(2);
  const save = sheet.getByRole("button", { name: "Save changes" });
  await sheet.getByLabel("Month").selectOption({ label: "February" });
  await sheet.getByLabel("Day", { exact: true }).selectOption({ label: "29" });
  await save.click();
  await expect(birthday).toContainText("February 29");
  await page.reload();
  await birthday.click();
  await sheet.getByLabel("Day", { exact: true }).selectOption({ label: "28" });
  const other = await page.context().newPage();
  await other.goto("/account/details");
  await other.getByRole("button", { name: /^Birthday/ }).click();
  await other.getByLabel("Day", { exact: true }).selectOption({ label: "27" });
  await other.getByRole("button", { name: "Save changes" }).click();
  await expect(other.getByRole("button", { name: /^Birthday/ })).toContainText("February 27");
  await other.close();
  await save.click();
  await expect(sheet.getByLabel("Day", { exact: true })).toHaveValue("28");
  await sheet.getByRole("button", { name: "Discard draft and reload" }).click();
  await expect(birthday).toContainText("February 27");
  await birthday.click();
  await sheet.getByRole("button", { name: "Clear value" }).click();
  await page.getByRole("dialog", { name: "Clear Birthday?" }).getByRole("button", { name: "Clear value" }).click();
  await expect(birthday).toContainText("Not added");
  await page.reload();
  await expect(birthday).toContainText("Not added");
});

test("Profile Fields clears its Admin trail when an in-place save or reload loses access", async ({ page }) => {
  await signUp(page, "profile-fields-unavailable@example.test");
  const community = await createCommunityWithApi(page, "Profile Fields Unavailable", "Owner");
  const path = `/c/${community.slug}/admin/profile-fields`;
  const apiPath = `**/api/communities/${community.id}/profile-dates/settings`;
  for (const conflict of [false, true]) {
    await page.setViewportSize({ width: conflict ? 390 : 1280, height: 760 });
    await page.goto(path);
    await expect(await breadcrumbLink(page, "Back to Admin")).toHaveAttribute("href", `/c/${community.slug}/admin`);
    await page.getByRole("button", { name: "Add date", exact: true }).click();
    const inspector = page.getByRole("dialog");
    await inspector.getByLabel("Field name", { exact: true }).fill("Birthday");
    await page.route(apiPath, (route) => route.fulfill({ status: conflict && route.request().method() === "PUT" ? 409 : 404, json: {} }));
    await inspector.getByRole("button", { name: "Add field", exact: true }).click();
    if (conflict) await inspector.getByRole("button", { name: "Discard draft and reload", exact: true }).click();
    await expect(page.getByRole("heading", { name: "This page is unavailable.", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to Admin", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to Home", exact: true })).toHaveAttribute("href", `/c/${community.slug}/home`);
    await expect(page).toHaveURL(path);
    await page.unroute(apiPath);
  }
});

/** Save changes floats clear of the tab bar, and the page's last control and any focused one can be brought above it. */
async function expectTrayClear(page: Page, width: number, height: number) {
  const tray = page.getByRole("region", { name: "Unsaved changes", exact: true });
  // The row just moved is still sliding into place.
  await expect(tray).toBeVisible();
  await waitForAnimations(page.getByRole("main"));
  const bounds = async () => {
    const [trayBox, navBox] = [await tray.boundingBox(), await page.getByRole("navigation", { name: "Community mobile", exact: true }).boundingBox()];
    if (!trayBox || !navBox) throw new Error("The tray and the tab bar must be laid out.");
    return { top: trayBox.y, bottom: trayBox.y + trayBox.height, left: trayBox.x, right: trayBox.x + trayBox.width, nav: navBox.y, screen: navBox.y + navBox.height };
  };
  const { top, bottom, left, right, nav, screen } = await bounds();
  expect(screen).toBe(height);
  expect(bottom).toBeLessThanOrEqual(nav - 8);
  expect(left).toBeGreaterThanOrEqual(8);
  expect(right).toBeLessThanOrEqual(width - 8);
  for (const name of ["Discard", "Save changes"]) await expect(tray.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  // Every control in the page in turn, as Tab would reach them, from the end to the start and back.
  const hidden = await page.evaluate(() => {
    const controls = [...document.querySelectorAll<HTMLElement>("main :is(a[href], button, input, select, textarea)")]
      .filter((element) => element.closest(".tray, .community-mobile-nav") === null && element.getClientRects().length > 0 && !element.matches(":disabled"));
    const region = document.querySelector(".tray");
    if (!region) return ["no tray"];
    return [...controls].reverse().concat(controls).flatMap((control) => {
      // Focusing the control that already has focus scrolls nothing.
      control.blur();
      control.focus();
      const box = control.getBoundingClientRect();
      const trayTop = region.getBoundingClientRect().top;
      // With enlarged text a row can be taller than the space above the tray. Then it fills that space.
      const room = trayTop - Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
      const clear = box.height > room ? box.top < trayTop - room / 2 : box.bottom <= trayTop + 1;
      return document.activeElement !== control || clear ? [] : [`${control.textContent}: ${box.top} to ${box.bottom}, tray at ${trayTop}`];
    });
  });
  expect(hidden).toEqual([]);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const end = await page.evaluate(() => {
    const last = [...document.querySelectorAll("main :is(a[href], button, input, select, textarea, p)")].filter((element) => element.closest(".tray, .community-mobile-nav") === null && element.getClientRects().length > 0);
    return Math.max(...last.map((element) => element.getBoundingClientRect().bottom));
  });
  expect(end).toBeLessThanOrEqual(top);
}

async function dragWidget(page: Page, source: Locator, target: Locator, expectDropTarget = true) {
  await source.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("The drag source or target is outside the layout.");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 16 });
  await expect(page.locator(".date-drag-preview")).toBeVisible();
  await expect(page.locator(".date-drag-preview")).not.toBeEmpty();
  if (expectDropTarget) await expect(target).toHaveAttribute("data-drop-target", "true");
  await page.mouse.up();
  await expect(page.locator(".date-drag-preview")).toBeHidden();
}

async function moveDate(page: Page, name: string, destination: string) {
  const row = page.getByRole("listitem", { name, exact: true });
  await row.getByRole("button", { name: "Edit " + name, exact: true }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("Move to", { exact: true }).selectOption({ label: destination });
  await editor.getByRole("button", { name: "Move", exact: true }).press("Enter");
  await expect(page.getByRole("button", { name: "Edit " + name, exact: true })).toBeFocused();
}

test("owners arrange profile dates and members share them independently within each community", async ({ page, browser }) => {
  // A long two-session, two-community journey: under CI load it can pass the default 45s budget.
  test.setTimeout(120_000);
  const memberContext = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  try {
    await page.setViewportSize({ width: 1280, height: 1600 });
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
    const toolbox = page.getByRole("region", { name: "Widget Toolbox" });
    const inspector = page.getByRole("dialog");
    await expect(page.locator(".date-drag-preview")).toBeHidden();
    const datesSection = page.getByRole("region", { name: "Dates", exact: true });
    const mainEnd = datesSection.locator(":scope > [data-date-drop-end]");
    const dateTool = toolbox.getByRole("button", { name: "Add date", exact: true });
    await dateTool.press("Enter");
    await expect(inspector.getByLabel("Field name", { exact: true })).toBeFocused();
    await fillDate(page, "Anniversary", "month-day");
    await dragWidget(page, dateTool, mainEnd);
    await expect(inspector.getByText("Dates", { exact: true })).toBeVisible();
    await fillDate(page, "Sober Date", "full-date");

    const expectPreviewFields = (names: string[]) => inSampleView(page, (preview) =>
      expect(preview.getByText(/^(Birthday|Anniversary|Sober Date)$/)).toHaveText(names));
    // The editor lists the same fields in the same order, so checks made during an animation need not leave it.
    const expectEditorOrder = (names: string[]) => expect.poll(() => page.getByRole("button", { name: /^Edit (Birthday|Anniversary|Sober Date)$/ })
      .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")))).toEqual(names.map((name) => "Edit " + name));
    await expectPreviewFields(["Anniversary", "Birthday", "Sober Date"]);
    await page.getByRole("button", { name: "Move Sober Date up", exact: true }).press("Enter");
    await expect(page.getByRole("button", { name: "Edit Sober Date", exact: true })).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "Sober Date moved to position 1." })).toBeAttached();
    await expectPreviewFields(["Anniversary", "Sober Date", "Birthday"]);
    const canvas = page.getByRole("region", { name: "Fields and Sections", exact: true });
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
    await expectEditorOrder(["Anniversary", "Birthday", "Sober Date"]);
    const shiftedRow = canvas.getByRole("listitem", { name: "Sober Date", exact: true }).locator(".date-field-row");
    expect(await shiftedRow.evaluate(async (row) => {
      await Promise.all(row.getAnimations().map((animation) => animation.ready));
      return getComputedStyle(row).transform;
    })).not.toBe("none");
    await canvas.evaluate((element) => element.getAnimations({ subtree: true }).forEach((animation) => animation.finish()));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await dragWidget(page, birthdayHandle, mainEnd);
    await expectEditorOrder(["Anniversary", "Sober Date", "Birthday"]);
    expect(await shiftedRow.evaluate((row) => row.getAnimations())).toHaveLength(0);
    await canvas.dispatchEvent("restore-animation");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await dragWidget(page, birthdayHandle, page.getByRole("heading", { name: "Profile Fields", level: 1 }), false);
    await expect(page.getByRole("status").filter({ hasText: "Drag ended. Layout unchanged." })).toBeAttached();
    await expectPreviewFields(["Anniversary", "Sober Date", "Birthday"]);

    await page.getByRole("button", { name: "Add section", exact: true }).click();
    const sectionName = page.getByLabel("Section name", { exact: true });
    await expect(sectionName).toBeFocused();
    await sectionName.fill("Milestones");
    const trophy = page.getByRole("group", { name: "Icon", exact: true }).getByRole("button", { name: "Trophy", exact: true });
    await trophy.click();
    await expect(trophy).toHaveAttribute("aria-pressed", "true");
    // Adding a subsection waits until the section's own edits are saved.
    await expect(page.getByRole("button", { name: "Add subsection", exact: true })).toBeDisabled();
    await saveInspector(page);
    await page.getByRole("button", { name: "Edit section Milestones", exact: true }).click();
    await page.getByRole("button", { name: "Add subsection", exact: true }).click();
    const subsectionName = page.getByLabel("Subsection name", { exact: true });
    await expect(subsectionName).toBeFocused();
    await subsectionName.fill("Recovery");
    await saveInspector(page);
    const recovery = page.getByRole("region", { name: "Recovery", exact: true });
    const addToRecovery = recovery.getByRole("button", { name: "Add widget to Recovery", exact: true });
    const addDateToRecovery = recovery.getByRole("button", { name: "Date", exact: true });
    await expect(addToRecovery).toBeEnabled();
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
    await inSampleView(page, (preview) => expect(preview.getByRole("heading", { name: "Recovery", exact: true })).toBeVisible());
    await saveSettings(page);

    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, "North Dates", "North member");
    await expect(member.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
    for (const path of [adminPath, settingsPath, legacySettingsPath]) {
      await member.goto(path);
      await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    }
    await member.goto("/communities");
    await member.getByRole("link", { name: "Open North Dates", exact: true }).click();
    await member.getByRole("link", { name: "Members", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Members", level: 1 })).toBeVisible();
    await expect(member.getByText(/^2 members\./)).toBeVisible();
    await expect(member.locator(".intro .eyebrow")).toHaveText("North Dates");
    await expect(member.getByRole("link", { name: "North member (You)", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "North owner Owner", exact: true })).toBeVisible();
    await member.getByRole("link", { name: "North member (You)", exact: true }).click();
    await expect(member.getByRole("heading", { name: "North member", exact: true })).toBeVisible();
    await (await breadcrumbLink(member, "Back to Members")).click();
    await expect(member.getByRole("heading", { name: "Members", level: 1 })).toBeVisible();
    await member.getByRole("link", { name: "Profile", exact: true }).click();
    await expect(member).toHaveURL("/c/north-dates/profile/view");
    await member.getByRole("link", { name: "Edit Profile", exact: true }).click();
    await expect(member).toHaveURL("/c/north-dates/profile");
    await expect(member.getByRole("heading", { name: "Milestones", level: 2 })).toBeVisible();
    await expect(member.locator(".profile-section-heading", { has: member.getByRole("heading", { name: "Milestones", level: 2 }) }).locator(".icon-tile"))
      .toHaveAttribute("data-icon", "trophy");
    await expect(member.getByRole("heading", { name: "Recovery", level: 3 })).toBeVisible();
    const northEditor = new URL(member.url()).pathname;
    const birthdayMonth = member.getByLabel("Birthday month", { exact: true });
    const birthdayDay = member.getByLabel("Birthday day", { exact: true });
    const soberForm = member.getByRole("form", { name: "Sober Date", exact: true });
    const soberDate = soberForm.getByLabel("Sober Date", { exact: true });
    const birthdayForm = member.getByRole("form", { name: "Birthday", exact: true });
    const birthdaySharing = birthdayForm.getByRole("radio", { name: "Only me" });
    const soberSharing = soberForm.getByRole("radio", { name: "Community members" });
    await birthdayForm.getByRole("button", { expanded: false }).first().click();
    await soberForm.getByRole("button", { expanded: false }).first().click();
    await birthdayMonth.selectOption("02");
    await birthdayDay.selectOption("29");
    await expect(birthdaySharing).toBeChecked();
    await birthdayForm.getByRole("radio", { name: "Community members" }).check();
    await birthdayForm.getByRole("button", { name: "Save and share", exact: true }).click();
    await expect(member.getByText("Birthday saved.", { exact: true })).toBeVisible();
    await soberDate.fill("2020-03-06");
    await expect(soberSharing).not.toBeChecked();
    await soberForm.getByRole("button", { name: "Save privately", exact: true }).click();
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
    await soberForm.getByRole("button", { expanded: false }).first().click();
    await soberSharing.check();
    await soberForm.getByRole("button", { name: "Save and share", exact: true }).click();
    await expect(member.getByText("Sober Date saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Sober Date", { exact: true })).toBeVisible();

    await birthdayForm.getByRole("button", { expanded: false }).first().click();
    await birthdayDay.selectOption("28");
    await expect(birthdaySharing).toBeChecked();
    await birthdayForm.getByRole("radio", { name: "Community members" }).check();
    await birthdayForm.getByRole("button", { name: "Save and share", exact: true }).click();
    await expect(birthdayForm.getByRole("button", { expanded: false }).first()).toContainText("February 28");
    await page.reload();
    await expect(page.getByText("February 28", { exact: true })).toBeVisible();
    await birthdayForm.getByRole("button", { expanded: false }).first().click();
    await birthdayDay.selectOption("29");
    await birthdayForm.getByRole("radio", { name: "Community members" }).check();
    await birthdayForm.getByRole("button", { name: "Save and share", exact: true }).click();
    await expect(birthdayForm.getByRole("button", { expanded: false }).first()).toContainText("February 29");

    await page.goto(settingsPath);
    await page.setViewportSize({ width: 390, height: 844 });
    const sharingOptions = inspector.getByLabel("Sharing options", { exact: true });
    const editBirthday = page.getByRole("button", { name: "Edit Birthday", exact: true });
    await editBirthday.press("Enter");
    await expect(inspector.getByLabel("Field name", { exact: true })).toBeFocused();
    await expect(sharingOptions).toHaveValue("selected-or-community");
    await expect(sharingOptions.locator("option:checked")).toHaveText("Only Me, Selected Members, or Community Members");
    await expect(sharingOptions).toHaveAccessibleDescription("Members can choose Only Me, pick specific members, or share with Community Members.");
    await sharingOptions.selectOption({ label: "Only Me" });
    await expect(sharingOptions).toHaveAccessibleDescription("Saving Only Me clears existing sharing choices for this field.");
    await expect(editBirthday).toContainText("Month and day · Only Me, Selected Members, or Community Members");
    await saveInspector(page);
    await expect(editBirthday).toBeFocused();
    await expect(editBirthday).toContainText("Month and day · Only Me");
    await expect(page.getByRole("button", { name: "Edit Sober Date", exact: true })).toContainText("Full date · Only Me, Selected Members, or Community Members");
    await inSampleView(page, async (preview) => {
      await expect(preview.getByRole("form", { name: "Birthday", exact: true })).toContainText("The owner keeps this field private.");
      const sharing = preview.getByRole("form", { name: "Sober Date" }).getByRole("radio");
      await expect(sharing).toHaveCount(3);
      for (const option of await sharing.all()) await expect(option).toBeDisabled();
    }, "form");
    // The tray floats above the tab bar with both buttons in view, and hides nothing the page can scroll or focus.
    await page.getByRole("button", { name: "Move Milestones up", exact: true }).click();
    await page.getByRole("button", { name: "Move Milestones down", exact: true }).click();
    await expectTrayClear(page, 390, 844);
    // Text twice as large on the smallest phone makes the tray taller, and the page keeps that much more room.
    await page.setViewportSize({ width: 320, height: 640 });
    const enlarged = await page.addStyleTag({ content: ":root { font-size: 200% !important; }" });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await expectTrayClear(page, 320, 640);
    await enlarged.evaluate((style) => { if (style instanceof Element) style.remove(); });
    await page.setViewportSize({ width: 390, height: 844 });
    await saveSettings(page);
    // An add menu near the phone navigation opens upward, so every widget stays in view.
    const addToMilestones = page.getByRole("button", { name: "Add widget to Milestones", exact: true });
    const phoneNav = await page.getByRole("navigation", { name: "Community mobile", exact: true }).boundingBox();
    if (!phoneNav) throw new Error("The phone navigation must be laid out.");
    await addToMilestones.evaluate((button, navTop) => window.scrollBy(0, button.getBoundingClientRect().bottom - navTop + 16), phoneNav.y);
    await addToMilestones.click();
    const widgetChoices = page.locator(".date-add-menu-popup button");
    const firstChoice = await widgetChoices.first().boundingBox();
    const lastChoice = await widgetChoices.last().boundingBox();
    if (!firstChoice || !lastChoice) throw new Error("The add menu must be laid out.");
    expect(firstChoice.y).toBeGreaterThanOrEqual(0);
    expect(lastChoice.y + lastChoice.height).toBeLessThanOrEqual(phoneNav.y);
    await page.keyboard.press("Escape");
    // With the on-screen keyboard open, the phone sheet sits above it with the name and the Save button in view.
    await page.getByRole("button", { name: "Edit section Milestones", exact: true }).click();
    const milestonesName = inspector.getByLabel("Section name", { exact: true });
    await expect(milestonesName).toBeFocused();
    await page.evaluate(() => {
      const viewport = window.visualViewport;
      if (!viewport) throw new Error("The browser must report the visual viewport.");
      Object.defineProperty(viewport, "height", { configurable: true, value: 400 });
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect.poll(async () => {
      const sheet = await inspector.boundingBox();
      const name = await milestonesName.boundingBox();
      const save = await inspector.getByRole("button", { name: "Save", exact: true }).boundingBox();
      if (!sheet || !name || !save) return false;
      return sheet.y >= 0 && sheet.y + sheet.height <= 400 && name.y >= sheet.y && name.y + name.height <= save.y && save.y + save.height <= 400;
    }).toBe(true);
    await page.evaluate(() => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      Reflect.deleteProperty(viewport, "height");
      viewport.dispatchEvent(new Event("resize"));
    });
    await page.keyboard.press("Escape");
    await expect(inspector).toHaveCount(0);
    // When a field's sheet scrolls, its actions row reaches the sheet's bottom edge, so no field shows below it.
    await editBirthday.click();
    await expect(inspector.getByLabel("Field name", { exact: true })).toBeFocused();
    await page.evaluate(() => {
      const viewport = window.visualViewport;
      if (!viewport) throw new Error("The browser must report the visual viewport.");
      Object.defineProperty(viewport, "height", { configurable: true, value: 400 });
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect.poll(() => inspector.evaluate((sheet) => {
      const actions = sheet.querySelector(".dialog-actions");
      if (!actions || sheet.scrollHeight <= sheet.clientHeight || sheet.scrollTop + sheet.clientHeight >= sheet.scrollHeight - 1) return "not scrolling";
      return Math.round(sheet.getBoundingClientRect().bottom - actions.getBoundingClientRect().bottom);
    })).toBe(0);
    await page.evaluate(() => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      Reflect.deleteProperty(viewport, "height");
      viewport.dispatchEvent(new Event("resize"));
    });
    await page.keyboard.press("Escape");
    await expect(inspector).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 1600 });
    await page.goto(sharedLink.pathname);
    await expect(page.getByText("Sober Date", { exact: true })).toBeVisible();
    await expect(page.getByText("February 29", { exact: true })).toHaveCount(0);
    await member.reload();
    await birthdayForm.getByRole("button", { expanded: false }).first().click();
    await soberForm.getByRole("button", { expanded: false }).first().click();
    await expect(birthdayDay).toHaveValue("29");
    await expect(birthdaySharing).toHaveCount(0);
    await expect(birthdayForm.getByText("Only me", { exact: true })).toBeVisible();
    await expect(soberSharing).toBeChecked();
    await birthdayDay.selectOption("28");
    await birthdayForm.getByRole("button", { name: /^Save / }).click();
    await expect(member.getByText("Birthday saved.", { exact: true })).toBeVisible();

    await page.goto(settingsPath);
    await page.getByRole("button", { name: "Edit Birthday", exact: true }).click();
    await sharingOptions.selectOption({ label: "Only Me or Community Members" });
    await saveInspector(page);
    await member.reload();
    await birthdayForm.getByRole("button", { expanded: false }).first().click();
    await soberForm.getByRole("button", { expanded: false }).first().click();
    await expect(birthdayMonth).toHaveValue("02");
    await expect(birthdayDay).toHaveValue("28");
    await expect(birthdaySharing).toBeChecked();
    await expect(soberDate).toHaveValue("2020-03-06");
    await page.goto(sharedLink.pathname);
    await expect(page.getByText("Sober Date", { exact: true })).toBeVisible();
    await expect(page.getByText("February 28", { exact: true })).toHaveCount(0);
    await birthdayForm.getByRole("radio", { name: "Community members" }).check();
    await birthdayForm.getByRole("button", { name: /^Save / }).click();
    await expect(member.getByText("Birthday saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("February 28", { exact: true })).toBeVisible();

    await goToYourCommunities(page);
    await createCommunity(page, "South Dates", "South owner");
    await member.goto(await invite(page, memberEmail));
    await join(member, "South Dates", "South member");
    await member.getByRole("link", { name: "Members", exact: true }).click();
    await expect(member.getByText(/^2 members\./)).toBeVisible();
    await expect(member.locator(".intro .eyebrow")).toHaveText("South Dates");
    await expect(member.getByRole("link", { name: "South member (You)", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "South owner Owner", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "North member (You)", exact: true })).toHaveCount(0);
    await member.getByRole("link", { name: "Profile", exact: true }).click();
    await expect(member).toHaveURL("/c/south-dates/profile/view");
    await member.getByRole("link", { name: "Edit Profile", exact: true }).click();
    await expect(member).toHaveURL("/c/south-dates/profile");
    await birthdayForm.getByRole("button", { expanded: false }).first().click();
    await member.getByRole("form", { name: "About Me" }).getByRole("button", { expanded: false }).click();
    await expect(member.getByRole("textbox", { name: "About Me", exact: true })).toBeVisible();
    await expect(birthdayMonth).toHaveValue("");
    const southEditor = new URL(member.url());
    const sharedMembership = sharedLink.pathname.split("/").at(-1);
    if (!sharedMembership) throw new Error("Expected the North member's profile link to contain a membership ID");
    const wrongCommunityProfile = new URL("members/" + sharedMembership, southEditor).pathname;
    await member.goto(wrongCommunityProfile);
    await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await member.goto(northEditor);
    await expect(birthdayMonth).toHaveValue("02");

    await page.goto(settingsPath);
    await page.getByRole("button", { name: "Edit Birthday", exact: true }).click();
    await page.getByRole("button", { name: "Archive Birthday", exact: true }).click();
    await expect(page.getByText(/saved values stay private when restored/i)).toBeVisible();
    await saveSettings(page);
    await member.reload();
    await expect(member.getByRole("heading", { name: "Manage Saved Details", exact: true })).toBeVisible();
    await member.getByRole("button", { name: "Delete Birthday", exact: true }).click();
    await expect(member.getByText("Birthday deleted.", { exact: true })).toBeVisible();
    await expect(member.getByRole("heading", { name: "Manage Saved Details", exact: true })).toBeHidden();
    await page.getByRole("button", { name: "Restore Birthday", exact: true }).click();
    await saveSettings(page);
    await member.reload();
    await birthdayForm.getByRole("button", { expanded: false }).first().click();
    await expect(birthdayMonth).toHaveValue("");
    await expect(birthdayDay).toHaveValue("");

    await signOut(page);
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
