import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, inSampleView, invite, join, saveInspector, signUp } from "./fixtures.js";

const phone = "Mobile phone";
const email = "Contact email";

async function addWidget(page: Page, kind: "phone" | "email", name: string) {
  const addButton = page.getByRole("region", { name: "Widget Toolbox" }).getByRole("button", { name: "Add " + kind, exact: true });
  await expect(addButton).toBeEnabled();
  await addButton.press("Enter");
  const inspector = page.getByRole("dialog");
  await expect(inspector.getByRole("heading", { name: "Add " + (kind === "phone" ? "Phone" : "Email") + " Field", exact: true })).toBeVisible();
  await inspector.getByLabel("Field name", { exact: true }).fill(name);
  await saveInspector(page, "Add field");
}

async function save(page: Page, name: string) {
  await page.getByRole("button", { name: "Save " + name, exact: true }).click();
  await expect(page.getByText(name + " saved.", { exact: true })).toBeVisible();
}

test("members share a phone number and email address only with the audiences they choose", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const contexts = [
    await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] }), await browser.newContext(), await browser.newContext(),
  ];
  try {
    const [a, b, c] = await Promise.all(contexts.map((context) => context.newPage()));
    if (!a || !b || !c) throw new Error("Missing member pages");
    await signUp(page, "contacts-owner@example.test");
    await createCommunity(page, "Contact Circle", "Contact owner");
    const invitations = {
      a: await invite(page, "contacts-a@example.test"),
      b: await invite(page, "contacts-b@example.test"),
      c: await invite(page, "contacts-c@example.test"),
    };
    await page.goto("/c/contact-circle/admin/profile-fields");
    await addWidget(page, "phone", phone);
    await addWidget(page, "email", email);
    await inSampleView(page, async (preview) => {
      await expect(preview.getByText(phone, { exact: true })).toBeVisible();
      await expect(preview.getByText(email, { exact: true })).toBeVisible();
    });

    await signUp(a, "contacts-a@example.test", new URL(invitations.a).pathname);
    await join(a, "Contact Circle", "Ana Contact");
    await signUp(b, "contacts-b@example.test", new URL(invitations.b).pathname);
    await join(b, "Contact Circle", "Ben Bystander");
    await signUp(c, "contacts-c@example.test", new URL(invitations.c).pathname);
    await join(c, "Contact Circle", "Cat Chosen");

    await a.goto("/c/contact-circle/profile");
    const phoneForm = a.getByRole("form", { name: phone, exact: true });
    await expect(phoneForm.getByLabel(phone + " country", { exact: true })).toHaveValue("US");
    await phoneForm.getByLabel(phone, { exact: true }).fill("555");
    await phoneForm.getByRole("button", { name: "Save " + phone, exact: true }).click();
    await expect(phoneForm.getByText("Enter a valid phone number.", { exact: true })).toBeVisible();
    await expect(phoneForm.getByLabel(phone, { exact: true })).toHaveAccessibleDescription(/Enter a valid phone number\./);
    await phoneForm.getByLabel(phone, { exact: true }).fill("(415) 555-0106");
    const phoneVisibility = phoneForm.getByLabel("Who can see " + phone + "?", { exact: true });
    await phoneVisibility.selectOption({ label: "Community Members" });
    const visibilityExplanation = "Every signed-in, active member of Contact Circle can see this phone number.";
    await expect(phoneVisibility).toHaveAccessibleDescription(visibilityExplanation);
    const control = await phoneVisibility.boundingBox();
    const explanation = await phoneForm.getByText(visibilityExplanation, { exact: true }).boundingBox();
    if (!control || !explanation) throw new Error("The visibility control and its explanation must be visible.");
    expect(explanation.y - control.y - control.height).toBeCloseTo(6, 0);
    await save(a, phone);

    const emailForm = a.getByRole("form", { name: email, exact: true });
    await emailForm.getByLabel(email, { exact: true }).fill("Ana@Example.COM");
    await emailForm.getByLabel("Who can see " + email + "?", { exact: true }).selectOption({ label: "Selected Members" });
    await emailForm.getByRole("button", { name: "Choose members", exact: true }).click();
    await emailForm.getByRole("checkbox", { name: "Cat Chosen" }).check();
    await emailForm.getByRole("button", { name: "Done", exact: true }).click();
    await save(a, email);

    await a.getByRole("button", { name: "Copy profile link", exact: true }).click();
    await expect(a.getByText("Profile link copied.", { exact: true })).toBeVisible();
    const link = new URL(await a.evaluate(() => navigator.clipboard.readText())).pathname;

    await b.goto(link);
    await expect(b.getByRole("link", { name: "(415) 555-0106", exact: true })).toHaveAttribute("href", "tel:+14155550106");
    await expect(b.getByText(email, { exact: true })).toHaveCount(0);
    await expect(b.getByText("ana@example.com")).toHaveCount(0);

    await c.setViewportSize({ width: 320, height: 844 });
    await c.goto(link);
    await expect(c.getByRole("link", { name: "(415) 555-0106", exact: true })).toHaveAttribute("href", "tel:+14155550106");
    await expect(c.getByText(email, { exact: true })).toBeVisible();
    await expect(c.getByText(email, { exact: true })).toHaveCSS("font-weight", "600");
    await expect(c.getByRole("link", { name: "Ana@example.com", exact: true })).toHaveAttribute("href", "mailto:Ana@example.com");
    await expect(c.getByText("Shared with selected members", { exact: true })).toBeVisible();
    expect(await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await a.reload();
    await expect(a.getByRole("form", { name: phone, exact: true }).getByLabel(phone, { exact: true })).toHaveValue("(415) 555-0106");
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
