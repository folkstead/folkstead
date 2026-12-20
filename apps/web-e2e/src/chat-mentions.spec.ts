import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

async function openChat(page: Page) {
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
}

const suggestions = (page: Page) => page.getByRole("listbox", { name: "Mention suggestions", exact: true });

test("members mention each other and the owner mentions everyone in Community Chat and Discussions", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const contexts = [
    await browser.newContext({ viewport: { width: 1280, height: 800 } }),
    await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
  ];
  try {
    const [a, b] = await Promise.all(contexts.map((context) => context.newPage()));
    if (!a || !b) throw new Error("Missing member pages");
    for (const each of [page, a, b]) each.setDefaultTimeout(15_000);
    await signUp(page, "mention-owner@example.test");
    await createCommunity(page, "Mention Circle", "Mia Owner");
    const invitations = { a: await invite(page, "mention-a@example.test"), b: await invite(page, "mention-b@example.test") };
    await signUp(a, "mention-a@example.test", new URL(invitations.a).pathname);
    await join(a, "Mention Circle", "Ana Author");
    await signUp(b, "mention-b@example.test", new URL(invitations.b).pathname);
    await join(b, "Mention Circle", "Ben Reader");

    // A member picks a suggestion with the keyboard and sends.
    await openChat(a);
    const composer = a.getByLabel("Message", { exact: true });
    await composer.fill("Hi @be");
    await expect(suggestions(a)).toBeVisible();
    await expect(a.getByRole("option")).toHaveText(["Ben Reader"]);
    await expect(composer).toHaveAttribute("aria-autocomplete", "list");
    await expect(composer).toHaveAttribute("aria-activedescendant", /.+/);
    await a.keyboard.press("Enter");
    await expect(suggestions(a)).toBeHidden();
    await expect(composer).toHaveValue("Hi @Ben Reader ");
    // Enter chose the member; it did not send.
    await expect(a.locator("article.chat-message", { hasText: "Hi @" })).toHaveCount(0);
    await a.keyboard.type("welcome");
    await a.keyboard.press("Enter");
    const sent = a.locator("article.chat-message", { hasText: "welcome" });
    await expect(sent.locator(".message-mention")).toHaveText("@Ben Reader");
    // The author is not told they were mentioned.
    await expect(sent).not.toHaveAttribute("data-mentions-you", /.*/);
    await expect(sent).not.toContainText("Mentions you");

    // The mentioned member sees the name and the highlight.
    await openChat(b);
    const received = b.locator("article.chat-message", { hasText: "welcome" });
    await expect(received.locator(".message-mention")).toHaveText("@Ben Reader");
    await expect(received).toHaveAttribute("data-mentions-you", "true");
    await expect(received).toContainText("Mentions you");

    // A member is never offered Everyone.
    await composer.fill("@e");
    await expect(suggestions(a)).toBeVisible();
    await expect(a.getByRole("option", { name: "Ben Reader", exact: true })).toBeVisible();
    await expect(a.getByRole("option", { name: "Everyone", exact: true })).toHaveCount(0);
    // Escape closes only the list.
    await a.keyboard.press("Escape");
    await expect(suggestions(a)).toBeHidden();
    await expect(composer).toHaveValue("@e");

    // The owner mentions everyone from the first option.
    await openChat(page);
    const ownerComposer = page.getByLabel("Message", { exact: true });
    await ownerComposer.fill("@ev");
    await expect(page.getByRole("option")).toHaveText(["Everyone"]);
    await page.keyboard.press("Enter");
    await expect(ownerComposer).toHaveValue("@everyone ");
    await page.keyboard.type("dinner at six");
    await page.keyboard.press("Enter");
    await expect(page.locator("article.chat-message", { hasText: "dinner at six" }).locator(".message-mention")).toHaveText("@everyone");

    await b.reload();
    const everyone = b.locator("article.chat-message", { hasText: "dinner at six" });
    await expect(everyone).toHaveAttribute("data-mentions-you", "true");
    await expect(everyone).toContainText("Mentions you");
    // The owner's own message carries no highlight.
    await expect(page.locator("article.chat-message", { hasText: "dinner at six" })).not.toHaveAttribute("data-mentions-you", /.*/);

    // At phone width the list fits the screen without sideways scrolling.
    await b.getByLabel("Message", { exact: true }).fill("@");
    await expect(suggestions(b)).toBeVisible();
    await expect(b.getByRole("option")).toHaveText(["Ana Author", "Mia Owner"]);
    const box = await suggestions(b).boundingBox();
    expect(box).not.toBeNull();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 390).toBe(true);
    expect(await b.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const option = await b.getByRole("option", { name: "Ana Author", exact: true }).boundingBox();
    expect(option?.height ?? 0).toBeGreaterThanOrEqual(44);
    await b.getByRole("option", { name: "Ana Author", exact: true }).click();
    await expect(b.getByLabel("Message", { exact: true })).toHaveValue("@Ana Author ");

    // Discussions suggest members, never Everyone, and show the highlight.
    await a.getByRole("link", { name: "Discussions", exact: true }).click();
    await a.getByLabel("Topic", { exact: true }).fill("Potluck plans");
    const body = a.getByLabel("Your message", { exact: true });
    await body.fill("Who brings the bread, @be");
    await expect(a.getByRole("option")).toHaveText(["Ben Reader"]);
    await a.keyboard.press("Tab");
    await expect(body).toHaveValue("Who brings the bread, @Ben Reader ");
    await a.getByRole("button", { name: "Post discussion" }).click();
    await a.getByRole("link", { name: "Potluck plans", exact: true }).click();
    await expect(a.getByRole("heading", { name: "Potluck plans", exact: true })).toBeVisible();

    await b.goto("/c/mention-circle/conversations");
    await b.getByRole("link", { name: "Potluck plans", exact: true }).click();
    const post = b.locator("article.post");
    await expect(post.locator(".message-mention")).toHaveText("@Ben Reader");
    await expect(post).toHaveAttribute("data-mentions-you", "true");
    await expect(post).toContainText("Mentions you");
    const reply = b.getByLabel("Reply to this discussion");
    await reply.fill("Thanks, @ana");
    await b.getByRole("option", { name: "Ana Author", exact: true }).click();
    await expect(reply).toHaveValue("Thanks, @Ana Author ");

    // The owner cannot mention everyone in a Discussion: the draft stays with the reason beside it.
    await page.getByRole("link", { name: "Discussions", exact: true }).click();
    await page.getByLabel("Topic", { exact: true }).fill("Announcement attempt");
    const ownerBody = page.getByLabel("Your message", { exact: true });
    await ownerBody.fill("@e");
    await expect(page.getByRole("option", { name: "Ben Reader", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: "Everyone", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await ownerBody.fill("Hello @everyone");
    await page.getByRole("button", { name: "Post discussion" }).click();
    await expect(page.getByText("Only the owner and admins can mention everyone in Community Chat and Announcements.", { exact: true })).toBeVisible();
    await expect(ownerBody).toHaveValue("Hello @everyone");
    await expect(page.getByLabel("Topic", { exact: true })).toHaveValue("Announcement attempt");
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
