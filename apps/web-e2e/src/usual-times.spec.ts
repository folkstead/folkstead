import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { backLink, createCommunity, goToYourCommunities, invite, join, openAccountMenu, signUp } from "./fixtures.js";

const first = { name: "Usual Times Garden", slug: "usual-times-garden" };
const second = { name: "Second Times Garden", slug: "second-times-garden" };
const title = "Usual Times";
const line = "Tell organizers when you\u2019re usually free.";
const saved = "Usual times saved.";
const phone = { width: 390, height: 844 };

let contexts: BrowserContext[] = [];
let owner: Page;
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
  owner = await ownerContext.newPage();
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
  const checked = page.waitForResponse((response) => response.request().method() === "GET" && response.url().endsWith("/api/account/usual-times"));
  await page.getByRole("button", { name: answer, exact: true }).click();
  await expect(page.getByText("Reply saved.", { exact: true })).toBeVisible();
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

async function openFromMenu(page: Page) {
  await (await openAccountMenu(page)).getByRole("link", { name: "Usual Times", exact: true }).click();
  await expect(page).toHaveURL(/\/account\/usual-times$/);
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
}

test("returns from account settings to either community on a phone, and guards unsaved times", async () => {
  for (const [path, pageTitle] of [[`/c/${first.slug}/home`, "Home"], [`/c/${second.slug}/meetups`, "Meetups"]] as const) {
    for (const settings of ["Notifications", "Usual Times"]) {
      await alice.goto(path);
      await (await openAccountMenu(alice)).getByRole("link", { name: settings, exact: true }).press("Enter");
      const heading = alice.getByRole("heading", { name: settings, level: 1, exact: true });
      await expect(heading).toBeVisible();
      await expect.poll(async () => await heading.evaluate((element) => document.activeElement === element)
        || await alice.locator(".shell > [role=status]").textContent() === settings).toBe(true);
      const back = await backLink(alice, "Back to " + pageTitle);
      await expect(back).toHaveAttribute("href", path);
      if (settings === "Usual Times") {
        const slot = grid(alice).getByRole("button", { name: "Monday morning", exact: true });
        await slot.click();
        await back.click();
        const keep = alice.getByRole("button", { name: "Keep editing", exact: true });
        await expect(keep).toBeFocused();
        await keep.click();
        await expect(slot).toHaveAttribute("aria-pressed", "true");
        await back.click();
        await alice.getByRole("button", { name: "Discard changes", exact: true }).click();
      } else await back.click();
      await expect(alice).toHaveURL(path);
    }
  }

  for (const [settings, path] of [["Notifications", "/account/notifications"], ["Usual Times", "/account/usual-times"]] as const) {
    await alice.goto("/communities");
    await (await openAccountMenu(alice)).getByRole("link", { name: settings, exact: true }).click();
    await expect(await backLink(alice, "Back to Your Communities")).toHaveAttribute("href", "/communities");
    await alice.goto(path + "?returnTo=https%3A%2F%2Fexample.test");
    await expect(await backLink(alice, "Back to Your Communities")).toHaveAttribute("href", "/communities");
  }
});

test("falls back when access to the origin is lost after opening settings", async () => {
  await alice.goto(`/c/${second.slug}/home`);
  await openFromMenu(alice);
  const back = await backLink(alice, "Back to Home");
  const origin = "**/api/communities/" + second.slug;
  await alice.route(origin, (route) => route.fulfill({ status: 403, json: {} }));
  try {
    await back.click();
    await expect(alice).toHaveURL("/communities");
  } finally {
    await alice.unroute(origin);
  }
});

test("a first RSVP offers a reminder line, and times saved on the account page persist", async () => {
  test.setTimeout(120_000);
  await alice.goto(firstMeetup);
  await expect(alice.getByText(line, { exact: true })).toHaveCount(0);
  await rsvp(alice, "Yes");
  const reminder = alice.getByRole("group", { name: "Usual times", exact: true });
  await expect(reminder.getByText(line, { exact: true })).toBeVisible();
  await reminder.getByRole("link", { name: "Set usual times", exact: true }).click();
  await expect(alice).toHaveURL(/\/account\/usual-times$/);
  await expect(alice.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(alice.getByRole("region", { name: "When are you available for group meetups?", exact: true }))
    .toHaveAccessibleDescription("Include times you already keep for other groups. These are times you could meet, not a promise to come.");
  await expect(alice.getByText("These times apply in all your communities. Organizers see how many members a time suits, never who.", { exact: true })).toBeVisible();

  await expect(alice.getByText("Your Yes stays if a meetup moves to a usual time that same day. Others may guess you’re free then.", { exact: true })).toBeVisible();

  const monday = grid(alice).getByRole("button", { name: "Monday, all day", exact: true });
  const discard = alice.getByRole("button", { name: "Discard", exact: true });
  await expect(discard).toHaveCount(0);
  await monday.click();
  await expect(pressed(alice)).toHaveCount(3);
  await discard.click();
  await expect(pressed(alice)).toHaveCount(0);
  await expect(discard).toHaveCount(0);
  await grid(alice).getByRole("button", { name: "Evening after 5", exact: true }).click();
  await expect(pressed(alice)).toHaveCount(7);
  await grid(alice).getByRole("button", { name: "Monday morning", exact: true }).click();
  await expect(pressed(alice)).toHaveCount(8);
  await expect(grid(alice).getByRole("button", { name: "Tuesday morning", exact: true })).toHaveAttribute("aria-pressed", "false");

  await expectUsable(alice);
  await alice.setViewportSize({ width: 320, height: 700 });
  await expectUsable(alice);
  await expect(alice.getByText("These times apply in all your communities. Organizers see how many members a time suits, never who.", { exact: true })).toHaveCSS("font-size", "16px");
  await expect(monday).toHaveCSS("font-size", "14px");
  await alice.setViewportSize(phone);

  await alice.getByRole("button", { name: "Save times", exact: true }).click();
  await expect(alice.getByText(saved, { exact: true })).toBeVisible();
  await expect(alice).toHaveURL(/\/account\/usual-times$/);
  await alice.reload();
  await expect(pressed(alice)).toHaveCount(8);
  await expect(grid(alice).getByRole("button", { name: "Monday morning", exact: true })).toHaveAttribute("aria-pressed", "true");
  await alice.getByRole("button", { name: "Confirm times", exact: true }).click();
  await expect(alice.getByText(saved, { exact: true })).toBeVisible();
  await expect(alice).toHaveURL(/\/account\/usual-times$/);

  await alice.goto(firstMeetup);
  await openFromMenu(alice);
  await expect(pressed(alice)).toHaveCount(8);
  await alice.goto(firstMeetup);
  await alice.getByRole("button", { name: "Change", exact: true }).click();
  await rsvp(alice, "Maybe");
  await expect(alice.getByRole("group", { name: "Usual times", exact: true })).toHaveCount(0);
});

test("Not now answers the reminder and leaves an empty grid", async () => {
  await bob.goto(firstMeetup);
  await rsvp(bob, "Yes");
  await expect(bob.getByText(line, { exact: true })).toBeVisible();
  await bob.getByRole("button", { name: "Not now", exact: true }).click();
  await expect(bob.getByText(line, { exact: true })).toHaveCount(0);
  await bob.getByRole("button", { name: "Change", exact: true }).click();
  await rsvp(bob, "Maybe");
  await expect(bob.getByText(line, { exact: true })).toHaveCount(0);
  await openFromMenu(bob);
  await expect(grid(bob)).toBeVisible();
  await expect(pressed(bob)).toHaveCount(0);
});

test("the grid is account-wide: the same in another community, empty for another account", async () => {
  await alice.goto("/c/" + second.slug + "/home");
  await openFromMenu(alice);
  await expect(pressed(alice)).toHaveCount(8);
  await owner.goto("/account/usual-times");
  await expect(grid(owner)).toBeVisible();
  await expect(pressed(owner)).toHaveCount(0);
});
