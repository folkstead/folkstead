import { expect, test } from "@playwright/test";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, expectStart, fillStart, goToYourCommunities, invite, join, signUp } from "./fixtures.js";

const phone = { width: 390, height: 844 };
const first = { name: "Suggested Garden", slug: "suggested-garden" };
const second = { name: "Other Suggested Garden", slug: "other-suggested-garden" };
const quiet = { name: "Quiet Suggested Garden", slug: "quiet-suggested-garden" };
const findATime = (slug: string) => "/c/" + slug + "/meetups/find-a-time";
const proposal = (slug: string) => "/c/" + slug + "/meetups/new";
const thursday = { day: "thu", part: "evening" };
const saturday = { day: "sat", part: "afternoon" };
const sunday = { day: "sun", part: "morning" };

let contexts: BrowserContext[] = [];
let owner: Page;
let alice: Page;
let bob: Page;

async function phoneMember(browser: Browser) {
  const context = await browser.newContext({ viewport: phone, isMobile: true, hasTouch: true, timezoneId: "UTC", locale: "en-US" });
  contexts.push(context);
  return context.newPage();
}

async function saveUsualTimes(page: Page, slots: object[], timeZone?: string) {
  const saved = await page.context().request.put("/api/account/usual-times", { headers: { origin: new URL(page.url()).origin }, data: { slots, timeZone } });
  expect(saved.status()).toBe(200);
}

const suggestions = (page: Page) => page.getByRole("group", { name: "Suggested times", exact: true });

async function expectUsable(page: Page) {
  for (const height of await suggestions(page).getByRole("button").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))) {
    expect(height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  owner = await phoneMember(browser);
  alice = await phoneMember(browser);
  bob = await phoneMember(browser);
  await signUp(owner, "suggest-owner@example.test");
  await createCommunity(owner, first.name, "Garden owner");
  const aliceLink = await invite(owner, "suggest-alice@example.test");
  const bobLink = await invite(owner, "suggest-bob@example.test");
  await signUp(alice, "suggest-alice@example.test", new URL(aliceLink).pathname);
  await join(alice, first.name, "Alice");
  await signUp(bob, "suggest-bob@example.test", new URL(bobLink).pathname);
  await join(bob, first.name, "Bob");
  await saveUsualTimes(alice, [thursday, saturday]);
  await saveUsualTimes(bob, [thursday, sunday], "UTC");
});

test.afterAll(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
});

test("Find a Time offers suggestions, fills the first empty times, and shares the ballot", async () => {
  test.setTimeout(120_000);
  await owner.goto(findATime(first.slug));
  await expect(owner.getByRole("heading", { name: "Find a Time", level: 1 })).toBeVisible();
  const group = suggestions(owner);
  await expect(group.getByText("2 of 3 members shared their usual times.", { exact: true })).toBeVisible();
  await expect(group.getByRole("listitem")).toHaveCount(3);
  await expect(group.getByRole("listitem").first()).toContainText("Thursday evening");
  await expect(group.getByRole("listitem").first()).toContainText("Suits 2 of 2");
  await expect(group.getByRole("listitem").nth(1)).toContainText("Suits 1 of 2");
  await expectUsable(owner);
  await owner.setViewportSize({ width: 320, height: 700 });
  await expectUsable(owner);
  await owner.setViewportSize(phone);

  await group.getByRole("button", { name: "Add Thursday evening", exact: true }).click();
  await expect(owner.getByRole("group", { name: "First time", exact: true }).getByLabel("Starts")).toHaveValue("18:30");
  await expect(group.getByRole("status")).toHaveText("Thursday evening added as the first time.");
  await expect(group.getByRole("button", { name: "Add Thursday evening", exact: true })).toBeDisabled();
  await group.getByRole("button", { name: "Add Saturday afternoon", exact: true }).click();
  const secondTime = owner.getByRole("group", { name: "Second time", exact: true });
  await expect(secondTime.getByLabel("Starts")).toHaveValue("14:00");
  await expect(owner.getByRole("group", { name: "Third time", exact: true })).toHaveCount(0);

  await secondTime.getByLabel("Date").fill("2040-06-15");
  await secondTime.getByLabel("Starts").fill("15:30");
  await expect(secondTime.getByLabel("Starts")).toHaveValue("15:30");
  await owner.getByLabel("Title", { exact: true }).fill("Thursday supper");
  await owner.getByRole("button", { name: "Share times", exact: true }).click();
  await expect(owner.getByRole("heading", { name: "Thursday supper", level: 1 })).toBeVisible();
  await expect(owner.getByText("Times shared.", { exact: true })).toBeVisible();
});

test("a proposal keeps the day part selected and counts only zoned sharers across noon", async () => {
  await owner.goto(proposal(first.slug));
  await expect(owner.getByRole("heading", { name: "Propose a Meetup", level: 1 })).toBeVisible();
  const group = suggestions(owner);
  await expect(owner.getByText("Pick a time. Suggestions come from the usual times 2 of 3 members shared.")).toBeVisible();
  await expectStart(owner, "");
  const card = group.getByRole("radio", { name: /Sunday morning/ });
  await expect(card).toHaveAccessibleName(/Suits 1 of 2 Use this time/);
  await card.check();
  const starts = owner.getByLabel("Starts", { exact: true });
  await expect(starts).toHaveValue("10:00");
  const fit = owner.locator(".window-fit");
  await expect(fit).toContainText("Suits 1 of 1 member");
  await expect(fit).toContainText("unknown for 2 others");
  const chips = owner.getByRole("group", { name: "Start on Sunday morning" });
  await chips.getByRole("button", { name: /11:00 AM/ }).tap();
  await expect(starts).toHaveValue("11:00");
  await owner.getByRole("button", { name: "2 hr", exact: true }).tap();
  await expect(fit).toContainText("Suits 0 of 1 member");
  await owner.getByRole("button", { name: "1 hr", exact: true }).tap();
  await expect(fit).toContainText("Suits 1 of 1 member");
  const late = chips.getByRole("button", { name: /11:30 AM/ });
  await late.tap();
  await expect(late).toHaveAttribute("aria-pressed", "true");
  const colors = () => late.evaluate((button) => {
    const { color, backgroundColor } = getComputedStyle(button);
    return { color, backgroundColor };
  });
  await chips.getByRole("button", { name: /11:00 AM/ }).hover();
  const selected = await colors();
  await late.hover();
  expect(await colors()).toEqual(selected);
  await expect(card).toBeChecked();
  await expect(fit).toContainText("Suits 0 of 1 member");
  await starts.fill("10:00");
  await expect(fit).toContainText("Suits 1 of 1 member");
  await starts.fill("11:30");
  await expect(fit).toContainText("Suits 0 of 1 member");
  await owner.getByRole("button", { name: "Other", exact: true }).tap();
  const duration = owner.getByLabel("Duration (minutes)");
  await duration.fill("0");
  await expect(fit).not.toContainText("Suits");
  await duration.fill("30");
  await expect(fit).toContainText("Suits 1 of 1 member");
  for (const width of [390, 320, 1280]) {
    await owner.setViewportSize({ width, height: 800 });
    await expectUsable(owner);
    expect(await late.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  }
  await owner.setViewportSize(phone);
  await fillStart(owner, "2040-06-14T19:00");
  await expect(card).not.toBeChecked();
  await expectUsable(owner);
});

test("each community counts only its own members, and a community where no one shared shows nothing", async () => {
  test.setTimeout(120_000);
  await goToYourCommunities(alice);
  await createCommunity(alice, second.name, "Second owner");
  const bobLink = await invite(alice, "suggest-bob@example.test");
  await bob.goto(new URL(bobLink).pathname);
  await join(bob, second.name, "Bob second");

  await alice.goto(findATime(second.slug));
  await expect(suggestions(alice).getByText("2 of 2 members shared their usual times.", { exact: true })).toBeVisible();
  await expect(suggestions(alice).getByRole("listitem").first()).toContainText("Suits 2 of 2");
  await owner.goto(findATime(first.slug));
  await expect(suggestions(owner).getByText("2 of 3 members shared their usual times.", { exact: true })).toBeVisible();
  // The first community's owner is not a member of the second, so its totals are not readable.
  const communities = communitiesSchema.parse(await (await alice.context().request.get("/api/me/communities")).json());
  const secondId = communities.find((item) => item.name === second.name)?.id;
  if (!secondId) throw new Error("Expected the second community");
  const hidden = await owner.context().request.get("/api/communities/" + secondId + "/suggested-times");
  expect(hidden.status()).toBe(404);

  await goToYourCommunities(owner);
  await createCommunity(owner, quiet.name, "Quiet owner");
  await owner.goto(findATime(quiet.slug));
  await expect(owner.getByRole("heading", { name: "Find a Time", level: 1 })).toBeVisible();
  await expect(owner.getByRole("group", { name: "First time", exact: true })).toBeVisible();
  await expect(suggestions(owner)).toHaveCount(0);
  await owner.goto(proposal(quiet.slug));
  await expect(owner.getByLabel("Date", { exact: true })).toBeVisible();
  await expect(suggestions(owner)).toHaveCount(0);
  await fillStart(owner, "2040-06-14T19:00");
  await expect(owner.locator(".window-fit")).toContainText("Availability unknown");
  await expect(owner.locator(".window-fit")).not.toContainText("Suits");
});
