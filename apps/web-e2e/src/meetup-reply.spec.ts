import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page, Request } from "@playwright/test";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunityWithApi, expectUnclippedFocusRing, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";

const viewport = { width: 320, height: 700 };

test("a one-tap reply is sent once, retried as itself, and never resent over a change", async ({ page, browser, baseURL }) => {
  if (!baseURL) throw new Error("Expected an application URL");
  test.setTimeout(120_000);
  const other = await browser.newContext({ viewport, baseURL });
  try {
    await signUp(page, "reply-owner@example.test");
    const community = await createCommunityWithApi(page, "Reply Garden", "Olive");
    const invitation = await inviteWithApi(page, community.id, "reply-mae@example.test");
    const mae = await other.newPage();
    const errors: string[] = [];
    mae.on("pageerror", (error) => errors.push(error.message));
    await signUp(mae, "reply-mae@example.test");
    await joinWithApi(mae, invitation, "Mae");

    const api = `/api/communities/${community.id}/meetups`;
    const headers = (current: Page) => ({ origin: new URL(current.url()).origin, "idempotency-key": randomUUID() });
    const plan = {
      title: "Seed swap", description: "Bring seeds.", localStart: "2040-06-01T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
      durationMinutes: 60, mode: "in-person", location: "Library",
    };
    const created = await page.request.post(api, { headers: headers(page), data: plan });
    expect(created.status()).toBe(201);
    const { id } = meetupWriteResultSchema.parse(await created.json());
    const read = async () => meetupDetailSchema.parse(await (await mae.request.get(`${api}/${id}`)).json());
    const sent: Request[] = [];
    mae.on("request", (request) => { if (request.method() === "PUT" && request.url().endsWith("/rsvp")) sent.push(request); });
    const key = (index: number) => sent[index]?.headers()["idempotency-key"];

    await mae.goto(`/c/${community.slug}/meetups/${id}`);
    const reply = mae.getByRole("region", { name: "Your reply", exact: true });
    const button = (name: string) => reply.getByRole("button", { name, exact: true });
    const sheet = mae.getByRole("dialog", { name: "Change Your Reply", exact: true });
    const choice = (name: string) => sheet.getByRole("button", { name, exact: true });
    await page.goto(`/c/${community.slug}/meetups/${id}`);
    const hosting = page.getByRole("region", { name: "Confirm meetup", exact: true });
    await expect(hosting.getByText("You’re hosting", { exact: true })).toBeVisible();
    await expect(hosting.getByRole("button")).toHaveText("Confirm meetup");

    // A double tap sends one reply, and its second tap does not reach Change.
    await button("Yes").dblclick();
    await expect(reply.getByText("You’re going", { exact: true })).toBeFocused();
    await expect(button("Change")).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(await read()).toMatchObject({ ownRsvp: { answer: "yes", version: 1 }, counts: { yes: 1, maybe: 0, no: 0 } });
    const own = mae.getByRole("region", { name: "Who’s coming", exact: true }).getByRole("listitem").first();
    await expect(own).toContainText("You");
    expect(await mae.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    // The keyboard goes on from the result to the Privacy link, then Change.
    await mae.keyboard.press("Tab");
    await expectUnclippedFocusRing(reply.getByRole("link", { name: "Privacy settings", exact: true }), ".tray");
    await mae.keyboard.press("Tab");
    await expectUnclippedFocusRing(button("Change"), ".tray");

    // The server saves the next reply, but its answer never arrives: not shown as saved, and Try again sends the same operation.
    await button("Change").click();
    await mae.emulateMedia({ forcedColors: "active" });
    await expect(choice("Yes")).toHaveCSS("border-top-style", "double");
    await expect(choice("Maybe")).toHaveCSS("border-top-style", "solid");
    await mae.emulateMedia({ forcedColors: "none" });
    await mae.route("**/rsvp", async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    }, { times: 1 });
    await choice("Maybe").click();
    await expect(reply.getByText("Your reply may not have been saved.", { exact: true })).toBeVisible();
    await expect(reply.getByText(/^(You’re going|You said maybe)$/)).toHaveCount(0);
    await expect(button("Try again")).toBeFocused();
    expect((await read()).ownRsvp).toMatchObject({ answer: "maybe", version: 2 });
    await button("Try again").click();
    await expect(reply.getByText("You said maybe", { exact: true })).toBeVisible();
    expect(sent).toHaveLength(3);
    expect(key(2)).toBe(key(1));
    expect(key(1)).not.toBe(key(0));
    expect(sent[2]?.postData()).toBe(sent[1]?.postData());
    expect((await read()).ownRsvp).toMatchObject({ answer: "maybe", version: 2 });

    // Offline, a reply that never left is also only uncertain.
    await button("Change").click();
    await other.setOffline(true);
    await choice("Yes").click();
    await expect(button("Try again")).toBeVisible();
    await expect(reply.getByText("You’re going", { exact: true })).toHaveCount(0);
    await other.setOffline(false);
    await button("Try again").click();
    await expect(reply.getByText("You’re going", { exact: true })).toBeVisible();
    expect(key(4)).toBe(key(3));
    expect((await read()).ownRsvp).toMatchObject({ answer: "yes", version: 3 });

    // The proposal moves while a reply is on its way: the page shows the change and asks again, and sends nothing for the member.
    await button("Change").click();
    const { version } = await read();
    await mae.route("**/rsvp", async (route) => {
      expect((await page.request.patch(`${api}/${id}`, { headers: headers(page), data: { ...plan, localStart: "2040-06-08T10:00", expectedVersion: version } })).status()).toBe(200);
      await route.continue();
    }, { times: 1 });
    await choice("No").click();
    await expect(reply.getByText("This meetup changed. Check the details, then reply.", { exact: true })).toBeVisible();
    await expect(reply.getByText("Can you make it?", { exact: true })).toBeVisible();
    await expect(mae.getByRole("region", { name: "Meetup details", exact: true }).locator("time")).toHaveAttribute("datetime", "2040-06-08T10:00:00.000Z");
    expect(sent).toHaveLength(6);
    expect(await read()).toMatchObject({ ownRsvp: { answer: null }, counts: { yes: 0, maybe: 0, no: 0 } });

    // A reply made in another tab first is shown, not replaced.
    const { proposalRevision, ownRsvp } = await read();
    await mae.route("**/rsvp", async (route) => {
      expect((await mae.request.put(`${api}/${id}/rsvp`, {
        headers: headers(mae),
        data: { answer: "maybe", participationMode: "in-person", declineReason: null, proposalRevision, expectedRsvpVersion: ownRsvp.version },
      })).status()).toBe(200);
      await route.continue();
    }, { times: 1 });
    await button("Yes").click();
    await expect(reply.getByText("Your reply changed somewhere else.", { exact: true })).toBeVisible();
    await expect(reply.getByText("You said maybe", { exact: true })).toBeVisible();
    expect(sent).toHaveLength(7);
    expect((await read()).ownRsvp.answer).toBe("maybe");
    await button("Change").click();
    await choice("Remove my reply").click();
    await expect(button("Yes")).toBeVisible();
    expect((await read()).ownRsvp.answer).toBeNull();
    await button("Yes").click();
    await expect(reply.getByText("You’re going", { exact: true })).toBeVisible();
    // The dashboard also writes against both versions, and never sends a stale answer over a moved proposal.
    const next = await page.request.post(api, { headers: headers(page), data: { ...plan, title: "Garden walk" } });
    const walk = meetupWriteResultSchema.parse(await next.json());
    await mae.goto("/communities/dashboard");
    await mae.getByRole("button", { name: /^Needs reply/ }).click();
    const row = mae.getByRole("group", { name: "Reply to Garden walk in Reply Garden" });
    const attempts: Request[] = [];
    await mae.route("**/dashboard-reply/*", async (route) => {
      if (route.request().method() === "PUT") {
        attempts.push(route.request());
        expect((await page.request.patch(api + "/" + walk.id, { headers: headers(page),
          data: { ...plan, title: "Garden walk", localStart: "2040-06-09T10:00", expectedVersion: 1 } })).status()).toBe(200);
      }
      await route.continue();
    });
    await row.getByRole("button", { name: "Yes" }).dblclick();
    await expect(row.getByText("Can you make it?")).toBeVisible();
    await expect(mae.locator(".agenda-time")).toHaveAttribute("datetime", "2040-06-09T10:00:00.000Z");
    const changed = row.getByText("This meetup changed. Check the details, then reply.", { exact: true });
    await expect(changed).toBeVisible();
    await expect(changed).toBeFocused();
    expect(attempts).toHaveLength(1);
    expect(meetupDetailSchema.parse(await (await mae.request.get(api + "/" + walk.id)).json()).ownRsvp.answer).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await other.close();
  }
});
