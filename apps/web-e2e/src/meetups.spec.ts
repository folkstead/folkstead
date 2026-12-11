import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

test("members propose, reply, confirm, revise and cancel a scoped hybrid meetup", async ({ page, browser }) => {
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const outsiderContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const outsider = await outsiderContext.newPage();
    const errors: string[] = [];
    for (const current of [page, member, outsider]) current.on("pageerror", error => errors.push(error.message));
    const communityName = "Meetup Garden";
    const memberEmail = "meetup-member@example.test";
    await signUp(page, "meetup-owner@example.test");
    await createCommunity(page, communityName, "Garden owner");
    const invitation = await invite(page, memberEmail);
    await expect(page.getByRole("link", { name: "Meetups", exact: true })).toBeVisible();
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, communityName, "Garden member");

    // A regular member organizes; the owner participates without confirming for them.
    await member.getByRole("link", { name: "Meetups", exact: true }).click();
    await member.getByRole("link", { name: "Propose a meetup", exact: true }).click();
    await member.getByLabel("Title", { exact: true }).fill("Hybrid garden planning");
    await member.getByLabel("Description", { exact: true }).fill("Bring ideas for our shared garden.");
    await member.getByLabel("Date and time", { exact: true }).fill("2030-06-15T10:00");
    await member.getByLabel("Planning zone", { exact: true }).fill("America/Los_Angeles");
    await member.getByLabel("Duration (minutes)", { exact: true }).fill("60");
    await member.getByLabel("Participation mode", { exact: true }).selectOption("hybrid");
    await member.getByLabel("Location", { exact: true }).fill("Community garden gate");
    await member.getByLabel("Meeting URL", { exact: true }).fill("https://example.test/garden-call");
    await member.getByRole("button", { name: "Propose meetup", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Hybrid garden planning", exact: true })).toBeVisible();
    const detailPath = new URL(member.url()).pathname;
    const meetupId = detailPath.split("/").at(-1);
    if (!meetupId) throw new Error("Expected a persisted meetup ID");
    await expect(member.getByText("Proposed", { exact: true })).toBeVisible();
    await expect(member.getByRole("radio", { name: "Yes", exact: true })).toHaveCount(0);

    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: "Hybrid garden planning", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Hybrid garden planning", exact: true })).toHaveCount(1);
    await page.getByRole("link", { name: "Your Communities", exact: true }).click();
    await createCommunity(page, "Other meetup garden", "Other garden owner");
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("heading", { name: "No upcoming meetups", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Needs Your Reply", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Hybrid garden planning", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Your Communities", exact: true }).click();
    await page.getByRole("link", { name: communityName, exact: true }).click();
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: "Hybrid garden planning", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Hybrid garden planning", exact: true }).click();
    await expect(page.getByRole("button", { name: "Confirm meetup", exact: true })).toHaveCount(0);
    await page.getByRole("group", { name: "Can you make it?", exact: true }).getByText("Yes", { exact: true }).click();
    await page.getByLabel("How will you join?", { exact: true }).selectOption("online");
    await expect(page.getByRole("checkbox", { name: "Share my attendance with this community", exact: true })).not.toBeChecked();
    await page.getByRole("checkbox", { name: "Share my attendance with this community", exact: true }).check();
    await page.getByRole("button", { name: "Save RSVP", exact: true }).click();
    await expect(page.getByText("RSVP saved.", { exact: true })).toBeVisible();

    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Needs Your Reply", exact: true })).toHaveCount(0);
    await expect(page.getByText("Your reply: Yes", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Hybrid garden planning", exact: true }).click();
    await page.getByRole("button", { name: "Clear RSVP", exact: true }).click();
    await expect(page.getByText("RSVP cleared.", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: "Hybrid garden planning", exact: true })).toBeVisible();
    await expect(page.getByText("Your reply: Yes", { exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Hybrid garden planning", exact: true }).click();
    await page.getByRole("group", { name: "Can you make it?", exact: true }).getByText("Yes", { exact: true }).click();
    await page.getByLabel("How will you join?", { exact: true }).selectOption("online");
    await page.getByRole("checkbox", { name: "Share my attendance with this community", exact: true }).check();
    await page.getByRole("button", { name: "Save RSVP", exact: true }).click();
    await expect(page.getByText("RSVP saved.", { exact: true })).toBeVisible();

    await member.reload();
    await expect(member.getByRole("listitem").filter({ hasText: "Garden owner · Yes · Online" })).toBeVisible();
    await member.getByRole("button", { name: "Confirm meetup", exact: true }).click();
    await expect(member.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "Join online", exact: true })).toHaveAttribute("href", "https://example.test/garden-call");
    await page.reload();
    await expect(page.getByRole("radio", { name: "Yes", exact: true })).toBeChecked();
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("region", { name: "Next Confirmed Meetup", exact: true }).getByRole("link", { name: "Hybrid garden planning", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Hybrid garden planning", exact: true })).toHaveCount(1);

    await member.getByRole("link", { name: "Edit meetup", exact: true }).click();
    await member.getByLabel("Date and time", { exact: true }).fill("2030-06-16T10:00");
    await member.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(member.getByText("Proposed", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: "Hybrid garden planning", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Next Confirmed Meetup", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Hybrid garden planning", exact: true }).click();
    await expect(page.getByRole("radio", { name: "Yes", exact: true })).not.toBeChecked();
    await page.getByRole("group", { name: "Can you make it?", exact: true }).getByText("Maybe", { exact: true }).click();
    await page.getByLabel("How will you join?", { exact: true }).selectOption("in-person");
    await page.getByRole("button", { name: "Save RSVP", exact: true }).click();
    await expect(page.getByText("RSVP saved.", { exact: true })).toBeVisible();
    await member.reload();
    await member.getByRole("button", { name: "Confirm meetup", exact: true }).click();
    await expect(member.getByText("Confirmed", { exact: true })).toBeVisible();
    await member.getByRole("button", { name: "Cancel meetup", exact: true }).click();
    await member.getByRole("button", { name: "Yes, cancel meetup", exact: true }).click();
    await expect(member.getByText("Cancelled", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Hybrid garden planning", exact: true })).toBeVisible();
    await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save RSVP", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Join online", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await expect(page.getByRole("link", { name: "Hybrid garden planning", exact: true })).toBeVisible();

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
    await expect(page.getByRole("region", { name: "Next Confirmed Meetup", exact: true }).getByRole("link", { name: "Confirmed beyond first page", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("article")).toHaveCount(3);
    await expect(page.getByRole("link", { name: "Future proposal 4", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Load more meetups", exact: true }).click();
    await expect(page.getByRole("article")).toHaveCount(24);
    await expect(page.getByRole("button", { name: "Load more meetups", exact: true })).toHaveCount(0);
    for (const name of ["Confirmed beyond first page", "Future proposal 1", "Future proposal 2", "Future proposal 3", "Future proposal 22"]) {
      await expect(page.getByRole("link", { name, exact: true })).toHaveCount(1);
    }
    await signUp(outsider, "meetup-outsider@example.test");
    await expect(outsider.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();
    expect((await outsider.request.get(`/api/communities/${community.id}/meetups`)).status()).toBe(404);
    expect((await outsider.request.get(`/api/communities/${community.id}/meetups/${meetupId}`)).status()).toBe(404);
    await outsider.goto(detailPath);
    await expect(outsider.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(outsider.getByText("Hybrid garden planning", { exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
    await outsiderContext.close();
  }
});
