import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupPageSchema, meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { breadcrumbLink, chooseZone, createCommunity, expectStart, fillStart, goToYourCommunities, invite, join, joinMeetup, pickAction, signUp, waitForAnimations } from "./fixtures.js";
import { chooseDisplayMode } from "./theme.js";
import { expectSummaryLayout } from "./summary-layout.js";

const calendarLabel = "Download calendar file";

async function downloadCalendar(page: Page) {
  const calendar = page.getByRole("button", { name: calendarLabel, exact: true });
  await expect(calendar).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent("download"), calendar.click()]);
  expect(download.suggestedFilename()).toMatch(/\.ics$/);
  return (await readFile(await download.path(), "utf8")).replace(/\r\n[ \t]/g, "");
}

test("members propose, reply, confirm, revise and cancel a scoped hybrid meetup", async ({ page, browser }) => {
  // A long journey across a member, an outsider, and the owner. It takes well under the limit on a free machine but about 39s on a
  // two-core runner with four workers (the same on master), so the default 45s limit left no margin.
  test.setTimeout(120_000);
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Asia/Tokyo" });
  const outsiderContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const outsider = await outsiderContext.newPage();
    const errors: string[] = [];
    for (const current of [page, member, outsider]) current.on("pageerror", error => errors.push(error.message));
    const communityName = "Meetup Garden";
    const memberEmail = "meetup-member@example.test";
    const meetupLocation = "Community garden gate · " + "GardenGate".repeat(12);
    await signUp(page, "meetup-owner@example.test");
    await createCommunity(page, communityName, "Garden owner");
    const invitation = await invite(page, memberEmail);
    await expect(page.getByRole("link", { name: "Meetups", exact: true })).toBeVisible();
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, communityName, "Garden member");

    // A regular member organizes; the owner participates without confirming for them.
    await member.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Meetups", exact: true, level: 1 })).toBeVisible();
    await member.getByRole("link", { name: "Propose a meetup", exact: true }).click();
    await member.getByLabel("Title", { exact: true }).fill("Hybrid garden planning");
    await member.getByLabel("Description (optional)", { exact: true }).fill("Bring ideas for our shared garden.");
    await fillStart(member, "2030-03-10T01:30");
    await chooseZone(member, "Los Angeles");
    await member.getByRole("button", { name: "1 hr", exact: true }).click();
    await member.getByRole("group", { name: "How people take part" }).getByText("Both", { exact: true }).click();
    await member.getByLabel("Location", { exact: true }).fill(meetupLocation);
    await member.getByLabel("Meeting URL", { exact: true }).fill("https://example.test/garden-call");
    await member.getByRole("button", { name: "Propose meetup", exact: true }).click();
    await expect(member.getByRole("heading", { name: /Hybrid garden planning/ })).toBeVisible();
    const detailPath = new URL(member.url()).pathname;
    const meetupId = detailPath.split("/").at(-1);
    if (!meetupId) throw new Error("Expected a persisted meetup ID");
    await expect(member.getByText("Proposed", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: calendarLabel, exact: true })).toHaveCount(0);
    await expect(member.getByRole("region", { name: "Confirm meetup", exact: true })).toContainText("You’re hosting");
    await member.setViewportSize({ width: 320, height: 720 });
    await expect(member.getByText(meetupLocation, { exact: true })).toBeVisible();
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await member.setViewportSize({ width: 390, height: 844 });

    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    const needsReply = page.getByRole("region", { name: "Needs Your Reply", exact: true });
    const cardTitle = needsReply.getByRole("heading", { name: "Hybrid garden planning", exact: true });
    const cardTime = needsReply.locator("p").filter({ has: page.locator("time") });
    await expect(cardTitle.getByRole("link", { name: /Hybrid garden planning/ })).toBeVisible();
    await expect(cardTime.locator("time")).toHaveAttribute("datetime", "2030-03-10T09:30:00.000Z");
    const titleBox = await cardTitle.boundingBox();
    const timeBox = await cardTime.boundingBox();
    if (!titleBox || !timeBox) throw new Error("Expected the proposal title and time to be visible");
    expect(timeBox.y - titleBox.y - titleBox.height).toBeCloseTo(4, 0);
    await expect(needsReply.getByText("Organized by Garden member", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /Hybrid garden planning/ })).toHaveCount(1);
    await goToYourCommunities(page);
    await createCommunity(page, "Other meetup garden", "Other garden owner");
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("heading", { name: "No upcoming meetups", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Needs Your Reply", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Hybrid garden planning", exact: true })).toHaveCount(0);
    await goToYourCommunities(page);
    await page.getByRole("link", { name: `Open ${communityName}`, exact: true }).click();
    await expect(page).toHaveURL(/\/c\/meetup-garden\/home$/);
    const homeReplies = page.getByRole("region", { name: "Needs Your Reply", exact: true });
    await expect(homeReplies.getByRole("button", { name: "Yes", exact: true })).toHaveClass(/button--secondary/);
    await homeReplies.getByRole("link", { name: /^Hybrid garden planning/ }).click();
    await expect(page).toHaveURL(new RegExp(detailPath + "$"));
    await expect(page.getByRole("button", { name: "Confirm meetup", exact: true })).toHaveCount(0);
    await expect(page.getByText("Can you make it?", { exact: true })).toBeVisible();
    const reply = page.getByRole("region", { name: "Your reply", exact: true });
    const joinSheet = page.getByRole("dialog", { name: "How will you join?", exact: true });
    const answer = (name: string) => reply.getByRole("button", { name, exact: true });
    // Closing the question about joining saves nothing.
    await answer("Yes").click();
    await waitForAnimations(joinSheet);
    // For half a second it takes no presses, so the second tap of a double tap does not close it.
    await expect(joinSheet.locator("[data-settling]")).toHaveCount(0);
    await joinSheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(joinSheet).toHaveCount(0);
    await expect(answer("Yes")).toBeFocused();
    await expect(reply.getByText("Can you make it?", { exact: true })).toBeVisible();
    async function expectOneRowOfAnswers() {
      const boxes = await Promise.all(["Yes", "Maybe", "No"].map((name) => answer(name).boundingBox()));
      const [yes, maybe, no] = boxes;
      if (!yes || !maybe || !no) throw new Error("An answer is not visible.");
      expect(maybe.y).toBe(yes.y);
      expect(no.y).toBe(yes.y);
      expect(yes.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await page.setViewportSize({ width: 320, height: 720 });
    await expectOneRowOfAnswers();
    await page.setViewportSize({ width: 1280, height: 720 });
    await expectOneRowOfAnswers();
    await answer("Yes").click();
    await joinMeetup(page, "Online");
    const saved = reply.getByText("You’re going", { exact: true });
    await expect(saved).toBeVisible();
    await expect(saved).toBeFocused();
    await expect(reply.getByText("Online", { exact: true })).toBeVisible();
    await answer("Change").click();
    const change = page.getByRole("dialog", { name: "Change Your Reply" });
    await expect(change.getByText("Saved reply: Yes", { exact: true })).toBeVisible();
    await expect(change.getByRole("button", { name: "Yes", exact: true })).toHaveAttribute("aria-pressed", "true");
    await change.getByRole("button", { name: "Close" }).click();

    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page.locator(".home-about")).toBeVisible();
    await expect(homeReplies).toHaveCount(0);
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Meetups", level: 1, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Needs Your Reply", exact: true })).toHaveCount(0);
    const savedRow = page.getByRole("region", { name: "Coming Up", exact: true }).getByRole("link", { name: /Hybrid garden planning/ });
    await expect(savedRow).toContainText("Going");
    await savedRow.click();
    await answer("Change").click();
    await page.getByRole("dialog", { name: "Change Your Reply" }).getByRole("button", { name: "Remove my reply" }).click();
    await expect(page.getByText("Reply cleared.", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(homeReplies.getByRole("link", { name: /^Hybrid garden planning/ })).toBeVisible();
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    const meetupReplies = page.getByRole("region", { name: "Needs Your Reply", exact: true });
    await expect(meetupReplies.getByRole("button", { name: "Yes", exact: true })).toHaveClass(/button--secondary/);
    const unansweredRow = meetupReplies.getByRole("link", { name: /Hybrid garden planning/ });
    await expect(unansweredRow).toBeVisible();
    await expect(page.getByRole("link", { name: /Hybrid garden planning.*Going/ })).toHaveCount(0);
    await unansweredRow.click();
    await answer("Yes").click();
    await joinMeetup(page, "Online");

    await member.reload();
    await expect(member.getByRole("listitem").filter({ hasText: /Garden owner.*Online.*Going/ })).toBeVisible();
    await member.getByRole("button", { name: "Confirm meetup", exact: true }).click();
    await expect(member.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "Join online", exact: true })).toHaveAttribute("href", "https://example.test/garden-call");
    await expect(member.getByRole("button", { name: calendarLabel, exact: true }))
      .toHaveAccessibleDescription("This is a copy. If the meetup changes, update or remove it in your calendar.");
    const firstCalendar = await downloadCalendar(member);
    expect(firstCalendar).toContain("\r\nSUMMARY:Hybrid garden planning\r\n");
    expect(firstCalendar).toContain("\r\nDTSTART:20300310T093000Z\r\nDTEND:20300310T103000Z\r\n");
    expect(firstCalendar).toContain(`\r\nURL:${new URL(detailPath, member.url()).href}\r\n`);
    expect(firstCalendar).not.toMatch(/Community garden gate|garden-call|Bring ideas|Garden owner|Garden member/);
    const uid = firstCalendar.match(/^UID:.+$/m)?.[0];
    expect(uid).toBeDefined();
    await member.getByRole("link", { name: "Home", exact: true }).click();
    const nextMeetup = member.getByRole("region", { name: "Next Meetup", exact: true });
    await expect(nextMeetup.getByText("Hybrid garden planning", { exact: true })).toBeVisible();
    await expect(nextMeetup.locator("time")).toHaveText(/6:30\s*PM$/);
    await expect(nextMeetup).not.toContainText(/garden-call|Community garden gate/);
    await nextMeetup.getByRole("link", { name: /Hybrid garden planning.*6:30/ }).click();
    await expect(member.getByRole("heading", { name: "Hybrid garden planning", level: 1, exact: true })).toBeVisible();

    const failedRefresh = Promise.withResolvers<void>();
    await member.route(`**/api/communities/*/meetups/${meetupId}`, async (route) => {
      await failedRefresh.promise;
      await route.fulfill({ status: 500 });
    }, { times: 1 });
    const calendar = member.getByRole("button", { name: calendarLabel, exact: true });
    try {
      await pickAction(member, "Refresh");
      await expect(calendar).toBeDisabled();
    } finally {
      failedRefresh.resolve();
    }
    await expect(member.getByRole("alert")).toContainText("We couldn’t refresh the meetup information.");
    await expect(calendar).toBeDisabled();
    await pickAction(member, "Refresh");
    await expect(calendar).toBeEnabled();

    await page.reload();
    await expect(saved).toBeVisible();
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("region", { name: "Coming Up", exact: true }).getByRole("link", { name: /Hybrid garden planning/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Hybrid garden planning/ })).toHaveCount(1);
    await page.getByRole("link", { name: /Hybrid garden planning/ }).click();
    await expect(page.getByRole("button", { name: calendarLabel, exact: true })).toBeEnabled();
    // The owner is still choosing how to join when the organizer moves the Meetup.
    await answer("Change").click();
    await answer("Maybe").click();
    await waitForAnimations(joinSheet);
    await joinSheet.getByRole("radio", { name: "In person", exact: true }).check();

    await pickAction(member, "Edit meetup");
    await fillStart(member, "2030-06-16T10:00");
    await member.getByRole("button", { name: "1½ hr", exact: true }).click();
    await member.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(member.getByText("Proposed", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: calendarLabel, exact: true })).toHaveCount(0);
    await joinSheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(reply.getByText("This meetup changed. Check the details, then reply.", { exact: true })).toBeVisible();
    await expect(joinSheet).toHaveCount(0);
    await expect(page.getByRole("button", { name: calendarLabel, exact: true })).toHaveCount(0);
    await expect(reply.getByText("Can you make it?", { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(/^Hybrid garden planning · .+ · Folkstead$/);
    await (await breadcrumbLink(page, "Back to Meetups")).click();
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: /Hybrid garden planning/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Coming Up", exact: true })).toHaveCount(0);
    const changes = page.getByRole("region", { name: "Needs Your Reply", exact: true });
    await expect(changes.getByText("New time · Reply again", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const views = page.getByRole("navigation", { name: "Meetup views", exact: true });
    await expect(views.getByRole("link", { name: "Upcoming", exact: true })).toHaveAttribute("aria-current", "page");
    await page.getByRole("link", { name: "Past", exact: true }).click();
    await expect(views.getByRole("link", { name: "Past", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(changes).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Propose a meetup", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Upcoming", exact: true }).click();
    await changes.getByRole("button", { name: "Maybe", exact: true }).click();
    await joinMeetup(page, "In person");
    await expect(changes.getByText("You said maybe", { exact: true })).toBeVisible();
    await changes.getByRole("link", { name: "Hybrid garden planning", exact: true }).click();
    await member.reload();
    await member.getByRole("button", { name: "Confirm meetup", exact: true }).click();
    await expect(member.getByText("Confirmed", { exact: true })).toBeVisible();
    const revisedCalendar = await downloadCalendar(member);
    expect(revisedCalendar.match(/^UID:.+$/m)?.[0]).toBe(uid);
    expect(revisedCalendar).toContain("\r\nDTSTART:20300616T170000Z\r\nDTEND:20300616T183000Z\r\n");
    await pickAction(member, "Cancel meetup");
    await member.getByRole("button", { name: "Yes, cancel meetup", exact: true }).click();
    await expect(member.getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: calendarLabel, exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { name: /Hybrid garden planning/ })).toBeVisible();
    await expect(page.locator(".masthead").getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Change to this meetup" })).toContainText("This meetup no longer takes replies.");
    await expect(reply).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Join online", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    const cancelledRow = page.getByRole("region", { name: "Coming Up", exact: true }).getByRole("link", { name: /Hybrid garden planning/ });
    await expect(cancelledRow).toContainText("Cancelled");
    await expect(cancelledRow.locator("time")).toHaveAttribute("datetime", "2030-06-16T17:00:00.000Z");
    await expect(cancelledRow).not.toContainText("Reply again");
    await page.getByRole("link", { name: "Home", exact: true }).click();
    const homeChanges = page.getByRole("region", { name: "Changes to Your Meetups", exact: true });
    const dismiss = homeChanges.getByRole("button", { name: "Dismiss change for Hybrid garden planning", exact: true });
    await page.route(`**/api/communities/*/meetups/${meetupId}/change-notice/dismiss`, (route) => route.fulfill({ status: 500 }), { times: 1 });
    await dismiss.focus();
    await dismiss.press("Enter");
    await expect(homeChanges.getByRole("alert")).toHaveText("We couldn’t dismiss this meetup change. Try again.");
    await dismiss.focus();
    await dismiss.press("Enter");
    await expect(homeChanges).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Next Meetup", exact: true })).toBeFocused();
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(cancelledRow).toContainText("Cancelled");
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.getByRole("link", { name: /Hybrid garden planning/ })).toBeVisible();

    const communities = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
    const community = communities.find(item => item.name === communityName);
    if (!community) throw new Error("Expected the meetup community");
    const apiPath = `/api/communities/${community.id}/meetups`;
    for (let index = 1; index <= 23; index++) {
      const confirmed = index === 23;
      const response = await member.request.post(apiPath, {
        headers: { origin: new URL(member.url()).origin, "idempotency-key": randomUUID() },
        data: {
          title: confirmed ? "Confirmed beyond first page" : "Future proposal " + index,
          localStart: `2031-06-${String(index).padStart(2, "0")}T10:00`, planningZone: "UTC", utcOffsetMinutes: 0,
          durationMinutes: 60, mode: "in-person", location: "Garden gate",
        },
      });
      expect(response.status()).toBe(201);
      if (confirmed) {
        const { id } = meetupWriteResultSchema.parse(await response.json());
        expect((await member.request.post(apiPath + "/" + id + "/confirm", {
          headers: { origin: new URL(member.url()).origin, "idempotency-key": randomUUID() }, data: { expectedVersion: 1 },
        })).status()).toBe(200);
      }
    }
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.locator(".masthead")).toContainText("22 proposals need your reply");
    await expectSummaryLayout(page, page.locator(".masthead .summary-phrases"), ["22 proposals need your reply", "next is Mon, Jun 23, 2031"]);
    await expect(page.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("article")).toHaveCount(1);
    await expect(page.getByRole("link", { name: /Future proposal 4\b/ }).locator(".chip")).toHaveText("Reply");
    await page.getByRole("button", { name: "Load more meetups", exact: true }).click();
    await expect(page.getByRole("button", { name: "Load more meetups", exact: true })).toHaveCount(0);
    for (const name of ["Confirmed beyond first page", "Future proposal 1", "Future proposal 2", "Future proposal 3", "Future proposal 22"]) {
      await expect(page.getByRole("link", { name: new RegExp(name + "\\b") })).toHaveCount(1);
    }
    await page.setViewportSize({ width: 320, height: 720 });
    await chooseDisplayMode(page, "dark");
    const propose = page.getByRole("link", { name: "Propose a meetup", exact: true });
    const last = page.getByRole("link", { name: /Confirmed beyond first page/ });
    await expect(last.locator(".chip")).toHaveCount(0);
    await expect(propose).toBeVisible();
    await expect(page.getByRole("region", { name: "Propose a meetup" })).toHaveCSS("position", "fixed");
    await last.focus();
    await expect(last).toBeFocused();
    await expect.poll(async () => {
      const [item, action] = await Promise.all([last.boundingBox(), propose.boundingBox()]);
      return !!item && !!action && item.y + item.height <= action.y;
    }).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.clock.install({ time: new Date("2031-06-23T09:59:45Z") });
    await page.getByRole("link", { name: /Confirmed beyond first page/ }).click();
    const ownerCalendar = page.getByRole("button", { name: calendarLabel, exact: true });
    await expect(ownerCalendar).toBeEnabled();
    await page.clock.fastForward(20_000);
    await expect(ownerCalendar).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Confirmed beyond first page", exact: true })).toBeVisible();
    await expect(ownerCalendar).toHaveCount(0);

    await signUp(outsider, "meetup-outsider@example.test");
    await expect(outsider.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();
    expect((await outsider.request.get(`/api/communities/${community.id}/meetups`)).status()).toBe(404);
    expect((await outsider.request.get(`/api/communities/${community.id}/meetups/${meetupId}`)).status()).toBe(404);
    await outsider.goto(detailPath);
    await expect(outsider.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(outsider.getByText("Hybrid garden planning", { exact: true })).toHaveCount(0);
    await expect(outsider.getByRole("button", { name: calendarLabel, exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
    await outsiderContext.close();
  }
});

test("Meet again suggests next week's time only to the organizer", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const communityName = "Meet Again Garden";
    await signUp(page, "meet-again-owner@example.test");
    await createCommunity(page, communityName, "Again owner");
    const invitation = await invite(page, "meet-again-member@example.test");
    await signUp(member, "meet-again-member@example.test", new URL(invitation).pathname);
    await join(member, communityName, "Again member");
    const communities = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
    const community = communities.find(item => item.name === communityName);
    if (!community) throw new Error("Expected the meet again community");
    const apiPath = `/api/communities/${community.id}/meetups`;
    const headers = () => ({ origin: new URL(page.url()).origin, "idempotency-key": randomUUID() });

    // A member proposes it and confirms it after the owner replies.
    const proposed = await member.request.post(apiPath, {
      headers: { origin: new URL(member.url()).origin, "idempotency-key": randomUUID() },
      data: {
        title: "Seed swap", description: "Bring seeds to share.", localStart: "2030-03-03T10:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
        durationMinutes: 90, mode: "hybrid", location: "Garden shed", meetingUrl: "https://example.test/seed-call",
      },
    });
    expect(proposed.status()).toBe(201);
    const { id } = meetupWriteResultSchema.parse(await proposed.json());
    const sourcePath = `/c/${community.slug}/meetups/${id}`;
    expect((await page.request.put(`${apiPath}/${id}/rsvp`, {
      headers: headers(),
      data: { proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: "online", declineReason: null },
    })).status()).toBe(200);
    expect((await member.request.post(`${apiPath}/${id}/confirm`, {
      headers: { origin: new URL(member.url()).origin, "idempotency-key": randomUUID() }, data: { expectedVersion: 1 },
    })).status()).toBe(200);
    await page.goto(sourcePath);
    await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: "Meet again", exact: true })).toHaveCount(0);

    const afterSource = new Date("2030-03-04T00:00:00Z");
    const readSource = async () => meetupDetailSchema.parse(await (await member.request.get(`${apiPath}/${id}`)).json());
    const original = await readSource();
    await member.clock.setFixedTime(afterSource);
    await member.goto(sourcePath);
    await member.getByRole("link", { name: "Meet again", exact: true }).click();
    await expectStart(member, "2030-03-10T10:00");
    await expect(member.getByRole("button", { name: /^Time zone New York/ })).toBeEnabled();
    await expect(member.getByLabel("Location", { exact: true })).toHaveValue("");
    await expect(member.getByLabel("Meeting URL", { exact: true })).toHaveValue("");
    const beforeSubmit = meetupPageSchema.parse(await (await member.request.get(apiPath)).json());
    expect(beforeSubmit.items.map((item) => item.id)).toEqual([id]);

    await fillStart(member, "2030-03-10T10:15");
    await member.getByLabel("Location", { exact: true }).fill("Tool shed");
    await member.getByLabel("Meeting URL", { exact: true }).fill("https://example.test/next-seed-call");
    const memberCreate = member.waitForResponse((response) => new URL(response.url()).pathname === apiPath && response.request().method() === "POST");
    await member.getByRole("button", { name: "Propose meetup", exact: true }).click();
    const memberCreated = await memberCreate;
    expect(memberCreated.status()).toBe(201);
    const { id: nextId } = meetupWriteResultSchema.parse(await memberCreated.json());
    expect(nextId).not.toBe(id);
    await expect(member).toHaveURL(`/c/${community.slug}/meetups/${nextId}`);
    const next = meetupDetailSchema.parse(await (await member.request.get(`${apiPath}/${nextId}`)).json());
    expect(next).toMatchObject({
      title: "Seed swap", status: "proposed", organizerDisplayName: "Again member",
      startAt: "2030-03-10T14:15:00.000Z", counts: { yes: 0, maybe: 0, no: 0 },
    });
    expect(await readSource()).toEqual(original);

    await page.clock.setFixedTime(afterSource);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.getByText("Completed", { exact: true })).toBeVisible();
    const meetAgain = page.getByRole("link", { name: "Meet again", exact: true });
    await expect(meetAgain).toBeVisible();
    await expect(page.getByText("Start a new proposal with the same details and a new date.", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const box = await meetAgain.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true);
    await meetAgain.focus();
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(new RegExp(`/c/${community.slug}/meetups/new\\?from=${id}$`));
    await expect(page.getByRole("heading", { name: "Propose a Meetup", exact: true })).toBeVisible();
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Seed swap");
    await expect(page.getByLabel("Description (optional)", { exact: true })).toHaveValue("Bring seeds to share.");
    await expect(page.getByRole("button", { name: "1½ hr", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Both", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expectStart(page, "");
    await expect(page.getByLabel("Location", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Meeting URL", { exact: true })).toHaveValue("");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.getByRole("button", { name: "Propose meetup", exact: true }).click();
    await expect(page.getByText("Enter a date.", { exact: true })).toBeVisible();
    await expect(page.getByText("Enter a start time.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Date", { exact: true })).toBeFocused();
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Seed swap");
    await fillStart(page, "2031-05-10T10:00");
    await page.getByLabel("Location", { exact: true }).fill("Greenhouse");
    await page.getByLabel("Meeting URL", { exact: true }).fill("https://example.test/second-seed-call");
    await page.getByRole("button", { name: "Propose meetup", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Seed swap", exact: true })).toBeVisible();
    await expect(page).not.toHaveURL(new RegExp(`${id}$`));
    await expect(page.getByText("Proposed", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Meetup details" }).getByText("Again owner", { exact: true })).toBeVisible();
    await expect(page.getByText("Greenhouse", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Meet again", exact: true })).toHaveCount(0);
    await expect(page.locator(".meetup-counts")).toContainText("0 going · 0 maybe · 0 can’t");

    await page.goto(sourcePath);
    await expect(page.getByText("Completed", { exact: true })).toBeVisible();
    await expect(page.getByText("Garden shed", { exact: true })).toBeVisible();
    await expect(page.locator(".meetup-counts")).toContainText("1 going");

    // Another community cannot use this meetup as a source.
    await goToYourCommunities(page);
    await createCommunity(page, "Meet Again Elsewhere", "Elsewhere owner");
    const elsewhere = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json())
      .find(item => item.name === "Meet Again Elsewhere");
    if (!elsewhere) throw new Error("Expected the second community");
    await page.goto(`/c/${elsewhere.slug}/meetups/new?from=${id}`);
    await expect(page.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(page.getByLabel("Title", { exact: true })).toHaveCount(0);
    expect((await page.request.get(`/api/communities/${elsewhere.id}/meetups/${id}`)).status()).toBe(404);
  } finally {
    await memberContext.close();
  }
});

test("an empty proposal shows every problem, and the tray leaves the line being typed visible", async ({ page }) => {
  const phone = { width: 320, height: 700 };
  await page.setViewportSize(phone);
  await signUp(page, "proposal-form-owner@example.test");
  await createCommunity(page, "Proposal Form Garden", "Form owner");
  await page.getByRole("link", { name: "Meetups", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Meetups", exact: true, level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Propose a meetup", exact: true }).click();
  const title = page.getByLabel("Title", { exact: true });
  const tray = page.getByRole("region", { name: "Propose this meetup", exact: true });
  await expect(tray).toHaveCSS("position", "fixed");
  await expect(tray.getByText("Add a date and time.", { exact: true })).toBeVisible();
  await tray.getByRole("button", { name: "Propose meetup", exact: true }).click();
  for (const problem of ["Enter a title.", "Enter a date.", "Enter a start time.", "Enter a physical location."]) {
    await expect(page.getByText(problem, { exact: true })).toBeVisible();
  }
  await expect(title).toBeFocused();

  // The screen shrinks as it does for an on-screen keyboard.
  for (const field of [title, page.getByLabel("Location", { exact: true }), page.getByLabel("Arrival note (optional)", { exact: true })]) {
    await page.setViewportSize(phone);
    await field.click();
    await page.setViewportSize({ width: 320, height: 360 });
    await page.keyboard.type("Seed swap");
    await expect(tray).toHaveCSS("position", "static");
    // The line being typed, because a tall field can end behind the bottom bar.
    await expect.poll(() => field.evaluate((element) => {
      const { left, top } = element.getBoundingClientRect();
      return document.elementFromPoint(left + 20, top + 24) === element;
    })).toBe(true);
  }
  await page.setViewportSize(phone);
  await expect(tray).toHaveCSS("position", "fixed");

  await fillStart(page, "2031-06-14T14:00");
  await page.getByRole("button", { name: "1½ hr", exact: true }).click();
  await expect(tray).toContainText("Sat, Jun 14, 2031");
  await expect(tray).toContainText(/2:00 – 3:30\sPM · In person/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("an organizer edits a meetup whose saved time zone the browser does not know", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await signUp(page, "unknown-zone-owner@example.test");
  await createCommunity(page, "Far Zone Garden", "Zone owner");
  await page.getByRole("link", { name: "Meetups", exact: true }).click();
  await page.getByRole("link", { name: "Propose a meetup", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("Far away planting");
  await page.getByLabel("Location", { exact: true }).fill("Glasshouse");
  await fillStart(page, "2031-06-14T14:00");
  await chooseZone(page, "Santiago");
  await page.getByRole("button", { name: "Propose meetup", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Far away planting/ })).toBeVisible();
  const detailPath = new URL(page.url()).pathname;

  // Stands in for an older browser, which has no rules for a newer zone.
  await page.addInitScript(() => {
    Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
      construct(target, args: Parameters<typeof Intl.DateTimeFormat>) {
        if (args[1]?.timeZone === "America/Santiago") throw new RangeError("Invalid time zone");
        return new target(...args);
      },
    });
  });
  await page.goto(detailPath + "/edit");
  const date = page.getByLabel("Date", { exact: true });
  const time = page.getByLabel("Starts", { exact: true });
  await expect(date).toHaveValue("2031-06-14");
  await expect(time).toHaveValue("14:00");
  await time.fill("15:00");
  const problem = page.getByText("This browser can’t work out times in Santiago. To change when it starts, choose another time zone.", { exact: true });
  await expect(problem).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await time.fill("14:00");
  await expect(problem).toHaveCount(0);
  await page.getByLabel("Title", { exact: true }).fill("Far away harvest");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Far away harvest/ })).toBeVisible();
  // The start did not move.
  const [community] = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
  if (!community) throw new Error("Expected the community");
  const saved = meetupDetailSchema.parse(await (await page.request.get(
    `/api/communities/${community.id}/meetups/${detailPath.split("/").at(-1)}`)).json());
  expect(saved.startAt).toBe("2031-06-14T18:00:00.000Z");
  expect(saved.planningZone).toBe("America/Santiago");
});

test("members use a community whose saved time zone their browser does not know", async ({ page, browser }) => {
  const memberContext = await browser.newContext({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true, timezoneId: "America/Los_Angeles" });
  try {
    const member = await memberContext.newPage();
    const errors: string[] = [];
    for (const current of [page, member]) current.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: 320, height: 700 });
    await signUp(page, "far-zone-owner@example.test");
    await createCommunity(page, "Coyhaique Table", "Far owner");
    const invitation = await invite(page, "far-zone-member@example.test");
    await signUp(member, "far-zone-member@example.test", new URL(invitation).pathname);
    await join(member, "Coyhaique Table", "Far member");

    const [community] = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
    if (!community) throw new Error("Expected the community");
    const apiPath = `/api/communities/${community.id}/meetups`;
    const headers = (from: Page) => ({ origin: new URL(from.url()).origin, "idempotency-key": randomUUID() });
    expect((await page.request.patch(`/api/communities/${community.id}/settings/time-zone`, {
      headers: headers(page), data: { timeZone: "America/Santiago", expectedTimeZone: community.timeZone },
    })).status()).toBe(200);
    const proposed = await page.request.post(apiPath, {
      headers: headers(page),
      data: {
        title: "Far away supper", description: "Bring a dish.", localStart: "2031-06-14T14:00", planningZone: "America/Santiago", utcOffsetMinutes: -240,
        durationMinutes: 60, mode: "in-person", location: "Glasshouse", meetingUrl: "",
      },
    });
    expect(proposed.status()).toBe(201);
    const { id } = meetupWriteResultSchema.parse(await proposed.json());
    const detailPath = `/c/${community.slug}/meetups/${id}`;

    // Stands in for an older browser, which has no rules for a newer zone, from before the app loads.
    for (const current of [page, member]) {
      await current.addInitScript(() => {
        Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
          construct(target, args: Parameters<typeof Intl.DateTimeFormat>) {
            if (args[1]?.timeZone === "America/Santiago") throw new RangeError("Invalid time zone");
            return new target(...args);
          },
        });
      });
    }
    const fitsPhone = async (current: Page) => expect(await current.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    await member.goto(`/c/${community.slug}/home`);
    await expect(member.locator(".home-greeting").filter({ hasText: ", Far member" })).toBeVisible();
    await fitsPhone(member);
    await member.goto(detailPath);
    await expect(member.getByRole("heading", { name: /Far away supper/ })).toBeVisible();
    await member.getByRole("button", { name: "Suggest another time", exact: true }).click();
    await expect(member.getByText("This browser can’t work out times in Santiago. These times are in Los Angeles time.", { exact: true })).toBeVisible();
    await expect(member.getByText(/^Now planned for Sat, Jun 14, 2031, 11:00 AM/)).toBeVisible();
    await fillStart(member, "2031-06-15T10:00");
    await fitsPhone(member);
    await member.getByRole("button", { name: "Send suggestion", exact: true }).click();
    await expect(member.getByRole("region", { name: "Your Suggestion", exact: true })).toContainText("Jun 15, 2031");
    await member.getByRole("button", { name: "Edit suggestion", exact: true }).click();
    await expectStart(member, "2031-06-15T10:00");
    const read = async (from: Page) => meetupDetailSchema.parse(await (await from.request.get(`${apiPath}/${id}`)).json());
    const suggested = await read(member);
    expect(suggested.planningZone).toBe("America/Santiago");
    expect(suggested.timeSuggestions).toMatchObject({ suggestion: { startAt: "2031-06-15T17:00:00.000Z" } });

    expect((await member.request.put(`${apiPath}/${id}/rsvp`, {
      headers: headers(member),
      data: { proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: "in-person", declineReason: null },
    })).status()).toBe(200);
    expect((await page.request.post(`${apiPath}/${id}/confirm`, { headers: headers(page), data: { expectedVersion: 1 } })).status()).toBe(200);
    const finished = await read(page);

    await page.clock.setFixedTime(new Date("2031-06-16T00:00:00Z"));
    await page.goto(detailPath);
    await page.getByRole("link", { name: "Meet again", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Propose a Meetup", exact: true })).toBeVisible();
    await expect(page.getByText("This browser can’t work out times in Santiago. Choose another time zone, then enter the date and start time.", { exact: true }))
      .toBeVisible();
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Far away supper");
    await expect(page.getByLabel("Description (optional)", { exact: true })).toHaveValue("Bring a dish.");
    await expectStart(page, "");
    await fitsPhone(page);
    expect(await read(page)).toEqual(finished);
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
  }
});
