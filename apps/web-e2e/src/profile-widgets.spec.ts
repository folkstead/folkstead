import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, fillChoice, fillLink, fillText, invite, join, signUp } from "./fixtures.js";

const community = "Widget Circle";
const settingsPath = "/c/widget-circle/admin/profile-fields";
const profilePath = "/c/widget-circle/profile";
const noScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const longWord = "W".repeat(120);

test("owners add Text, Link, and single Choice fields and members publish each only after confirming", async ({ page, browser }) => {
  // A long three-session journey: under CI load it can pass the default 45s budget.
  test.setTimeout(150_000);
  const memberContext = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const viewerContext = await browser.newContext();
  try {
    await page.setViewportSize({ width: 1280, height: 1100 });
    const member = await memberContext.newPage();
    const viewer = await viewerContext.newPage();
    for (const other of [member, viewer]) await other.setViewportSize({ width: 1280, height: 1100 });

    await signUp(page, "widgets-owner@example.test");
    await createCommunity(page, community, "Wendy owner");
    const memberInvitation = await invite(page, "widgets-member@example.test");
    const viewerInvitation = await invite(page, "widgets-viewer@example.test");

    // 1. The owner adds each widget. Length and selection are chosen while adding and fixed afterwards.
    await page.goto(settingsPath);
    const toolbox = page.getByRole("region", { name: "Widget Toolbox" });
    const inspector = page.getByRole("dialog");
    await expect(toolbox.getByRole("button", { name: /^Add (date|text|link|choice)$/ })).toHaveText([/Date/, /Text/, /Link/, /Choice/]);

    await toolbox.getByRole("button", { name: "Add text", exact: true }).press("Enter");
    await expect(inspector.getByLabel("Length", { exact: true }).locator("option")).toHaveText([
      "Short — up to 100 characters", "Multiline — up to 1,000 characters",
    ]);
    await expect(inspector.getByText("Length is fixed when you add the field.", { exact: true })).toBeVisible();
    await expect(inspector.getByLabel("Sharing options", { exact: true })).toHaveCount(0);
    await expect(inspector.getByText("Community Visible", { exact: true })).toBeVisible();
    await fillText(page, "Home town", "short");
    await expect(inspector).toHaveCount(0);
    await page.getByRole("button", { name: "Edit Home town", exact: true }).click();
    await expect(inspector.getByRole("heading", { name: "Text Field", exact: true })).toBeVisible();
    await expect(inspector.getByText("Short · Length fixed", { exact: true })).toBeVisible();
    await expect(inspector.getByLabel("Length", { exact: true })).toHaveCount(0);
    await inspector.getByRole("button", { name: "Discard", exact: true }).click();

    await toolbox.getByRole("button", { name: "Add text", exact: true }).press("Enter");
    await fillText(page, "About me", "multiline");
    await expect(inspector).toHaveCount(0);
    await page.getByRole("button", { name: "Edit About me", exact: true }).click();
    await expect(inspector.getByText("Multiline · Length fixed", { exact: true })).toBeVisible();
    await inspector.getByRole("button", { name: "Discard", exact: true }).click();

    await toolbox.getByRole("button", { name: "Add link", exact: true }).press("Enter");
    await expect(inspector.getByText(/^Members enter an https link\./)).toBeVisible();
    await fillLink(page, "Personal blog");
    await expect(inspector).toHaveCount(0);
    await page.getByRole("button", { name: "Edit Personal blog", exact: true }).click();
    await expect(inspector.getByRole("heading", { name: "Link Field", exact: true })).toBeVisible();
    await expect(inspector.getByText("Community Visible · Sharing fixed", { exact: true })).toBeVisible();
    await inspector.getByRole("button", { name: "Discard", exact: true }).click();

    await toolbox.getByRole("button", { name: "Add choice", exact: true }).press("Enter");
    await expect(inspector.getByLabel("Selection", { exact: true }).locator("option")).toHaveText([
      "Multiple — members pick any", "Single — members pick one",
    ]);
    await expect(inspector.getByText("Selection is fixed when you add the field.", { exact: true })).toBeVisible();
    await fillChoice(page, "Preferred contact", ["Chat", "Phone", "Email"], "single");
    await expect(inspector).toHaveCount(0);
    await page.getByRole("button", { name: "Edit Preferred contact", exact: true }).click();
    await expect(inspector.getByText("Single selection · Selection fixed", { exact: true })).toBeVisible();
    await expect(inspector.getByText(/^Members pick one\./)).toBeVisible();
    await expect(inspector.getByLabel("Selection", { exact: true })).toHaveCount(0);
    await inspector.getByRole("button", { name: "Discard", exact: true }).click();

    for (const [name, detail] of [
      ["Home town", "Short text · Community Visible"], ["About me", "Multiline text · Community Visible"],
      ["Personal blog", "Link · Community Visible"], ["Preferred contact", "Single choice · Community Visible"],
    ] as const) {
      await expect(page.getByRole("button", { name: "Edit " + name, exact: true })).toContainText(detail);
    }

    await signUp(member, "widgets-member@example.test", new URL(memberInvitation).pathname);
    await join(member, community, "Mia Member");
    await signUp(viewer, "widgets-viewer@example.test", new URL(viewerInvitation).pathname);
    await join(viewer, community, "Vic Viewer");

    // 2. The member fills each field. Nothing is shown until the save carries the confirmation.
    const writes: string[] = [];
    member.on("request", (request) => {
      if (request.method() === "PUT" && request.url().includes("/profile-dates/me/")) writes.push(request.url());
    });
    await member.goto(profilePath);
    const formOf = (name: string) => member.getByRole("form", { name, exact: true });
    const save = async (name: string, message: string) => {
      await formOf(name).getByRole("button", { name: /^Save / }).click();
      await expect(member.getByText(message, { exact: true })).toBeVisible();
    };

    // Saving a different field must leave this unconfirmed draft in place.
    const about = formOf("About me");
    await about.getByRole("button", { expanded: false }).first().click();
    const aboutBox = about.getByRole("textbox", { name: "About me", exact: true });
    await aboutBox.fill("Still editing");
    await member.getByRole("link", { name: "View profile", exact: true }).click();
    await member.getByRole("dialog").getByRole("button", { name: "Keep editing" }).click();
    await expect(aboutBox).toHaveValue("Still editing");
    const town = formOf("Home town");
    await town.getByRole("button", { expanded: false }).first().click();
    await expect(town.getByRole("textbox", { name: "Home town", exact: true })).toHaveAttribute("maxlength", "100");
    await expect(town.getByRole("radio", { name: "Community members", exact: true })).toBeDisabled();
    await town.getByRole("textbox", { name: "Home town", exact: true }).fill("Springfield");
    await expect(town.getByText("11 / 100", { exact: true })).toBeVisible();
    await town.getByRole("radio", { name: "Community members", exact: true }).check();
    await save("Home town", "Home town saved and shown on your profile.");
    await expect(town.getByText("Saved · Community members", { exact: true })).toBeVisible();

    await expect(aboutBox).toHaveValue("Still editing");
    await expect(about.getByText("Unsaved → Only me")).toBeVisible();
    expect(writes).toHaveLength(1);
    await expect(aboutBox).toHaveAttribute("maxlength", "1000");
    await aboutBox.fill("First line\nSecond line");
    await expect(about.getByText("22 / 1,000", { exact: true })).toBeVisible();
    await about.getByRole("radio", { name: "Community members", exact: true }).check();
    await save("About me", "About me saved and shown on your profile.");

    const website = formOf("Personal blog");
    await website.getByRole("button", { expanded: false }).first().click();
    const websiteBox = website.getByRole("textbox", { name: "Personal blog", exact: true });
    await websiteBox.fill("http://example.test");
    const before = writes.length;
    await website.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(website.getByRole("alert")).toHaveText("Use a link that starts with https://.");
    expect(writes).toHaveLength(before);
    await websiteBox.fill("www.example.com/me");
    await expect(website.getByRole("alert")).toHaveCount(0);
    await website.getByRole("radio", { name: "Community members", exact: true }).check();
    await save("Personal blog", "Personal blog saved and shown on your profile.");
    await website.getByRole("button", { expanded: false }).first().click();
    await expect(websiteBox).toHaveValue("https://www.example.com/me");

    const contact = formOf("Preferred contact");
    await contact.getByRole("button", { expanded: false }).first().click();
    await expect(contact.getByRole("group", { name: "Preferred contact" }).getByRole("radio")).toHaveCount(3);
    await contact.getByRole("radio", { name: "Chat", exact: true }).check();
    await contact.getByRole("radio", { name: "Phone", exact: true }).check();
    await expect(contact.getByRole("radio", { name: "Chat", exact: true })).not.toBeChecked();
    await contact.getByRole("radio", { name: "Community members", exact: true }).check();
    await save("Preferred contact", "Preferred contact saved and shown on your profile.");

    // 3. Editing without confirming again saves a private draft.
    await town.getByRole("button", { expanded: false }).first().click();
    await town.getByRole("textbox", { name: "Home town", exact: true }).fill("Shelbyville");
    await expect(town.getByRole("radio", { name: "Community members", exact: true })).not.toBeChecked();
    await expect(town.getByText("Saving privately hides the old value from Community members. Choose an audience again to share the edit.", { exact: true })).toBeVisible();
    await save("Home town", "Home town saved as a draft.");
    await expect(town.getByText("Saved · Only me", { exact: true })).toBeVisible();

    // 4. The viewer sees only what was confirmed, with line breaks kept and the link opening safely.
    await member.getByRole("button", { name: "Copy profile link", exact: true }).click();
    await expect(member.getByText("Profile link copied.", { exact: true })).toBeVisible();
    const link = new URL(await member.evaluate(() => navigator.clipboard.readText())).pathname;
    await viewer.goto(link);
    await expect(viewer.getByRole("heading", { name: "Mia Member", level: 1 })).toBeVisible();
    const aboutValue = viewer.locator(".profile-facts .profile-text");
    await expect(aboutValue).toHaveCount(1);
    await expect(aboutValue).toHaveText("First line\nSecond line");
    expect(await aboutValue.evaluate((node) => node.textContent)).toBe("First line\nSecond line");
    await expect(aboutValue).toHaveCSS("white-space", "pre-wrap");
    const anchor = viewer.getByRole("link", { name: "example.com", exact: true });
    await expect(anchor).toHaveAttribute("href", "https://www.example.com/me");
    await expect(anchor).toHaveAttribute("target", "_blank");
    await expect(anchor).toHaveAttribute("rel", "noopener noreferrer nofollow");
    await expect(viewer.locator(".profile-facts > div").filter({ hasText: "Preferred contact" })).toContainText("Phone");
    await expect(viewer.locator(".profile-facts dt")).toHaveText(["About me", "Personal blog", "Preferred contact"]);
    await expect(viewer.getByText("Home town", { exact: true })).toHaveCount(0);

    // 5. On a phone a long unbroken word wraps, and neither the profile nor the settings scroll sideways.
    await about.getByRole("button", { expanded: false }).first().click();
    await aboutBox.fill("First line\nSecond line\n" + longWord);
    await about.getByRole("radio", { name: "Community members", exact: true }).check();
    await save("About me", "About me saved and shown on your profile.");
    await viewer.setViewportSize({ width: 390, height: 844 });
    await viewer.reload();
    await expect(viewer.getByRole("heading", { name: "Mia Member", level: 1 })).toBeVisible();
    await expect(viewer.locator(".profile-facts .profile-text")).toContainText(longWord);
    expect(await noScroll(viewer)).toBe(true);

    await member.setViewportSize({ width: 390, height: 844 });
    await member.goto(profilePath);
    await expect(formOf("About me")).toBeVisible();
    await member.getByRole("button", { name: "More actions" }).click();
    await member.getByRole("dialog", { name: "Profile Actions" }).getByRole("button", { name: "Refresh" }).click();
    await expect(member.getByRole("dialog")).toHaveCount(0);
    await formOf("About me").getByRole("button", { expanded: false }).click();
    await aboutBox.fill("Discard this draft");
    await expect(about.getByRole("button", { name: "Save and hide" })).toBeEnabled();
    await about.getByRole("button", { name: "Discard" }).click();
    await expect(about.getByRole("button", { expanded: false })).toBeFocused();
    await expect(about).toContainText(longWord);
    expect(await noScroll(member)).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(settingsPath);
    await expect(page.getByRole("button", { name: "Edit Preferred contact", exact: true })).toBeVisible();
    expect(await noScroll(page)).toBe(true);
    await page.getByRole("button", { name: "Edit About me", exact: true }).click();
    await expect(inspector.getByText("Multiline · Length fixed", { exact: true })).toBeVisible();
    expect(await noScroll(page)).toBe(true);
    await inspector.getByRole("button", { name: "Discard", exact: true }).click();

  } finally {
    await memberContext.close();
    await viewerContext.close();
  }
});
