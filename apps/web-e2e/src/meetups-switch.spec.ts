import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunityWithApi, setFeature, signUp } from "./fixtures.js";

const sizes = [
  { name: "320px", viewport: { width: 320, height: 640 }, narrow: true },
  { name: "desktop", viewport: { width: 1280, height: 800 }, narrow: false },
] as const;

/** The Meetups entry in whichever navigation this width shows: a tab on desktop, a tab in the phone bar on a phone. */
function meetupsEntry(page: Page, narrow: boolean) {
  const nav = page.getByRole("navigation", { name: narrow ? "Community mobile" : "Community", exact: true });
  return nav.getByRole("link", { name: "Meetups", exact: true });
}

for (const { name, viewport, narrow } of sizes) {
  test(`an owner turns Meetups off and on, and an old Chat message follows, at ${name}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const tag = narrow ? "narrow" : "wide";
    const title = "Meetups switch " + tag;
    const context = await browser.newContext({ viewport, ...(narrow ? { isMobile: true, hasTouch: true } : {}) });
    try {
      const owner = await context.newPage();
      await signUp(owner, `meetups-switch-${tag}@example.test`);
      const community = await createCommunityWithApi(owner, "Meetups Switch " + tag, "Olive Owner");
      const slug = community.slug;

      // A Meetup shared into Community Chat.
      await owner.goto(`/c/${slug}/home`);
      await expect(meetupsEntry(owner, narrow)).toBeVisible();
      await expect(owner.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
      const created = await owner.request.post(`/api/communities/${community.id}/meetups`, {
        headers: { origin: new URL(owner.url()).origin, "idempotency-key": randomUUID() },
        data: { title, localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Garden gate" },
      });
      expect(created.status()).toBe(201);
      const meetupUrl = `/c/${slug}/meetups/${meetupWriteResultSchema.parse(await created.json()).id}`;
      await owner.goto(meetupUrl);
      await owner.getByRole("button", { name: "Share in Community Chat", exact: true }).click();
      await owner.getByRole("button", { name: "Send", exact: true }).click();
      await expect(owner.getByRole("link", { name: title, exact: true })).toHaveAttribute("href", meetupUrl);

      // Off asks first, and names what members lose.
      await owner.goto(`/c/${slug}/admin/features`);
      await expect(owner.getByRole("heading", { name: "Features", exact: true, level: 1 })).toBeVisible();
      await owner.getByRole("main").getByRole("link", { name: /^Meetups On/ }).click();
      await expect(owner.getByRole("heading", { name: "Meetups", exact: true, level: 1 })).toBeVisible();
      await owner.getByRole("radio", { name: "Off", exact: true }).check();
      await owner.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(owner.getByText("Turn off Meetups?", { exact: true })).toBeVisible();
      await expect(owner.locator(".feature-confirm").getByText(/Nothing is deleted/)).toBeVisible();
      await owner.getByRole("button", { name: "Turn off Meetups", exact: true }).click();
      await expect(owner.getByText("Meetups turned off.", { exact: true })).toBeVisible();

      // The tab, the Home cards, and the old link go.
      await owner.goto(`/c/${slug}/home`);
      await expect(owner.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      await expect(meetupsEntry(owner, narrow)).toHaveCount(0);
      await expect(owner.getByRole("heading", { name: "Next Meetup", exact: true })).toHaveCount(0);
      await expect(owner.getByRole("heading", { name: "Needs Your Reply", exact: true })).toHaveCount(0);
      await owner.goto(meetupUrl);
      await expect(owner.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();

      // Chat keeps the message, with a plain line in place of the card, and the menu stops offering to share one.
      await owner.goto(`/c/${slug}/chat`);
      await expect(owner.getByText("This meetup is no longer available.", { exact: true })).toBeVisible();
      await expect(owner.getByRole("link", { name: title, exact: true })).toHaveCount(0);
      await owner.getByRole("button", { name: "Chat actions", exact: true }).click();
      await expect(owner.getByRole("link", { name: "Share a Discussion", exact: true })).toBeVisible();
      await expect(owner.getByRole("link", { name: "Share a Meetup", exact: true })).toHaveCount(0);
      expect(await owner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

      // On again brings the card back, since nothing was deleted.
      await setFeature(owner, slug, "Meetups", "On");
      await owner.goto(`/c/${slug}/chat`);
      await expect(owner.getByRole("link", { name: title, exact: true })).toHaveAttribute("href", meetupUrl);
      await expect(owner.getByText("This meetup is no longer available.", { exact: true })).toHaveCount(0);
      await owner.goto(`/c/${slug}/home`);
      await expect(meetupsEntry(owner, narrow)).toBeVisible();
    } finally {
      await context.close();
    }
  });
}
