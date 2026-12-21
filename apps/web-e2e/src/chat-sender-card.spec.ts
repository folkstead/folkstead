import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, invite, join, saveInspector, signUp } from "./fixtures.js";

const phone = "Mobile phone";

async function openChat(page: Page) {
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
}

test("a member opens another member's card from Community Chat and follows it to their profile", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const contexts = [
    await browser.newContext({ viewport: { width: 1280, height: 800 } }),
    await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
  ];
  try {
    const [a, b] = await Promise.all(contexts.map((context) => context.newPage()));
    if (!a || !b) throw new Error("Missing member pages");
    await signUp(page, "card-owner@example.test");
    await createCommunity(page, "Card Circle", "Card owner");
    const invitations = { a: await invite(page, "card-a@example.test"), b: await invite(page, "card-b@example.test") };
    await page.goto("/c/card-circle/admin/profile-fields");
    await page.getByRole("region", { name: "Widget Toolbox" }).getByRole("button", { name: "Add phone", exact: true }).press("Enter");
    const inspector = page.getByRole("dialog");
    await inspector.getByLabel("Field name", { exact: true }).fill(phone);
    await saveInspector(page, "Add field");

    await signUp(a, "card-a@example.test", new URL(invitations.a).pathname);
    await join(a, "Card Circle", "Ana Author");
    await signUp(b, "card-b@example.test", new URL(invitations.b).pathname);
    await join(b, "Card Circle", "Ben Reader");

    await a.goto("/c/card-circle/profile");
    const form = a.getByRole("form", { name: phone, exact: true });
    await form.getByRole("button", { expanded: false }).first().click();
    await form.getByLabel(phone, { exact: true }).fill("(415) 555-0106");
    await form.getByRole("radio", { name: "Community members", exact: true }).check();
    await form.getByRole("button", { name: "Save and share", exact: true }).click();
    await expect(a.getByText(phone + " saved.", { exact: true })).toBeVisible();

    await openChat(a);
    await a.getByLabel("Message", { exact: true }).fill("Hello from Ana");
    await a.getByRole("button", { name: "Send", exact: true }).click();
    // Your own messages have no profile button.
    await expect(a.getByText("Hello from Ana", { exact: true })).toBeVisible();
    await expect(a.getByRole("button", { name: /^View profile for/ })).toHaveCount(0);

    await openChat(b);
    const trigger = b.getByRole("button", { name: "View profile for Ana Author", exact: true });
    expect((await trigger.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await trigger.click();
    const card = b.getByRole("dialog", { name: "Ana Author", exact: true });
    await expect(card).toBeVisible();
    await expect(card.getByText(phone, { exact: true })).toBeVisible();
    await expect(card.getByRole("link", { name: "(415) 555-0106", exact: true })).toHaveAttribute("href", "tel:+14155550106");
    expect(await b.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const box = await card.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 390).toBe(true);

    await b.keyboard.press("Escape");
    await expect(card).toBeHidden();
    await expect(trigger).toBeFocused();

    await trigger.click();
    await card.getByRole("link", { name: "View full profile", exact: true }).click();
    await expect(b).toHaveURL(/\/c\/card-circle\/members\/[0-9a-f-]+$/);
    await expect(b.getByRole("heading", { name: "Ana Author", level: 1 })).toBeVisible();
    await expect(b.getByRole("link", { name: "(415) 555-0106", exact: true })).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
