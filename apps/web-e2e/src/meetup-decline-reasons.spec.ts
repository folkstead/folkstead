import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

const reasonLabel = "The time doesn’t work";

async function overflows(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}

for (const [name, viewport] of [["320px", { width: 320, height: 700 }], ["desktop", { width: 1280, height: 800 }]] as const) {
  test(`a member says No with a reason and the organizer sees the totals at ${name}`, async ({ page, browser }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    const memberContext = await browser.newContext({ viewport });
    try {
      const member = await memberContext.newPage();
      const errors: string[] = [];
      for (const current of [page, member]) current.on("pageerror", (error) => errors.push(error.message));
      const memberEmail = `decline-member-${name}@example.test`;
      await signUp(page, `decline-owner-${name}@example.test`);
      await createCommunity(page, "Decline Garden " + name, "Garden owner");
      const invitation = await invite(page, memberEmail);

      await page.getByRole("link", { name: "Meetups", exact: true }).click();
      await page.getByRole("link", { name: "Propose a meetup", exact: true }).click();
      await page.getByLabel("Title", { exact: true }).fill("Seed swap");
      await page.getByLabel("Date and time", { exact: true }).fill("2040-03-10T10:00");
      await page.getByLabel("Planning zone", { exact: true }).fill("UTC");
      await page.getByLabel("Location", { exact: true }).fill("Library");
      await page.getByRole("button", { name: "Propose meetup", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Seed swap", exact: true })).toBeVisible();
      const detailPath = new URL(page.url()).pathname;
      await expect(page.getByText("Why people said No", { exact: true })).toHaveCount(0);

      await signUp(member, memberEmail, new URL(invitation).pathname);
      await join(member, "Decline Garden " + name, "Garden member");
      await member.goto(detailPath);
      await expect(member.getByRole("group", { name: "What’s in the way? (optional)" })).toHaveCount(0);
      await member.getByRole("group", { name: "Can you make it?", exact: true }).getByText("No", { exact: true }).click();
      const group = member.getByRole("group", { name: "What’s in the way? (optional)" });
      await expect(group).toBeVisible();
      await expect(member.getByText("The organizer sees how many chose each reason, never who.", { exact: true })).toBeVisible();
      const reasons = group.getByRole("button");
      await expect(reasons).toHaveCount(3);
      for (const reason of await reasons.all()) {
        const box = await reason.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
        await expect(reason).toHaveAttribute("aria-pressed", "false");
      }
      const time = group.getByRole("button", { name: reasonLabel, exact: true });
      await time.click();
      await expect(time).toHaveAttribute("aria-pressed", "true");
      await group.getByRole("button", { name: "Not for me this time", exact: true }).click();
      await expect(time).toHaveAttribute("aria-pressed", "false");
      await time.click();
      await expect(time).toHaveAttribute("aria-pressed", "true");
      expect(await overflows(member)).toBe(false);
      await member.getByRole("button", { name: "Save RSVP", exact: true }).click();
      await expect(member.getByText("RSVP saved.", { exact: true })).toBeVisible();
      await expect(time).toHaveAttribute("aria-pressed", "true");
      await expect(member.getByText("Why people said No", { exact: true })).toHaveCount(0);

      await page.reload();
      const totals = page.locator(".decline-totals");
      await expect(totals.getByRole("heading", { name: "Why people said No", exact: true })).toBeVisible();
      await expect(totals.locator(".decline-total-rows > div").filter({ hasText: reasonLabel })).toContainText("1");
      await expect(totals.getByText("Totals only. Nobody’s reason is shown.", { exact: true })).toBeVisible();
      await expect(totals).not.toContainText("Garden member");
      await expect(page.getByText("Most who said No say the time doesn’t work.", { exact: true })).toBeVisible();
      expect(await overflows(page)).toBe(false);
      await page.getByRole("link", { name: "Change the time", exact: true }).click();
      await expect(page).toHaveURL(/\/edit$/);
      expect(await overflows(page)).toBe(false);

      // Changing the answer away from No drops the reason and its total.
      await member.getByRole("group", { name: "Can you make it?", exact: true }).getByText("Maybe", { exact: true }).click();
      await member.getByRole("button", { name: "Save RSVP", exact: true }).click();
      await expect(member.getByText("RSVP saved.", { exact: true })).toBeVisible();
      await page.goto(detailPath);
      await expect(page.getByText("Why people said No", { exact: true })).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await memberContext.close();
    }
  });
}
