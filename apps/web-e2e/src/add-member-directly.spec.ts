import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp, skipSetup } from "./fixtures.js";

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const management = "/c/direct-garden/admin/members-and-invitations";
const heading = { name: "Add a Member Directly", exact: true };

async function fitsPhone(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
}

async function addDirectly(page: Page, name: string) {
  await page.getByLabel("Display name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create link", exact: true }).click();
  const message = page.getByRole("region", { name: "Invitation message", exact: true });
  await expect(message).toBeVisible();
  const link = (await message.locator(".invitation-message").innerText()).match(/Join: (\S+)/)?.[1];
  if (!link) throw new Error("Expected a copyable link.");
  return link;
}

test("an admin adds members directly from a phone and each person finishes joining", async ({ browser }) => {
  test.setTimeout(150_000);
  const contexts = await Promise.all([1, 2, 3, 4].map(() => browser.newContext(phone)));
  try {
    const [owner, admin, newcomer, neighbor] = await Promise.all(contexts.map((context) => context.newPage()));
    if (!owner || !admin || !newcomer || !neighbor) throw new Error("Expected four pages.");
    await signUp(owner, "direct-owner@example.test");
    const garden = await createCommunityWithApi(owner, "Direct Garden", "Garden Owner");
    const orchard = await createCommunityWithApi(owner, "Hidden Orchard", "Orchard Owner");
    await signUp(admin, "direct-admin@example.test");
    await joinWithApi(admin, await inviteWithApi(owner, garden.id, "direct-admin@example.test"), "Garden Admin");
    await signUp(neighbor, "direct-neighbor@example.test");
    await joinWithApi(neighbor, await inviteWithApi(owner, orchard.id, "direct-neighbor@example.test"), "Orchard Neighbor");

    await owner.goto(management);
    await owner.getByRole("button", { name: "Manage Garden Admin", exact: true }).click();
    await owner.getByRole("button", { name: "Make admin", exact: true }).click();
    await owner.getByRole("button", { name: "Make admin", exact: true }).click();
    await expect(owner.getByText("Garden Admin is now an admin.")).toBeVisible();

    // The community still requires a verified email.
    await admin.goto(management);
    await expect(admin.getByRole("heading", heading)).toBeVisible();
    await expect(admin.getByText(/members can’t be added directly/)).toBeVisible();
    await expect(admin.getByRole("button", { name: "Create link", exact: true })).toHaveCount(0);
    await owner.goto("/c/direct-garden/admin/privacy-and-access");
    await owner.getByRole("radio", { name: "No email required" }).check();
    await owner.getByRole("button", { name: "Save joining requirements" }).click();
    await expect(owner.getByText("Joining requirements saved.")).toBeVisible();

    await admin.goto(management);
    const taken = admin.getByText(/already uses the name “garden owner”/);
    const link = await addDirectly(admin, "garden owner");
    await expect(taken).toBeVisible();
    await fitsPhone(admin);
    await admin.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await admin.getByRole("button", { name: "Copy invitation", exact: true }).click();
    await expect(admin.getByText("Invitation copied.")).toBeVisible();
    expect(await admin.evaluate(() => navigator.clipboard.readText())).toContain(link);

    // A signed-out person sees the suggestion, must resolve the clash, and chooses their own credentials.
    await newcomer.goto(link);
    const name = newcomer.getByLabel("Your name here", { exact: true });
    await expect(name).toHaveValue("garden owner");
    await newcomer.getByLabel("Username", { exact: true }).fill("direct-newcomer");
    await newcomer.getByLabel("Password", { exact: true }).fill("local-e2e-strong-password");
    await newcomer.getByRole("checkbox", { name: "I’m 18 or older" }).check();
    await newcomer.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
    await newcomer.getByRole("button", { name: "Create account and join" }).click();
    await expect(newcomer.getByText(/already used in this community/)).toBeVisible();
    await fitsPhone(newcomer);
    await name.fill("Willow Gardener");
    await newcomer.getByRole("button", { name: "Create account and join" }).click();
    await skipSetup(newcomer);
    await expect(newcomer).toHaveURL(/\/c\/direct-garden\/home$/);
    await expect(newcomer.getByText(/Good (?:morning|afternoon|evening), Willow Gardener$/)).toBeVisible();

    // The used link is spent, and a revoked one stops working.
    await neighbor.goto(link);
    await expect(neighbor.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();
    const revoked = await addDirectly(admin, "Bramble");
    await expect(taken).toHaveCount(0);
    await admin.getByRole("button", { name: "Revoke invitation for Bramble", exact: true }).click();
    await admin.getByRole("button", { name: "Confirm revocation", exact: true }).click();
    await expect(admin.getByText("Invitation revoked.")).toBeVisible();
    await expect(admin.getByRole("region", { name: "Invitation message", exact: true })).toHaveCount(0);
    await neighbor.goto(revoked);
    await expect(neighbor.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();

    // A member of another community joins with the suggested name, and that community stays private.
    await neighbor.goto(await addDirectly(admin, "Clover"));
    await expect(neighbor.getByLabel("Your name here", { exact: true })).toHaveValue("Clover");
    await neighbor.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
    await neighbor.getByRole("button", { name: "Join community" }).click();
    await skipSetup(neighbor);
    await expect(neighbor).toHaveURL(/\/c\/direct-garden\/home$/);
    await admin.goto(management);
    await expect(admin.getByRole("button", { name: "Manage Clover", exact: true })).toBeVisible();
    for (const text of [/Hidden Orchard/, /Orchard Neighbor/, /direct-neighbor@example\.test/]) await expect(admin.getByText(text)).toHaveCount(0);

    // The owner can turn the permission off.
    await owner.goto(management);
    await owner.getByRole("button", { name: "Admin permissions", exact: true }).click();
    const permission = owner.getByRole("checkbox", { name: "Add members directly" });
    await expect(permission).toBeChecked();
    await permission.click();
    await expect(permission).not.toBeChecked();
    await expect(owner.getByText("Admin permissions saved.")).toBeVisible();
    await admin.goto(management);
    await expect(admin.getByRole("heading", { name: "Invite People", exact: true })).toBeVisible();
    await expect(admin.getByRole("heading", heading)).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
