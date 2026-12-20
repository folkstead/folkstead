import { expect, test } from "@playwright/test";
import type { CDPSession, Page } from "@playwright/test";
import Sqlite from "better-sqlite3";
import { join as joinPath } from "node:path";
import { z } from "zod";
import { accountSessionSchema } from "../../../libs/contracts/src/account.js";
import { createCommunity, createCommunityWithApi, emailLink, inviteWithApi, join, openAccountMenu, signIn, signOut, signUp, skipSetup } from "./fixtures.js";

const password = "local-e2e-strong-password";

async function inviteWithoutEmail(owner: Page, slug: string) {
  await owner.goto(`/c/${slug}/admin/privacy-and-access`);
  await expect(owner.getByRole("radio", { name: "Verified email required" })).toBeChecked();
  await owner.getByRole("radio", { name: "No email required" }).check();
  await owner.getByRole("button", { name: "Save joining requirements" }).click();
  await expect(owner.getByText("Joining requirements saved.")).toBeVisible();
  await owner.getByRole("link", { name: "Members & Invitations", exact: true }).click();
  await owner.getByLabel("Private recipient label (optional)").fill("Invitation for a neighbor");
  await owner.getByRole("button", { name: "Generate link without email" }).click();
  const message = await owner.getByLabel("Invitation message").inputValue();
  const link = message.match(/Join: (\S+)/)?.[1];
  if (!link) throw new Error("Expected a copyable invitation link.");
  return link;
}

async function fillEnrollment(member: Page, username: string, displayName: string) {
  await member.getByLabel("Username", { exact: true }).fill(username);
  await member.getByLabel("Password", { exact: true }).fill(password);
  await member.getByRole("checkbox", { name: "I’m 18 or older" }).check();
  await member.getByLabel("Your name here", { exact: true }).fill(displayName);
  await member.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
}

async function createResetLink(owner: Page, slug: string, displayName: string) {
  await owner.goto(`/c/${slug}/admin/members-and-invitations`);
  const access = owner.getByRole("region", { name: "Member Access", exact: true });
  await access.getByRole("button", { name: "Manage " + displayName, exact: true }).click();
  await access.getByRole("button", { name: "Create password reset link", exact: true }).click();
  return access.getByRole("textbox", { name: "Password reset link", exact: true });
}

test("shares a private reset link, ends a prior session and shows the member a reset notice", async ({ page: owner, browser }) => {
  test.setTimeout(120_000);
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const priorContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const prior = await priorContext.newPage();
    await signUp(owner, "reset-journey-owner@example.test");
    await createCommunity(owner, "Reset Garden", "Garden owner");
    await member.goto(await inviteWithoutEmail(owner, "reset-garden"));
    await fillEnrollment(member, "reset-gardener", "Aspen Gardener");
    await member.getByRole("button", { name: "Create account and join" }).click();
    await skipSetup(member);
    await expect(member).toHaveURL(/\/c\/reset-garden\/home$/);

    const second = await createCommunityWithApi(owner, "Other Reset Garden", "Second owner");
    const secondLink = await inviteWithoutEmail(owner, second.slug);
    await member.goto(secondLink);
    await member.getByLabel(/Your name here/).fill("Aspen");
    await member.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
    await member.getByRole("button", { name: "Join community" }).click();
    await expect(member.getByRole("alert")).toContainText("Add a verified email or a passkey");

    await prior.goto("/sign-in");
    await signIn(prior, "reset-gardener");
    await expect(prior.getByRole("button", { name: "Account menu" })).toBeVisible();

    const link = await createResetLink(owner, "reset-garden", "Aspen Gardener");
    await expect(link).toHaveValue(/\/reset-password#communityReset=[\w-]{43}$/);
    const resetUrl = await link.inputValue();
    await owner.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await owner.getByRole("button", { name: "Copy reset link" }).click();
    await expect(owner.getByText("Password reset link copied.")).toBeVisible();
    expect(await owner.evaluate(() => navigator.clipboard.readText())).toBe(resetUrl);
    await owner.goto("/c/reset-garden/admin/activity-log");
    const entries = owner.getByRole("list", { name: "Activity entries" });
    await expect(entries).toContainText("Password reset link created");
    await expect(entries).toContainText("Member: Aspen Gardener · By Garden owner");
    await expect(entries).not.toContainText(new URL(resetUrl).hash);

    await member.goto("/communities");
    await signOut(member);
    await member.goto(resetUrl);
    await expect(member.getByRole("heading", { name: "Choose a New Password" })).toBeVisible();
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const replacement = "local-replacement-password";
    await member.getByLabel("Password", { exact: true }).fill(replacement);
    await member.getByRole("button", { name: "Save password" }).click();
    await expect(member).toHaveURL(/\/sign-in$/);
    expect((await priorContext.request.get("/api/session")).status()).toBe(401);

    await member.getByLabel("Email address or username").fill("reset-gardener");
    await member.getByLabel("Password", { exact: true }).fill(replacement);
    await member.getByRole("button", { name: "Sign in", exact: true }).click();
    const notice = member.getByText(/Your password was reset using a link/);
    await expect(notice).toBeVisible();
    await member.getByRole("button", { name: "Dismiss notice" }).click();
    await expect(notice).toHaveCount(0);
    await member.reload();
    await expect(member.getByRole("button", { name: "Account menu" })).toBeVisible();
    await expect(notice).toHaveCount(0);

    await prior.goto(resetUrl);
    await prior.getByLabel("Password", { exact: true }).fill(password);
    await prior.getByRole("button", { name: "Save password" }).click();
    await expect(prior.getByRole("alert")).toContainText("This reset link is unavailable.");
  } finally {
    await Promise.all([memberContext.close(), priorContext.close()]);
  }
});

test("joins with a username and later verifies an email for a second community", async ({ page: owner, browser }) => {
  test.setTimeout(120_000);
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const member = await memberContext.newPage();
    await signUp(owner, "username-journey-owner@example.test");
    await createCommunity(owner, "Username Garden", "Garden owner");
    const link = await inviteWithoutEmail(owner, "username-garden");
    await member.goto(link);
    await expect(member.getByRole("heading", { name: "A seat at Username Garden." })).toBeVisible();
    await expect(member.getByText("Invitation for a neighbor")).toHaveCount(0);
    await expect(member.getByLabel("Email address")).toHaveCount(0);
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await fillEnrollment(member, "gardener-private", "Willow Gardener");
    await member.route("**/api/invitations/*/enrollment", async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      expect(await response.text()).not.toContain("placeholder.invalid");
      await route.abort();
    }, { times: 1 });
    const submit = member.getByRole("button", { name: "Create account and join" });
    await submit.click();
    await expect(member.getByRole("alert").filter({ hasText: "Please try again." })).toBeVisible();
    await submit.click();
    await skipSetup(member);
    await expect(member).toHaveURL(/\/c\/username-garden\/home$/);
    const original = accountSessionSchema.parse(await (await memberContext.request.get("/api/session")).json());
    expect(original.email).toBeNull();

    await signOut(member);
    await signIn(member, "ＧＡＲＤＥＮＥＲ-private");
    await member.getByRole("link", { name: "Username Garden", exact: true }).click();
    await expect(member).toHaveURL(/\/c\/username-garden\/home$/);
    await member.getByRole("link", { name: "Meetups", exact: true }).click();
    await member.getByRole("link", { name: "Propose a meetup" }).click();
    await member.getByLabel("Title", { exact: true }).fill("Seed swap");
    await member.getByLabel("Description", { exact: true }).fill("Bring seeds to share.");
    await member.getByLabel("Date and time", { exact: true }).fill("2030-03-10T13:30");
    await member.getByLabel("Duration (minutes)", { exact: true }).fill("60");
    await member.getByLabel("Participation mode").selectOption("in-person");
    await member.getByLabel("Location", { exact: true }).fill("Garden shed");
    await member.getByRole("button", { name: "Propose meetup", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Seed swap", exact: true })).toBeVisible();

    const email = "username-journey-member@example.test";
    const second = await createCommunityWithApi(owner, "Verified Garden", "Other owner");
    const boundLink = await inviteWithApi(owner, second.id, email);
    await member.goto(boundLink);
    await expect(member.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();
    await member.getByRole("link", { name: "Add or verify an email for your account" }).click();
    await member.getByLabel("Email address", { exact: true }).fill(email);
    await member.getByLabel("Current password", { exact: true }).fill(password);
    await member.getByRole("button", { name: "Send verification email" }).click();
    await expect(member.getByText(/Check your email for a verification link/)).toBeVisible();
    const verificationLink = await emailLink(member, email, "Verify your Folkstead email");
    await signOut(member);
    await expect(member).toHaveURL((url) => url.pathname === "/sign-in");
    await member.goto(verificationLink);
    await expect(member).toHaveURL((url) => url.pathname === "/sign-in"
      && url.searchParams.get("next") === "/account/sign-in" && /^#verifyEmail=/.test(url.hash));
    await signIn(member, "gardener-private");
    await member.getByRole("button", { name: "Verify email", exact: true }).click();
    await expect(member.getByText("Email verified.", { exact: true })).toBeVisible();
    expect(accountSessionSchema.parse(await (await memberContext.request.get("/api/session")).json())).toMatchObject({ id: original.id, email });
    await member.goto(boundLink);
    await join(member, "Verified Garden", "Fern");

    await owner.goto("/c/username-garden/members");
    await expect(owner.getByText("Willow Gardener", { exact: true })).toBeVisible();
    await expect(owner.getByText("gardener-private", { exact: true })).toHaveCount(0);
    await expect(owner.getByText("Fern", { exact: true })).toHaveCount(0);
    await expect(owner.getByText(email, { exact: true })).toHaveCount(0);

    await openAccountMenu(owner);
    await owner.getByRole("link", { name: "Sign-in Methods" }).click();
    await owner.getByLabel("Username", { exact: true }).fill("garden-owner");
    await owner.getByLabel("Current password", { exact: true }).fill(password);
    await owner.getByRole("button", { name: "Add username" }).click();
    await expect(owner.getByText("Username saved.", { exact: true })).toBeVisible();
    await signOut(owner);
    await signIn(owner, "garden-owner");
    await expect(owner.getByRole("button", { name: "Account menu" })).toBeVisible();
  } finally {
    await memberContext.close();
  }
});

async function authenticator(cdp: CDPSession) {
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true,
  } });
  return authenticatorId;
}

async function addPasskey(page: Page, name: string) {
  await page.getByLabel("Passkey name (optional)").fill(name);
  await page.getByRole("button", { name: "Add passkey" }).click();
  await expect(page.getByRole("button", { name: "Remove " + name })).toBeVisible();
}

async function sessionIds(page: Page) {
  return z.array(z.object({ id: z.string() }))
    .parse(await (await page.request.get("/api/auth/list-sessions")).json()).map(({ id }) => id).sort();
}

test("a second passkey signs in independently and can remove the lost passkey and end old sessions", async ({ page: owner, browser }) => {
  test.setTimeout(120_000);
  const memberContext = await browser.newContext();
  const backupContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const backup = await backupContext.newPage();
    await signUp(owner, "passkey-journey-owner@example.test");
    await createCommunity(owner, "Passkey Garden", "Garden owner");
    await member.goto(await inviteWithoutEmail(owner, "passkey-garden"));
    const outside = await createCommunityWithApi(owner, "Other Passkey Garden", "Other owner");
    await fillEnrollment(member, "passkey-gardener", "Clover Gardener");
    await member.getByRole("button", { name: "Create account and join" }).click();
    await skipSetup(member);
    await expect(member).toHaveURL(/\/c\/passkey-garden\/home$/);
    const original = accountSessionSchema.parse(await (await memberContext.request.get("/api/session")).json());
    const oldResetLink = await createResetLink(owner, "passkey-garden", "Clover Gardener");
    await expect(oldResetLink).toHaveValue(/#communityReset=/);
    const resetUrl = await oldResetLink.inputValue();
    await member.goto("/account/sign-in");
    const cdp = await memberContext.newCDPSession(member);
    const first = await authenticator(cdp);
    const options = member.waitForResponse("**/api/auth/passkey/generate-register-options*");
    await addPasskey(member, "Primary key");
    expect(await (await options).text()).not.toMatch(/placeholder\.invalid|passkey-gardener/i);
    const primary = (await cdp.send("WebAuthn.getCredentials", { authenticatorId: first })).credentials[0];
    if (!primary) throw new Error("Expected a primary credential");
    await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: first });
    const second = await authenticator(cdp);
    await addPasskey(member, "Backup key");
    const credential = (await cdp.send("WebAuthn.getCredentials", { authenticatorId: second })).credentials[0];
    if (!credential) throw new Error("Expected a backup credential");

    await backup.goto(resetUrl);
    await backup.getByLabel("Password", { exact: true }).fill("unused-replacement-password");
    await backup.getByRole("button", { name: "Save password" }).click();
    await expect(backup.getByRole("alert")).toContainText("This reset link is unavailable.");
    await backup.goto("/sign-in");
    const backupCdp = await backupContext.newCDPSession(backup);
    const backupAuthenticator = await authenticator(backupCdp);
    await backupCdp.send("WebAuthn.addCredential", { authenticatorId: backupAuthenticator, credential });
    let verifiedBody = "";
    await backup.route("**/api/auth/passkey/verify-authentication", async (route) => {
      const response = await route.fetch();
      verifiedBody = await response.text();
      await route.fulfill({ response });
    }, { times: 1 });
    await backup.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(backup.getByRole("button", { name: "Account menu" })).toBeVisible();
    expect(verifiedBody).not.toBe("");
    expect(verifiedBody).not.toContain("placeholder.invalid");
    expect(accountSessionSchema.parse(await (await backupContext.request.get("/api/session")).json())).toEqual(original);
    expect((await backupContext.cookies()).some((cookie) => cookie.name.endsWith(".session_token") && cookie.httpOnly)).toBe(true);
    expect((await backupContext.request.get("/api/communities/passkey-garden")).status()).toBe(200);
    expect((await backupContext.request.get("/api/communities/" + outside.slug)).status()).toBe(404);
    expect((await backupContext.request.get(`/api/communities/${outside.id}/help`)).status()).toBe(404);

    await backup.goto("/account/sign-in");
    await backup.getByRole("button", { name: "Remove Primary key" }).click();
    await backup.getByRole("button", { name: "Confirm removal" }).click();
    await expect(backup.getByRole("button", { name: "Remove Primary key" })).toHaveCount(0);
    await backup.getByRole("button", { name: "End other sessions" }).click();
    await expect(backup.getByText("Other sessions ended.", { exact: true })).toBeVisible();
    expect((await memberContext.request.get("/api/session")).status()).toBe(401);
    await member.goto("/sign-in");
    await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: second });
    const lostAuthenticator = await authenticator(cdp);
    await cdp.send("WebAuthn.addCredential", { authenticatorId: lostAuthenticator, credential: primary });
    await member.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(member.getByRole("alert")).toContainText("We couldn't sign you in with a passkey.");
    expect((await memberContext.request.get("/api/session")).status()).toBe(401);
  } finally {
    await Promise.all([memberContext.close(), backupContext.close()]);
  }
});

test("deletes an account with a fresh passkey and leaves a sole owner's account intact", async ({ page: owner, browser }) => {
  test.setTimeout(90_000);
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    await signUp(owner, "delete-passkey-owner@example.test");
    await createCommunity(owner, "Passkey Deletion Garden", "Garden owner");
    await member.goto(await inviteWithoutEmail(owner, "passkey-deletion-garden"));
    await owner.goto("/account/sign-in");
    const ownerCdp = await owner.context().newCDPSession(owner);
    const ownerAuthenticator = await authenticator(ownerCdp);
    await addPasskey(owner, "Owner's key");
    const ownerKey = (await ownerCdp.send("WebAuthn.getCredentials", { authenticatorId: ownerAuthenticator })).credentials[0];
    if (!ownerKey) throw new Error("Expected the owner's passkey");
    await fillEnrollment(member, "delete-passkey-member", "Passkey gardener");
    await member.getByRole("button", { name: "Create account and join" }).click();
    await skipSetup(member);
    await member.goto("/account/sign-in");
    const memberCdp = await memberContext.newCDPSession(member);
    const memberAuthenticator = await authenticator(memberCdp);
    await addPasskey(member, "Deletion passkey");
    const memberKey = (await memberCdp.send("WebAuthn.getCredentials", { authenticatorId: memberAuthenticator })).credentials[0];
    if (!memberKey) throw new Error("Expected the member's passkey");
    await memberCdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: memberAuthenticator });
    const otherAuthenticator = await authenticator(memberCdp);
    await memberCdp.send("WebAuthn.addCredential", { authenticatorId: otherAuthenticator, credential: ownerKey });
    await openAccountMenu(member);
    await member.getByRole("button", { name: "Delete my account", exact: true }).click();
    const dialog = member.getByRole("dialog", { name: "Delete my account?" });
    await dialog.getByRole("button", { name: "Delete with a passkey" }).click();
    await expect(dialog.getByRole("alert")).toContainText("We couldn’t verify your passkey.");
    expect((await memberContext.request.get("/api/session")).status()).toBe(200);
    expect((await owner.request.get("/api/session")).status()).toBe(200);
    await memberCdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: otherAuthenticator });
    const ownAuthenticator = await authenticator(memberCdp);
    await memberCdp.send("WebAuthn.addCredential", { authenticatorId: ownAuthenticator, credential: memberKey });
    const dataDirectory = process.env.FOLKSTEAD_E2E_DATA_DIR;
    if (!dataDirectory) throw new Error("Expected the disposable browser test database");
    const originalMemberSessions = await sessionIds(member);
    const db = new Sqlite(joinPath(dataDirectory, "folkstead.sqlite"), { fileMustExist: true, timeout: 5_000 });
    try {
      db.exec(`CREATE TRIGGER synthetic_failed_passkey_deletion BEFORE DELETE ON user WHEN OLD.username = 'delete-passkey-member'
        BEGIN SELECT RAISE(ABORT, 'synthetic account deletion failure'); END;`);
      const failedDeletion = member.waitForResponse("**/api/auth/passkey/verify-authentication");
      await dialog.getByRole("button", { name: "Delete with a passkey" }).click();
      expect((await failedDeletion).status()).toBe(500);
      await expect(dialog.getByRole("alert")).toContainText("We couldn’t verify your passkey.");
      expect(await sessionIds(member)).toEqual(originalMemberSessions);
      expect((await memberContext.request.get("/api/session")).status()).toBe(200);
    } finally {
      db.exec("DROP TRIGGER IF EXISTS synthetic_failed_passkey_deletion");
      db.close();
    }
    await dialog.getByRole("button", { name: "Delete with a passkey" }).click();
    await expect(member).toHaveURL((url) => url.pathname === "/sign-in");
    expect((await memberContext.request.get("/api/session")).status()).toBe(401);
    await member.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(member.getByRole("alert")).toContainText("We couldn't sign you in with a passkey.");

    await owner.setViewportSize({ width: 390, height: 844 });
    await owner.goto("/c/passkey-deletion-garden/home");
    await openAccountMenu(owner);
    await owner.getByRole("button", { name: "Delete my account", exact: true }).click();
    const ownerDialog = owner.getByRole("dialog", { name: "Delete my account?" });
    await expect(ownerDialog.getByRole("alert")).toContainText("Transfer ownership or close each community");
    await expect(ownerDialog.getByRole("button", { name: "Delete my account", exact: true })).toHaveCount(0);
    expect((await owner.request.get("/api/session")).status()).toBe(200);

    // Show a stale dialog to exercise the server check with a real owner passkey.
    const originalSessions = await sessionIds(owner);
    await ownerDialog.getByRole("button", { name: "Cancel" }).click();
    await owner.route("**/api/auth/delete-my-account", (route) => route.fulfill({
      json: { blocked: false, password: true, passkey: true },
    }));
    await openAccountMenu(owner);
    await owner.getByRole("button", { name: "Delete my account", exact: true }).click();
    await ownerDialog.getByRole("button", { name: "Delete with a passkey" }).click();
    await expect(ownerDialog.getByRole("alert")).toContainText("Transfer ownership or close each community");
    expect(await sessionIds(owner)).toEqual(originalSessions);
  } finally {
    await memberContext.close();
  }
});

test("reviews account deletion on a phone, retries an incorrect password and ends a second session", async ({ page, browser }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const otherContext = await browser.newContext();
  const email = "delete-password-member@example.test";
  try {
    await signUp(page, email);
    const other = await otherContext.newPage();
    await other.goto("/sign-in");
    await signIn(other, email);
    await openAccountMenu(page);
    await page.getByRole("button", { name: "Delete my account", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Delete my account?" });
    await expect(dialog.getByText(/profiles, photos, settings, and sign-in details/)).toBeVisible();
    await expect(dialog.getByText(/Deleted member.*Direct messages/)).toBeVisible();
    const bounds = await dialog.boundingBox();
    expect(bounds).toMatchObject({ x: 0, width: 320 });
    expect((bounds?.y ?? 0) + (bounds?.height ?? 0)).toBeCloseTo(640);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Account menu" })).toBeFocused();
    await openAccountMenu(page);
    await page.getByRole("button", { name: "Delete my account", exact: true }).click();
    await dialog.getByLabel("Current password").fill("wrong-password");
    await dialog.getByRole("button", { name: "Delete my account" }).click();
    await expect(dialog.getByRole("alert")).toContainText("That password doesn’t match.");
    expect((await otherContext.request.get("/api/session")).status()).toBe(200);
    await dialog.getByLabel("Current password").fill(password);
    await dialog.getByRole("button", { name: "Delete my account" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    expect((await otherContext.request.get("/api/session")).status()).toBe(401);
    await signIn(page, email);
    await expect(page.getByRole("alert")).toContainText("Check your email and password and try again.");
    await expect(page).toHaveURL(/\/sign-in$/);
  } finally {
    await otherContext.close();
  }
});
