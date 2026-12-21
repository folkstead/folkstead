import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { memberAccessListSchema } from "#members/contracts";
import { createCommunity, createCommunityWithApi, inviteWithApi, join, joinWithApi, openAccountMenu, signIn, signUp, stubBrowserPush, subscriptionKey } from "./fixtures.js";

async function openDevice(page: Page) {
  const toggle = page.getByRole("button", { name: "This Device", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
}

test("saves owner wording and keeps daily check-ins separate on each device at phone width", async ({ browser, page }) => {
  const email = "check-ins-owner@example.test";
  await stubBrowserPush(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signUp(page, email);
  const morning = await createCommunityWithApi(page, "Morning Table", "Sam");
  const other = await createCommunityWithApi(page, "Other Table", "Sam");
  await page.goto(`/c/${morning.slug}/admin/privacy-and-access`);
  const owner = page.getByRole("region", { name: "Daily Check-ins" });
  const enabled = owner.getByRole("switch", { name: "Enable daily check-ins" });
  await expect(enabled).not.toBeChecked();
  await enabled.check();
  await owner.getByLabel("Check-in title").fill("Good morning");
  await owner.getByLabel("Check-in message").fill("Say hello to the table.");
  await owner.getByRole("button", { name: "Save daily check-ins" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Daily check-ins saved." })).toBeVisible();
  await page.reload();
  await expect(enabled).toBeChecked();
  await expect(owner.getByLabel("Check-in message")).toHaveValue("Say hello to the table.");
  await page.goto(`/c/${other.slug}/admin/privacy-and-access`);
  await expect(enabled).not.toBeChecked();

  await page.setViewportSize({ width: 320, height: 840 });
  await page.goto("/account/notifications");
  await openDevice(page);
  const device = page.getByRole("region", { name: "This Device" });
  const panel = device.getByRole("form", { name: "Daily Check-ins" });
  const optIn = panel.getByRole("checkbox", { name: "Get daily check-ins" });
  const direct = device.getByRole("switch", { name: "Direct messages" });
  await expect(optIn).not.toBeChecked();
  await optIn.check();
  await panel.getByLabel("First check-in").fill("09:15");
  await panel.getByLabel("Second check-in").fill("09:15");
  await expect(panel.getByText("Choose two different times.")).toBeVisible();
  await panel.getByLabel("Second check-in").fill("19:45");
  await panel.getByRole("button", { name: "Save check-ins" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Check-in times saved on this device." })).toBeVisible();
  await page.reload();
  await openDevice(page);
  await expect(optIn).toBeChecked();
  await expect(panel.getByLabel("Second check-in")).toHaveValue("19:45");
  await expect(direct).not.toBeChecked();
  await expect(device.getByRole("region", { name: "Notification Timing" })).toBeVisible();
  const chat = device.getByRole("switch", { name: "Community Chat" });
  await chat.click();
  await expect(chat).toBeChecked();
  const reminders = device.getByRole("switch", { name: "Meetup reminders" });
  await reminders.click();
  const lead = device.getByLabel("Remind me", { exact: true });
  await lead.selectOption("30");
  await expect(page.getByRole("status").filter({ hasText: "Meetup reminder timing saved." })).toBeVisible();
  await page.reload();
  await openDevice(page);
  await expect(lead).toHaveValue("30");
  await expect(chat).toBeChecked();
  await expect(panel.getByLabel("Second check-in")).toHaveValue("19:45");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  const enlarged = await page.addStyleTag({ content: "html { font-size: 200%; --font-sans: Verdana, sans-serif; }" });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await enlarged.evaluate((style) => { if (style instanceof Element) style.remove(); });

  const second = await browser.newContext();
  try {
    const desktop = await second.newPage();
    await stubBrowserPush(desktop);
    await desktop.goto("/sign-in?next=%2Faccount%2Fnotifications");
    await signIn(desktop, email);
    await expect(desktop).toHaveURL(/\/account\/notifications$/);
    await openDevice(desktop);
    await expect(desktop.getByRole("checkbox", { name: "Get daily check-ins" })).not.toBeChecked();
    await expect(desktop.getByLabel("First check-in")).toHaveCount(0);
  } finally {
    await second.close();
  }
  await optIn.uncheck();
  await panel.getByRole("button", { name: "Save check-ins" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Daily check-ins turned off on this device." })).toBeVisible();
  await expect(chat).toBeChecked();
  await expect(lead).toHaveValue("30");
  await expect(device.getByRole("region", { name: "Notification Timing" })).toBeVisible();
});

test("prompts after joining, claims once across browsers, and queues only a synthetic admin test", async ({ page, browser }) => {
  const email = "notification-prompt-member@example.test";
  const name = "Notification Prompt Table";
  await signUp(page, "notification-prompt-owner@example.test");
  const community = await createCommunityWithApi(page, name, "Sam");
  const home = `/c/${community.slug}/home`;
  const invitation = await inviteWithApi(page, community.id, email);
  const memberContext = await browser.newContext({ viewport: { width: 320, height: 840 } });
  const second = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    await stubBrowserPush(member);
    await signUp(member, email);
    await member.goto(invitation);
    const prompt = member.getByRole("group", { name: "Turn on notifications" });
    await expect(member.getByRole("button", { name: "Join community" })).toBeVisible();
    await expect(prompt).toHaveCount(0);
    await join(member, name, "Riley");
    await expect(prompt).toBeVisible();
    const dismiss = prompt.getByRole("button", { name: "Not now" });
    await dismiss.focus();
    await dismiss.press("Enter");
    await expect(prompt).toHaveCount(0);
    await expect(member.locator(".home-greeting")).toBeFocused();

    const other = await second.newPage();
    await stubBrowserPush(other);
    await other.goto("/sign-in");
    await signIn(other, email);
    await expect(other).toHaveURL(/\/communities$/);
    await other.bringToFront();
    const [claimed] = await Promise.all([
      other.waitForResponse((response) => response.url().endsWith("/notifications/prompt"), { timeout: 10_000 }),
      other.goto(home),
    ]);
    expect(await claimed.json()).toEqual({ show: false });
    await expect(other.getByRole("group", { name: "Turn on notifications" })).toHaveCount(0);

    await member.goto("/account/notifications");
    await openDevice(member);
    const direct = member.getByRole("switch", { name: "Direct messages" });
    await expect(direct).toBeEnabled();
    await direct.click();
    await expect(direct).toBeChecked();

    await page.setViewportSize({ width: 320, height: 840 });
    await page.goto(`/c/${community.slug}/admin/members-and-invitations`);
    const tools = page.getByRole("region", { name: "Notification Tools" });
    const recipient = tools.getByLabel("Members who can receive notifications");
    await recipient.selectOption({ label: "Riley" });
    const testButton = tools.getByRole("button", { name: "Send test notification" });
    await testButton.click();
    await expect(page.getByRole("status").filter({ hasText: "Test notification queued." })).toBeVisible();
    await testButton.click();
    await expect(tools.getByRole("alert")).toContainText("A test was already queued");

    await member.getByRole("button", { name: "1 hour", exact: true }).click();
    await expect(member.getByRole("status").filter({ hasText: "Notifications paused." })).toBeVisible();
    await page.reload();
    await expect(tools.getByText("No members can receive notifications from this community right now.")).toBeVisible();
  } finally {
    await second.close();
    await memberContext.close();
  }
});

test("offers the captured browser install action after sign-in", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "denied" });
  });
  await signUp(page, "notification-install@example.test");
  const community = await createCommunityWithApi(page, "Install Table", "Sam");
  const home = `/c/${community.slug}/home`;
  await page.goto(home);
  const install = page.getByRole("group", { name: "Install Folkstead" });
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, { prompt: () => {
      document.body.dataset.installRequested = "true";
      return Promise.resolve({ outcome: "accepted" });
    } });
    window.dispatchEvent(event);
  });
  await install.getByRole("button", { name: "Install Folkstead" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-install-requested", "true");
  await expect(install).toHaveCount(0);
});

test("shows iPhone Home Screen installation guidance without claiming notification opt-in", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone) AppleWebKit Safari" });
  });
  await signUp(page, "notification-ios-install@example.test");
  const community = await createCommunityWithApi(page, "Home Screen Table", "Sam");
  await page.goto(`/c/${community.slug}/home`);
  const install = page.getByRole("group", { name: "Install Folkstead" });
  await expect(install).toContainText("Add to Home Screen");
  await expect(install.getByRole("button", { name: "Install Folkstead" })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Turn on notifications" })).toHaveCount(0);
  await install.getByRole("button", { name: "Not now" }).click();
  await page.reload();
  await expect(install).toHaveCount(0);
  await page.goto("/account/notifications");
  const device = page.getByRole("region", { name: "This Device" });
  await expect(device.getByRole("button", { name: "This Device" })).toHaveAttribute("aria-expanded", "false");
  await expect(device.getByRole("heading", { name: "Open Folkstead from your Home Screen" })).toBeVisible();
  await expect(device.getByText("In Safari, tap Share, then Add to Home Screen.", { exact: false })).toBeVisible();
});

test("opts in on one browser, preserves community choices, and turns off device alerts", async ({ page }) => {
  await stubBrowserPush(page);
  await page.setViewportSize({ width: 390, height: 840 });
  await signUp(page, "notifications-owner@example.test");
  const name = "Sunday Table and the Neighbors Who Bring Their Friends";
  await createCommunity(page, name, "Sam");
  await openAccountMenu(page);
  await page.getByRole("link", { name: "Notifications", exact: true }).click();
  const device = page.getByRole("region", { name: "This Device" });
  await expect(device.getByRole("button", { name: "This Device" })).toHaveAttribute("aria-expanded", "false");
  await expect(device.getByText("Your browser will ask for permission when you turn alerts on.", { exact: false })).toBeVisible();
  await openDevice(page);
  const alerts = device.getByRole("switch", { name: "Direct messages" });
  await expect(alerts).toBeEnabled();
  await expect(alerts).not.toBeChecked();
  await alerts.click();
  await expect(alerts).toBeChecked();
  await expect(device.getByText("Alerts stop when you sign out on this device.", { exact: false })).toBeVisible();
  await page.reload();
  await openDevice(page);
  await expect(alerts).toBeChecked();
  await alerts.click();
  await expect(alerts).not.toBeChecked();

  const area = page.getByRole("region", { name: "Your Communities" });
  const row = area.getByRole("button", { name, exact: true });
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await row.press("Enter");
  const detail = area.getByRole("button", { name: "Private", exact: true });
  await detail.click();
  await expect(area.getByText("New activity", { exact: true })).toBeVisible();
  const communityAlerts = area.getByRole("switch", { name: "Community alerts", exact: true });
  await communityAlerts.click();
  await expect(area.getByText("Muted on all devices", { exact: true })).toBeVisible();
  await page.reload();
  await openDevice(page);
  await expect(alerts).not.toBeChecked();
  await row.click();
  await expect(communityAlerts).not.toBeChecked();
  await communityAlerts.click();
  await expect(detail).toHaveAttribute("aria-pressed", "true");

  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
  await page.goto("/c/sunday-table-and-the-neighbors-who-bring-their-friends/admin/privacy-and-access");
  const owner = page.getByRole("region", { name: "Notification Detail" });
  await page.setViewportSize({ width: 320, height: 840 });
  await page.addStyleTag({ content: "html { font-size: 200%; } body { font-family: Verdana, sans-serif; }" });
  await expect(owner.getByRole("radio", { name: "Names Community and sender only." })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await owner.getByRole("radio", { name: "Names Community and sender only." }).click();
  await expect(owner.getByText("New message from Sam", { exact: true })).toBeVisible();
  await page.goto("/account/notifications");
  await row.click();
  await expect(area.getByRole("button", { name: "Full", exact: true })).toBeDisabled();
  await expect(detail).toHaveAttribute("aria-pressed", "true");
});

test("retires the earlier browser subscription when the same browser signs in as someone else", async ({ browser, page }) => {
  await stubBrowserPush(page);
  const endpoint = () => page.evaluate((key) => localStorage.getItem(key), subscriptionKey);
  await signUp(page, "notifications-first-session@example.test", "/account/notifications");
  await openDevice(page);
  const alerts = page.getByRole("switch", { name: "Direct messages" });
  await alerts.click();
  await expect(alerts).toBeChecked();
  const prior = await endpoint();
  expect(prior).toBeTruthy();

  const second = await browser.newContext();
  try {
    await signUp(await second.newPage(), "notifications-second-session@example.test");
    // Replace the sign-in cookie, as persona entry does, while leaving the first session active.
    await page.context().addCookies(await second.cookies());
  } finally {
    await second.close();
  }
  await page.goto("/communities");
  await expect.poll(endpoint).toBeNull();
  await page.goto("/account/notifications");
  await openDevice(page);
  await expect(alerts).not.toBeChecked();
  await alerts.click();
  await expect(alerts).toBeChecked();
  const replacement = await endpoint();
  expect(replacement).toBeTruthy();
  expect(replacement).not.toBe(prior);
});

test("saves Chat, Announcements, and Reactions separately from community feed mutes", async ({ page }) => {
  await stubBrowserPush(page);
  await page.setViewportSize({ width: 320, height: 840 });
  await signUp(page, "notifications-feeds@example.test");
  await createCommunity(page, "Garden Circle", "Sam");
  await page.goto("/communities");
  await createCommunity(page, "Other Garden", "Sam");
  await page.goto("/account/notifications");
  await openDevice(page);
  const device = page.getByRole("region", { name: "This Device" });
  const chat = device.getByRole("switch", { name: "Community Chat" });
  const announcements = device.getByRole("switch", { name: "Announcements" });
  const reactions = device.getByRole("switch", { name: "Reactions" });
  await expect(chat).toBeEnabled();
  for (const control of [chat, announcements, reactions]) {
    await expect(control).not.toBeChecked();
    await control.click();
    await expect(control).toBeChecked();
  }
  await announcements.click();
  await expect(announcements).not.toBeChecked();
  const garden = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Garden Circle", exact: true }) });
  const other = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Other Garden", exact: true }) });
  const openGardens = async () => {
    await garden.getByRole("button", { name: "Garden Circle", exact: true }).click();
    await other.getByRole("button", { name: "Other Garden", exact: true }).click();
  };
  await openGardens();
  const chatHere = garden.getByRole("switch", { name: "Community Chat alerts" });
  const announcementsHere = garden.getByRole("switch", { name: "Announcement alerts" });
  const otherChat = other.getByRole("switch", { name: "Community Chat alerts" });
  await expect(garden.getByText("This device allows 2 of 9 categories. Announcements are off on this device.")).toBeVisible();
  await chatHere.click();
  await expect(chatHere).not.toBeChecked();
  await expect(announcementsHere).toBeChecked();
  await expect(otherChat).toBeChecked();
  await page.reload();
  await openDevice(page);
  await openGardens();
  await expect(chat).toBeChecked();
  await expect(announcements).not.toBeChecked();
  await expect(reactions).toBeChecked();
  await expect(chatHere).not.toBeChecked();
  await expect(otherChat).toBeChecked();
  await chat.click();
  await expect(chat).not.toBeChecked();
  await expect(reactions).toBeChecked();
  await expect(chatHere).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("autosaves quiet hours and pauses on this device at phone width", async ({ page }) => {
  await stubBrowserPush(page);
  await page.setViewportSize({ width: 320, height: 840 });
  await signUp(page, "notifications-timing@example.test", "/account/notifications");
  await openDevice(page);
  const alerts = page.getByRole("switch", { name: "Direct messages" });
  const timing = page.getByRole("region", { name: "Notification Timing" });
  const deviceToggle = page.getByRole("button", { name: "This Device" });
  const quiet = timing.getByRole("switch", { name: "Quiet hours" });
  const from = timing.getByLabel("From", { exact: true });
  const until = timing.getByLabel("Until", { exact: true });
  await expect(alerts).toBeEnabled();
  await expect(timing).toHaveCount(0);
  await alerts.click();
  await expect(quiet).not.toBeChecked();
  await quiet.click();
  await expect(page.getByRole("status").filter({ hasText: "Quiet hours saved." })).toBeVisible();
  await expect(from).toHaveValue("22:00");
  await expect(until).toHaveValue("08:00");
  await from.fill("");
  await expect(timing.getByRole("alert")).toContainText("Enter a start and end time. Your saved quiet hours still apply");
  await expect(from).toHaveAttribute("aria-invalid", "true");
  await from.fill("08:00");
  await expect(timing.getByText("Choose two different times.")).toBeVisible();
  await deviceToggle.click();
  await expect(deviceToggle).toHaveAttribute("aria-expanded", "false");
  await expect(deviceToggle).toHaveAccessibleDescription(/1 of 9 categories on.*Review quiet hours/);
  await openDevice(page);
  await expect(from).toHaveValue("08:00");
  await from.fill("21:30");
  await expect(timing.getByText("Choose two different times.")).toHaveCount(0);
  await expect(deviceToggle).not.toHaveAccessibleDescription(/Review quiet hours/);
  await expect(from).toBeEnabled();
  await page.reload();
  await openDevice(page);
  await expect(quiet).toBeChecked();
  await expect(from).toHaveValue("21:30");

  const quickInvites = page.getByRole("switch", { name: "Quick invites" });
  await expect(quickInvites).not.toBeChecked();
  await quickInvites.click();
  await expect(quickInvites).toBeChecked();
  await alerts.click();
  await expect(alerts).not.toBeChecked();
  await page.reload();
  await openDevice(page);
  await expect(quickInvites).toBeChecked();
  await expect(alerts).not.toBeChecked();
  await expect(quiet).toBeChecked();
  await expect(from).toHaveValue("21:30");

  await page.route("**/api/notifications/device/timing", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await timing.getByRole("button", { name: "1 hour", exact: true }).click();
  await expect(timing.getByText("We couldn’t save notification timing. Try again.", { exact: true })).toBeVisible();
  await timing.getByRole("button", { name: "Try again" }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Notifications paused." })).toBeVisible();
  await expect(timing.getByRole("heading", { name: "Notification Timing" })).toBeFocused();
  await expect(timing.getByText("Paused until", { exact: false })).toBeVisible();
  await timing.getByRole("button", { name: "24 hours", exact: true }).click();
  await expect.poll(async () => {
    const expiry = await timing.locator("time").getAttribute("datetime");
    return Date.parse(expiry ?? "") - Date.now();
  }).toBeGreaterThan(23 * 3_600_000);
  await page.reload();
  await openDevice(page);
  await expect(timing.getByText("Paused until", { exact: false })).toBeVisible();
  await timing.getByRole("button", { name: "Resume now" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Notifications resumed." })).toBeVisible();
  await expect(timing.getByText("Paused until", { exact: false })).toHaveCount(0);
  await expect(quiet).toBeChecked();
  await quiet.click();
  await expect(from).toHaveCount(0);
  await expect(quiet).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("opts into Meetup categories and saves the reminder lead time at phone width", async ({ page }) => {
  await stubBrowserPush(page);
  await page.setViewportSize({ width: 320, height: 840 });
  await signUp(page, "meetup-notification-timing@example.test", "/account/notifications");
  await openDevice(page);
  const device = page.getByRole("region", { name: "This Device" });
  const reminders = device.getByRole("switch", { name: "Meetup reminders" });
  const lead = device.getByLabel("Remind me", { exact: true });
  await expect(reminders).toBeEnabled();
  await expect(lead).toHaveCount(0);
  for (const name of ["Meetup invitations", "Meetup changes", "Replies to your Meetup", "Meetup reminders"]) {
    const category = device.getByRole("switch", { name, exact: true });
    await expect(category).not.toBeChecked();
    await category.click();
    await expect(category).toBeChecked();
  }
  await expect(device.getByRole("switch", { name: "Direct messages" })).not.toBeChecked();
  await expect(lead).toHaveValue("60");
  await lead.selectOption("15");
  await expect(page.getByRole("status").filter({ hasText: "Meetup reminder timing saved." })).toBeVisible();
  await page.reload();
  await openDevice(page);
  await expect(lead).toHaveValue("15");
  await reminders.click();
  await expect(lead).toHaveCount(0);
  await expect(device.getByRole("switch", { name: "Meetup invitations" })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("keeps community edits independent through save failure, owner changes and access loss", async ({ browser, page: owner }) => {
  const email = "notification-privacy-member@example.test";
  await signUp(owner, "notification-privacy-owner@example.test");
  const community = await createCommunityWithApi(owner, "Willow Garden", "Owner");
  const invitation = await inviteWithApi(owner, community.id, email);
  const origin = new URL(owner.url()).origin;
  const preferences = `/api/communities/${community.id}/notifications/preferences`;
  const context = await browser.newContext({ viewport: { width: 390, height: 840 }, reducedMotion: "reduce" });
  const second = await browser.newContext();
  try {
    const member = await context.newPage();
    await stubBrowserPush(member);
    await signUp(member, email);
    await joinWithApi(member, invitation, "Riley");
    for (const name of ["Harbor Chorus", "Saturday Rides", "Supper Club", "Open Studio", "Maple Readers", "Bridge Night", "Park Stewards", "Hilltop Walkers"]) {
      await createCommunityWithApi(member, name, "Riley");
    }
    await member.goto("/account/notifications");
    const list = member.getByRole("region", { name: "Your Communities" });
    const toggle = list.getByRole("button", { name: community.name, exact: true });
    const room = list.getByRole("listitem").filter({ has: member.getByRole("button", { name: community.name, exact: true }) });
    const sample = room.locator(".notification-sample-message");
    const feed = room.getByRole("switch", { name: "Community Chat alerts" });
    const alerts = room.getByRole("switch", { name: "Community alerts", exact: true });
    const names = room.getByRole("button", { name: "Names", exact: true });
    await expect(list.locator('button[aria-expanded="false"]')).toHaveCount(9);
    const writes: unknown[] = [];
    member.on("request", (request) => {
      if (request.method() === "PUT" && request.url().endsWith(preferences)) writes.push(request.postDataJSON());
    });
    await toggle.press("Enter");
    await expect(toggle).toBeFocused();
    await expect(sample).toContainText("Sam: Running ten minutes late.");
    await toggle.press("Space");
    await expect(sample).toBeHidden();
    expect(writes).toEqual([]);
    await toggle.press("Enter");
    await expect(feed).toBeChecked();

    let respond: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { respond = resolve; });
    await member.route(`**${preferences}`, async (route) => {
      await gate;
      await route.fulfill({ status: 503 });
    }, { times: 1 });
    try {
      await feed.click();
      await expect(feed).toBeDisabled();
      await expect(alerts).toBeDisabled();
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    } finally { respond?.(); }
    await expect(room.getByText("Review needed")).toBeVisible();
    const announcement = room.getByRole("status").filter({ hasText: "We couldn’t save your notification settings." });
    await expect(announcement).toHaveCount(1);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(feed).toBeChecked();
    const retry = room.getByRole("button", { name: "Try again" });
    let retryResponse: (() => void) | undefined;
    const retryGate = new Promise<void>((resolve) => { retryResponse = resolve; });
    await member.route(`**${preferences}`, async (route) => {
      await retryGate;
      await route.fulfill({ status: 503 });
    }, { times: 1 });
    try {
      await retry.press("Enter");
      await expect(retry).toBeDisabled();
      await expect(retry).toBeFocused();
      await expect(announcement).toHaveCount(0);
      await retry.press("Enter");
    } finally { retryResponse?.(); }
    await expect(announcement).toHaveCount(1);
    await expect(retry).toBeFocused();
    await retry.press("Enter");
    await expect(feed).not.toBeChecked();
    await expect(toggle).toBeFocused();
    expect(writes).toEqual([{ chatMuted: true }, { chatMuted: true }, { chatMuted: true }]);

    await names.click();
    await expect(sample).toHaveText("Willow GardenNew message from Sam");
    await alerts.click();
    await expect(feed).toBeDisabled();
    await expect(feed).not.toBeChecked();
    await expect(room.getByText("Sample when unmuted")).toBeVisible();

    const otherDevice = await second.newPage();
    await stubBrowserPush(otherDevice);
    await otherDevice.goto("/sign-in?next=%2Faccount%2Fnotifications");
    await signIn(otherDevice, email);
    const otherRoom = otherDevice.getByRole("listitem").filter({ has: otherDevice.getByRole("button", { name: community.name, exact: true }) });
    await otherRoom.getByRole("button", { name: community.name, exact: true }).click();
    await expect(otherRoom.getByRole("switch", { name: "Community alerts", exact: true })).not.toBeChecked();
    await expect(otherRoom.getByRole("switch", { name: "Community Chat alerts" })).not.toBeChecked();
    await expect(otherRoom.getByRole("button", { name: "Names", exact: true })).toHaveAttribute("aria-pressed", "true");
    await alerts.click();
    await expect(feed).not.toBeChecked();

    await member.route(`**${preferences}`, async (route) => {
      expect((await owner.request.put(`/api/communities/${community.id}/notifications/limit`, {
        headers: { origin }, data: { limit: "private" },
      })).ok()).toBe(true);
      await route.continue();
    }, { times: 1 });
    const full = room.getByRole("button", { name: "Full", exact: true });
    await full.click();
    await expect(room.getByRole("status").filter({ hasText: "The owner now limits alerts to Private." })).toHaveCount(1);
    await expect(sample).toHaveText("FolksteadNew activity");
    await expect(full).toBeDisabled();
    await expect(toggle).toHaveAccessibleDescription(/Lock screen: Private/);
    await expect(room.getByText("Your saved choice is Names.", { exact: false })).toBeVisible();

    await member.evaluate(() => localStorage.setItem("synthetic-push-permission", "denied"));
    await member.reload();
    await expect(member.getByText("Notifications are blocked")).toBeVisible();
    await toggle.click();
    await expect(room.getByText("Permission is blocked on this device.")).toBeVisible();
    for (const width of [320, 390, 1280]) {
      await member.setViewportSize({ width, height: 840 });
      expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await member.setViewportSize({ width: 320, height: 840 });
    await member.addStyleTag({ content: "html { font-size: 200%; --font-sans: Verdana, sans-serif; }" });
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    const membersPath = `/api/communities/${community.id}/members`;
    const { members } = memberAccessListSchema.parse(await (await owner.request.get(`${membersPath}/access`)).json());
    const membership = members.find(({ displayName }) => displayName === "Riley");
    if (!membership) throw new Error("Missing notification test member");
    expect((await owner.request.patch(`${membersPath}/${membership.membershipId}/access`, {
      headers: { origin, "idempotency-key": randomUUID() }, data: { status: "suspended", expectedAccessVersion: membership.accessVersion },
    })).ok()).toBe(true);
    await alerts.click();
    const lost = list.getByRole("alert");
    await expect(lost).toContainText("You no longer have access to a community.");
    await expect(lost.locator("..")).toBeFocused();
    await expect(toggle).toHaveCount(0);
    await expect(list.locator('button[aria-expanded="false"]')).toHaveCount(8);
  } finally {
    await second.close();
    await context.close();
  }
});
