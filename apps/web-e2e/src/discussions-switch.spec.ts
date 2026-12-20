import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunityWithApi, post, signUp } from "./fixtures.js";

const sizes = [
  { name: "320px", viewport: { width: 320, height: 640 }, narrow: true },
  { name: "desktop", viewport: { width: 1280, height: 800 }, narrow: false },
] as const;

/** The Discussions entry in whichever navigation this width shows: a tab on desktop, an entry under More on a phone. */
async function discussionsEntry(page: Page, narrow: boolean) {
  if (!narrow) return page.getByRole("navigation", { name: "Community", exact: true }).getByRole("link", { name: "Discussions", exact: true });
  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  const more = nav.getByRole("button", { name: "More", exact: true });
  if (await more.getAttribute("aria-expanded") !== "true") await more.click();
  return nav.getByRole("link", { name: "Discussions", exact: true });
}

for (const { name, viewport, narrow } of sizes) {
  test(`an owner turns Discussions off and on, and an old Chat message follows, at ${name}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const tag = narrow ? "narrow" : "wide";
    const title = "Discussions switch " + tag;
    const context = await browser.newContext({ viewport, ...(narrow ? { isMobile: true, hasTouch: true } : {}) });
    try {
      const owner = await context.newPage();
      await signUp(owner, `discussions-switch-${tag}@example.test`);
      const community = await createCommunityWithApi(owner, "Discussions Switch " + tag, "Olive Owner");
      const slug = community.slug;

      // A discussion shared into Community Chat.
      await owner.goto(`/c/${slug}/home`);
      await expect(await discussionsEntry(owner, narrow)).toBeVisible();
      await expect(owner.getByRole("link", { name: "Go to Discussions" })).toHaveCount(0);
      await post(owner, title, "Which weekend suits everyone?");
      const topicUrl = new URL(owner.url()).pathname;
      await owner.getByRole("button", { name: "Share in Community Chat", exact: true }).click();
      await owner.getByRole("button", { name: "Send", exact: true }).click();
      await expect(owner.getByRole("link", { name: title, exact: true })).toHaveAttribute("href", topicUrl);

      // Off asks first, and names what members lose.
      await owner.goto(`/c/${slug}/admin/features`);
      await expect(owner.getByRole("heading", { name: "Features", exact: true, level: 1 })).toBeVisible();
      await owner.getByRole("main").getByRole("link", { name: /^Discussions On/ }).click();
      await expect(owner.getByRole("heading", { name: "Discussions", exact: true, level: 1 })).toBeVisible();
      await owner.getByRole("radio", { name: "Off", exact: true }).check();
      await owner.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(owner.getByText("Turn off Discussions?", { exact: true })).toBeVisible();
      await expect(owner.locator(".feature-confirm").getByText(/Nothing is deleted/)).toBeVisible();
      await owner.getByRole("button", { name: "Turn off Discussions", exact: true }).click();
      await expect(owner.getByText("Discussions turned off.", { exact: true })).toBeVisible();

      // The tab, the Home action, and both old links go.
      await owner.goto(`/c/${slug}/home`);
      await expect(owner.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      await expect(await discussionsEntry(owner, narrow)).toHaveCount(0);
      await expect(owner.getByRole("link", { name: "Go to Discussions" })).toHaveCount(0);
      await owner.goto(topicUrl);
      await expect(owner.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
      await owner.goto(`/c/${slug}/conversations`);
      await expect(owner.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();

      // Chat keeps the message, with a plain line in place of the card, and the menu stops offering to share one.
      await owner.goto(`/c/${slug}/chat`);
      await expect(owner.getByText("This discussion is no longer available.", { exact: true })).toBeVisible();
      await expect(owner.getByRole("link", { name: title, exact: true })).toHaveCount(0);
      await owner.getByRole("button", { name: "Chat actions", exact: true }).click();
      await expect(owner.getByRole("link", { name: "Share a Meetup", exact: true })).toBeVisible();
      await expect(owner.getByRole("link", { name: "Share a Discussion", exact: true })).toHaveCount(0);
      expect(await owner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

      // On again brings the link back, since nothing was deleted.
      await owner.goto(`/c/${slug}/admin/features/discussions`);
      await owner.getByRole("radio", { name: "On", exact: true }).check();
      await owner.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(owner.getByText("Discussions turned on.", { exact: true })).toBeVisible();
      await owner.goto(`/c/${slug}/chat`);
      await expect(owner.getByRole("link", { name: title, exact: true })).toHaveAttribute("href", topicUrl);
      await expect(owner.getByText("This discussion is no longer available.", { exact: true })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
}
