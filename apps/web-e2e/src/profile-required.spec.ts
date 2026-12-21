import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, inSampleView, invite, join, saveInspector, signUp } from "./fixtures.js";

const community = "Required Circle";
const slug = "required-circle";
const phone = "Mobile phone";
const town = "Home town";

async function addRequired(page: Page, kind: "phone" | "text", name: string) {
  const add = page.getByRole("region", { name: "Widget Toolbox" }).getByRole("button", { name: "Add " + kind, exact: true });
  // The inspector closes before the settings refresh re-enables the toolbox.
  await expect(add).toBeEnabled();
  await add.press("Enter");
  const inspector = page.getByRole("dialog");
  await expect(inspector.getByRole("heading", { name: "Add " + (kind === "phone" ? "Phone" : "Text") + " Field", exact: true })).toBeVisible();
  await inspector.getByLabel("Field name", { exact: true }).fill(name);
  await inspector.getByLabel("Required", { exact: true }).check();
  await saveInspector(page, "Add field");
}

async function ownerCount(page: Page, text: string) {
  await page.goto("/c/" + slug + "/admin/profile-fields");
  await page.getByRole("button", { name: "Edit " + phone, exact: true }).click();
  const inspector = page.getByRole("dialog");
  await expect(inspector.getByLabel("Required", { exact: true })).toBeChecked();
  await expect(inspector.getByText(text, { exact: true })).toBeVisible();
}

test("members are nudged to complete required fields without being blocked", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const contexts = [await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] }), await browser.newContext()];
  try {
    const [a, b] = await Promise.all(contexts.map((context) => context.newPage()));
    if (!a || !b) throw new Error("Missing member pages");
    await signUp(page, "required-owner@example.test");
    await createCommunity(page, community, "Required owner");
    const invitations = { a: await invite(page, "required-a@example.test"), b: await invite(page, "required-b@example.test") };

    await page.goto("/c/" + slug + "/admin/profile-fields");
    await addRequired(page, "phone", phone);
    await addRequired(page, "text", town);
    await inSampleView(page, async (preview) => {
      await expect(preview.getByRole("group", { name: "Required profile fields", exact: true })).toBeVisible();
      await expect(preview.getByRole("form", { name: phone, exact: true })).toContainText("Required");
      await expect(preview.getByRole("textbox", { name: town, exact: true })).toBeDisabled();
    }, "form");

    await signUp(a, "required-a@example.test", new URL(invitations.a).pathname);
    await join(a, community, "Ana Required");
    await signUp(b, "required-b@example.test", new URL(invitations.b).pathname);
    await join(b, community, "Ben Bystander");

    // The Home card asks, can be dismissed, and stays dismissed after a reload.
    const card = a.getByRole("heading", { name: "Complete Your Profile", exact: true });
    await expect(card).toBeVisible();
    await expect(a.getByText(phone + " and " + town, { exact: false })).toBeVisible();
    await a.getByRole("button", { name: "Not now", exact: true }).click();
    await expect(card).toHaveCount(0);
    await a.reload();
    await expect(a.getByText(/Good (?:morning|afternoon|evening), Ana Required$/)).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(b.getByRole("heading", { name: "Complete Your Profile", exact: true })).toBeVisible();

    // Edit Profile prompts persistently and labels each required field; saving one field never needs the others.
    await a.goto("/c/" + slug + "/profile");
    const prompt = a.getByRole("group", { name: "Required profile fields", exact: true });
    await expect(prompt).toContainText(phone + " and " + town);
    await expect(a.getByRole("form", { name: phone, exact: true })).toContainText("Required");
    await expect(a.getByRole("form", { name: town, exact: true })).toContainText("Required");
    await a.getByRole("button", { name: "Copy profile link", exact: true }).click();
    await expect(a.getByText("Profile link copied.", { exact: true })).toBeVisible();
    const link = new URL(await a.evaluate(() => navigator.clipboard.readText())).pathname;

    // The self view prompts even after the Home card was dismissed, and opens the editor directly.
    const view = "/c/" + slug + "/profile/view";
    await a.goto(view);
    await expect(a.getByRole("heading", { name: "Ana Required", level: 1 })).toBeVisible();
    await prompt.getByRole("link", { name: "Edit Profile", exact: true }).click();
    await expect(a).toHaveURL(new RegExp("/c/" + slug + "/profile$"));
    const phoneForm = a.getByRole("form", { name: phone, exact: true });
    await prompt.getByRole("button", { name: "Add " + phone, exact: true }).click();
    await phoneForm.getByLabel(phone, { exact: true }).fill("(415) 555-0106");
    await phoneForm.getByRole("button", { name: "Save privately", exact: true }).click();
    await expect(a.getByText(phone + " saved.", { exact: true })).toBeVisible();
    await expect(prompt).toContainText(town);
    await expect(prompt).not.toContainText(phone);
    const townForm = a.getByRole("form", { name: town, exact: true });
    await prompt.getByRole("button", { name: "Add " + town, exact: true }).click();
    await townForm.getByRole("textbox", { name: town, exact: true }).fill("Springfield");
    await townForm.getByRole("radio", { name: "Community members" }).check();
    await townForm.getByRole("button", { name: "Save and share", exact: true }).click();
    await expect(a.getByText(town + " saved and shown on your profile.", { exact: true })).toBeVisible();
    await expect(prompt).toHaveCount(0);

    await a.goto(view);
    await expect(a.getByRole("group", { name: "Required profile fields", exact: true })).toHaveCount(0);
    await expect(a.getByText("Springfield", { exact: true })).toBeVisible();
    await expect(a.getByText("555-0106")).toHaveCount(0);

    // Another member sees only what each field's sharing allows: the phone stayed Only Me.
    await b.goto(link);
    await expect(b.getByText("Springfield", { exact: true })).toBeVisible();
    await expect(b.getByText(phone, { exact: true })).toHaveCount(0);
    await expect(b.getByText("555-0106")).toHaveCount(0);

    // The owner sees only a count, which drops as members complete the field.
    await ownerCount(page, "2 members haven’t completed this.");
    await expect(page.getByText("Ana Required")).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
