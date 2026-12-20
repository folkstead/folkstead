import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { z } from "zod";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";

/*
 * Home, Quick Invites, Activity Ideas, and Discussions follow the community's one live stream. Olive changes things through
 * the API while Mae has a page open on a phone; Mae's page never reloads and never loses what she is writing.
 */

const viewport = { width: 390, height: 844 };
const createdSchema = z.object({ id: z.uuid() });

async function twoMembers(page: Page, browser: Browser, baseURL: string | undefined, name: string) {
  if (!baseURL) throw new Error("Expected an application URL");
  await page.setViewportSize(viewport);
  const context = await browser.newContext({ viewport, baseURL });
  const mae = await context.newPage();
  const errors: string[] = [];
  const streams: string[] = [];
  mae.on("pageerror", (error) => errors.push(error.message));
  mae.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.endsWith("/events")) streams.push(pathname);
  });
  const key = name.toLowerCase().replaceAll(" ", "-");
  const email = `${key}-mae@example.test`;
  await signUp(page, `${key}-olive@example.test`);
  const community = await createCommunityWithApi(page, name, "Olive");
  const [invitation] = await Promise.all([inviteWithApi(page, community.id, email), signUp(mae, email)]);
  await joinWithApi(mae, invitation, "Mae");

  const api = `/api/communities/${community.id}`;
  const send = async (method: "POST" | "PUT" | "PATCH", path: string, data: object) => {
    const response = await page.request.fetch(`${api}/${path}`, { method, headers: { origin: new URL(baseURL).origin, "idempotency-key": randomUUID() }, data });
    expect(response.ok(), `${method} ${path}: ${await response.text()}`).toBe(true);
    return response;
  };
  return {
    mae, email, community, send, streams, root: `/c/${community.slug}`,
    create: async (path: string, data: object) => createdSchema.parse(await (await send("POST", path, data)).json()).id,
    close: () => context.close(),
    /** Opens a page for Mae, and marks the document so `kept` can tell an update in place from a reload. */
    open: async (path: string) => {
      streams.length = 0;
      await mae.goto(path);
      await expect(mae.getByRole("heading", { level: 1 })).toBeVisible();
      await mae.evaluate(() => { document.documentElement.dataset.liveMark = "kept"; });
    },
    /** The same document is still open, on one community stream, and fits the phone. */
    kept: async () => {
      expect(await mae.evaluate(() => document.documentElement.dataset.liveMark)).toBe("kept");
      expect(streams.filter((path) => path === api + "/events")).toHaveLength(1);
      expect(await mae.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      expect(errors).toEqual([]);
    },
  };
}

/** The waiting update, which must sit clear of the phone bar with a full-size button. Returns that button. */
async function waitingUpdate(page: Page, message: string) {
  const update = page.locator(".live-update");
  await expect(update).toContainText(message);
  const refresh = update.getByRole("button", { name: "Refresh to see the update" });
  const [notice, bar, button] = await Promise.all([update.locator(".notice").boundingBox(), page.locator(".community-mobile-nav").boundingBox(), refresh.boundingBox()]);
  if (!notice || !bar || !button) throw new Error("Expected the notice, its button, and the phone bar");
  expect(notice.y + notice.height).toBeLessThanOrEqual(bar.y);
  expect(button.height).toBeGreaterThanOrEqual(44);
  return refresh;
}

test("an open Home shows announcements, Meetups, and recent activity as they happen, in its own community only", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const { mae, email, root, create, send, open, kept, close } = await twoMembers(page, browser, baseURL, "Live Home");
  try {
    const elsewhere = await createCommunityWithApi(page, "Live Elsewhere", "Olive");
    await joinWithApi(mae, await inviteWithApi(page, elsewhere.id, email), "Mae");
    const other = await mae.context().newPage();
    const otherReads: string[] = [];
    await other.goto(`/c/${elsewhere.slug}/home`);
    await expect(other.getByRole("region", { name: "Recent Activity", exact: true })).toContainText("Mae joined");
    // Let the read that follows opening the stream happen first.
    await other.waitForTimeout(1_000);
    other.on("request", (request) => { if (new URL(request.url()).pathname.endsWith("/home")) otherReads.push(request.url()); });

    await open(root + "/home");
    const activity = mae.getByRole("region", { name: "Recent Activity", exact: true });
    await expect(activity).toContainText("Mae joined");
    await create("chat/announcements/messages", { body: "Garden day on Saturday" });
    await expect(activity.getByRole("link", { name: /posted an announcement/ })).toBeVisible();
    await expect(activity).toContainText("Garden day on Saturday");
    await expect(mae.getByRole("region", { name: "Unread", exact: true })).toContainText("1");

    const meetup = await create("meetups", {
      title: "Seed swap", description: "", localStart: "2040-07-10T10:00", planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Library",
    });
    await expect(activity).toContainText("Seed swap");
    await expect(mae.getByRole("region", { name: "Needs Your Reply", exact: true })).toContainText("Seed swap");
    await send("POST", `meetups/${meetup}/confirm`, { expectedVersion: 1 });
    await expect(mae.getByRole("region", { name: "Next Meetup", exact: true })).toContainText("Seed swap");
    await create("activity-ideas", { title: "Bike repair", description: "" });
    await expect(activity).toContainText("Bike repair");
    await kept();

    expect(otherReads).toEqual([]);
    await expect(other.getByRole("region", { name: "Recent Activity", exact: true })).not.toContainText("Garden day");
  } finally {
    await close();
  }
});

test("open Quick Invites follow along, and an invite being edited keeps its draft", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const { mae, root, create, send, open, kept, close, community } = await twoMembers(page, browser, baseURL, "Live Invites");
  try {
    const startAt = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 3 * 3_600_000).toISOString();
    const invite = { title: "Coffee soon?", startAt, mode: "in-person", place: "Corner cafe", address: "" };
    await open(root + "/meetups/quick-invites");
    await expect(mae.getByText("No active invites")).toBeVisible();
    const id = await create("meetups/quick-invites", invite);
    await expect(mae.getByRole("link", { name: "Coffee soon?" })).toBeVisible();
    await mae.getByRole("link", { name: "Coffee soon?" }).click();
    await expect(mae.getByRole("heading", { level: 1, name: "Coffee soon?" })).toBeVisible();

    // The organizer's open page gains Mae's reply.
    await page.goto(`${root}/meetups/quick-invites/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Coffee soon?" })).toBeVisible();
    await mae.getByRole("button", { name: "I’m interested", exact: true }).click();
    await expect(page.getByText("Mae", { exact: true })).toBeVisible();

    // The organizer edits on one phone while the same invite is changed from another.
    await page.getByRole("link", { name: "Edit invite" }).click();
    const title = page.getByLabel("Title", { exact: true });
    await title.fill("My unsaved title");
    const shown = z.object({ version: z.number() }).parse(await (await page.request.get(`/api/communities/${community.id}/meetups/quick-invites/${id}`)).json());
    await send("PATCH", `meetups/quick-invites/${id}`, { ...invite, title: "Tea soon?", place: "Garden cafe", expectedVersion: shown.version });
    await expect(mae.getByRole("heading", { level: 1, name: "Tea soon?" })).toBeVisible();
    const refresh = await waitingUpdate(page, "This invite was updated.");
    await expect(title).toHaveValue("My unsaved title");
    await refresh.click();
    await expect(page.getByLabel("Place name")).toHaveValue("Garden cafe");
    await expect(title).toHaveValue("My unsaved title");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(mae.getByRole("heading", { level: 1, name: "My unsaved title" })).toBeVisible();
    await kept();
  } finally {
    await close();
  }
});

test("open Activity Ideas follow along, and wait while an idea is being closed", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const { mae, root, create, send, open, kept, close } = await twoMembers(page, browser, baseURL, "Live Ideas");
  try {
    await open(root + "/meetups/ideas");
    await expect(mae.getByText("No open ideas")).toBeVisible();
    const first = await create("activity-ideas", { title: "Bike repair", description: "" });
    await expect(mae.getByRole("heading", { name: "Bike repair" })).toBeVisible();

    // Mae's own idea, with its close confirmation open while Olive replies to it.
    await mae.getByRole("link", { name: "Suggest an activity" }).click();
    await mae.getByLabel("Title", { exact: true }).fill("Kite day");
    await send("PUT", `activity-ideas/${first}/interest`, { interested: true });
    await expect(mae.getByLabel("Title", { exact: true })).toHaveValue("Kite day");
    await mae.getByRole("button", { name: "Post idea" }).click();
    await expect(mae.getByRole("heading", { level: 1, name: "Kite day" })).toBeVisible();
    const kite = new URL(mae.url()).pathname.split("/").at(-1) ?? "";
    await mae.getByRole("button", { name: "Close idea", exact: true }).click();
    await expect(mae.getByText("Close “Kite day”?")).toBeVisible();
    await send("PUT", `activity-ideas/${kite}/interest`, { interested: true });
    const refresh = await waitingUpdate(mae, "This idea was updated.");
    await expect(mae.getByText("Close “Kite day”?")).toBeVisible();
    await expect(mae.getByText("0 interested")).toBeVisible();
    await refresh.click();
    await expect(mae.getByText("1 interested")).toBeVisible();
    await expect(mae.locator(".live-update")).toBeEmpty();

    // Back on the list, an idea that closes leaves the open view by itself.
    await mae.getByRole("button", { name: "Keep open", exact: true }).click();
    await mae.getByRole("link", { name: "Activity Ideas" }).first().click();
    await expect(mae.getByRole("heading", { name: "Bike repair" })).toBeVisible();
    await send("POST", `activity-ideas/${first}/close`, { expectedVersion: 1 });
    await expect(mae.getByRole("heading", { name: "Bike repair" })).toBeHidden();
    await expect(mae.getByRole("heading", { name: "Kite day" })).toBeVisible();
    await kept();
  } finally {
    await close();
  }
});

test("open Discussions gain topics and replies, and keep the words being written", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const { mae, root, create, open, kept, close } = await twoMembers(page, browser, baseURL, "Live Discussions");
  try {
    await open(root + "/conversations");
    await expect(mae.getByText("No discussions yet")).toBeVisible();
    const topic = await create("threads", { title: "Seed library", body: "Where should it live?" });
    const entry = mae.getByRole("link", { name: "Seed library" });
    await expect(entry).toBeVisible();

    const words = mae.getByLabel("Your message", { exact: true });
    const start = mae.getByRole("button", { name: "Start a discussion", exact: true });
    const sheet = mae.getByRole("dialog", { name: "Start a Discussion" });
    await start.click();
    await mae.getByLabel("Topic", { exact: true }).fill("My topic");
    await words.fill("My words");
    await create(`threads/${topic}/replies`, { body: "By the gate." });
    await sheet.getByRole("button", { name: "Close" }).click();
    const refreshList = await waitingUpdate(mae, "Discussions were updated.");
    await expect(mae.getByText("1 reply")).toBeHidden();
    await refreshList.click();
    await expect(mae.getByText("1 reply")).toBeVisible();
    await start.click();
    await expect(words).toHaveValue("My words");
    await sheet.getByRole("button", { name: "Close" }).click();

    await entry.click();
    await expect(mae.getByRole("heading", { level: 1, name: "Seed library" })).toBeVisible();
    await create(`threads/${topic}/replies`, { body: "Or in the shed." });
    await expect(mae.getByText("Or in the shed.")).toBeVisible();

    const reply = mae.getByLabel("Reply to this discussion");
    await reply.fill("The shed has room");
    await create(`threads/${topic}/replies`, { body: "The shed leaks." });
    const refreshTopic = await waitingUpdate(mae, "This discussion was updated.");
    await expect(mae.getByText("The shed leaks.")).toBeHidden();
    await refreshTopic.click();
    await expect(mae.getByText("The shed leaks.")).toBeVisible();
    await expect(reply).toHaveValue("The shed has room");
    await mae.getByRole("button", { name: "Reply", exact: true }).click();
    await expect(mae.getByText("Reply posted.")).toBeVisible();
    await expect(mae.locator(".reply-list")).toContainText("The shed has room");
    await kept();
  } finally {
    await close();
  }
});
