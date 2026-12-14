import { createECDH, randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, createCommunityWithApi, inviteWithApi, join, signIn, signUp } from "./fixtures.js";

const subscriptionKey = "synthetic-push-subscription";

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
  await expect(lead).toHaveValue("30");
  await expect(chat).toBeChecked();
  await expect(panel.getByLabel("Second check-in")).toHaveValue("19:45");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  const second = await browser.newContext();
  try {
    const desktop = await second.newPage();
    await stubBrowserPush(desktop);
    await desktop.goto("/sign-in?next=%2Faccount%2Fnotifications");
    await signIn(desktop, email);
    await expect(desktop).toHaveURL(/\/account\/notifications$/);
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

async function stubBrowserPush(page: Page) {
  const key = createECDH("prime256v1");
  const subscription = {
    expirationTime: null,
    keys: { p256dh: key.generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") },
  };
  await page.addInitScript(({ subscription, subscriptionKey }) => {
    // Keep the real worker and registration API, with a synthetic permission and provider subscription.
    const permissionKey = "synthetic-push-permission";
    Object.defineProperty(Notification, "permission", { get: () => localStorage.getItem(permissionKey) ?? "default" });
    const device = (endpoint: string) => ({
      endpoint,
      toJSON: () => ({ ...subscription, endpoint }),
      unsubscribe: () => {
        if (localStorage.getItem(subscriptionKey) === endpoint) localStorage.removeItem(subscriptionKey);
        return Promise.resolve(true);
      },
    });
    Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", { get: () => ({
      getSubscription: () => {
        const endpoint = localStorage.getItem(subscriptionKey);
        return Promise.resolve(endpoint ? device(endpoint) : null);
      },
      subscribe: () => {
        const endpoint = localStorage.getItem(subscriptionKey) ?? `https://updates.push.services.mozilla.com/wpush/v2/${crypto.randomUUID()}`;
        localStorage.setItem(permissionKey, "granted");
        localStorage.setItem(subscriptionKey, endpoint);
        return Promise.resolve(device(endpoint));
      },
    }) });
  }, { subscription, subscriptionKey });
}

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
    await expect(member.getByRole("heading", { name: "Home", exact: true })).toBeFocused();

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
});

test("opts in on one browser, preserves community choices, and turns off device alerts", async ({ page }) => {
  await stubBrowserPush(page);
  await page.setViewportSize({ width: 390, height: 840 });
  await signUp(page, "notifications-owner@example.test");
  const name = "Sunday Table and the Neighbors Who Bring Their Friends";
  await createCommunity(page, name, "Sam");
  await page.getByRole("button", { name: "Account menu", exact: true }).click();
  await page.getByRole("link", { name: "Notifications", exact: true }).click();
  const device = page.getByRole("region", { name: "This Device" });
  const alerts = device.getByRole("switch", { name: "Direct messages" });
  await expect(alerts).toBeEnabled();
  await expect(alerts).not.toBeChecked();
  await alerts.click();
  await expect(alerts).toBeChecked();
  await expect(device.getByText("Alerts stop when you sign out on this device.", { exact: false })).toBeVisible();
  await page.reload();
  await expect(alerts).toBeChecked();
  await alerts.click();
  await expect(alerts).not.toBeChecked();

  const area = page.getByRole("region", { name: "Your Communities" });
  const detail = area.getByRole("combobox", { name: `${name} notification detail` });
  await detail.selectOption("private");
  await expect(area.getByText("New activity", { exact: true })).toBeVisible();
  const mute = area.getByRole("switch", { name: `Mute ${name} on all devices` });
  await mute.click();
  await expect(area.getByText("Muted on all devices", { exact: true })).toBeVisible();
  await page.reload();
  await expect(alerts).not.toBeChecked();
  await expect(mute).toBeChecked();
  await mute.click();
  await expect(detail).toHaveValue("private");

  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
  await page.goto("/c/sunday-table-and-the-neighbors-who-bring-their-friends/admin/privacy-and-access");
  const owner = page.getByRole("region", { name: "Notification Detail" });
  await owner.getByRole("radio", { name: "Names Community and sender only." }).click();
  await expect(owner.getByText("New message from Sam", { exact: true })).toBeVisible();
  await page.goto("/account/notifications");
  await expect(detail.locator("option[value=full]")).toBeDisabled();
  await expect(detail).toHaveValue("private");
});

test("retires the earlier browser subscription when the same browser signs in as someone else", async ({ browser, page }) => {
  await stubBrowserPush(page);
  const endpoint = () => page.evaluate((key) => localStorage.getItem(key), subscriptionKey);
  await signUp(page, "notifications-first-session@example.test", "/account/notifications");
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
  const muteChat = page.getByRole("switch", { name: "Mute Community Chat in Garden Circle" });
  const muteAnnouncements = page.getByRole("switch", { name: "Mute Announcements in Garden Circle" });
  const otherChat = page.getByRole("switch", { name: "Mute Community Chat in Other Garden" });
  await muteChat.click();
  await expect(muteChat).toBeChecked();
  await expect(muteAnnouncements).not.toBeChecked();
  await expect(otherChat).not.toBeChecked();
  await page.reload();
  await expect(chat).toBeChecked();
  await expect(announcements).not.toBeChecked();
  await expect(reactions).toBeChecked();
  await expect(muteChat).toBeChecked();
  await expect(otherChat).not.toBeChecked();
  await chat.click();
  await expect(chat).not.toBeChecked();
  await expect(reactions).toBeChecked();
  await expect(muteChat).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("autosaves quiet hours and pauses on this device at phone width", async ({ page }) => {
  await stubBrowserPush(page);
  await page.setViewportSize({ width: 320, height: 840 });
  await signUp(page, "notifications-timing@example.test", "/account/notifications");
  const alerts = page.getByRole("switch", { name: "Direct messages" });
  const timing = page.getByRole("region", { name: "Notification Timing" });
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
  await from.fill("08:00");
  await expect(timing.getByText("Choose two different times.")).toBeVisible();
  await from.fill("21:30");
  await expect(timing.getByText("Choose two different times.")).toHaveCount(0);
  await expect(from).toBeEnabled();
  await page.reload();
  await expect(quiet).toBeChecked();
  await expect(from).toHaveValue("21:30");

  const quickInvites = page.getByRole("switch", { name: "Quick invites" });
  await expect(quickInvites).not.toBeChecked();
  await quickInvites.click();
  await expect(quickInvites).toBeChecked();
  await alerts.click();
  await expect(alerts).not.toBeChecked();
  await page.reload();
  await expect(quickInvites).toBeChecked();
  await expect(alerts).not.toBeChecked();
  await expect(quiet).toBeChecked();
  await expect(from).toHaveValue("21:30");

  await page.route("**/api/notifications/device/timing", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await timing.getByRole("button", { name: "1 hour", exact: true }).click();
  await expect(timing.getByRole("alert")).toContainText("We couldn’t save notification timing.");
  await timing.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Notifications paused." })).toBeVisible();
  await expect(timing.getByText("Paused until", { exact: false })).toBeVisible();
  await timing.getByRole("button", { name: "24 hours", exact: true }).click();
  await expect.poll(async () => {
    const expiry = await timing.locator("time").getAttribute("datetime");
    return Date.parse(expiry ?? "") - Date.now();
  }).toBeGreaterThan(23 * 3_600_000);
  await page.reload();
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
  await expect(lead).toHaveValue("15");
  await reminders.click();
  await expect(lead).toHaveCount(0);
  await expect(device.getByRole("switch", { name: "Meetup invitations" })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
