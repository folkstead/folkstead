import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

const sizes = [{ name: "phone", width: 390, height: 844 }, { name: "desktop", width: 1280, height: 800 }] as const;

for (const size of sizes) {
  test(`a member's name follows their attendance privacy setting on the ${size.name}`, async ({ page: owner, browser }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
    try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const communityName = `Privacy ${size.name} Garden`;
    const memberEmail = `attendance-privacy-${size.name}-member@example.test`;
    await signUp(owner, `attendance-privacy-${size.name}@example.test`);
    await createCommunity(owner, communityName, "Garden owner");
    const invitation = await invite(owner, memberEmail);
    await signUp(page, memberEmail, new URL(invitation).pathname);
    await join(page, communityName, "Garden member");

    const communities = communitiesSchema.parse(await (await owner.request.get("/api/me/communities")).json());
    const community = communities.find((entry) => entry.name === communityName);
    if (!community) throw new Error("Expected the community");
    const base = `/api/communities/${community.id}`;
    const created = await owner.request.post(`${base}/meetups`, {
      headers: { origin: new URL(owner.url()).origin, "idempotency-key": randomUUID() },
      data: {
        title: "Seed swap", description: "", localStart: "2030-03-10T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
        durationMinutes: 60, mode: "in-person", location: "Library",
      },
    });
    expect(created.status()).toBeLessThan(300);
    const { id } = meetupWriteResultSchema.parse(await created.json());
    const meetupPath = `/c/${community.slug}/meetups/${id}`;
    const attendee = page.getByRole("listitem").filter({ hasText: "Garden member · Yes" });

    await page.goto(meetupPath);
    await page.getByRole("radio", { name: "Yes", exact: true }).check();
    await expect(page.getByText("Your name will appear on the attendee list.", { exact: false })).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await page.getByRole("button", { name: "Save RSVP", exact: true }).click();
    await expect(page.getByText("RSVP saved.", { exact: true })).toBeVisible();
    await expect(attendee).toBeVisible();

    await page.getByRole("link", { name: "Change in Privacy settings", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${community.slug}/profile#privacy$`));
    const privacy = page.locator("section#privacy");
    await expect(privacy.getByRole("heading", { name: "Privacy", exact: true })).toBeInViewport();
    const shown = privacy.getByRole("checkbox", { name: "Show my name on Meetups I’m attending", exact: true });
    await expect(shown).toBeChecked();
    await shown.click();
    await expect(page.getByText("Your name is hidden on Meetups you’re attending.", { exact: true })).toBeVisible();
    await expect(shown).not.toBeChecked();

    await page.goto(meetupPath);
    await expect(page.getByText("Your name is hidden from the attendee list.", { exact: false })).toBeVisible();
    await expect(attendee).toHaveCount(0);
    const hidden = meetupDetailSchema.parse(await (await page.request.get(`${base}/meetups/${id}`)).json());
    expect(hidden.counts.yes).toBe(1);
    expect(hidden.attendees).toEqual([]);

    await page.goto(`/c/${community.slug}/profile#privacy`);
    await shown.click();
    await expect(page.getByText("Your name will show on Meetups you’re attending.", { exact: true })).toBeVisible();
    await page.goto(meetupPath);
    await expect(attendee).toBeVisible();
    expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
