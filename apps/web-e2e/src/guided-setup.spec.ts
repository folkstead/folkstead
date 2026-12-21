import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { backLink, createCommunityWithApi, inviteWithApi, joinWithApi, openAccountMenu, signUp, stubBrowserPush } from "./fixtures.js";

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

const step = (page: Page, title: string) => page.getByRole("region", { name: "Setup steps", exact: true }).getByRole("listitem")
  .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const setupCard = (page: Page, title: "Finish Setup" | "Repeat Setup") => page.getByRole("region", { name: title, exact: true });
const fitsPhone = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

/** Opens a community's Home and waits until it knows whether setup is open. */
async function openHome(page: Page, slug: string) {
  const answered = page.waitForResponse((response) => /\/api\/communities\/[^/]+\/setup$/.test(response.url()));
  await page.goto(`/c/${slug}/home`);
  expect((await answered).ok()).toBe(true);
}

test("a new member sets up their account and a community on a phone, resumes after a reload, and sees one prompt on Home", async ({ page: owner, browser }) => {
  test.setTimeout(90_000);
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
    await expect(member.getByRole("heading", { name: "Account Setup", exact: true })).toBeVisible();
    await expect(step(member, "Account Recovery")).toContainText("Done");
    await expect(step(member, "Notifications")).not.toContainText("Done");
    await fitsPhone(member);

    // A step opens its own page, whose way back survives a reload.
    await step(member, "Usual Times").getByRole("link", { name: "Set usual times", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Usual Times", exact: true })).toBeVisible();
    await expect(member.getByRole("region", { name: "When are you available for group meetups?", exact: true }))
      .toHaveAccessibleDescription("Include times you already keep for other groups. These are times you could meet, not a promise to come.");
    await member.reload();
    await member.getByRole("button", { name: "Monday evening", exact: true }).click();
    await member.getByRole("button", { name: "Save times", exact: true }).click();
    await expect(member.getByText("Usual times saved.", { exact: true })).toBeVisible();
    await (await backLink(member, "Back to Account Setup")).click();
    await expect(step(member, "Usual Times")).toContainText("Done");
    await member.getByRole("link", { name: "Do this later", exact: true }).click();
    await expect(member).toHaveURL(/\/communities$/);

    await member.goto(new URL(invitation).pathname);
    await member.getByLabel(/Your name here/).fill("Riley");
    await member.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
    await member.getByRole("button", { name: "Join community", exact: true }).click();
    await expect(member).toHaveURL(new RegExp(`/c/${community.slug}/setup$`));
    await expect(member.getByRole("heading", { name: "Community Setup", exact: true })).toBeVisible();
    // The unfinished account steps are on the same list, each once.
    for (const title of ["Profile Photo", "Profile Details", "Usual Times", "Notifications", "Account Recovery"]) await expect(step(member, title)).toHaveCount(1);
    await fitsPhone(member);
    await step(member, "Profile Photo").getByRole("button", { name: "Skip Profile Photo", exact: true }).click();
    await expect(step(member, "Profile Photo")).toContainText("Skipped");
    await member.reload();
    await expect(step(member, "Profile Photo")).toContainText("Skipped");
    await expect(step(member, "Usual Times")).toContainText("Done");

    await step(member, "Profile Details").getByRole("link", { name: "Edit profile", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Edit Profile", exact: true })).toBeVisible();
    await (await backLink(member, "Back to Community Setup")).click();
    await expect(member.getByRole("heading", { name: "Community Setup", exact: true })).toBeVisible();

    await step(member, "Notifications").getByRole("link", { name: "Choose notifications", exact: true }).click();
    await expect(await backLink(member, "Back to Community Setup")).toHaveAttribute("href", `/c/${community.slug}/setup`);
    await member.reload();
    await expect(await backLink(member, "Back to Your Communities")).toHaveAttribute("href", "/communities");

    const prompts: string[] = [];
    member.on("request", (request) => {
      if (/\/notifications\/prompt$|\/profile-dates\/me\/required$/.test(request.url())) prompts.push(request.url());
    });
    await openHome(member, community.slug);
    await expect(setupCard(member, "Finish Setup")).toBeVisible();
    await expect(member.getByRole("group", { name: "Turn on notifications" })).toHaveCount(0);
    await fitsPhone(member);
    expect(prompts, "Home asks only for setup while it is open").toEqual([]);

    await setupCard(member, "Finish Setup").getByRole("link", { name: "Finish setup", exact: true }).click();
    await member.getByRole("button", { name: "Skip remaining steps", exact: true }).click();
    await expect(member).toHaveURL(new RegExp(`/c/${community.slug}/home$`));
    await expect(setupCard(member, "Finish Setup")).toHaveCount(0);
    // The notification prompt was held back, not used up.
    await expect(member.getByRole("group", { name: "Turn on notifications" })).toBeVisible();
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
    await fitsPhone(member);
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
      const skip = step(member, title).getByRole("button", { name: "Skip " + title, exact: true });
      await skip.click();
      await expect(step(member, title)).toContainText("Skipped");
    }
    await member.getByRole("link", { name: "Go to Home", exact: true }).click();
    await expect(member).toHaveURL(new RegExp(`/c/${asking.slug}/home$`));
    await expect(setupCard(member, "Repeat Setup")).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});
