import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

test.use({ viewport: { width: 390, height: 844 } });

async function send(page: Page, method: "POST" | "PUT", path: string, data: object) {
  const response = await page.request.fetch(path, {
    method, data, headers: { origin: new URL(page.url()).origin, "idempotency-key": randomUUID() },
  });
  expect(response.status()).toBeLessThan(300);
  return response;
}

test("a member sends private feedback after a Meetup starts and only the organizer reads it", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await memberContext.newPage();
    const errors: string[] = [];
    for (const current of [page, member]) current.on("pageerror", (error) => errors.push(error.message));
    const memberEmail = "feedback-member@example.test";
    await signUp(page, "feedback-owner@example.test");
    await createCommunity(page, "Feedback Garden", "Garden owner");
    const invitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, "Feedback Garden", "Garden member");

    const communities = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
    const community = communities.find((entry) => entry.name === "Feedback Garden");
    if (!community) throw new Error("Expected the Feedback Garden community");
    const base = `/api/communities/${community.id}/meetups`;
    // The server uses real time, so the Meetup starts at the next whole minute that is at least 25 seconds away.
    const start = new Date(Math.ceil((Date.now() + 25_000) / 60_000) * 60_000);
    const created = await send(page, "POST", base, {
      title: "Seed swap", description: "", localStart: start.toISOString().slice(0, 16), planningZone: "UTC", utcOffsetMinutes: 0,
      durationMinutes: 60, mode: "in-person", location: "Library",
    });
    const { id } = meetupWriteResultSchema.parse(await created.json());
    await send(member, "PUT", `${base}/${id}/rsvp`, {
      proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: null, shareAttendance: false, declineReason: null,
    });
    await send(page, "POST", `${base}/${id}/confirm`, { expectedVersion: 1 });
    const detailPath = `/c/${community.slug}/meetups/${id}`;

    await member.goto(detailPath);
    await page.goto(detailPath);
    await expect(page.getByRole("region", { name: "Private feedback" })).toHaveCount(0);
    const form = member.getByRole("region", { name: "Private feedback", exact: true });
    await expect(async () => {
      await member.reload();
      await expect(form.getByLabel("Your feedback", { exact: true })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 120_000, intervals: [2_000] });

    await expect(form.getByText("Only Garden owner can read this. Your community name shows with it.", { exact: true })).toBeVisible();
    await form.getByLabel("Your feedback", { exact: true }).fill("Loved the seed table.");
    await form.getByRole("button", { name: "Send feedback", exact: true }).click();
    await expect(member.getByText("Feedback sent.", { exact: true })).toBeVisible();
    await form.getByLabel("Your feedback", { exact: true }).fill("Loved the seed table.\nCome back soon.");
    await form.getByRole("button", { name: "Save feedback", exact: true }).click();
    await expect(member.getByText("Feedback saved.", { exact: true })).toBeVisible();

    await page.reload();
    const notes = page.getByRole("region", { name: "Private feedback", exact: true });
    await expect(notes.getByRole("heading", { name: "Garden member", exact: true })).toBeVisible();
    await expect(notes.locator(".reading-text")).toHaveText("Loved the seed table.\nCome back soon.");
    const detail = meetupDetailSchema.parse(await (await member.request.get(`${base}/${id}`)).json());
    expect(detail.feedback).toMatchObject({ role: "author", canWrite: true, note: { version: 2 } });

    await form.getByRole("button", { name: "Delete feedback", exact: true }).click();
    await expect(form.getByText("Delete your feedback? Garden owner won’t be able to read it anymore.", { exact: true })).toBeVisible();
    await form.getByRole("button", { name: "Yes, delete feedback", exact: true }).click();
    await expect(member.getByText("Feedback deleted.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(notes.getByText("No feedback yet.", { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
  }
});
