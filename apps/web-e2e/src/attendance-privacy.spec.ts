import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunity, hideJoinMonth, invite, join, signUp } from "./fixtures.js";

test("a join month alone keeps the bio and Edit Profile usable at phone and desktop widths", async ({ page }) => {
  const name = "AlexandraLongUnbrokenDisplayNameForTheNarrowestPhone";
  await signUp(page, "join-month@example.test");
  await createCommunity(page, "Join Month", name);
  await page.goto("/c/join-month/members");
  await page.getByRole("link", { name: new RegExp(name) }).click();
  const bio = page.url();
  const edit = page.getByRole("link", { name: "Edit Profile", exact: true });
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(page.locator(".masthead")).toContainText(/Member since [A-Z][a-z]+ \d{4}/);
    await expect(page.getByText("Nothing shared with the community yet")).toHaveCount(0);
    await expect(edit).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 320, height: 844 });
  await edit.click();
  await expect(page.getByRole("heading", { name: "Privacy", exact: true })).toHaveCount(1);
  await hideJoinMonth(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto(bio);
  await expect(page.getByText("Nothing shared with the community yet")).toBeVisible();
  await expect(page.locator(".masthead time")).toHaveCount(0);
  await edit.click();
  const sharing = page.getByRole("checkbox", { name: "Show when I joined this community" });
  await expect(sharing).not.toBeChecked();
  await sharing.click();
  await expect(page.getByText("Your profile shows when you joined.")).toBeVisible();
  await page.goto(bio);
  await expect(page.locator(".masthead time")).toBeVisible();
});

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
    const attendee = page.getByRole("region", { name: "Who’s coming" }).getByRole("listitem")
      .filter({ has: page.getByText("You", { exact: true }) });

    await page.goto(meetupPath);
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(page.getByText("Reply saved.", { exact: true })).toBeVisible();
    await expect(page.getByText("Your name is on the attendee list.", { exact: false })).toBeVisible();
    await expect(attendee).toBeVisible();

    await page.getByRole("link", { name: "Privacy settings", exact: true }).click();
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
    await expect(page.getByText("The counts include replies from people whose names aren’t shown.", { exact: true })).toBeVisible();
    const hidden = meetupDetailSchema.parse(await (await page.request.get(`${base}/meetups/${id}`)).json());
    expect(hidden.counts.yes).toBe(1);
    expect(hidden.attendees).toEqual([]);

    await page.getByRole("button", { name: "Change", exact: true }).click();
    const change = page.getByRole("dialog", { name: "Change Your Reply" });
    await change.getByRole("button", { name: "Maybe", exact: true }).click();
    await expect(page.getByText("You said maybe", { exact: true })).toBeVisible();
    await expect(attendee).toHaveCount(0);
    const changed = meetupDetailSchema.parse(await (await owner.request.get(`${base}/meetups/${id}`)).json());
    expect(changed.counts.maybe).toBe(1);
    expect(changed.attendees).toEqual([]);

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
