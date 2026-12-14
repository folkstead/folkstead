import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { createCommunity, goToYourCommunities, invite, join, signUp } from "./fixtures.js";

const name = "Reminder Circle";
const community = "/c/reminder-circle";
const management = community + "/admin/members-and-invitations";
const home = community + "/home";
const photo = "Add a profile photo";
const times = "Review usual times";

async function openHome(page: Page, route = home) {
  const loaded = page.waitForResponse((response) => response.url().includes("/api/communities/") && response.url().endsWith("/home"));
  await page.goto(route);
  expect((await loaded).ok()).toBe(true);
}

async function send(page: Page, label: string) {
  const request = page.waitForResponse((response) => response.url().endsWith("/reminders") && response.request().method() === "POST");
  await page.getByRole("button", { name: label, exact: true }).click();
  expect((await request).status()).toBe(204);
  await expect(page.getByText("Reminder requested.", { exact: true })).toBeVisible();
}

test("community admins send fixed reminders and a phone member dismisses or completes them", async ({ page: owner, browser }) => {
  test.setTimeout(150_000);
  const adminContext = await browser.newContext();
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const admin = await adminContext.newPage();
    const member = await memberContext.newPage();
    await signUp(owner, "nudge-owner@example.test");
    await createCommunity(owner, name, "Reminder Owner");
    const adminInvite = await invite(owner, "nudge-admin@example.test");
    const memberInvite = await invite(owner, "nudge-member@example.test");
    await goToYourCommunities(owner);
    await createCommunity(owner, "Separate Reminder Circle", "Separate Owner");
    const separate = await invite(owner, "nudge-member@example.test");
    await signUp(admin, "nudge-admin@example.test", new URL(adminInvite).pathname);
    await join(admin, name, "Reminder Admin");
    await signUp(member, "nudge-member@example.test", new URL(memberInvite).pathname);
    await join(member, name, "Reminded Member");
    await member.goto(new URL(separate).pathname);
    await join(member, "Separate Reminder Circle", "Same Person");

    await owner.goto(management);
    await owner.getByRole("button", { name: "Manage Reminder Admin", exact: true }).click();
    await owner.getByRole("button", { name: "Make admin", exact: true }).click();
    await owner.getByRole("button", { name: "Make admin", exact: true }).click();
    await expect(owner.getByText("Reminder Admin is now an admin.")).toBeVisible();

    await admin.goto(management);
    await admin.getByRole("button", { name: "Manage Reminded Member", exact: true }).click();
    await send(admin, photo);
    await send(admin, times);
    await send(admin, photo);

    const card = (page: Page) => page.getByRole("region", { name: "Reminders for You", exact: true });
    await openHome(admin);
    await expect(card(admin)).toHaveCount(0);
    await openHome(member, "/c/separate-reminder-circle/home");
    await expect(card(member)).toHaveCount(0);
    await openHome(member);
    await expect(card(member).getByRole("heading", { name: photo, exact: true })).toHaveCount(1);
    await expect(card(member).getByRole("heading", { name: "Review your usual times", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: "About", exact: true })).toHaveAttribute("href", community + "/about");
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await card(member).getByRole("link", { name: "Open usual times", exact: true }).click();
    await expect(member.getByRole("heading", { name: "When Are You Usually Free?" })).toBeVisible();
    await openHome(member);
    await member.route("**/members/me/reminders/*", (route) => route.fulfill({ status: 503 }), { times: 1 });
    const dismissTimes = card(member).getByRole("button", { name: "Dismiss reminder to review your usual times" });
    await dismissTimes.focus();
    await dismissTimes.press("Enter");
    await expect(card(member).getByRole("alert")).toContainText("We couldn’t dismiss this reminder. Try again.");
    await dismissTimes.focus();
    const retried = member.waitForResponse((response) => response.request().method() === "DELETE" && response.url().includes("/members/me/reminders/"));
    await dismissTimes.press("Enter");
    expect((await retried).status()).toBe(204);
    await expect(card(member).getByText("Review your usual times", { exact: true })).toHaveCount(0);
    await expect(card(member).getByRole("heading", { name: "Reminders for You" })).toBeFocused();
    await openHome(member);
    await expect(card(member).getByText("Review your usual times", { exact: true })).toHaveCount(0);

    await card(member).getByRole("link", { name: "Edit profile", exact: true }).click();
    await expect(member).toHaveURL(/\/c\/reminder-circle\/profile$/);
    const image = await sharp({ create: { width: 320, height: 320, channels: 3, background: "#46614c" } }).png().toBuffer();
    await member.getByRole("button", { name: "Add photo", exact: true }).click();
    await member.getByLabel("Choose a profile photo").setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: image });
    await member.getByRole("dialog", { name: "Profile photo" }).getByRole("button", { name: "Save photo", exact: true }).click();
    await expect(member.getByText("Profile photo saved.", { exact: true })).toBeVisible();
    await openHome(member);
    await expect(card(member)).toHaveCount(0);

    await owner.getByRole("button", { name: "Admin permissions", exact: true }).click();
    const checkbox = owner.getByRole("checkbox", { name: "Send reminders to members" });
    await expect(checkbox).toBeChecked();
    await checkbox.click();
    await expect(checkbox).not.toBeChecked();
    await admin.goto(management);
    await admin.getByRole("button", { name: "Manage Reminded Member", exact: true }).click();
    await expect(admin.getByRole("heading", { name: "Send a reminder", exact: true })).toHaveCount(0);

    await owner.getByRole("button", { name: "Manage Reminded Member", exact: true }).click();
    await send(owner, times);
    await openHome(member);
    await card(member).getByRole("link", { name: "Open usual times", exact: true }).click();
    await member.getByRole("button", { name: "Save times", exact: true }).click();
    await expect(member.getByText("Usual times saved.", { exact: true })).toBeVisible();
    await openHome(member);
    await expect(card(member)).toHaveCount(0);

    await send(owner, times);
    await openHome(member);
    await dismissTimes.focus();
    await dismissTimes.press("Enter");
    await expect(card(member)).toHaveCount(0);
    await expect(member.getByRole("heading", { name: "Home", exact: true })).toBeFocused();
  } finally {
    await Promise.all([adminContext.close(), memberContext.close()]);
  }
});
