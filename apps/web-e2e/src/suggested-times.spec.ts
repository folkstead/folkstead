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
  const context = await browser.newContext({ viewport: phone, isMobile: true, hasTouch: true });
  contexts.push(context);
  return context.newPage();
}

async function saveUsualTimes(page: Page, slots: object[]) {
  const saved = await page.context().request.put("/api/account/usual-times", { headers: { origin: new URL(page.url()).origin }, data: { slots } });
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
  await saveUsualTimes(bob, [thursday, sunday]);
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
  await expect(group.getByText("From the usual times 2 of 3 members have shared.", { exact: true })).toBeVisible();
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

test("a proposal can use a suggestion and still edit the time", async () => {
  await owner.goto(proposal(first.slug));
  await expect(owner.getByRole("heading", { name: "Propose a Meetup", level: 1 })).toBeVisible();
  const group = suggestions(owner);
  await expect(group.getByText("From the usual times 2 of 3 members have shared.", { exact: true })).toHaveCount(1);
  await expectStart(owner, "");
  const thursday = group.getByRole("button", { name: "Thursday evening Suits 2 of 2", exact: true });
  await expect(thursday).toHaveAttribute("aria-pressed", "false");
  await thursday.click();
  await expect(owner.getByLabel("Date", { exact: true })).not.toHaveValue("");
  await expect(owner.getByLabel("Starts", { exact: true })).toHaveValue("18:30");
  await expect(group.getByRole("status")).toHaveText("Thursday evening filled in. You can change the time.");
  await expect(thursday).toHaveAttribute("aria-pressed", "true");
  await fillStart(owner, "2040-06-14T19:00");
  await expect(thursday).toHaveAttribute("aria-pressed", "false");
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
  await expect(suggestions(alice).getByText("From the usual times 2 of 2 members have shared.", { exact: true })).toBeVisible();
  await expect(suggestions(alice).getByRole("listitem").first()).toContainText("Suits 2 of 2");
  await owner.goto(findATime(first.slug));
  await expect(suggestions(owner).getByText("From the usual times 2 of 3 members have shared.", { exact: true })).toBeVisible();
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
});
