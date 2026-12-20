import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { breadcrumbLink, createCommunityWithApi, inviteWithApi, joinWithApi, joinMeetup, setFeature, signUp, waitForAnimations } from "./fixtures.js";

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
}

function timeFields(page: Page, label: string) {
  return page.getByRole("group", { name: label, exact: true });
}

async function fillTime(page: Page, label: string, date: string, time: string) {
  const fields = timeFields(page, label);
  await fields.getByLabel("Date", { exact: true }).fill(date);
  await fields.getByLabel("Starts", { exact: true }).fill(time);
}

test("a member finds a time with a ballot, members choose, and the organizer proposes the chosen time", async ({ page, browser }) => {
  // A long journey across an owner, an organizer, a voter on a phone, and an outsider.
  test.setTimeout(150_000);
  const organizerContext = await browser.newContext({ timezoneId: "America/Los_Angeles" });
  const voterContext = await browser.newContext({ viewport: { width: 320, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Asia/Tokyo" });
  const outsiderContext = await browser.newContext();
  try {
    const organizer = await organizerContext.newPage();
    const voter = await voterContext.newPage();
    const outsider = await outsiderContext.newPage();
    const errors: string[] = [];
    for (const current of [page, organizer, voter, outsider]) current.on("pageerror", (error) => errors.push(error.message));
    const communityName = "Ballot Garden";
    await signUp(page, "ballot-owner@example.test");
    const community = await createCommunityWithApi(page, communityName, "Ballot owner");
    const organizerEmail = "ballot-organizer@example.test";
    const voterEmail = "ballot-voter@example.test";
    await signUp(organizer, organizerEmail);
    await joinWithApi(organizer, await inviteWithApi(page, community.id, organizerEmail), "Ballot organizer");
    await signUp(voter, voterEmail);
    await joinWithApi(voter, await inviteWithApi(page, community.id, voterEmail), "Ballot voter");

    // A regular member offers three times, using the keyboard.
    await organizer.goto(`/c/${community.slug}/meetups`);
    const findATime = organizer.getByRole("link", { name: "Find a time", exact: true });
    await findATime.focus();
    await organizer.keyboard.press("Enter");
    await expect(organizer.getByRole("heading", { name: "Find a Time", exact: true })).toBeVisible();
    await expect(timeFields(organizer, "Third time")).toHaveCount(0);
    await expect(organizer.getByLabel("Location", { exact: true })).toHaveCount(0);
    await organizer.getByLabel("Title", { exact: true }).fill("Garden supper");
    await organizer.getByLabel("Description", { exact: true }).fill("Pick every evening that works.");
    await organizer.getByRole("button", { name: "1½ hr", exact: true }).click();
    const mode = organizer.getByRole("group", { name: "How people take part", exact: true });
    await mode.getByRole("button", { name: "Both", exact: true }).click();
    await expect(organizer.getByText("The location and meeting link are entered when a time is chosen.")).toBeVisible();
    await expect(organizer.getByText(/not who chose it/)).toBeVisible();
    await fillTime(organizer, "First time", "2030-06-15", "10:00");
    await fillTime(organizer, "Second time", "2030-06-16", "10:00");
    await organizer.getByRole("button", { name: "Add a third time", exact: true }).focus();
    await organizer.keyboard.press("Enter");
    await expect(timeFields(organizer, "Third time").getByLabel("Date", { exact: true })).toBeFocused();
    await fillTime(organizer, "Third time", "2030-06-16", "10:00");
    await organizer.getByRole("button", { name: "Share times", exact: true }).focus();
    await organizer.keyboard.press("Enter");
    await expect(organizer.getByText("Choose a different time for each option.", { exact: true })).toBeVisible();
    await expect(organizer.getByLabel("Title", { exact: true })).toHaveValue("Garden supper");
    await fillTime(organizer, "Third time", "2030-06-17", "10:00");
    await organizer.getByRole("button", { name: "Share times", exact: true }).focus();
    await organizer.keyboard.press("Enter");
    await expect(organizer.getByRole("heading", { name: "Garden supper", exact: true })).toBeVisible();
    await expect(organizer.getByText("Times shared.", { exact: true })).toBeVisible();
    await expect(organizer.getByText("Open", { exact: true })).toBeVisible();
    const ballotPath = new URL(organizer.url()).pathname;
    expect(ballotPath).toMatch(/\/meetups\/ballots\/[0-9a-f-]{36}$/);
    const ballotId = ballotPath.split("/").at(-1);
    if (!ballotId) throw new Error("Expected a persisted ballot ID");
    await expect(organizer.getByRole("checkbox")).toHaveCount(0);
    await expect(organizer.getByText("No one yet", { exact: true })).toHaveCount(3);

    // Another member finds it in Upcoming on a phone, chooses two times, revises, and keeps the answer after a reload.
    await voter.goto(`/c/${community.slug}/meetups`);
    const section = voter.getByRole("region", { name: "Choosing a Time", exact: true });
    await expect(section.getByRole("link", { name: /Garden supper/ })).toContainText("Choose");
    await expect(section.getByRole("link", { name: /Garden supper/ })).toContainText("Ballot organizer · 3 times");
    await noHorizontalOverflow(voter);
    await section.getByRole("link", { name: /Garden supper/ }).click();
    await expect(voter.getByRole("heading", { name: "Garden supper", exact: true })).toBeVisible();
    await expect(voter.getByText("Open", { exact: true })).toBeVisible();
    const ballotDetails = voter.getByRole("region", { name: "Ballot details", exact: true });
    await expect(ballotDetails.getByText("90 minutes", { exact: true })).toHaveCSS("font-size", "16px");
    await expect(voter.getByText(/members? can make this|No one yet/)).toHaveCount(0);
    const boxes = voter.getByRole("group", { name: "Which times work for you?", exact: true }).getByRole("checkbox");
    await expect(boxes).toHaveCount(3);
    await expect(voter.getByTestId("ballot-option").first().locator("time")).toHaveCSS("font-size", "16px");
    await expect(voter.getByTestId("ballot-option").first().locator("time")).toHaveCSS("font-variant-numeric", "tabular-nums");
    const votingTray = voter.getByRole("region", { name: "Save your times" });
    const saveTimes = votingTray.getByRole("button", { name: "Save my times", exact: true });
    await expect(votingTray).toHaveCSS("position", "fixed");
    await expect(saveTimes).toBeDisabled();
    const firstChoice = voter.getByTestId("ballot-option").first().locator("label");
    await expect(firstChoice).toHaveCSS("min-height", "52px");
    await expect(firstChoice.locator("time")).toContainText("2030");
    await firstChoice.tap({ position: { x: 8, y: 45 } });
    await expect(boxes.nth(0)).toBeChecked();
    await boxes.nth(2).check();
    await expect(voter.getByText("2 times selected", { exact: true })).toHaveCount(1);
    await saveTimes.click();
    await expect(voter.getByText("Times saved.", { exact: true })).toBeVisible();
    await expect(voter.getByText("You chose 2 times.", { exact: true })).toBeVisible();
    await expect(voter.getByText("2 times selected", { exact: true })).toHaveCount(0);
    await boxes.nth(2).uncheck();
    await boxes.nth(1).check();
    await saveTimes.click();
    await expect(voter.getByText("Times saved.", { exact: true })).toBeVisible();
    await voter.reload();
    await expect(boxes.nth(0)).toBeChecked();
    await expect(boxes.nth(1)).toBeChecked();
    await expect(boxes.nth(2)).not.toBeChecked();
    await expect(voter.getByText("You chose 2 times.", { exact: true })).toBeVisible();
    await noHorizontalOverflow(voter);
    const upcomingUrl = await (await breadcrumbLink(voter, "Back to Meetups")).getAttribute("href");
    if (!upcomingUrl) throw new Error("Expected a link to Upcoming Meetups");
    await voter.goto(upcomingUrl);
    await expect(voter.getByRole("region", { name: "Choosing a Time", exact: true }).getByRole("link", { name: /Garden supper/ })).not.toContainText("Choose");

    // The organizer sees totals, never names, and nobody can vote on their own ballot.
    await organizer.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(organizer.getByText("1 member can make this", { exact: true })).toHaveCount(2);
    await expect(organizer.getByText("No one yet", { exact: true })).toHaveCount(1);
    await expect(organizer.getByText("Ballot voter")).toHaveCount(0);
    await expect(organizer.getByRole("checkbox")).toHaveCount(0);
    await expect(organizer.getByRole("button", { name: /^Choose this time/ })).toHaveCount(3);

    // Choosing the second time asks for the join details inline; an invalid link keeps the input.
    await organizer.getByRole("button", { name: /^Choose this time/ }).nth(1).click();
    await expect(organizer.getByText(/asked to RSVP again/)).toBeVisible();
    await organizer.getByLabel("Location", { exact: true }).fill("Community garden gate");
    await organizer.getByLabel("Meeting URL", { exact: true }).fill("http://example.test/garden-call");
    await organizer.getByRole("button", { name: "Propose meetup", exact: true }).click();
    await expect(organizer.getByText("Enter an HTTPS meeting link without credentials.", { exact: true })).toBeVisible();
    await expect(organizer.getByLabel("Location", { exact: true })).toHaveValue("Community garden gate");
    await expect(organizer.getByLabel("Meeting URL", { exact: true })).toHaveValue("http://example.test/garden-call");
    await organizer.getByLabel("Meeting URL", { exact: true }).fill("https://example.test/garden-call");
    await organizer.getByLabel("Meeting URL", { exact: true }).press("Enter");
    await expect(organizer.getByText("Meetup proposed.", { exact: true })).toBeVisible();
    await expect(organizer.getByRole("heading", { name: "Garden supper", exact: true })).toBeVisible();
    await expect(organizer).toHaveURL(/\/meetups\/[0-9a-f-]{36}$/);
    await expect(organizer).not.toHaveURL(new RegExp(ballotId));
    await expect(organizer.getByText("Proposed", { exact: true })).toBeVisible();
    await expect(organizer.getByText("Community garden gate", { exact: true })).toBeVisible();
    await expect(organizer.locator(".meetup-counts")).toContainText("0 going · 0 maybe · 0 can’t");
    const meetupPath = new URL(organizer.url()).pathname;

    // The voter opens the old ballot link, follows it to the Meetup, and replies fresh.
    await voter.goto(ballotPath);
    await expect(voter.getByText("Time chosen", { exact: true })).toBeVisible();
    await expect(voter.getByRole("checkbox")).toHaveCount(0);
    await expect(voter.getByText("You chose this time")).toHaveCount(2);
    await noHorizontalOverflow(voter);
    await voter.getByRole("link", { name: "View meetup", exact: true }).click();
    await expect(voter).toHaveURL(new RegExp(meetupPath + "$"));
    await expect(voter.getByText("Awaiting your reply", { exact: true })).toBeVisible();
    await voter.getByRole("button", { name: "Yes", exact: true }).click();
    await joinMeetup(voter, "Online");
    await organizer.reload();
    await expect(organizer.locator(".meetup-counts")).toContainText("1 going");
    await organizer.getByRole("button", { name: "Confirm meetup", exact: true }).click();
    await expect(organizer.getByText("Confirmed", { exact: true })).toBeVisible();
    await voter.reload();
    await expect(voter.getByText("Confirmed", { exact: true })).toBeVisible();

    // The create page and its errors fit a phone, including a repeated wall time.
    await voter.goto(ballotPath.replace(/\/ballots\/[0-9a-f-]{36}$/, "/find-a-time"));
    await expect(await breadcrumbLink(voter, "Back to Meetups")).toHaveAttribute("href", /\/meetups\?view=upcoming$/);
    await voter.getByRole("button", { name: /^Time zone/ }).click();
    const zones = voter.getByRole("dialog", { name: "Time Zone" });
    await waitForAnimations(zones);
    await zones.getByRole("searchbox").fill("Los Angeles");
    await zones.getByRole("button", { name: /^Los Angeles/ }).click();
    await expect(zones).toHaveCount(0);
    await voter.getByRole("button", { name: "Add a third time", exact: true }).click();
    await fillTime(voter, "First time", "2030-11-03", "01:30");
    await expect(voter.getByLabel(/^Which time did you mean\? \(first time\)/)).toBeVisible();
    await voter.getByRole("button", { name: "Share times", exact: true }).click();
    await expect(voter.getByText("Enter a title.", { exact: true })).toBeVisible();
    await expect(voter.getByText("Enter a date and time.", { exact: true })).toHaveCount(2);
    await voter.getByLabel("Title", { exact: true }).fill("A future time");
    await fillTime(voter, "First time", "2030-11-04", "10:00");
    await fillTime(voter, "Second time", "2030-11-05", "10:00");
    await fillTime(voter, "Third time", "2030-11-06", "10:00");
    await voter.route("**/api/communities/*/meetup-ballots", async (route) => {
      await route.fulfill({ status: 400, json: { code: "INVALID_INPUT", fieldErrors: { options: ["Choose future start times."] } } });
    }, { times: 1 });
    await voter.getByRole("button", { name: "Share times", exact: true }).click();
    await expect(timeFields(voter, "First time").getByLabel("Date", { exact: true })).toBeFocused();
    await expect(voter.getByText("Choose future start times.", { exact: true })).toBeInViewport();
    await noHorizontalOverflow(voter);

    // A member of another community gets neither the page nor the data.
    await signUp(outsider, "ballot-outsider@example.test");
    const elsewhere = await createCommunityWithApi(outsider, "Ballot Elsewhere", "Elsewhere owner");
    await outsider.goto(ballotPath);
    await expect(outsider.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await outsider.goto(`/c/${elsewhere.slug}/meetups/ballots/${ballotId}`);
    await expect(outsider.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    expect((await outsider.request.get(`/api/communities/${elsewhere.id}/meetup-ballots/${ballotId}`)).status()).toBe(404);
    expect((await outsider.request.get(`/api/communities/${community.id}/meetup-ballots/${ballotId}`)).status()).toBe(404);

    await setFeature(page, community.slug, "Find a Time", "Off");
    await voter.goto(ballotPath);
    await expect(voter.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(voter.getByRole("link", { name: "Back to Meetups", exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all([organizerContext.close(), voterContext.close(), outsiderContext.close()]);
  }
});
