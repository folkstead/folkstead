import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`Welcome buddies protects a private greeting at ${viewport.width}px`, async ({ page, browser, baseURL }) => {
    test.setTimeout(90_000);
    if (!baseURL) throw new Error("Expected an application URL");
    await page.setViewportSize(viewport);
    const volunteerContext = await browser.newContext({ viewport, baseURL });
    const requesterContext = await browser.newContext({ viewport, baseURL });
    try {
      const mae = await volunteerContext.newPage();
      const tess = await requesterContext.newPage();
      const errors: string[] = [];
      for (const current of [page, mae, tess]) current.on("pageerror", (error) => errors.push(error.message));
      const name = `Welcome Garden ${viewport.width}`;
      await signUp(page, `welcome-owner-${viewport.width}@example.test`);
      const community = await createCommunityWithApi(page, name, "Garden owner");
      for (const [current, member] of [[mae, "Mae"], [tess, "Tess"]] as const) {
        const email = `welcome-${member.toLowerCase()}-${viewport.width}@example.test`;
        const invitation = await inviteWithApi(page, community.id, email);
        await signUp(current, email);
        await joinWithApi(current, invitation, member);
      }

      const headers = () => ({ origin: new URL(baseURL).origin, "idempotency-key": randomUUID() });
      const meetups = `/api/communities/${community.id}/meetups`;
      const response = await page.request.post(meetups, { headers: headers(), data: {
        title: "Seed swap", description: "", localStart: "2040-07-10T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
        durationMinutes: 60, mode: "in-person", location: "Library", arrivalNote: "Look for the blue flag.",
      } });
      expect(response.status()).toBe(201);
      const { id } = meetupWriteResultSchema.parse(await response.json());
      const path = `${meetups}/${id}`;
      for (const current of [mae, tess]) {
        const privacy = await current.request.put(`/api/communities/${community.id}/attendance-sharing/me`, {
          headers: headers(), data: { shown: false, expectedShown: true },
        });
        expect(privacy.status()).toBe(200);
        const reply = await current.request.put(`${path}/rsvp`, { headers: headers(), data: {
          answer: "yes", participationMode: null, declineReason: null, proposalRevision: 1, expectedRsvpVersion: 0,
        } });
        expect(reply.status()).toBe(200);
      }
      expect((await page.request.post(`${path}/confirm`, { headers: headers(), data: { expectedVersion: 1 } })).status()).toBe(200);
      const detail = `/c/${community.slug}/meetups/${id}`;
      const panel = (current: Page) => current.getByRole("region", { name: "Welcome Buddies" });
      await mae.goto(detail);
      await expect(panel(mae)).toBeVisible();
      await expect(panel(mae)).toContainText("No volunteers are available right now.");
      await expect(panel(mae)).toContainText("even if you hide your name on meetups");
      await panel(mae).getByRole("button", { name: "Volunteer to greet someone" }).click();
      await expect(panel(mae)).toContainText("No requests yet.");
      await tess.goto(detail);
      await expect(tess.getByText("Look for the blue flag.")).toBeVisible();
      const send = panel(tess).getByRole("button", { name: "Send request" });
      await expect(send).toBeDisabled();
      await panel(tess).getByRole("radio", { name: "Mae" }).check();
      await expect(panel(tess)).toContainText("Mae will see your name and know you’re going");
      await send.click();
      await expect(panel(tess)).toContainText("Waiting for a reply");
      await expect(panel(tess).getByRole("heading")).toBeFocused();

      await page.goto(detail);
      await expect(page.getByRole("heading", { name: "Seed swap" })).toBeVisible();
      await expect(panel(page)).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Attendance and RSVP" })).not.toContainText("Mae");
      await expect(page.getByRole("region", { name: "Attendance and RSVP" })).not.toContainText("Tess");
      await mae.getByRole("button", { name: "Refresh", exact: true }).click();
      await expect(panel(mae)).toContainText("Tess asked for a greeting");
      if (viewport.width === 1280) {
        await panel(tess).getByRole("button", { name: "Cancel request" }).click();
        await panel(tess).getByRole("button", { name: "Yes, cancel" }).click();
        await expect(panel(tess).getByRole("button", { name: "Send request" })).toBeVisible();
        await expect(panel(tess)).not.toContainText("Your greeting is no longer arranged.");
        await mae.getByRole("button", { name: "Refresh", exact: true }).click();
        await expect(panel(mae)).toContainText("A greeting request ended.");
        await panel(tess).getByRole("radio", { name: "Mae" }).check();
        await send.click();
        await expect(panel(tess)).toContainText("Waiting for a reply");
        await mae.getByRole("button", { name: "Refresh", exact: true }).click();
        await panel(mae).getByRole("button", { name: "Decline Tess’s request" }).click();
        await expect(panel(mae)).toContainText("No requests yet.");
        await tess.getByRole("button", { name: "Refresh", exact: true }).click();
        await expect(panel(tess)).toContainText("Your greeting is no longer arranged.");
        await panel(mae).getByRole("button", { name: "Stop volunteering" }).click();
        await panel(mae).getByRole("button", { name: "Keep volunteering" }).click();
        await expect(panel(mae).getByRole("button", { name: "Stop volunteering" })).toBeFocused();
        await panel(mae).getByRole("button", { name: "Stop volunteering" }).click();
        await panel(mae).getByRole("button", { name: "Stop volunteering", exact: true }).last().click();
        await expect(panel(mae).getByRole("button", { name: "Volunteer to greet someone" })).toBeVisible();
      } else {
        await panel(mae).getByRole("button", { name: "Accept Tess’s request" }).click();
        await expect(panel(mae)).toContainText("Greeting arranged");
        await panel(mae).getByRole("button", { name: "Cancel greeting" }).click();
        await expect(panel(mae)).toContainText("This also withdraws your offer to greet someone.");
        await panel(mae).getByRole("button", { name: "Keep it" }).click();
        await tess.getByRole("button", { name: "Refresh", exact: true }).click();
        await expect(panel(tess)).toContainText("Mae will greet you.");
        await panel(tess).getByRole("button", { name: "Message Mae" }).click();
        await expect(tess).toHaveURL(/\/chat\/messages\/[a-f0-9-]+$/);
        await expect(tess.getByLabel("Message", { exact: true })).toHaveAttribute("placeholder", "Message Mae");
        const conversation = new URL(tess.url()).pathname.split("/").at(-1);
        const block = `/api/communities/${community.id}/direct-messages/${conversation}/block`;
        expect((await tess.request.put(block, { headers: headers() })).status()).toBe(200);
        expect((await tess.request.delete(block, { headers: headers() })).status()).toBe(200);
        await tess.goto(detail);
        await expect(panel(tess)).toContainText("Your greeting is no longer arranged.");
        await expect(panel(tess).getByRole("button", { name: "Message Mae" })).toHaveCount(0);
        await mae.getByRole("button", { name: "Refresh", exact: true }).click();
        await expect(panel(mae)).toContainText("A greeting request ended.");
      }
      expect(await tess.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      expect(errors).toEqual([]);
    } finally {
      await volunteerContext.close();
      await requesterContext.close();
    }
  });
}
