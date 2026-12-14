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
  const suspend = access.getByRole("button", { name: "Suspend Neighbor", exact: true });
  await suspend.click();
  await access.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(suspend).toBeFocused();
  await suspend.click();
  await expect(access.getByText("Suspend Neighbor’s access to Access Circle?", { exact: true })).toBeVisible();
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
  await suspended.getByRole("button", { name: "Restore Neighbor", exact: true }).click();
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
