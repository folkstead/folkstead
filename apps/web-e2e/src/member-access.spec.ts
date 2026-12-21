import { createECDH, randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { communitySwitcherButton, createCommunity, createCommunityWithApi, invite, inviteWithApi, join, joinWithApi, post, signIn, signOut, signUp } from "./fixtures.js";

test("shows a date only in the community the member opened at phone width", async ({ page, browser, baseURL }) => {
  if (!baseURL) throw new Error("Missing journey base URL");
  const memberEmail = "last-active-browser-member@example.test";
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "last-active-browser-owner@example.test");
  const west = await createCommunityWithApi(page, "Activity Garden", "Garden Owner");
  const east = await createCommunityWithApi(page, "Activity Library", "Library Owner");
  const westInvitation = await inviteWithApi(page, west.id, memberEmail);
  const eastInvitation = await inviteWithApi(page, east.id, memberEmail);
  const memberContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    const member = await memberContext.newPage();
    await signUp(member, memberEmail);
    await joinWithApi(member, westInvitation, "Garden Neighbor");
    await joinWithApi(member, eastInvitation, "Library Neighbor");
    // Merely loading the summary, as a route preload can, records no activity.
    expect((await member.request.get("/api/communities/" + east.slug)).status()).toBe(200);
    await member.bringToFront();
    const activity = member.waitForResponse((response) =>
      response.url().endsWith(`/api/communities/${west.id}/members/me/activity`) && response.request().method() === "POST");
    await member.goto(`/c/${west.slug}/home`);
    expect((await activity).status()).toBe(204);
    await expect(member.getByText(/Good (?:morning|afternoon|evening), Garden Neighbor$/)).toBeVisible();
    await expect(member.getByText("Last active", { exact: false })).toHaveCount(0);

    await page.goto(`/c/${west.slug}/admin/members-and-invitations`);
    const access = page.getByRole("region", { name: "Member Access", exact: true });
    const gardenNeighbor = access.getByRole("listitem").filter({ hasText: "Garden Neighbor" });
    await expect(gardenNeighbor.getByText("Last active", { exact: false })).toBeVisible();
    await expect(gardenNeighbor.locator("time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}$/);
    await expect(gardenNeighbor.getByRole("button", { name: "Manage Garden Neighbor" })).toBeInViewport();
    await expect(access.getByText("Library Neighbor")).toHaveCount(0);

    await page.goto(`/c/${east.slug}/admin/members-and-invitations`);
    const libraryNeighbor = access.getByRole("listitem").filter({ hasText: "Library Neighbor" });
    await expect(libraryNeighbor.getByText("No activity recorded", { exact: true })).toBeVisible();
    await expect(libraryNeighbor.locator("time")).toHaveCount(0);
    await expect(access.getByText("Garden Neighbor")).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});

test("shows setup, usual times, and notifications for active and suspended members at phone and desktop widths", async ({ page, browser, baseURL }) => {
  if (!baseURL) throw new Error("Missing journey base URL");
  const headers = { origin: new URL(baseURL).origin };
  const memberEmail = "access-status-browser-member@example.test";
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "access-status-browser-owner@example.test");
  const garden = await createCommunityWithApi(page, "Status Garden", "Garden Owner");
  const invitation = await inviteWithApi(page, garden.id, memberEmail);
  const memberContext = await browser.newContext({ baseURL });
  try {
    const member = await memberContext.newPage();
    await signUp(member, memberEmail);
    await joinWithApi(member, invitation, "Alexandria Montgomery-Featherstonehaugh");
    const access = page.getByRole("region", { name: "Member Access", exact: true });
    const row = access.getByRole("listitem").filter({ hasText: "Alexandria" });
    const expectStatus = async (setup: string, usualTimes: string, notifications: string) => {
      const facts = row.locator("dl > div");
      await expect(facts).toHaveCount(4);
      for (const [index, [label, value]] of [["Setup", setup], ["Usual times", usualTimes], ["Notifications", notifications]].entries()) {
        await expect(facts.nth(index + 1).getByRole("term")).toHaveText(label ?? "");
        await expect(facts.nth(index + 1).getByRole("definition")).toHaveText(value ?? "");
      }
      await expect(facts.first()).toContainText("Last active");
    };
    const expectFits = async () => {
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        const boxes = await row.locator("dl > div").evaluateAll((facts) => facts.map((fact) => {
          const { top, right } = fact.getBoundingClientRect();
          return { top, right, clipped: fact.scrollWidth > fact.clientWidth };
        }));
        expect(boxes.every(({ right, clipped }) => right <= width && !clipped)).toBe(true);
        // Two columns on a phone, and one line of four on a wide screen.
        expect(new Set(boxes.map(({ top }) => Math.round(top))).size).toBe(width === 1280 ? 1 : 2);
      }
      await page.setViewportSize({ width: 390, height: 844 });
    };

    await page.goto(`/c/${garden.slug}/admin/members-and-invitations`);
    await expectStatus("Complete", "Not set", "Not reachable");
    await expectFits();

    const times = await member.request.put("/api/account/usual-times", { headers, data: { slots: [{ day: "sat", part: "morning" }] } });
    expect(times.status()).toBe(200);
    const device = await member.request.put("/api/notifications/device", { headers, data: {
      endpoint: "https://updates.push.services.mozilla.com/wpush/v2/" + randomBytes(32).toString("base64url"), expirationTime: null,
      keys: { p256dh: createECDH("prime256v1").generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") },
    } });
    expect(device.status()).toBe(200);
    await page.reload();
    await expectStatus("Complete", "Set", "Reachable");

    // A setup request shows at once and leaves the open row as it was.
    await access.getByRole("button", { name: "Manage Alexandria Montgomery-Featherstonehaugh", exact: true }).click();
    await access.getByRole("button", { name: "Ask to repeat setup", exact: true }).click();
    await expect(page.getByText("Reminder requested.", { exact: true })).toBeVisible();
    await expectStatus("Asked to repeat", "Set", "Reachable");
    await expectFits();

    await access.getByRole("button", { name: "Suspend access", exact: true }).click();
    await access.getByRole("button", { name: "Confirm suspension", exact: true }).click();
    await expect(page.getByText("Alexandria Montgomery-Featherstonehaugh’s access suspended.", { exact: true })).toBeVisible();
    await access.getByRole("button", { name: "Suspended", exact: true }).click();
    await expectStatus("Complete", "Set", "Not reachable");
    await expectFits();
    await expect(access.getByText(/\bterms\b/i)).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});

test("owners suspend and restore a member from Admin", async ({ page }) => {
  const ownerEmail = "member-access-owner@example.test";
  const memberEmail = "member-access-member@example.test";
  await signUp(page, ownerEmail);
  await createCommunity(page, "Access Circle", "Owner");
  const invitation = await invite(page, memberEmail);
  await signOut(page);
  await signUp(page, memberEmail, new URL(invitation).pathname);
  await join(page, "Access Circle", "Neighbor");

  await signOut(page);
  await signIn(page, ownerEmail);
  await expect(communitySwitcherButton(page)).toBeVisible();
  await page.goto("/c/access-circle/admin/members-and-invitations");
  const access = page.getByRole("region", { name: "Member Access", exact: true });
  const neighbor = access.getByText("Neighbor", { exact: true });
  await expect(neighbor).toBeVisible();
  await expect(neighbor).toHaveCSS("font-size", "17px");
  await expect(access.getByText("Member", { exact: true })).toBeVisible();
  await access.getByRole("button", { name: "Manage Neighbor", exact: true }).click();
  const manage = access.getByRole("button", { name: "Close actions for Neighbor", exact: true });
  const suspend = access.getByRole("button", { name: "Suspend access", exact: true });
  const confirmation = access.getByRole("heading", { name: /^Suspend Neighbor/ });
  await suspend.click();
  await expect(confirmation).toBeFocused();
  await access.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(manage).toBeFocused();
  await suspend.click();
  await expect(confirmation).toBeFocused();
  await access.getByRole("button", { name: "Confirm suspension", exact: true }).click();
  await expect(page.getByText("Neighbor’s access suspended.", { exact: true })).toBeVisible();

  await access.getByRole("button", { name: "Suspended", exact: true }).click();
  await expect(access.getByText("Neighbor", { exact: true })).toBeVisible();
  await signOut(page);
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  await signIn(page, memberEmail);
  await expect(communitySwitcherButton(page)).toBeVisible();
  await page.goto("/c/access-circle/welcome");
  await expect(page.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Your Communities", exact: true })).toHaveCount(1);
  await expect(page.getByRole("main").locator(".panel")).toHaveCount(0);

  await signOut(page);
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  await signIn(page, ownerEmail);
  await expect(communitySwitcherButton(page)).toBeVisible();
  await page.goto("/c/access-circle/admin/members-and-invitations");
  const suspended = page.getByRole("region", { name: "Member Access", exact: true });
  await suspended.getByRole("button", { name: "Suspended", exact: true }).click();
  await suspended.getByRole("button", { name: "Manage Neighbor", exact: true }).click();
  await suspended.getByRole("button", { name: "Restore access", exact: true }).click();
  await expect(suspended.getByText("Restore Neighbor’s access to Access Circle?", { exact: true })).toBeVisible();
  await suspended.getByRole("button", { name: "Confirm restoration", exact: true }).click();
  await expect(page.getByText("Neighbor’s access restored.", { exact: true })).toBeVisible();

  await signOut(page);
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  await signIn(page, memberEmail);
  await expect(communitySwitcherButton(page)).toBeVisible();
  await page.goto("/c/access-circle/welcome");
  await expect(page).toHaveURL(/\/c\/access-circle\/home$/);
  await expect(page.getByText(/Good (?:morning|afternoon|evening), Neighbor$/)).toBeVisible();
});

test("owners delegate Admin access and limit what an admin sees", async ({ page, browser, baseURL }) => {
  if (!baseURL) throw new Error("Missing journey base URL");
  const adminEmail = "member-access-admin@example.test";
  await signUp(page, "member-access-admin-owner@example.test");
  await createCommunity(page, "Admin Circle", "Circle Owner");
  const invitation = await invite(page, adminEmail);
  const other = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    const admin = await other.newPage();
    await signUp(admin, adminEmail, new URL(invitation).pathname);
    await join(admin, "Admin Circle", "Maya Brooks");
    const root = "/c/admin-circle/admin";
    await admin.goto(root);
    await expect(admin.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();

    await page.goto(root + "/members-and-invitations");
    const access = page.getByRole("region", { name: "Member Access", exact: true });
    await access.getByRole("button", { name: "Manage Maya Brooks" }).click();
    await access.getByRole("button", { name: "Make admin" }).click();
    await expect(access.getByRole("heading", { name: "Make Maya Brooks an admin?", exact: true })).toBeFocused();
    await access.getByRole("button", { name: "Make admin" }).click();
    await expect(page.getByText("Maya Brooks is now an admin.", { exact: true })).toBeVisible();
    await access.getByRole("button", { name: "Admins", exact: true }).click();
    await expect(access.getByRole("list", { name: "Admins", exact: true }).getByText("Maya Brooks")).toBeVisible();

    await admin.goto("/c/admin-circle/members");
    const ownRow = admin.getByRole("link", { name: /Maya Brooks/ });
    await expect(ownRow.getByText("(You)", { exact: true })).toBeVisible();
    await expect(ownRow.getByText("Admin", { exact: true })).toBeVisible();
    await expect(ownRow.getByText("Owner", { exact: true })).toHaveCount(0);

    await admin.goto(root);
    const sections = admin.getByRole("navigation", { name: "Admin sections" });
    await expect(sections.getByRole("link", { name: "Community Details" })).toBeVisible();
    await expect(sections.getByRole("link", { name: "Help Questions" })).toBeVisible();
    await expect(sections.getByRole("link", { name: "Profile Fields" })).toBeVisible();
    await sections.getByRole("link", { name: "Activity Log", exact: true }).click();
    const log = admin.getByRole("list", { name: "Activity entries", exact: true });
    await expect(log.getByRole("listitem").first()).toContainText("Admin appointed");
    await expect(log.getByRole("listitem").first()).toContainText("Member: Maya Brooks · By Circle Owner");
    const search = admin.getByRole("searchbox", { name: "Display name", exact: true });
    await search.fill("Maya");
    await admin.getByRole("button", { name: "Search", exact: true }).click();
    await expect(admin.getByText("No matching activity", { exact: true })).toBeVisible();
    await search.fill("maya brooks");
    await admin.getByRole("button", { name: "Search", exact: true }).click();
    await expect(log.getByRole("listitem")).toHaveCount(2);
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await access.getByRole("button", { name: "Admin permissions" }).click();
    const permissions = page.getByRole("region", { name: "Admin Permissions", exact: true });
    for (const name of ["Post announcements", "Edit community settings", "Manage profile fields", "See the activity log"]) {
      const permission = permissions.getByRole("checkbox", { name, exact: false });
      await expect(permission).toBeChecked();
      await permission.click();
      await expect(permission).not.toBeChecked();
    }
    await admin.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(log).toHaveCount(0);
    await admin.goto(root + "/activity-log");
    await expect(admin.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await admin.goto(root);
    await expect(sections.getByRole("link", { name: "Community Details" })).toHaveCount(0);
    await expect(sections.getByRole("link", { name: "Help Questions" })).toHaveCount(0);
    await expect(sections.getByRole("link", { name: "Profile Fields" })).toHaveCount(0);
    await expect(sections.getByRole("link", { name: "Activity Log" })).toHaveCount(0);
    await expect(sections.getByRole("link", { name: "Reports" })).toBeVisible();
    await sections.getByRole("link", { name: "Members & Invitations" }).click();
    const adminAccess = admin.getByRole("region", { name: "Member Access", exact: true });
    await expect(adminAccess.getByText("Circle Owner")).toBeVisible();
    await expect(adminAccess.getByRole("button", { name: "Manage Circle Owner" })).toHaveCount(0);
    await expect(adminAccess.getByRole("button", { name: "Admin permissions" })).toHaveCount(0);
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await admin.goto(root + "/community-details");
    await expect(admin.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await admin.goto(root + "/help-questions");
    await expect(admin.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await admin.goto(root + "/members-and-invitations");
    await expect(adminAccess).toBeVisible();
    await access.getByRole("button", { name: "Manage Maya Brooks" }).click();
    await access.getByRole("button", { name: "Remove admin" }).click();
    await expect(access.getByRole("heading", { name: "Remove Maya Brooks as an admin?", exact: true })).toBeFocused();
    await access.getByRole("button", { name: "Remove admin" }).click();
    await expect(page.getByText("Maya Brooks is now a member.", { exact: true })).toBeVisible();
    await admin.getByRole("textbox", { name: /email address/i }).fill("new-neighbor@example.test");
    const refused = admin.waitForResponse((response) => response.url().endsWith("/invitations/generate") && response.request().method() === "POST");
    await admin.getByRole("button", { name: "Create invitation link", exact: true }).click();
    expect((await refused).status()).toBe(404);
    await expect(admin.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
  } finally {
    await other.close();
  }
});

test("permanent removal asks for a reason and keeps shared history and other memberships", async ({ page, browser, baseURL }) => {
  if (!baseURL) throw new Error("Missing journey base URL");
  const guestEmail = "remove-for-good-guest@example.test";
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "remove-for-good-owner@example.test");
  const circle = await createCommunityWithApi(page, "Removal Circle", "Circle Owner");
  const other = await createCommunityWithApi(page, "Staying Circle", "Other Owner");
  const guestContext = await browser.newContext({ baseURL });
  try {
    const guest = await guestContext.newPage();
    await signUp(guest, guestEmail);
    await joinWithApi(guest, await inviteWithApi(page, circle.id, guestEmail), "Guest Neighbor");
    await joinWithApi(guest, await inviteWithApi(page, other.id, guestEmail), "Staying Neighbor");
    await guest.goto("/c/removal-circle/home");
    await post(guest, "Shared after removal", "This discussion stays readable.");
    const topic = new URL(guest.url()).pathname;
    await page.goto("/c/removal-circle/admin/members-and-invitations");
    const access = page.getByRole("region", { name: "Member Access", exact: true });
    await access.getByRole("button", { name: "Manage Guest Neighbor" }).click();
    const remove = access.getByRole("button", { name: "Remove for good", exact: true });
    const confirm = access.getByRole("heading", { name: "Remove Guest Neighbor from Removal Circle for good?" });
    await remove.click();
    await expect(confirm).toBeFocused();
    await expect(access.getByText(/Shared posts will show “Former member\.”/)).toBeVisible();
    await expect(remove).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await access.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(access.getByRole("button", { name: "Close actions for Guest Neighbor" })).toBeFocused();
    await remove.click();
    await access.getByRole("combobox", { name: "Reason", exact: true }).selectOption("member-request");
    await remove.click();
    await expect(page.getByText("Guest Neighbor was removed from Removal Circle.", { exact: true })).toBeVisible();
    await expect(access.getByText("Guest Neighbor", { exact: true })).toHaveCount(0);

    await page.goto("/c/removal-circle/admin/activity-log");
    await page.getByRole("searchbox", { name: "Display name", exact: true }).fill("Guest Neighbor");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const removal = page.getByRole("listitem").filter({ hasText: "Member removed for good" });
    await expect(removal).toContainText("At the member’s request");
    await page.goto(topic);
    await expect(page.getByText("Former member", { exact: true })).toBeVisible();
    await expect(page.getByText("This discussion stays readable.", { exact: true })).toBeVisible();

    await guest.goto("/c/removal-circle/home");
    await expect(guest.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await guest.goto("/c/staying-circle/home");
    await expect(guest.getByText(/Good (?:morning|afternoon|evening), Staying Neighbor$/)).toBeVisible();
  } finally {
    await guestContext.close();
  }
});
