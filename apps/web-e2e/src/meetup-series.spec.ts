import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import Sqlite from "better-sqlite3";
import { z } from "zod";
import { chooseRepeat, chooseZone, createCommunityWithApi, fillStart, inviteWithApi, joinWithApi, pickAction, signUp } from "./fixtures.js";

test("opens saved imported occurrences by ordinary Meetup links and browses their actual date order", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signUp(page, "imported-series-viewer@example.test");
  const output = execFileSync(process.execPath, ["--import", "tsx", "apps/api/src/testing/import-meetup-series-browser-fixture.ts"], {
    encoding: "utf8", timeout: 15_000, env: { ...process.env, TSX_TSCONFIG_PATH: "apps/api/tsconfig.json" },
  });
  const { slug, ids: [first, cancelled, adjusted] } = z.object({
    slug: z.string(), ids: z.tuple([z.uuid(), z.uuid(), z.uuid()]),
  }).parse(JSON.parse(output));
  const path = `/c/${slug}/meetups`;
  await page.goto(`${path}/${first}`);
  const summary = page.locator(".masthead");
  await expect(summary.getByText("Completed", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Synthetic Sunday Series", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "View series dates" }).click();
  const dates = page.getByRole("region", { name: "Series dates" }).getByRole("link");
  await expect(dates).toHaveCount(3);
  await expect(dates.nth(0)).toHaveAttribute("href", `${path}/${adjusted}`);
  await expect(dates.nth(1)).toHaveAttribute("href", `${path}/${first}`);
  await expect(dates.nth(2)).toHaveAttribute("href", `${path}/${cancelled}`);
  await dates.nth(0).click();
  await expect(page.getByRole("heading", { name: "Synthetic Adjusted Date", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Synthetic Adjusted Date", exact: true })).toBeVisible();
  await page.goto(`${path}/${cancelled}`);
  await expect(summary.getByText("Cancelled", { exact: true })).toBeVisible();
});

test("reviews and proposes a standing schedule at phone width and confirms its dates separately", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await signUp(page, "stargazing-organizer@example.test");
  const community = await createCommunityWithApi(page, "Night Sky Club", "Stargazing organizer");
  const path = `/c/${community.slug}/meetups`;
  const title = "Sunday stargazing";
  // Start a week before the next future March clock change in Los Angeles.
  const march = new Date(Date.UTC(new Date().getUTCFullYear(), 2, 1));
  if (march.getTime() < Date.now() + 86_400_000) march.setUTCFullYear(march.getUTCFullYear() + 1);
  march.setUTCDate(1 + (7 - march.getUTCDay()) % 7);
  const date = (days: number) => new Date(march.getTime() + days * 86_400_000).toISOString().slice(0, 10);

  await page.goto(path + "/new");
  const repeat = page.getByRole("button", { name: /^Repeat / });
  const reviewDates = page.getByRole("button", { name: "Review dates", exact: true });
  const reviewHeading = page.getByRole("heading", { name: "Review Meetup Dates", exact: true });
  const upcoming = page.getByRole("list", { name: "Upcoming dates" }).getByRole("listitem");
  await expect(repeat).toHaveAccessibleName("Repeat Does not repeat");
  await expect(page.getByRole("button", { name: "Propose meetup", exact: true })).toBeVisible();
  await expect(page.getByLabel("Series ends")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Time zone .+the community’s zone/ })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await fillStart(page, date(0) + "T02:30");
  await chooseZone(page, "Los Angeles");
  await page.getByLabel("Location", { exact: true }).fill("Juniper Ridge lookout");

  await chooseRepeat(page, "Daily");
  await reviewDates.click();
  await expect(reviewHeading).toBeFocused();
  await expect(page.getByText(/^Every day at .+ · Los Angeles time$/)).toBeVisible();
  await expect(upcoming).toHaveCount(3);
  await expect(page.getByText(/56 dates in the first eight weeks/)).toBeVisible();
  await expect(page.getByText(/^Clock change on/)).toBeVisible();
  const expand = page.getByRole("button", { name: "Show all 56 dates", exact: true });
  await expand.press("Enter");
  await expect(page.getByRole("list", { name: "Additional dates" }).getByRole("listitem")).toHaveCount(53);
  await expect(page.getByText(/Time adjusted for a clock change/)).toBeVisible();
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole("button", { name: "Keep editing", exact: true }).press("Enter");
  await expect(repeat).toBeFocused();
  await expect(reviewHeading).toHaveCount(0);

  await chooseRepeat(page, "Weekly");
  await page.getByLabel("Series ends").selectOption("date");
  const end = page.getByLabel("End date", { exact: true });
  await end.fill(date(-1));
  await reviewDates.click();
  await expect(end).toBeFocused();
  await expect(page.getByText("Choose the first Meetup date or a later date.")).toBeVisible();
  await end.fill(date(21));
  await reviewDates.click();
  await expect(reviewHeading).toBeFocused();
  await expect(page.getByText(/4 dates in the first eight weeks/)).toBeVisible();
  await expect(upcoming.nth(1)).toContainText("3:30");
  await expect(upcoming.nth(1)).toContainText("Time adjusted for a clock change.");

  await page.setViewportSize({ width: 1024, height: 800 });
  await page.getByLabel("Description (optional)", { exact: true }).fill("Bring binoculars.");
  await expect(reviewHeading).toHaveCount(0);
  await reviewDates.click();
  await page.getByRole("button", { name: "Propose weekly meetups", exact: true }).click();
  await expect(page).toHaveURL(/\/meetups\/[0-9a-f-]{36}$/);
  const firstUrl = page.url();
  const summary = page.locator(".masthead");
  const confirm = page.getByRole("button", { name: "Confirm meetup", exact: true });
  const calendar = page.getByRole("button", { name: "Download calendar file" });
  await expect(summary.getByText("Proposed", { exact: true })).toBeVisible();
  await confirm.click();
  await expect(summary.getByText("Confirmed", { exact: true })).toBeVisible();
  const [firstCalendar] = await Promise.all([page.waitForEvent("download"), calendar.click()]);
  const firstFile = await readFile(await firstCalendar.path(), "utf8");
  expect(firstFile.replace(/\r\n[ \t]/g, "")).toContain(firstUrl);

  await page.getByRole("link", { name: "View series dates" }).click();
  const seriesLinks = page.getByRole("region", { name: "Series dates" }).getByRole("link", { name: new RegExp(title) });
  await expect(seriesLinks).toHaveCount(4);
  await seriesLinks.nth(1).click();
  await expect(summary.getByText("Proposed", { exact: true })).toBeVisible();
  await expect(calendar).toHaveCount(0);
  await page.getByRole("button", { name: "Yes", exact: true }).click();
  await expect(page).toHaveURL(/\/meetups\/[0-9a-f-]{36}$/);
  const secondUrl = page.url();
  expect(secondUrl).not.toBe(firstUrl);
  await expect(page.getByText("You’re going", { exact: true })).toBeVisible();
  await confirm.click();
  await expect(summary.getByText("Confirmed", { exact: true })).toBeVisible();
  const [secondCalendar] = await Promise.all([page.waitForEvent("download"), calendar.click()]);
  expect((await readFile(await secondCalendar.path(), "utf8")).replace(/\r\n[ \t]/g, "")).toContain(secondUrl);

  // This occurrence was projected until the organizer replied.
  await pickAction(page, "Edit meetup");
  await page.getByLabel("Location", { exact: true }).fill("North lookout");
  await page.getByRole("button", { name: "Review changes" }).click();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page).toHaveURL(secondUrl);
  const notice = page.getByRole("region", { name: "Change to this meetup", exact: true });
  await expect(notice.getByText("Changed location.", { exact: true })).toBeVisible();
  await expect(notice.getByText("Reply again for the updated meetup.", { exact: true })).toBeVisible();
  await expect(notice.getByText("New time", { exact: true })).toHaveCount(0);
  await page.goto(firstUrl);
  await expect(summary.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(page.getByText("Can you make it?", { exact: true })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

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
    await member.getByRole("link", { name: new RegExp(title) }).click();
    await member.getByRole("link", { name: "View series dates" }).click();
    await expect(member.getByRole("heading", { name: `${title} dates` })).toBeVisible();
    const agenda = member.getByRole("region", { name: "Series dates" });
    const links = agenda.getByRole("link", { name: new RegExp(title) });
    await expect(agenda.getByRole("heading", { level: 3 }).first()).toContainText(/\b20\d{2}\b/);
    await expect(links.nth(0)).toHaveAttribute("href", path + "/" + pastId);
    await expect(links.nth(1)).toHaveAttribute("href", path + "/" + firstId);
    await expect(links.nth(0)).toHaveAccessibleName(/Standing book club.*\b20\d{2}\b.*Completed/);
    await expect(links.nth(1)).toHaveAccessibleName(/Standing book club.*\b20\d{2}\b.*Confirmed/);
    expect(await links.nth(1).getAttribute("aria-label")).not.toBe(await links.nth(2).getAttribute("aria-label"));
    await expect(links.nth(1).locator(".chip")).toHaveCount(0);
    await links.nth(2).click();
    // Only Refresh, so there is no menu to hold Cancel meetup.
    await expect(member.getByRole("button", { name: "More actions", exact: true })).toHaveCount(0);
    await member.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(member).toHaveURL(/\/meetups\/[0-9a-f-]{36}$/);
    const repliedUrl = member.url();
    await expect(member.getByText("You’re going", { exact: true })).toBeVisible();
    expect(await member.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await member.goto(path + "/series/" + seriesId);
    await expect(links.nth(2).locator(".chip")).toHaveText("Going");
    await expect(links.nth(2)).toHaveAccessibleName(/Standing book club.*\b20\d{2}\b.*Going/);
    await expect(links.nth(1).locator(".chip")).toHaveCount(0);
    await member.goto(path + "/" + firstId);
    await member.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(member.getByText("You’re going", { exact: true })).toBeVisible();

    await page.goto(path + "/" + firstId);
    await expect(page.getByRole("button", { name: "Download calendar file" })).toBeVisible();
    await pickAction(page, "Cancel meetup");
    await expect(page.getByRole("radio", { name: "Only this meetup", exact: true })).toBeChecked();
    await page.getByRole("button", { name: "Yes, cancel meetup", exact: true }).click();
    await expect(page.locator(".masthead").getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Download calendar file" })).toHaveCount(0);
    await member.goto(path);
    const currentDate = member.getByRole("link", { name: new RegExp(title) });
    await expect(currentDate).toHaveCount(1);
    await expect(currentDate).toHaveAttribute("href", new URL(repliedUrl).pathname);
    await member.goto(`/c/${community.slug}/home`);
    const changes = member.getByRole("region", { name: "Changes to Your Meetups", exact: true });
    await expect(changes.getByRole("link", { name: title, exact: true })).toHaveAttribute("href", path + "/" + firstId);
    await expect(changes.getByText("Cancelled", { exact: true })).toBeVisible();
    await member.goto(path + "/series/" + seriesId);
    await expect(links.nth(1).locator(".chip")).toHaveText("Cancelled");

    await admin.goto(repliedUrl);
    await pickAction(admin, "Cancel meetup");
    await admin.getByRole("radio", { name: "This and following meetups", exact: true }).check();
    await admin.getByText("Review affected dates", { exact: true }).click();
    await expect(admin.getByRole("button", { name: "Cancel dates and stop repeating", exact: true })).toBeEnabled();
    expect(await admin.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await admin.getByRole("button", { name: "Cancel dates and stop repeating", exact: true }).click();
    await expect(admin.locator(".masthead").getByText("Cancelled", { exact: true })).toBeVisible();
    await member.goto(path + "/series/" + seriesId);
    await expect(links).toHaveCount(3);
    await expect(links.nth(2).locator('.chip[data-tone="danger"]')).toHaveText("Cancelled");
    await expect(links.nth(2).getByText("Going", { exact: true })).toHaveCount(0);
    await links.nth(2).click();
    await expect(member).toHaveURL(repliedUrl);
    await expect(member.locator(".masthead").getByText("Cancelled", { exact: true })).toBeVisible();
  } finally {
    await Promise.all([memberContext.close(), adminContext.close()]);
  }
});

test("organizers review one date and following edits with replies and cancellations", async ({ browser, page }) => {
  const viewport = { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  const memberContext = await browser.newContext({ viewport });
  try {
    const member = await memberContext.newPage();
    await signUp(page, "book-editor@example.test");
    const community = await createCommunityWithApi(page, "Book edits", "Book editor");
    const invitation = await inviteWithApi(page, community.id, "book-edit-reader@example.test");
    await signUp(member, "book-edit-reader@example.test");
    await joinWithApi(member, invitation, "Book reader");
    const { firstId, seriesId, title } = seedSeries(community.id);
    const path = `/c/${community.slug}/meetups`;
    const first = path + "/" + firstId;
    const dates = path + "/series/" + seriesId;
    await page.goto(first);
    await pickAction(page, "Edit meetup");
    await expect(page.getByRole("radio", { name: "Only this meetup" })).toBeChecked();
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("Book club with a guest speaker");
    await page.getByRole("button", { name: "Review changes" }).click();
    const review = page.getByRole("region", { name: "Review Meetup Changes" });
    await expect(review.getByRole("listitem")).toHaveCount(1);
    await page.getByRole("button", { name: "Apply changes" }).click();
    await expect(page).toHaveURL(new RegExp("/" + firstId + "$"));
    await expect(page.getByRole("heading", { name: "Book club with a guest speaker" })).toBeVisible();

    const saveReply = async (index: number) => {
      await member.goto(dates);
      await member.getByRole("region", { name: "Series dates" }).getByRole("link", { name: new RegExp(title) }).nth(index).click();
      await member.getByRole("button", { name: "No", exact: true }).click();
      await expect(member.getByText("You can’t go", { exact: true })).toBeVisible();
      return member.url();
    };
    const kept = await saveReply(1);
    const cancelled = await saveReply(2);

    await pickAction(page, "Edit meetup");
    await page.getByRole("radio", { name: "This and following meetups" }).check();
    const original = new Date(await page.getByLabel("Date", { exact: true }).inputValue() + "T"
      + await page.getByLabel("Starts", { exact: true }).inputValue() + ":00.000Z");
    // From the changed time, because an hour later can be the next day.
    const changed = new Date(original.getTime() + 60 * 60_000);
    const end = new Date(changed.getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
    await fillStart(page, changed.toISOString().slice(0, 16));
    await page.getByLabel("Series ends").selectOption("date");
    await page.getByLabel("End date").fill(end);
    await page.getByRole("button", { name: "Review changes" }).click();
    await expect(review.getByText("1 saved meetup will be cancelled.", { exact: true })).toBeVisible();
    await expect(review.getByText("1 reply needs to be renewed.", { exact: true }).first()).toBeVisible();
    const list = review.getByRole("list", { name: "Affected dates" });
    if (!(await list.isVisible())) await review.getByText(/Review affected dates/).click();
    await expect(list.getByText("Previously", { exact: true }).first()).toBeVisible();
    await expect(list.getByText("Will be cancelled", { exact: true })).toBeVisible();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ ...viewport, width });
      expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await member.goto(kept);
    await member.getByRole("button", { name: "Change", exact: true }).click();
    await member.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(member.getByText("You’re going", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Apply changes" }).click();
    await expect(page.getByText("This meetup has changed. Review the latest details before trying again.")).toBeVisible();
    await page.getByRole("region", { name: "Save this meetup", exact: true }).getByRole("button", { name: "Review changes again" }).click();
    await page.getByRole("button", { name: "Review changes" }).click();
    await expect(review.getByText("1 saved meetup will be cancelled.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Apply changes" }).click();
    await expect(page).toHaveURL(new RegExp("/" + firstId + "$"));
    await member.goto(kept);
    await expect(member.locator(".masthead").getByText("Proposed", { exact: true })).toBeVisible();
    const notice = member.getByRole("region", { name: "Change to this meetup", exact: true });
    await expect(notice.getByText("Reply again for the updated meetup.", { exact: true })).toBeVisible();
    await expect(member.getByText(/^Your reply:/)).toHaveCount(0);
    await member.goto(cancelled);
    await expect(member.locator(".masthead").getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(notice).toHaveCount(0);
    await member.goto(first);
    await expect(member.getByRole("heading", { name: "Book club with a guest speaker" })).toBeVisible();
    await expect(notice).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});

// A viewer away from the series zone: the review keeps Los Angeles days, lists show the viewer’s own.
test.describe(() => {
  test.use({ timezoneId: "UTC" });

  test("proposes a monthly series on the third Thursday, moves following dates and cancels them", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await signUp(page, "monthly-organizer@example.test");
    const community = await createCommunityWithApi(page, "Monthly table", "Table organizer");
    const path = `/c/${community.slug}/meetups`;
    const title = "Third Thursday supper";
    // The third Thursday of a future February, so March moves the clock within the preview.
    const february = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 1, 1));
    february.setUTCDate(1 + (4 - february.getUTCDay() + 7) % 7 + 14);
    const date = february.toISOString().slice(0, 10);

    await page.goto(path + "/new");
    await page.getByRole("button", { name: /^Repeat / }).click();
    const sheet = page.getByRole("dialog", { name: "Repeat", exact: true });
    await expect(sheet.getByText("Add a date to repeat monthly.", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^Monthly/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await chooseZone(page, "Los Angeles");
    await page.getByLabel("Location", { exact: true }).fill("Juniper Ridge hall");
    // A fourth Thursday that is also the last offers both rules; a fifth offers only last.
    await fillStart(page, "2030-02-28T18:00");
    await page.getByRole("button", { name: /^Repeat / }).click();
    await expect(sheet.getByRole("button", { name: /^Monthly/ })).toHaveText(["Monthly on the fourth Thursday", "Monthly on the last Thursday"]);
    await page.keyboard.press("Escape");
    await fillStart(page, "2030-05-30T18:00");
    await page.getByRole("button", { name: /^Repeat / }).click();
    await expect(sheet.getByRole("button", { name: /^Monthly/ })).toHaveText(["Monthly on the last Thursday"]);
    await page.keyboard.press("Escape");

    await fillStart(page, date + "T18:00");
    await chooseRepeat(page, "Monthly on the third Thursday");
    await page.getByRole("button", { name: "Review dates", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Review Meetup Dates", exact: true })).toBeFocused();
    await expect(page.getByText(/^Monthly on the third Thursday at .+ · Los Angeles time$/)).toBeVisible();
    const upcoming = page.getByRole("list", { name: "Upcoming dates" }).getByRole("listitem");
    await expect(upcoming.nth(0)).toContainText("PST");
    await expect(upcoming.nth(1)).toContainText("PDT");
    const reviewed = await upcoming.count();
    // The review keeps the series zone’s Thursdays; each start is compared with the list as an instant.
    for (const day of await upcoming.locator("strong").allTextContents()) expect(day).toMatch(/^Thu,/);
    const starts = await upcoming.locator("time").evaluateAll((times) => times.map((time) => time.getAttribute("datetime") ?? ""));
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.getByRole("button", { name: "Propose monthly meetups", exact: true }).click();
    await expect(page).toHaveURL(/\/meetups\/[0-9a-f-]{36}$/);
    const firstUrl = page.url();

    await page.getByRole("link", { name: "View series dates" }).click();
    const links = page.getByRole("region", { name: "Series dates" }).getByRole("link", { name: new RegExp(title) });
    await expect(links).toHaveCount(reviewed);
    // The list shows the viewer’s own zone, where these evenings are already Friday.
    const listed = await page.evaluate((instants) => instants.map((instant) => new Intl.DateTimeFormat(undefined,
      { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date(instant))), starts);
    for (const [index, day] of listed.entries()) {
      expect(day).toMatch(/^Fri,/);
      await expect(links.nth(index)).toHaveAccessibleName(new RegExp(day + ","));
    }
    await links.nth(1).click();
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(page.getByText("You’re going", { exact: true })).toBeVisible();
    const secondUrl = page.url();

    // One date moves alone, and the rule stays.
    await pickAction(page, "Edit meetup");
    await page.getByLabel("Location", { exact: true }).fill("Back room");
    await page.getByRole("button", { name: "Review changes" }).click();
    await expect(page.getByText(/Following dates will repeat/)).toHaveCount(0);
    await page.getByRole("button", { name: "Apply changes" }).click();
    await expect(page).toHaveURL(secondUrl);
    await expect(page.getByText("Back room", { exact: true }).first()).toBeVisible();

    // Moving this and following dates a week later changes the rule, and the review names it.
    await pickAction(page, "Edit meetup");
    await page.getByRole("radio", { name: "This and following meetups" }).check();
    const current = await page.getByLabel("Date", { exact: true }).inputValue();
    const later = new Date(new Date(current + "T00:00Z").getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
    await page.getByLabel("Date", { exact: true }).fill(later);
    await page.getByRole("button", { name: "Review changes" }).click();
    await expect(page.getByText("Following dates will repeat monthly on the fourth Thursday.", { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: "Apply changes" }).click();
    await expect(page).toHaveURL(secondUrl);

    await pickAction(page, "Cancel meetup");
    await page.getByRole("radio", { name: "This and following meetups", exact: true }).check();
    await page.getByRole("button", { name: "Cancel dates and stop repeating", exact: true }).click();
    await expect(page.locator(".masthead").getByText("Cancelled", { exact: true })).toBeVisible();
    await page.goto(firstUrl);
    await expect(page.locator(".masthead").getByText("Proposed", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "View series dates" }).click();
    await page.reload();
    await expect(links.nth(1).locator('.chip[data-tone="danger"]')).toHaveText("Cancelled");
  });
});
