import { expect, test } from "@playwright/test";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { createCommunity, goToYourCommunities, invite, join, setFeature, signUp } from "./fixtures.js";

const first = { name: "Call Garden", slug: "call-garden" };
const second = { name: "Call Orchard", slug: "call-orchard" };
const aliceName = "Alexandrina Featherstonehaugh-Montgomery";
const badge = "Available to call";
const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };
const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
// Fixed so the zone sent with Alice's times is the same on every machine.
const zoneId = "America/New_York";

let contexts: BrowserContext[] = [];
let owner: Page;
let alice: Page;
let bob: Page;

async function member(browser: Browser, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ viewport, timezoneId: zoneId, ...(viewport.width < 600 ? { isMobile: true, hasTouch: true } : {}) });
  contexts.push(context);
  return context.newPage();
}

const row = (page: Page, name: string) => page.getByRole("list", { name: "Members", exact: true }).getByRole("listitem").filter({ hasText: name });
const switchBox = (page: Page) => page.getByRole("checkbox", { name: "Show when I’m available to call", exact: true });
const panel = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Available to Call", level: 2 }) });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function expectBadgeInDirectoryAndProfile(page: Page, slug: string) {
  await page.goto("/c/" + slug + "/members");
  await expect(row(page, aliceName)).toContainText(badge);
  await expect(row(page, "Garden owner")).not.toContainText(badge);
  await expect(page.getByText("Monday", { exact: false })).toHaveCount(0);
  await row(page, aliceName).getByRole("link").click();
  await expect(page.getByRole("heading", { name: aliceName, level: 1 })).toBeVisible();
  await expect(page.locator(".profile-header").getByText(badge, { exact: true })).toBeVisible();
  await expect(page.getByText("Monday", { exact: false })).toHaveCount(0);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  owner = await member(browser, desktop);
  alice = await member(browser, phone);
  bob = await member(browser, phone);
  await signUp(owner, "call-owner@example.test");
  await createCommunity(owner, first.name, "Garden owner");
  const aliceLink = await invite(owner, "call-alice@example.test");
  const bobLink = await invite(owner, "call-bob@example.test");
  // New communities start with Available to call off.
  await setFeature(owner, first.slug, "Available to Call", "On");
  await goToYourCommunities(owner);
  await createCommunity(owner, second.name, "Orchard owner");
  const secondLink = await invite(owner, "call-alice@example.test");
  await setFeature(owner, second.slug, "Available to Call", "On");
  await signUp(alice, "call-alice@example.test", new URL(aliceLink).pathname);
  await join(alice, first.name, aliceName);
  await signUp(bob, "call-bob@example.test", new URL(bobLink).pathname);
  await join(bob, first.name, "Bob");
  await alice.goto(new URL(secondLink).pathname);
  await join(alice, second.name, "Alice second");
});

test.afterAll(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
});

test("the switch is disabled until usual times are saved, then turns the badge on", async () => {
  test.setTimeout(120_000);
  await alice.goto("/c/" + first.slug + "/profile");
  await expect(alice.getByRole("heading", { name: "Available to Call", level: 2 })).toBeVisible();
  await expect(switchBox(alice)).toBeDisabled();
  await expect(panel(alice)).toContainText("Set your usual times first. The badge follows them.");
  await alice.getByRole("link", { name: "Set usual times", exact: true }).click();
  await expect(alice).toHaveURL(/\/account\/usual-times$/);
  await expect(alice.getByText("If you show Available to call in a community, the badge follows these times.", { exact: true })).toBeVisible();
  const grid = alice.getByRole("group", { name: "Usual free times", exact: true });
  for (const day of days) await grid.getByRole("button", { name: day + ", all day", exact: true }).click();
  await expect(grid.locator("button[aria-pressed=true]")).toHaveCount(21);
  await alice.getByRole("button", { name: "Save times", exact: true }).click();
  await expect(alice.getByText("Usual times saved.", { exact: true })).toBeVisible();

  await alice.goto("/c/" + first.slug + "/profile");
  await expect(switchBox(alice)).toBeEnabled();
  await expect(switchBox(alice)).not.toBeChecked();
  await expect(panel(alice)).toContainText("Your usual times use the time zone of the device you saved them on.");
  await switchBox(alice).click();
  await expect(alice.getByText("Available to call turned on.", { exact: true })).toBeVisible();
  await expect(switchBox(alice)).toBeChecked();
  await alice.reload();
  await expect(switchBox(alice)).toBeChecked();
  await expect(alice.getByText(badge, { exact: true })).toHaveCount(0);

  await alice.goto("/c/" + second.slug + "/profile");
  await expect(switchBox(alice)).not.toBeChecked();
  await expect(switchBox(alice)).toBeEnabled();
});

test("other members see the badge in the directory and on the profile, never the times", async () => {
  await bob.setViewportSize(phone);
  await expectBadgeInDirectoryAndProfile(bob, first.slug);
  await expect(bob.getByText("Update usual times")).toHaveCount(0);
  expect(await noOverflow(bob)).toBe(true);
  await expectBadgeInDirectoryAndProfile(owner, first.slug);
  await alice.goto("/c/" + first.slug + "/members");
  await expect(row(alice, aliceName)).toContainText(badge);
});

test("a long name with the badge wraps without horizontal scroll at 320px", async () => {
  await bob.setViewportSize({ width: 320, height: 700 });
  await bob.goto("/c/" + first.slug + "/members");
  await expect(row(bob, aliceName)).toContainText(badge);
  expect(await noOverflow(bob)).toBe(true);
  await bob.setViewportSize(phone);
});

test("a second community shows no badge", async () => {
  await owner.goto("/c/" + second.slug + "/members");
  await expect(row(owner, "Alice second")).toBeVisible();
  await expect(row(owner, "Alice second")).not.toContainText(badge);
  await expect(owner.getByText(badge, { exact: true })).toHaveCount(0);
});

test("turning it off removes the badge", async () => {
  await alice.goto("/c/" + first.slug + "/profile");
  await switchBox(alice).click();
  await expect(alice.getByText("Available to call turned off.", { exact: true })).toBeVisible();
  await expect(switchBox(alice)).not.toBeChecked();
  await bob.goto("/c/" + first.slug + "/members");
  await expect(row(bob, aliceName)).toBeVisible();
  await expect(bob.getByText(badge, { exact: true })).toHaveCount(0);
  await owner.goto("/c/" + first.slug + "/members");
  await expect(owner.getByText(badge, { exact: true })).toHaveCount(0);
});

test("the owner turning the feature off hides the badge and the setting, and turning it on brings both back", async () => {
  test.setTimeout(120_000);
  await alice.goto("/c/" + first.slug + "/profile");
  await switchBox(alice).click();
  await expect(alice.getByText("Available to call turned on.", { exact: true })).toBeVisible();
  await bob.goto("/c/" + first.slug + "/members");
  await expect(row(bob, aliceName)).toContainText(badge);

  await setFeature(owner, first.slug, "Available to Call", "Off");

  await bob.goto("/c/" + first.slug + "/members");
  await expect(row(bob, aliceName)).toBeVisible();
  await expect(bob.getByText(badge, { exact: true })).toHaveCount(0);
  await row(bob, aliceName).getByRole("link").click();
  await expect(bob.getByRole("heading", { name: aliceName, level: 1 })).toBeVisible();
  await expect(bob.locator(".profile-header").getByText(badge, { exact: true })).toHaveCount(0);
  expect(await noOverflow(bob)).toBe(true);

  await alice.goto("/c/" + first.slug + "/profile");
  await expect(alice.getByRole("heading", { name: "Privacy", level: 2 })).toBeVisible();
  await expect(alice.getByRole("heading", { name: "Available to Call", level: 2 })).toHaveCount(0);
  await expect(switchBox(alice)).toHaveCount(0);
  expect(await noOverflow(alice)).toBe(true);

  await setFeature(owner, first.slug, "Available to Call", "On");

  await bob.goto("/c/" + first.slug + "/members");
  await expect(row(bob, aliceName)).toContainText(badge);
  await alice.goto("/c/" + first.slug + "/profile");
  await expect(alice.getByRole("heading", { name: "Available to Call", level: 2 })).toBeVisible();
  await expect(switchBox(alice)).toBeChecked();
});
