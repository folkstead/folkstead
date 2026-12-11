import { expect, test } from "@playwright/test";
import { createCommunity, invite, join, signIn, signUp } from "./fixtures.js";

test("owners suspend and restore a member from Admin", async ({ page }) => {
  const ownerEmail = "member-access-owner@example.test";
  const memberEmail = "member-access-member@example.test";
  await signUp(page, ownerEmail);
  await createCommunity(page, "Access Circle", "Owner");
  const invitation = await invite(page, memberEmail);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await signUp(page, memberEmail, new URL(invitation).pathname);
  await join(page, "Access Circle", "Neighbor");

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await signIn(page, ownerEmail);
  await expect(page.getByRole("link", { name: "Your Communities", exact: true })).toBeVisible();
  await page.goto("/c/access-circle/admin/members-and-invitations");
  const access = page.getByRole("region", { name: "Member Access", exact: true });
  await expect(access.getByText("Neighbor", { exact: true })).toBeVisible();
  await expect(access.getByText("Member", { exact: true })).toBeVisible();
  await access.getByRole("button", { name: "Suspend Neighbor", exact: true }).click();
  await expect(access.getByText("Suspend Neighbor’s access to Access Circle?", { exact: true })).toBeVisible();
  await access.getByRole("button", { name: "Confirm suspension", exact: true }).click();
  await expect(page.getByText("Neighbor’s access suspended.", { exact: true })).toBeVisible();

  await access.getByRole("button", { name: "Suspended", exact: true }).click();
  await expect(access.getByText("Neighbor", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  await signIn(page, memberEmail);
  await expect(page.getByRole("link", { name: "Your Communities", exact: true })).toBeVisible();
  await page.goto("/c/access-circle/welcome");
  await expect(page.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  await signIn(page, ownerEmail);
  await expect(page.getByRole("link", { name: "Your Communities", exact: true })).toBeVisible();
  await page.goto("/c/access-circle/admin/members-and-invitations");
  const suspended = page.getByRole("region", { name: "Member Access", exact: true });
  await suspended.getByRole("button", { name: "Suspended", exact: true }).click();
  await suspended.getByRole("button", { name: "Restore Neighbor", exact: true }).click();
  await expect(suspended.getByText("Restore Neighbor’s access to Access Circle?", { exact: true })).toBeVisible();
  await suspended.getByRole("button", { name: "Confirm restoration", exact: true }).click();
  await expect(page.getByText("Neighbor’s access restored.", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  await signIn(page, memberEmail);
  await expect(page.getByRole("link", { name: "Your Communities", exact: true })).toBeVisible();
  await page.goto("/c/access-circle/welcome");
  await expect(page).toHaveURL(/\/c\/access-circle\/home$/);
  await expect(page.getByText("Welcome, Neighbor.", { exact: true })).toBeVisible();
});
