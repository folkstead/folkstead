import { expect, test } from "@playwright/test";
import { communitySwitcherButton, createCommunity, invite, join, signIn, signOut, signUp } from "./fixtures.js";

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
  await expect(page.getByRole("main").getByRole("link", { name: "Your Communities", exact: true })).toHaveCount(1);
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
  await expect(page.getByText("Welcome, Neighbor.", { exact: true })).toBeVisible();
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
    await admin.getByRole("button", { name: "Generate invite", exact: true }).click();
    expect((await refused).status()).toBe(404);
    await expect(admin.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
  } finally {
    await other.close();
  }
});
