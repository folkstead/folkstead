import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import Sqlite from "better-sqlite3";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";

function seedSeries(communityId: string) {
  const directory = process.env.FOLKSTEAD_E2E_DATA_DIR;
  if (!directory) throw new Error("Expected the browser suite's disposable database directory");
  const db = new Sqlite(join(directory, "folkstead.sqlite"), { fileMustExist: true });
  const seriesId = randomUUID();
  const firstId = randomUUID();
  const pastId = randomUUID();
  const now = Date.now();
  const start = Math.floor(now / 60_000) * 60_000 + 86_400_000;
  const title = "Standing book club";
  try {
    db.transaction(() => {
      const ownerId = db.prepare<[string], { id: string }>("SELECT id FROM membership WHERE community_id = ? AND role = 'owner'").get(communityId)?.id;
      if (!ownerId) throw new Error("Expected the test community organizer");
      db.prepare("UPDATE membership SET role = 'admin' WHERE community_id = ? AND display_name = 'Series moderator'").run(communityId);
      db.prepare("INSERT INTO meetup_series (id, community_id, organizer_id, planning_zone) VALUES (?, ?, ?, 'UTC')").run(seriesId, communityId, ownerId);
      db.prepare(`INSERT INTO meetup_series_rule
        (community_id, series_id, from_ordinal, local_start, frequency, duration_minutes, template)
        VALUES (?, ?, 0, ?, 'weekly', 60, ?)`)
        .run(communityId, seriesId, new Date(start - 7 * 86_400_000).toISOString().slice(0, 16),
          JSON.stringify({ title, mode: "in-person", description: "Bring a book.", location: "Library", meetingUrl: "", arrivalNote: "" }));
      const insert = db.prepare(`INSERT INTO meetup
        (id, community_id, organizer_id, series_id, series_ordinal, start_at, create_operation_key, create_fingerprint,
        title, description, status, planning_zone, duration_minutes, mode, location, meeting_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Bring a book.', 'confirmed', 'UTC', 60, 'in-person', 'Library', '', ?, ?)`);
      for (const [id, ordinal, time] of [[pastId, 0, start - 7 * 86_400_000], [firstId, 1, start]] as const) {
        insert.run(id, communityId, ownerId, seriesId, ordinal, time, id, id, title, now, now);
      }
    }).immediate();
  } finally {
    db.close();
  }
  return { title, seriesId, firstId, pastId };
}

test("members browse series dates and organizers and admins cancel at phone width", async ({ browser, page }) => {
  const viewport = { width: 360, height: 800 };
  await page.setViewportSize(viewport);
  const memberContext = await browser.newContext({ viewport });
  const adminContext = await browser.newContext({ viewport });
  try {
    const member = await memberContext.newPage();
    const admin = await adminContext.newPage();
    await signUp(page, "book-organizer@example.test");
    const community = await createCommunityWithApi(page, "Book club series", "Series organizer");
    for (const [visitor, email, name] of [
      [member, "book-reader@example.test", "Series reader"], [admin, "book-moderator@example.test", "Series moderator"],
    ] as const) {
      const invitation = await inviteWithApi(page, community.id, email);
      await signUp(visitor, email);
      await joinWithApi(visitor, invitation, name);
    }
    const { title, seriesId, firstId, pastId } = seedSeries(community.id);
    const path = `/c/${community.slug}/meetups`;
    await member.goto(path);
    await member.getByRole("link", { name: "View series dates" }).click();
    await expect(member.getByRole("heading", { name: `${title} dates` })).toBeVisible();
    const links = member.getByRole("list", { name: "Series dates" }).getByRole("link", { name: new RegExp(title) });
    await expect(links.nth(0)).toHaveAttribute("href", path + "/" + pastId);
    await expect(links.nth(1)).toHaveAttribute("href", path + "/" + firstId);
    await links.nth(2).click();
    await expect(member.getByRole("button", { name: "Cancel meetup", exact: true })).toHaveCount(0);
    await member.getByRole("radio", { name: "No", exact: true }).check();
    await member.getByRole("button", { name: "Save RSVP", exact: true }).click();
    await expect(member).toHaveURL(/\/meetups\/[0-9a-f-]{36}$/);
    const repliedUrl = member.url();
    await expect(member.getByText("Your reply: No", { exact: true })).toBeVisible();
    expect(await member.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(viewport.width);

    await page.goto(path + "/" + firstId);
    await expect(page.getByRole("button", { name: "Download calendar file" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel meetup", exact: true }).click();
    await expect(page.getByRole("radio", { name: "Only this meetup", exact: true })).toBeChecked();
    await page.getByRole("button", { name: "Yes, cancel meetup", exact: true }).click();
    await expect(page.getByRole("region", { name: "Meetup details" }).getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Download calendar file" })).toHaveCount(0);

    await admin.goto(repliedUrl);
    await admin.getByRole("button", { name: "Cancel meetup", exact: true }).click();
    await admin.getByRole("radio", { name: "This and following meetups", exact: true }).check();
    await admin.getByText("Review affected dates", { exact: true }).click();
    await expect(admin.getByRole("button", { name: "Cancel dates and stop repeating", exact: true })).toBeEnabled();
    expect(await admin.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await admin.getByRole("button", { name: "Cancel dates and stop repeating", exact: true }).click();
    await expect(admin.getByRole("region", { name: "Meetup details" }).getByText("Cancelled", { exact: true })).toBeVisible();
    await member.goto(path + "/series/" + seriesId);
    await expect(links).toHaveCount(3);
    await links.nth(2).click();
    await expect(member).toHaveURL(repliedUrl);
    await expect(member.getByRole("region", { name: "Meetup details" }).getByText("Cancelled", { exact: true })).toBeVisible();
  } finally {
    await Promise.all([memberContext.close(), adminContext.close()]);
  }
});
