import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupDetailSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

test.use({ viewport: { width: 390, height: 844 } });

test("an organizer adds an arrival note that members read and are told about when it changes", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const outsiderContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const outsider = await outsiderContext.newPage();
    const errors: string[] = [];
    for (const current of [page, member, outsider]) current.on("pageerror", (error) => errors.push(error.message));
    const memberEmail = "arrival-member@example.test";
    await signUp(page, "arrival-owner@example.test");
    await createCommunity(page, "Arrival Garden", "Garden owner");
    const invitation = await invite(page, memberEmail);

    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await page.getByRole("link", { name: "Propose a meetup", exact: true }).click();
    await page.getByLabel("Title", { exact: true }).fill("Seed swap");
    await page.getByLabel("Date and time", { exact: true }).fill("2040-03-10T10:00");
    await page.getByLabel("Planning zone", { exact: true }).fill("UTC");
    await page.getByLabel("Location", { exact: true }).fill("Library");
    const note = page.getByLabel("Arrival note (optional)", { exact: true });
    await note.fill("We are at the long table by the window.");
    await page.getByLabel("Participation mode", { exact: true }).selectOption("online");
    await expect(note).toHaveCount(0);
    await page.getByLabel("Participation mode", { exact: true }).selectOption("in-person");
    await expect(note).toHaveValue("We are at the long table by the window.");
    await page.getByRole("button", { name: "Propose meetup", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Seed swap", exact: true })).toBeVisible();
    const detailPath = new URL(page.url()).pathname;
    const arrival = (current = page) => current.getByRole("definition").filter({ hasText: /table|flag/ });
    await expect(arrival()).toHaveText("We are at the long table by the window.");

    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, "Arrival Garden", "Garden member");
    await member.goto(detailPath);
    await expect(member.getByText("Arrival note", { exact: true })).toBeVisible();
    await expect(arrival(member)).toHaveText("We are at the long table by the window.");
    await member.getByRole("group", { name: "Can you make it?", exact: true }).getByText("Yes", { exact: true }).click();
    await member.getByRole("button", { name: "Save RSVP", exact: true }).click();
    await expect(member.getByText("RSVP saved.", { exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "Edit meetup", exact: true })).toHaveCount(0);

    await page.getByRole("link", { name: "Edit meetup", exact: true }).click();
    await page.getByLabel("Arrival note (optional)", { exact: true }).fill("Look for the green flag.");
    await expect(page.getByText("Members who replied will see that the arrival note changed. Their replies are kept.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(arrival()).toHaveText("Look for the green flag.");

    await member.getByRole("link", { name: "Meetups", exact: true }).click();
    const notice = member.locator("article.meetup-notice").filter({ hasText: "Seed swap" });
    await expect(notice).toContainText("Meetup updated");
    await expect(notice).toContainText("Changed arrival note.");
    await expect(notice).toContainText("No new RSVP is needed.");
    await notice.getByRole("link", { name: "Seed swap", exact: true }).click();
    await expect(arrival(member)).toHaveText("Look for the green flag.");
    await expect(member.getByRole("radio", { name: "Yes", exact: true })).toBeChecked();

    const communities = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
    const community = communities.find((entry) => entry.name === "Arrival Garden");
    if (!community) throw new Error("Expected the Arrival Garden community");
    const meetupId = detailPath.split("/").at(-1) ?? "";
    const detail = meetupDetailSchema.parse(await (await member.request.get(`/api/communities/${community.id}/meetups/${meetupId}`)).json());
    expect(detail.arrivalNote).toBe("Look for the green flag.");
    const memberEdit = await member.request.patch(`/api/communities/${community.id}/meetups/${meetupId}`, {
      headers: { origin: new URL(member.url()).origin, "idempotency-key": randomUUID() },
      data: { title: detail.title, localStart: "2040-03-10T10:00", planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60,
        mode: "in-person", location: "Library", arrivalNote: "Somewhere else.", expectedVersion: detail.version },
    });
    expect(memberEdit.status()).toBe(409);

    await signUp(outsider, "arrival-outsider@example.test");
    expect((await outsider.request.get(`/api/communities/${community.id}/meetups/${meetupId}`)).status()).toBe(404);
    await outsider.goto(detailPath);
    await expect(outsider.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(outsider.getByText("Look for the green flag.", { exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
    await outsiderContext.close();
  }
});
