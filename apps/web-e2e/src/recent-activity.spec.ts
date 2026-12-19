import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";

for (const width of [320, 390]) {
  test(`Home lists recent activity below personal priorities, and stays calm in a quiet community, at ${width}px`, async ({ page, browser }) => {
    await page.setViewportSize({ width, height: 844 });
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    try {
      const member = await context.newPage();
      const email = `recent-activity-member-${width}@example.test`;
      await signUp(page, `recent-activity-owner-${width}@example.test`);
      const busy = await createCommunityWithApi(page, "Recent Garden " + width, "Olive Organizer");
      const quiet = await createCommunityWithApi(page, "Quiet Garden " + width, "Olive Organizer");
      const [invitation] = await Promise.all([inviteWithApi(page, busy.id, email), signUp(member, email)]);
      const activity = (target: Page) => target.getByRole("region", { name: "Recent Activity", exact: true });
      const fits = (target: Page) => target.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth);

      await page.goto(`/c/${quiet.slug}/home`);
      await expect(activity(page).getByRole("heading", { name: "No recent activity", exact: true })).toBeVisible();
      for (const [name, path] of [["Go to Meetups", "meetups"], ["Go to Chat", "chat"], ["Go to Announcements", "chat/announcements"]] as const) {
        const link = activity(page).getByRole("link", { name, exact: true });
        await expect(link).toHaveAttribute("href", `/c/${quiet.slug}/${path}`);
        expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
      expect(await fits(page)).toBe(true);

      const origin = new URL(page.url()).origin;
      const send = async (path: string, data: object) => {
        const response = await page.request.post(`/api/communities/${busy.id}/${path}`, { headers: { origin, "idempotency-key": randomUUID() }, data });
        expect(response.status(), await response.text()).toBe(201);
        return response;
      };
      const title = "A long evening of seed swapping, soup, and stories for every neighbor who can make it";
      const proposed = meetupWriteResultSchema.parse(await (await send("meetups", {
        title, localStart: "2040-01-15T10:00", planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Garden gate",
      })).json());
      await joinWithApi(member, invitation, "Alex Member");
      await send("activity-ideas", { title: "Sketch together", description: "Bring a notebook." });
      await send("chat/announcements/messages", { body: "**Gate code** changes on https://example.test/" + "long-path-".repeat(8) });

      await member.goto(`/c/${busy.slug}/home`);
      const rows = activity(member).getByRole("listitem");
      await expect(rows).toHaveCount(4);
      await expect(rows.nth(0)).toContainText("Olive Organizer posted an announcement");
      await expect(rows.nth(0)).toContainText("Gate code changes on");
      await expect(rows.nth(1)).toContainText("Sketch together");
      await expect(rows.nth(2)).toContainText("Alex Member joined");
      await expect(rows.nth(3)).toContainText(title);
      for (const link of await activity(member).getByRole("link").all()) {
        expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
      expect(await fits(member)).toBe(true);

      const top = async (name: string) => (await member.getByRole("region", { name, exact: true }).boundingBox())?.y ?? Number.NaN;
      const recent = await top("Recent Activity");
      for (const name of ["Next Meetup", "Quick Invites", "Needs Your Reply", "Announcements & Chat"]) expect(await top(name)).toBeLessThan(recent);

      await rows.nth(3).getByRole("link").click();
      await expect(member).toHaveURL(new RegExp(`/c/${busy.slug}/meetups/${proposed.id}$`));
      await member.goBack();
      await rows.nth(2).getByRole("link").click();
      await expect(member).toHaveURL(new RegExp(`/c/${busy.slug}/members/[\\w-]+$`));
      await member.goBack();
      await rows.nth(1).getByRole("link").click();
      await expect(member).toHaveURL(new RegExp(`/c/${busy.slug}/meetups/ideas/[\\w-]+$`));
      await member.goBack();
      await rows.nth(0).getByRole("link").press("Enter");
      await expect(member).toHaveURL(new RegExp(`/c/${busy.slug}/chat/announcements`));
      await expect(member.getByText("Gate code", { exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  });
}
