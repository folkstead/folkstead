import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { communitySchema } from "../../../libs/contracts/src/community.js";
import { meetupPageSchema } from "../../../libs/contracts/src/meetup.js";
import { chooseRepeat, createCommunityWithApi, fillStart, inviteWithApi, joinWithApi, openAccountMenu, signUp, stubBrowserPush } from "./fixtures.js";

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

const setupCard = (page: Page, title: "Finish Setup" | "Repeat Setup") => page.getByRole("region", { name: title, exact: true });
const fitsScreen = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

/** Opens a community's Home and waits until it knows whether setup is open. */
async function openHome(page: Page, slug: string) {
  const answered = page.waitForResponse((response) => /\/api\/communities\/[^/]+\/setup$/.test(response.url()));
  await page.goto(`/c/${slug}/home`);
  expect((await answered).ok()).toBe(true);
}

test("one step at a time, members can save, pause, resume and finish on a phone", async ({ page: owner, browser }) => {
  test.setTimeout(120_000);
  const memberContext = await browser.newContext(phone);
  try {
    const email = "guided-setup-member@example.test";
    await signUp(owner, "guided-setup-owner@example.test");
    const community = await createCommunityWithApi(owner, "Guided Garden", "Garden owner");
    const invitation = await inviteWithApi(owner, community.id, email);

    const member = await memberContext.newPage();
    await stubBrowserPush(member);
    await signUp(member, email, "/communities", { setup: "open" });
    await expect((await openAccountMenu(member)).getByRole("link", { name: "Account Setup", exact: true })).toBeVisible();
    await member.keyboard.press("Escape");
    await member.getByRole("link", { name: "Finish Account Setup", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Usual Times", exact: true })).toBeVisible();
    await expect(member.getByText("Step 1 of 3", { exact: true })).toBeVisible();
    await expect(member.getByRole("region", { name: "When are you available for group meetups?", exact: true }))
      .toHaveAccessibleDescription("Include times you already keep for other groups. These are times you could meet, not a promise to come.");
    await member.getByRole("link", { name: "Do this later", exact: true }).click();
    await expect(member).toHaveURL(/\/communities$/);

    await member.goto(new URL(invitation).pathname);
    await member.getByLabel(/Your name here/).fill("Riley");
    await member.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
    await member.getByRole("button", { name: "Join community", exact: true }).click();
    await expect(member).toHaveURL(new RegExp(`/c/${community.slug}/setup$`));
    const heading = member.getByRole("heading", { level: 1 });
    const save = member.getByRole("button", { name: "Save and continue", exact: true });
    const skip = member.getByRole("button", { name: "Skip", exact: true });
    const image = await sharp({ create: { width: 320, height: 320, channels: 3, background: "#7b9380" } }).png().toBuffer();
    await expect(heading).toHaveText("Profile Photo");
    await expect(member.getByText("Step 1 of 5", { exact: false })).toBeVisible();
    await member.getByLabel("Choose a profile photo").setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: image });
    await member.getByRole("dialog", { name: "Profile photo" }).getByRole("button", { name: "Save photo", exact: true }).click();
    await expect(member.getByText("Profile photo saved.", { exact: true })).toBeVisible();
    await save.click();
    await expect(heading).toHaveText("Profile Details");
    let reads = 0;
    const countReads = (request: { method: () => string; url: () => string }) => {
      if (request.method() === "GET" && request.url().endsWith(`/api/communities/${community.id}/setup`)) reads++;
    };
    member.on("request", countReads);
    await member.getByRole("button", { name: /^Display name/ }).click();
    const nameDialog = member.getByRole("dialog", { name: "Display Name" });
    await nameDialog.getByLabel("Display name").fill("Riley Reed");
    const renamed = member.waitForResponse((response) => new URL(response.url()).pathname === `/api/communities/${community.slug}`);
    await nameDialog.getByRole("button", { name: "Save display name", exact: true }).click();
    expect((await renamed).ok()).toBe(true);
    await expect(nameDialog).toHaveCount(0);
    await expect(member.getByRole("button", { name: /^Display name Riley Reed/ })).toBeVisible();
    expect(reads, "a new name refreshes the community, not setup").toBe(0);
    member.off("request", countReads);
    const about = member.getByRole("form", { name: "About Me" });
    await about.getByRole("button", { expanded: false }).click();
    await about.getByRole("textbox", { name: "About Me", exact: true }).fill("I like morning walks and good coffee.");
    await about.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(about.getByRole("button", { name: /About Me I like morning walks/ })).toBeVisible();
    await save.click();
    await expect(heading).toHaveText("Usual Times");
    await expect(member.getByText("Step 3 of 5", { exact: false })).toBeVisible();
    for (const width of [390, 320, 1280]) {
      await member.setViewportSize({ width, height: 844 });
      await fitsScreen(member);
      await expect(save).toBeVisible();
      await expect(skip).toBeVisible();
    }
    await member.setViewportSize(phone.viewport);

    const slot = member.getByRole("button", { name: "Monday evening", exact: true });
    await slot.click();
    await member.route("**/api/account/usual-times", (route) =>
      route.request().method() === "PUT" ? route.fulfill({ status: 503, json: {} }) : route.continue());
    await save.click();
    await expect(member.getByText("We couldn’t save your usual times. Try again.", { exact: true })).toBeVisible();
    await expect(heading).toHaveText("Usual Times");
    await expect(slot).toHaveAttribute("aria-pressed", "true");
    await member.unroute("**/api/account/usual-times");

    await member.evaluate(() => localStorage.setItem("synthetic-push-permission", "denied"));
    await save.click();
    await expect(heading).toHaveText("Notifications");
    await expect(member.getByText("Step 4 of 5", { exact: false })).toBeVisible();
    await expect(member.getByText("Notifications are blocked", { exact: true })).toBeVisible();
    const prompts: string[] = [];
    member.on("request", (request) => {
      if (/\/notifications\/prompt$|\/profile-dates\/me\/required$/.test(request.url())) prompts.push(request.url());
    });
    await member.getByRole("link", { name: "Do this later", exact: true }).click();
    await expect(member).toHaveURL(new RegExp(`/c/${community.slug}/home$`));
    await expect(setupCard(member, "Finish Setup")).toBeVisible();
    await expect(member.getByText(/Good (?:morning|afternoon|evening), Riley Reed$/)).toBeVisible();
    expect(prompts, "Home asks only for setup while it is open").toEqual([]);
    await setupCard(member, "Finish Setup").getByRole("link", { name: "Finish setup", exact: true }).click();
    await member.reload();
    await expect(heading).toHaveText("Notifications");
    await expect(member.getByText("Step 4 of 5", { exact: false })).toBeVisible();
    await member.evaluate(() => localStorage.removeItem("synthetic-push-permission"));
    await member.reload();
    const directMessages = member.getByRole("switch", { name: "Direct messages", exact: true });
    await directMessages.click({ timeout: 10_000 });
    await expect(directMessages).toBeChecked();
    const quietHours = member.getByRole("switch", { name: "Quiet hours", exact: true });
    await quietHours.click();
    await expect(quietHours).toBeChecked();
    const from = member.getByLabel("From", { exact: true });
    await from.fill("08:00");
    await expect(member.getByText(/Choose two different times/)).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(skip).toBeEnabled();
    await from.fill("21:00");
    await expect(member.getByText("Quiet hours saved.", { exact: true })).toBeVisible();
    await expect(save).toBeEnabled();
    await skip.click();
    await expect(heading).toHaveText("You’re all set.");
    await expect(member.getByText("Profile Photo", { exact: true })).toBeVisible();
    await member.getByRole("link", { name: "Go to Home", exact: true }).click();
    await expect(member).toHaveURL(new RegExp(`/c/${community.slug}/home$`));
    await expect(setupCard(member, "Finish Setup")).toHaveCount(0);
    await member.goto("/communities");
    await expect(member.getByRole("link", { name: "Open Your Week", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "Finish Account Setup", exact: true })).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});

test("an admin asks a member to repeat setup in one community only", async ({ page: owner, browser }) => {
  test.setTimeout(90_000);
  const memberContext = await browser.newContext(phone);
  try {
    const email = "repeat-setup-member@example.test";
    await signUp(owner, "repeat-setup-owner@example.test");
    const asking = await createCommunityWithApi(owner, "Repeat Garden", "Garden owner");
    const other = await createCommunityWithApi(owner, "Quiet Garden", "Garden owner");
    const member = await memberContext.newPage();
    await signUp(member, email);
    await joinWithApi(member, await inviteWithApi(owner, asking.id, email), "Riley");
    await joinWithApi(member, await inviteWithApi(owner, other.id, email), "Riley elsewhere");
    await openHome(member, asking.slug);
    await expect(member.getByText(/Good (?:morning|afternoon|evening), Riley$/)).toBeVisible();
    await expect(setupCard(member, "Repeat Setup")).toHaveCount(0);

    await owner.goto(`/c/${asking.slug}/admin/members-and-invitations`);
    await owner.getByRole("button", { name: "Manage Riley", exact: true }).click();
    async function ask() {
      const sent = owner.waitForResponse((response) => response.url().endsWith("/reminders") && response.request().method() === "POST");
      await owner.getByRole("button", { name: "Ask to repeat setup", exact: true }).click();
      expect((await sent).status()).toBe(204);
    }
    await ask();
    await expect(owner.getByText("Reminder requested.", { exact: true })).toBeVisible();

    await openHome(member, other.slug);
    await expect(member.getByText(/Good (?:morning|afternoon|evening), Riley elsewhere$/)).toBeVisible();
    await expect(setupCard(member, "Repeat Setup")).toHaveCount(0);
    await openHome(member, asking.slug);
    await expect(setupCard(member, "Repeat Setup")).toBeVisible();
    await fitsScreen(member);
    const dismiss = setupCard(member, "Repeat Setup").getByRole("button", { name: "Dismiss", exact: true });
    await dismiss.focus();
    await dismiss.press("Enter");
    await expect(setupCard(member, "Repeat Setup")).toHaveCount(0);
    await expect(member.locator(".home-greeting")).toBeFocused();
    await openHome(member, asking.slug);
    await expect(member.getByText(/Good (?:morning|afternoon|evening), Riley$/)).toBeVisible();
    await expect(setupCard(member, "Repeat Setup")).toHaveCount(0);

    await ask();
    await openHome(member, asking.slug);
    await setupCard(member, "Repeat Setup").getByRole("link", { name: "Repeat setup", exact: true }).click();
    await expect(member.getByText("An admin asked you to go through setup again.", { exact: false })).toBeVisible();
    for (const title of ["Profile Photo", "Profile Details", "Usual Times", "Notifications"]) {
      await expect(member.getByRole("heading", { name: title, level: 1 })).toBeVisible();
      await member.getByRole("button", { name: "Skip", exact: true }).click();
    }
    await expect(member.getByRole("heading", { name: "You’re all set.", level: 1 })).toBeVisible();
    await member.getByRole("link", { name: "Go to Home", exact: true }).click();
    await expect(member).toHaveURL(new RegExp(`/c/${asking.slug}/home$`));
    await expect(setupCard(member, "Repeat Setup")).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});

test("removing the only new photo leaves setup open", async ({ page: owner, browser }) => {
  const memberContext = await browser.newContext(phone);
  try {
    const email = "removed-photo-member@example.test";
    await signUp(owner, "removed-photo-owner@example.test");
    const community = await createCommunityWithApi(owner, "Photo Garden", "Garden owner");
    const member = await memberContext.newPage();
    await signUp(member, email);
    await joinWithApi(member, await inviteWithApi(owner, community.id, email), "Riley");
    // A new membership in a second community, where the photo is the only step left open.
    const second = await createCommunityWithApi(owner, "Second Photo Garden", "Garden owner");
    await member.goto(new URL(await inviteWithApi(owner, second.id, email)).pathname);
    await member.getByLabel(/Your name here/).fill("Riley");
    await member.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
    await member.getByRole("button", { name: "Join community", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Profile Photo", level: 1 })).toBeVisible();
    const path = `/api/communities/${second.id}/setup`;
    const headers = { origin: new URL(member.url()).origin };
    for (const step of ["profile-fields", "usual-times", "notifications"]) {
      expect((await member.request.post(path + "/skip", { headers, data: { step } })).status(), step).toBe(200);
    }
    await member.reload();
    await expect(member.getByRole("heading", { name: "Profile Photo", level: 1 })).toBeVisible();
    let reads = 0;
    member.on("request", (request) => { if (request.method() === "GET" && new URL(request.url()).pathname === path) reads++; });

    const image = await sharp({ create: { width: 320, height: 320, channels: 3, background: "#7b9380" } }).png().toBuffer();
    await member.getByLabel("Choose a profile photo").setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: image });
    await member.getByRole("dialog", { name: "Profile photo" }).getByRole("button", { name: "Save photo", exact: true }).click();
    await expect(member.getByText("Profile photo saved.", { exact: true })).toBeVisible();
    await member.getByRole("button", { name: "Remove photo", exact: true }).click();
    await expect(member.getByText("Profile photo removed.", { exact: true })).toBeVisible();
    expect.soft(reads, "a photo change does not read setup, which would record it as finished").toBe(0);

    await member.getByRole("link", { name: "Do this later", exact: true }).click();
    await expect(setupCard(member, "Finish Setup")).toBeVisible();
  } finally {
    await memberContext.close();
  }
});

test("a new owner sends their own invitation and chooses a weekly first meetup", async ({ page: owner }) => {
  test.setTimeout(120_000);
  await owner.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await owner.setViewportSize({ width: 390, height: 844 });
  await signUp(owner, "guided-setup-creator@example.test");
  await owner.getByRole("link", { name: "Create a community", exact: true }).click();
  await owner.getByLabel("Community name (required)", { exact: true }).fill("Tuesday Walkers");
  const purpose = owner.getByLabel("What brings you together?");
  await expect(purpose).toHaveAccessibleDescription("You can set up a regular meetup next.");
  await purpose.fill("We take a walk every Tuesday.");
  await owner.getByLabel(/Your name in this community/).fill("Jo");
  await owner.getByRole("button", { name: "Continue", exact: true }).click();
  await owner.getByRole("button", { name: "Continue", exact: true }).click();
  await owner.getByLabel(/Community guidelines/).fill("Be kind.");
  await owner.getByRole("button", { name: "Create community", exact: true }).click();

  const heading = owner.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Tuesday Walkers is ready.");
  await expect(owner.getByText("We take a walk every Tuesday.", { exact: true })).toBeVisible();
  for (const width of [390, 320]) {
    await owner.setViewportSize({ width, height: 700 });
    await fitsScreen(owner);
    await expect(owner.getByRole("button", { name: "Get started", exact: true })).toBeInViewport();
  }
  const slug = new URL(owner.url()).pathname.split("/")[2] ?? "";
  const community = communitySchema.parse(await (await owner.request.get(`/api/communities/${slug}`)).json());
  const upcoming = async () => meetupPageSchema.parse(await (await owner.request.get(`/api/communities/${community.id}/meetups?view=upcoming`)).json()).items;
  expect(await upcoming()).toEqual([]);

  await owner.getByRole("button", { name: "Get started", exact: true }).click();
  await expect(heading).toHaveText("Invite People");
  await expect(heading).toBeFocused();
  await owner.getByLabel("Their email address").fill("walking-friend@example.test");
  await owner.getByRole("button", { name: "Create invitation link", exact: true }).click();
  const message = owner.getByRole("region", { name: "Invitation message", exact: true });
  await expect(message).toContainText("walking-friend@example.test");
  await message.getByRole("button", { name: "Copy invitation", exact: true }).click();
  await expect(owner.getByText("Invitation copied.", { exact: true })).toBeVisible();
  await fitsScreen(owner);
  // Pausing keeps the link, and nothing moves on until the owner says so.
  await owner.getByRole("link", { name: "Do this later", exact: true }).click();
  await setupCard(owner, "Finish Setup").getByRole("link", { name: "Finish setup", exact: true }).click();
  await expect(heading).toHaveText("Invite People");
  await expect(message).toContainText("walking-friend@example.test");
  await owner.getByRole("button", { name: "Continue", exact: true }).click();

  await expect(heading).toHaveText("Plan your first meetup");
  await fitsScreen(owner);
  await owner.getByRole("link", { name: "Plan your first meetup", exact: true }).click();
  await expect(owner.getByRole("button", { name: /^Repeat / })).toHaveAccessibleName("Repeat Does not repeat");
  await expect(owner.getByRole("link", { name: "Back to Community Setup", exact: true })).toBeVisible();
  await owner.getByLabel("Title", { exact: true }).fill("Coffee and a walk");
  const start = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  await fillStart(owner, `${start}T10:00`);
  await owner.getByLabel("Location", { exact: true }).fill("Lakeside Park");
  await chooseRepeat(owner, "Weekly");
  await owner.getByRole("button", { name: "Review dates", exact: true }).click();
  expect(await upcoming(), "reviewing schedules nothing").toEqual([]);
  await owner.getByRole("button", { name: "Propose weekly meetups", exact: true }).click();

  await expect(owner).toHaveURL(new RegExp(`/c/${slug}/setup$`));
  await expect(heading).toHaveText("Plan your first meetup");
  const planned = owner.getByRole("region", { name: "Your first meetup", exact: true });
  await expect(planned).toContainText("Coffee and a walk");
  await expect(planned).toContainText("Repeats");
  await fitsScreen(owner);
  expect((await upcoming()).filter((meetup) => meetup.seriesId)).not.toEqual([]);
  await owner.getByRole("button", { name: "Continue", exact: true }).click();

  await expect(heading).toHaveText("Profile Photo");
  const done = owner.getByRole("heading", { name: "You’re all set.", exact: true });
  const skip = owner.getByRole("button", { name: "Skip", exact: true });
  for (let step = 0; step < 6 && !(await done.isVisible()); step++) {
    const current = await heading.textContent();
    await skip.click();
    await expect(heading).not.toHaveText(current ?? "");
  }
  await expect(done).toBeVisible();
  await expect(owner.getByRole("listitem").filter({ hasText: "Plan your first meetup" })).toContainText("Done");
});
