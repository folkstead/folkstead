import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunity, goToYourCommunities, invite, join, signUp } from "./fixtures.js";

const first = { name: "Usual Times Garden", slug: "usual-times-garden" };
const second = { name: "Second Times Garden", slug: "second-times-garden" };
const prompt = "When Are You Usually Free?";
const saved = "Usual times saved.";
const phone = { width: 390, height: 844 };

let contexts: BrowserContext[] = [];
let alice: Page;
let bob: Page;
let firstMeetup = "";

async function phoneMember(browser: Browser) {
  const context = await browser.newContext({ viewport: phone, isMobile: true, hasTouch: true });
  contexts.push(context);
  return context.newPage();
}

async function proposeMeetup(owner: Page, communityName: string) {
  const communities = communitiesSchema.parse(await (await owner.request.get("/api/me/communities")).json());
  const community = communities.find((item) => item.name === communityName);
  if (!community) throw new Error("Expected the community");
  const response = await owner.request.post("/api/communities/" + community.id + "/meetups", {
    headers: { origin: new URL(owner.url()).origin, "idempotency-key": randomUUID() },
    data: {
      title: "Garden picnic", localStart: "2040-06-10T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
      durationMinutes: 60, mode: "in-person", location: "Garden gate",
    },
  });
  expect(response.status()).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await response.json());
  return "/c/" + community.slug + "/meetups/" + id;
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  const ownerContext = await browser.newContext();
  contexts.push(ownerContext);
  const owner = await ownerContext.newPage();
  alice = await phoneMember(browser);
  bob = await phoneMember(browser);
  await signUp(owner, "usual-owner@example.test");
  await createCommunity(owner, first.name, "Garden owner");
  const aliceLink = await invite(owner, "usual-alice@example.test");
  const bobLink = await invite(owner, "usual-bob@example.test");
  firstMeetup = await proposeMeetup(owner, first.name);
  await goToYourCommunities(owner);
  await createCommunity(owner, second.name, "Second owner");
  const secondLink = await invite(owner, "usual-alice@example.test");
  await signUp(alice, "usual-alice@example.test", new URL(aliceLink).pathname);
  await join(alice, first.name, "Alice");
  await signUp(bob, "usual-bob@example.test", new URL(bobLink).pathname);
  await join(bob, first.name, "Bob");
  await alice.goto(new URL(secondLink).pathname);
  await join(alice, second.name, "Alice second");
});

test.afterAll(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
});

async function rsvp(page: Page, answer: "Yes" | "Maybe") {
  await page.getByRole("group", { name: "Can you make it?", exact: true }).getByText(answer, { exact: true }).click();
  const checked = page.waitForResponse((response) => response.request().method() === "GET" && response.url().endsWith("/usual-times/me"));
  await page.getByRole("button", { name: "Save RSVP", exact: true }).click();
  await expect(page.getByText("RSVP saved.", { exact: true })).toBeVisible();
  await checked;
}

function grid(page: Page) {
  return page.getByRole("group", { name: "Usual free times", exact: true });
}
const pressed = (page: Page) => grid(page).locator("button[aria-pressed=true]");

async function expectUsable(page: Page) {
  const buttons = grid(page).getByRole("button");
  expect(await buttons.count()).toBe(21 + 3 + 7);
  for (const box of await buttons.evaluateAll((items) => items.map((item) => {
    const { width, height } = item.getBoundingClientRect();
    return { width, height };
  }))) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test("a first RSVP offers the grid once, and saved times show on the profile page", async () => {
  test.setTimeout(120_000);
  await alice.goto(firstMeetup);
  await expect(alice.getByRole("heading", { name: prompt, exact: true })).toHaveCount(0);
  await rsvp(alice, "Yes");
  const heading = alice.getByRole("heading", { name: prompt, exact: true });
  await expect(heading).toBeVisible();
  await expect(alice.getByText("Organizers see how many members a time suits, never who.", { exact: true })).toBeVisible();
  await expect(alice.getByText("Tap a day or a time of day to fill or clear all of it.", { exact: true })).toBeVisible();

  const monday = grid(alice).getByRole("button", { name: "Monday, all day", exact: true });
  await monday.click();
  await expect(pressed(alice)).toHaveCount(3);
  await monday.click();
  await expect(pressed(alice)).toHaveCount(0);
  await grid(alice).getByRole("button", { name: "Evening after 5", exact: true }).click();
  await expect(pressed(alice)).toHaveCount(7);
  await grid(alice).getByRole("button", { name: "Monday morning", exact: true }).click();
  await expect(pressed(alice)).toHaveCount(8);
  await expect(grid(alice).getByRole("button", { name: "Tuesday morning", exact: true })).toHaveAttribute("aria-pressed", "false");

  await expectUsable(alice);
  await alice.setViewportSize({ width: 320, height: 700 });
  await expectUsable(alice);
  await alice.setViewportSize(phone);

  await alice.getByRole("button", { name: "Save times", exact: true }).click();
  await expect(alice.getByText(saved, { exact: true })).toBeVisible();
  await expect(heading).toHaveCount(0);
  await rsvp(alice, "Maybe");
  await expect(heading).toHaveCount(0);

  await alice.goto("/c/" + first.slug + "/profile");
  await expect(alice.getByRole("heading", { name: "Usual Times", exact: true })).toBeVisible();
  await alice.getByRole("link", { name: "Edit usual times", exact: true }).click();
  await expect(alice.getByRole("heading", { name: prompt, level: 1 })).toBeVisible();
  await expect(alice.getByRole("button", { name: "Not now", exact: true })).toHaveCount(0);
  await expect(pressed(alice)).toHaveCount(8);
  await expect(grid(alice).getByRole("button", { name: "Monday morning", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expectUsable(alice);

  await grid(alice).getByRole("button", { name: "Monday morning", exact: true }).click();
  await grid(alice).getByRole("button", { name: "Friday morning", exact: true }).click();
  await alice.getByRole("button", { name: "Save times", exact: true }).click();
  await expect(alice.getByText(saved, { exact: true })).toBeVisible();
  await alice.reload();
  await expect(grid(alice).getByRole("button", { name: "Friday morning", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(grid(alice).getByRole("button", { name: "Monday morning", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(pressed(alice)).toHaveCount(8);
  await alice.getByRole("link", { name: "Back to Profile", exact: true }).click();
  await expect(alice.getByRole("heading", { name: "Edit Profile", exact: true })).toBeVisible();
});

test("Not now answers the prompt for good and leaves an empty grid", async () => {
  await bob.goto(firstMeetup);
  await rsvp(bob, "Yes");
  await expect(bob.getByRole("heading", { name: prompt, exact: true })).toBeVisible();
  await bob.getByRole("button", { name: "Not now", exact: true }).click();
  await expect(bob.getByRole("heading", { name: prompt, exact: true })).toHaveCount(0);
  await expect(bob.getByText(saved, { exact: true })).toHaveCount(0);
  await rsvp(bob, "Maybe");
  await expect(bob.getByRole("heading", { name: prompt, exact: true })).toHaveCount(0);
  await bob.goto("/c/" + first.slug + "/profile/usual-times");
  await expect(grid(bob)).toBeVisible();
  await expect(pressed(bob)).toHaveCount(0);
});

test("the same account has its own empty grid in another community", async () => {
  await alice.goto("/c/" + second.slug + "/profile/usual-times");
  await expect(grid(alice)).toBeVisible();
  await expect(pressed(alice)).toHaveCount(0);
  await alice.goto("/c/" + first.slug + "/profile/usual-times");
  await expect(pressed(alice)).toHaveCount(8);
});
