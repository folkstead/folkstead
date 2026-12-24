import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";

const viewport = { width: 390, height: 844 };
const plan = {
  title: "Seed swap", description: "", localStart: "2040-07-10T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
  durationMinutes: 60, mode: "in-person", location: "Library",
};

/** Marks the document, so the test can tell an update in place from a reload. */
const mark = (page: Page) => page.evaluate(() => { document.documentElement.dataset.liveMark = "kept"; });
const marked = (page: Page) => page.evaluate(() => document.documentElement.dataset.liveMark);

test("two phones with Meetups open see each other's changes without reloading, and never lose a draft", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  if (!baseURL) throw new Error("Expected an application URL");
  await page.setViewportSize(viewport);
  const other = await browser.newContext({ viewport, baseURL });
  try {
    const mae = await other.newPage();
    const errors: string[] = [];
    for (const current of [page, mae]) current.on("pageerror", (error) => errors.push(error.message));
    const streams: string[] = [];
    mae.on("request", (request) => { if (request.url().endsWith("/events") || request.url().includes("/events?")) streams.push(request.url()); });

    await signUp(page, "live-organizer@example.test");
    const community = await createCommunityWithApi(page, "Live Garden", "Olive");
    const invitation = await inviteWithApi(page, community.id, "live-mae@example.test");
    await signUp(mae, "live-mae@example.test");
    await joinWithApi(mae, invitation, "Mae");

    const headers = () => ({ origin: new URL(baseURL).origin, "idempotency-key": randomUUID() });
    const api = `/api/communities/${community.id}/meetups`;
    const list = `/c/${community.slug}/meetups`;

    // A new Meetup appears on an open list.
    await mae.goto(list);
    await expect(mae.getByRole("heading", { name: "Meetups", exact: true, level: 1 })).toBeVisible();
    await mark(mae);
    const created = await page.request.post(api, { headers: headers(), data: plan });
    expect(created.status()).toBe(201);
    const { id } = meetupWriteResultSchema.parse(await created.json());
    const entry = mae.getByRole("link", { name: /Seed swap/ }).first();
    await expect(entry).toBeVisible();

    // A live list read cannot replace the featured reply while its retry is unresolved.
    const priority = mae.getByRole("region", { name: "Needs Your Reply", exact: true });
    await mae.route("**/rsvp", (route) => route.abort("connectionreset"), { times: 1 });
    await priority.getByRole("button", { name: "Yes", exact: true }).click();
    const listRetry = priority.getByRole("button", { name: "Try again", exact: true });
    await expect(listRetry).toBeVisible();
    expect((await page.request.post(api, {
      headers: headers(), data: { ...plan, title: "A later meetup", localStart: "2040-07-12T10:00" },
    })).status()).toBe(201);
    await expect(mae.locator(".live-update")).toContainText("These meetups were updated.");
    await expect(listRetry).toBeVisible();
    await listRetry.click();
    await expect(priority.getByText("You’re going", { exact: true })).toBeVisible();
    await expect(mae.getByRole("link", { name: /Seed swap/ })).toHaveCount(1);
    await priority.getByRole("button", { name: "Change", exact: true }).click();
    const change = mae.getByRole("dialog", { name: "Change Your Reply" });
    await change.getByRole("button", { name: "Remove my reply", exact: true }).click();
    await expect(mae.getByText("Reply cleared.", { exact: true })).toBeVisible();

    // Both open it. A reply on one phone reaches the other.
    await entry.click();
    await page.goto(`${list}/${id}`);
    await expect(page.getByRole("heading", { name: "Seed swap" })).toBeVisible();
    await mark(page);
    const reply = mae.getByRole("region", { name: "Your reply" });
    // A failed detail read-back may still recover from the save's live update.
    await mae.route(`**/meetups/${id}`, (route) => route.abort("connectionreset"), { times: 1 });
    await reply.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(mae.getByText("Reply saved.")).toBeVisible();
    await expect(reply.getByRole("button", { name: "Change", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Who’s coming" })).toContainText("Mae");

    // Mae's next reply may not have arrived; the organizer confirms and then renames the Meetup meanwhile.
    await reply.getByRole("button", { name: "Change", exact: true }).click();
    await mae.route("**/rsvp", (route) => route.abort("connectionreset"), { times: 1 });
    await change.getByRole("button", { name: "Maybe", exact: true }).click();
    const again = reply.getByRole("button", { name: "Try again", exact: true });
    await expect(again).toBeVisible();
    const before = await again.boundingBox();
    await page.getByRole("button", { name: "Confirm meetup" }).click();
    const update = mae.locator(".live-update");
    await expect(update).toContainText("This meetup was updated.");
    expect((await page.request.patch(`${api}/${id}`, { headers: headers(), data: { ...plan, title: "Seed and plant swap", expectedVersion: 2 } })).status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Seed and plant swap" })).toBeVisible();
    expect(await again.boundingBox()).toEqual(before);
    await expect(mae.getByRole("heading", { name: "Seed swap" })).toBeVisible();
    // Clear of the tray and the phone bar, with a full-size button.
    const refresh = update.getByRole("button", { name: "Refresh to see the update" });
    const [notice, tray] = await Promise.all([update.locator(".notice").boundingBox(), reply.boundingBox()]);
    if (!notice || !tray) throw new Error("Expected the notice and the reply");
    expect(notice.y + notice.height <= tray.y || notice.y >= tray.y + tray.height).toBe(true);
    expect((await refresh.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await refresh.click();
    await expect(mae.getByRole("heading", { name: "Seed and plant swap" })).toBeVisible();
    await expect(update).toBeEmpty();
    await again.click();
    await expect(reply.getByText("You said maybe", { exact: true })).toBeVisible();

    // With the edit form open, a change made elsewhere is offered and the form keeps what was typed.
    await page.goto(`${list}/${id}/edit`);
    const title = page.getByLabel("Title", { exact: true });
    await title.fill("My unsaved title");
    expect((await page.request.patch(`${api}/${id}`, { headers: headers(), data: { ...plan, title: "Renamed elsewhere", expectedVersion: 3 } })).status()).toBe(200);
    await expect(page.locator(".live-update")).toContainText("This meetup was updated.");
    await expect(title).toHaveValue("My unsaved title");
    // Nothing is unsaved on the other phone, so it simply follows.
    await expect(mae.getByRole("heading", { name: "Renamed elsewhere" })).toBeVisible();

    expect(await marked(mae)).toBe("kept");
    // One community stream for every page visited, opened once.
    expect(streams.filter((url) => new URL(url).pathname === `/api/communities/${community.id}/events`)).toHaveLength(1);
    for (const current of [page, mae]) expect(await current.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    expect(errors).toEqual([]);
  } finally {
    await other.close();
  }
});
