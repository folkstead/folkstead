import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { communitySwitcherButton, createAccountWithForm, createCommunity, createCommunityWithApi, emailLink, goToYourCommunities, guidelines, invite, inviteWithApi, openCommunitySwitcher, post, signIn, signOut, signUp, signUpWithForm, skipSetup } from "./fixtures.js";

test("the sign-in preview groups its detail and recovery keeps its pending action stable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sign-in");
  const previewTitle = page.getByRole("heading", { level: 2, name: "A Community of Your Own" });
  expect(await previewTitle.evaluate((title) => {
    const label = title.parentElement;
    const detail = label?.nextElementSibling;
    return label && detail ? detail.getBoundingClientRect().top - label.getBoundingClientRect().bottom : null;
  })).toBe(4);
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset Your Password", level: 1 })).toBeVisible();
  const email = page.getByRole("textbox", { name: "Email address" });
  await expect(email).toHaveCSS("font-size", "16px");
  await email.fill("unknown-recovery@example.test");

  const request = Promise.withResolvers<void>();
  await page.route("**/api/auth/request-password-reset", async (route) => {
    await request.promise;
    await route.continue();
  });
  const submit = page.getByRole("button", { name: "Send reset link" });
  const resting = await submit.boundingBox();
  try {
    await submit.click();
    await expect(submit).toHaveAttribute("aria-busy", "true");
    await expect(submit).toBeDisabled();
    await expect(email).toBeDisabled();
    expect(await submit.boundingBox()).toEqual(resting);
  } finally {
    request.resolve();
  }
  await expect(page.getByRole("status").filter({ hasText: "If this address has a Folkstead account" })).toBeVisible();
  await expect(submit).toBeEnabled();
});

test("sign-in keeps the password and error visible in a short phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/sign-in");
  const identifier = page.getByLabel("Email address or username");
  const password = page.getByLabel("Password", { exact: true });
  await expect(identifier).toHaveAttribute("autocomplete", "username");
  await expect(password).toHaveAttribute("autocomplete", "current-password");
  await identifier.fill("missing-account@example.test");
  await identifier.press("Tab");
  await expect(password).toBeFocused();
  await password.fill("local-e2e-strong-password");
  await page.setViewportSize({ width: 320, height: 360 });
  await password.press("Enter");
  const error = page.getByRole("alert");
  await expect(error).toBeVisible();
  await expect(password).toBeInViewport({ ratio: 1 });
  await expect(error).toBeInViewport({ ratio: 1 });
  const header = await page.getByRole("banner").boundingBox();
  const field = await password.boundingBox();
  if (!header || !field) throw new Error("Expected the header and password field");
  expect(field.y).toBeGreaterThanOrEqual(header.y + header.height);
});

test("a verified owner invites a member who joins and persists a conversation", async ({ page, browser }) => {
  // A two-session journey through sign-up, joining, Discussions, and sign-in, like the other long journeys.
  test.setTimeout(120_000);
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const member = await memberContext.newPage();
    const consoleErrors: string[] = [];
    for (const browserPage of [page, member]) {
      browserPage.on("pageerror", (error) => { consoleErrors.push(error.message); });
    }
    const community = "The Sunday Table";
    const memberEmail = "member-journey@example.test";
    const ownerEmail = "owner-journey@example.test";
    await signUpWithForm(page, ownerEmail);
    await expect(page.getByRole("heading", { name: "Usual Times", level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await page.getByRole("link", { name: "Go to Your Communities", exact: true }).click();
    await expect(page.getByRole("heading", { name: "No communities yet" })).toBeVisible();
    const enlargedHeader = await page.addStyleTag({ content: ".topbar { min-height: 96px !important; }" });
    await expect.poll(() => page.getByRole("banner").evaluate((header) => ({
      clearance: document.documentElement.style.getPropertyValue("--sticky-clearance"),
      expected: `${(header instanceof HTMLElement ? header.offsetHeight : 0) + 8}px`,
    }))).toMatchObject({ clearance: "104px", expected: "104px" });
    await enlargedHeader.evaluate((style) => { if (style instanceof Element) style.remove(); });
    const createLink = page.getByRole("link", { name: "Create a community", exact: true });
    expect(await createLink.evaluate((element) => getComputedStyle(element).textDecorationLine), "buttons rendered as links are not underlined").toBe("none");
    await createCommunity(page, community, "Alex", { logo: true, retryCreation: true, retryLogo: true });
    const created = await page.request.get("/api/me/communities");
    expect(communitiesSchema.parse(await created.json()).filter(({ name }) => name === community)).toHaveLength(1);
    const invitation = await invite(page, memberEmail);
    await goToYourCommunities(page);
    const platform = page.getByRole("main");
    await expect(platform.getByRole("link", { name: "Create a community", exact: true })).toBeVisible();
    await expect(platform.getByRole("link", { name: "Open Your Week", exact: true })).toHaveAttribute("href", "/communities/dashboard");
    const ownerCard = page.locator(".community-rows > li").filter({ hasText: community });
    // The whole row is the target: its centre is not the title.
    await ownerCard.getByRole("link", { name: `Open ${community}`, exact: true }).focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    expect(await ownerCard.getByRole("link", { name: `Open ${community}`, exact: true }).evaluate((link) => getComputedStyle(link).outlineStyle), "a focused row shows the ring").toBe("solid");
    await ownerCard.click();
    await expect(page).toHaveURL(/\/c\/the-sunday-table\/home$/);
    await page.getByRole("link", { name: "Discussions", exact: true }).click();
    await page.getByLabel("Topic", { exact: true }).fill("Keep this draft on refresh");
    await member.goto(invitation);
    await expect(member).toHaveURL((url) => url.pathname === "/sign-up"
      && url.searchParams.get("next") === new URL(invitation).pathname);
    await expect(member.getByRole("heading", { name: "You’re invited to a community on Folkstead." })).toBeVisible();
    await member.getByRole("link", { name: "Sign in", exact: true }).click();
    await expect(member).toHaveURL((url) => url.pathname === "/sign-in"
      && url.searchParams.get("next") === new URL(invitation).pathname);
    await expect(member.getByRole("heading", { name: "A Community of Your Own" })).toHaveCount(0);
    await signIn(member, ownerEmail);
    const unavailable = member.getByRole("main");
    await expect(unavailable.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();
    await expect(unavailable).not.toContainText(community);
    await expect(unavailable).not.toContainText(memberEmail);
    const unavailableText = await unavailable.innerText();
    await unavailable.getByRole("button", { name: "Sign in with a different account" }).click();
    await expect(member).toHaveURL((url) => url.pathname === "/sign-in"
      && url.searchParams.get("next") === new URL(invitation).pathname);
    await signUpWithForm(member, memberEmail, new URL(invitation).pathname);
    await expect(member.getByRole("heading", { name: "A seat at " + community + "." })).toBeVisible();
    await expect(member.getByText(guidelines, { exact: true })).toBeVisible();
    // Verified in the browser that signed up: signed in, with no access to the community until joining.
    await expect(member.getByLabel("Username", { exact: true })).toHaveCount(0);
    expect(await (await member.request.get("/api/me/communities")).json()).toEqual([]);
    await expect(member.getByRole("heading", { name: "Our Guidelines", exact: true }).locator("..")).toHaveCSS("margin-bottom", "4px");
    const displayName = member.getByLabel(/Your name here/);
    await displayName.fill("Jamie");
    const consent = member.getByRole("checkbox", { name: "I agree to these community guidelines." });
    expect((await member.locator("label.check-row").boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const joinButton = member.getByRole("button", { name: "Join community" });
    await consent.check();
    const updatedGuidelines = "Ask before sharing someone’s story.";
    const ownerSettings = await page.context().newPage();
    try {
      await ownerSettings.goto("/c/the-sunday-table/admin/community-details");
      await ownerSettings.getByLabel("Community guidelines", { exact: true }).fill(updatedGuidelines);
      await ownerSettings.getByRole("form", { name: "Community Details" }).getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(ownerSettings.getByText("Community details saved.", { exact: true })).toBeVisible();
    } finally {
      await ownerSettings.close();
    }
    await joinButton.click();
    await expect(member.getByRole("alert")).toContainText(/guidelines changed/i);
    await expect(member.getByText(updatedGuidelines, { exact: true })).toBeVisible();
    await expect(displayName).toHaveValue("Jamie");
    await expect(consent).not.toBeChecked();
    await consent.check();
    await joinButton.click();
    await skipSetup(member);
    await expect(member.getByText(/Good (?:morning|afternoon|evening), Jamie$/)).toBeVisible();
    await expect(member.getByText("Switch communities from its name at the top.", { exact: false })).toHaveCount(0);
    await expect(member.getByRole("link", { name: "Invite someone", exact: true })).toHaveCount(0);
    await expect(member.getByRole("link", { name: /^About / })).toBeVisible();
    const header = member.getByRole("banner");
    // The closed account menu keeps the header on one row.
    await expect(header.getByRole("link", { name: "Your Communities", exact: true })).toHaveCount(0);
    await expect(communitySwitcherButton(member)).toBeVisible();
    await expect(header.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
    const accountMenu = header.getByRole("button", { name: "Account menu", exact: true });
    await expect(accountMenu).toBeVisible();
    await expect(accountMenu).toHaveAttribute("aria-expanded", "false");
    await accountMenu.click();
    await expect(accountMenu).toHaveAttribute("aria-expanded", "true");
    const menu = member.locator("#account-menu");
    await expect(menu).toContainText(memberEmail);
    await expect(menu.getByRole("link", { name: "Your Communities", exact: true })).toHaveAttribute("href", "/communities");
    await expect(menu.getByRole("link", { name: "Your Week", exact: true })).toHaveCount(0);
    await expect(menu.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await member.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(accountMenu).toBeFocused();
    await accountMenu.click();
    await member.getByRole("main").click({ position: { x: 4, y: 4 } });
    await expect(menu).toHaveCount(0);
    const switcher = await openCommunitySwitcher(member);
    await switcher.getByRole("link", { name: "Your Week", exact: true }).click();
    await expect(member).toHaveURL(/\/communities\/dashboard$/);
    await expect(switcher).toHaveCount(0);
    await member.goBack();
    await expect(member).toHaveURL(/\/home$/);
    await goToYourCommunities(member);
    await expect(member.locator(".community-rows > li").filter({ hasText: community })).toBeVisible();
    await member.goBack();
    await expect(member).toHaveURL(/\/home$/);
    await expect(member.getByRole("button", { name: "Debug", exact: true })).toHaveCount(0);
    const topbarButtons = await header.locator(".topbar-actions").evaluate(element => {
      const buttons = [...element.querySelectorAll("button")].map(button => button.getAttribute("aria-label") ?? button.textContent?.trim());
      return buttons;
    });
    expect(topbarButtons).toEqual(["Account menu"]);

    // Desktop keeps the header switcher and offers the list from the account menu.
    const desktopHeader = page.getByRole("banner");
    await expect(desktopHeader.getByRole("link", { name: "Your Communities", exact: true })).toHaveCount(0);
    await expect(communitySwitcherButton(page)).toBeVisible();
    await desktopHeader.getByRole("button", { name: "Account menu", exact: true }).click();
    await expect(page.locator("#account-menu").getByRole("link", { name: "Your Communities", exact: true })).toHaveAttribute("href", "/communities");
    await expect(page.locator("#account-menu").getByRole("link", { name: "Your Week", exact: true })).toHaveCount(0);
    // The debug links live in the account menu while signed in.
    await expect(page.locator("#account-menu").getByRole("link", { name: "Local Test Inbox", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(member.getByRole("link", { name: "Local Test Inbox", exact: true })).toHaveCount(0);
    const communityNav = member.getByRole("navigation", { name: "Community mobile" });
    const more = communityNav.getByRole("button", { name: "More" });
    await more.click();
    for (const name of ["Members", "Profile"]) {
      await expect(communityNav.getByRole("link", { name, exact: true })).toBeVisible();
    }
    for (const name of ["Invitations", "Admin"]) {
      await expect(communityNav.getByRole("link", { name, exact: true })).toHaveCount(0);
    }
    await member.keyboard.press("Escape");
    await expect(more).toBeFocused();
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const topic = "What should we bring?";
    const message = '<script>alert("plain text")</script>';
    await post(member, topic, message);
    await expect(member.getByText(message, { exact: true })).toBeVisible();
    await expect(member.getByText("Jamie", { exact: true })).toBeVisible();
    const detailsPath = new URL(member.url()).pathname;
    await page.getByRole("link", { name: "Discussions", exact: true }).click();
    await expect(page.getByRole("link", { name: topic, exact: true })).toBeVisible();
    await expect(page.getByLabel("Topic", { exact: true })).toHaveValue("Keep this draft on refresh");

    await page.goto(detailsPath);
    await expect(page.getByRole("heading", { name: topic, exact: true })).toBeVisible();
    await page.getByLabel("Reply to this discussion").fill("I can bring bread.");
    await page.getByRole("button", { name: "Reply", exact: true }).click();
    await expect(page.getByText("I can bring bread.", { exact: true })).toBeVisible();
    await member.reload();
    await expect(member.getByText("I can bring bread.", { exact: true })).toBeVisible();
    await expect(member.getByText("Alex", { exact: true })).toBeVisible();

    await member.goto(invitation);
    await expect(member.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();
    await expect(member.getByRole("main")).toHaveText(unavailableText, { useInnerText: true });
    await member.getByRole("main").getByRole("link", { name: "Your Communities", exact: true }).click();
    await signOut(member);
    await expect(member.getByRole("heading", { name: "Your people are here." })).toBeVisible();
    await member.goto("/c/the-sunday-table/home");
    await expect(member).toHaveURL(/\/sign-in\?next=/);
    await signIn(member, memberEmail);
    await expect(member).toHaveURL(/\/c\/the-sunday-table\/home$/);
    await expect(member.getByText(/Good (?:morning|afternoon|evening), Jamie$/)).toBeVisible();
    await signOut(member);
    await expect(member.getByRole("heading", { name: "Your people are here." })).toBeVisible();
    await member.goto(detailsPath);
    await expect(member.getByRole("heading", { name: "Your people are here." })).toBeVisible();
    expect(consoleErrors).toEqual([]);
  } finally {
    await memberContext.close();
  }
});

test("a new account can correct its address and retry a failed resend at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const next = "/invitations/invited-recipient";
  const address = "inbox-step-journey@example.test";
  const step = page.getByText("Open the link we sent to finish, on this phone if you can.");
  async function createAccount(email: string) {
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill("long-test-password");
    await page.getByRole("checkbox", { name: "I’m 18 or older" }).check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Check Your Email", level: 1 })).toBeFocused();
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    await expect(step).toBeVisible();
  }
  await page.goto("/sign-up?next=" + encodeURIComponent(next));
  await page.getByLabel("Name", { exact: true }).fill("Platform test account");
  await createAccount("inbox-step-jounrey@example.test");

  await page.getByRole("button", { name: "Wrong address?" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/sign-up" && url.searchParams.get("next") === next);
  await expect(page.getByLabel("Email address")).toBeFocused();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Platform test account");
  await createAccount(address);

  const resend = page.getByRole("button", { name: "Resend verification email" });
  await page.route("**/api/auth/send-verification-email", (route) => route.fulfill({ status: 503, json: { code: "VERIFICATION_DELIVERY_FAILED" } }));
  await resend.click();
  await expect(page.getByRole("alert")).toContainText("We couldn't send verification mail.");
  await page.unroute("**/api/auth/send-verification-email");
  await resend.click();
  await expect(page.getByRole("status").filter({ hasText: "We sent another verification email." })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // The corrected address was signed up in this browser, so its link returns to the invitation signed in.
  await page.goto(await emailLink(page, address, "Verify your Folkstead email"));
  await expect(page).toHaveURL((url) => url.pathname === next);
  await expect(page.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();
  expect((await page.request.get("/api/session")).status()).toBe(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // An address that already has an account gets the same step, so it discloses nothing to a signed-out visitor.
  await page.context().clearCookies();
  await page.goto("/sign-up");
  await page.getByLabel("Name", { exact: true }).fill("Platform test account");
  await createAccount(address);
});

test("only the browser that signed up continues to Join, and only once", async ({ page: owner, browser }) => {
  test.setTimeout(120_000);
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const otherContext = await browser.newContext({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  try {
    await signUp(owner, "continue-owner@example.test");
    const community = await createCommunityWithApi(owner, "Continuation Porch", "Porch owner");
    const sameEmail = "continue-same-phone@example.test";
    const otherEmail = "continue-other-device@example.test";
    const sameInvitation = new URL(await inviteWithApi(owner, community.id, sameEmail)).pathname;
    const otherInvitation = new URL(await inviteWithApi(owner, community.id, otherEmail)).pathname;
    const seat = "A seat at Continuation Porch.";

    // The sign-up tab stays open while the mail app opens the link in another tab of the same browser.
    const staleTab = await phoneContext.newPage();
    await createAccountWithForm(staleTab, sameEmail, sameInvitation);
    const link = await emailLink(staleTab, sameEmail, "Verify your Folkstead email");
    const mailTab = await phoneContext.newPage();
    await mailTab.goto(link);
    await expect(mailTab).toHaveURL((url) => url.pathname === sameInvitation);
    await expect(mailTab.getByRole("heading", { name: seat })).toBeVisible();
    await expect(mailTab.getByRole("button", { name: "Join community" })).toBeVisible();
    expect(await mailTab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await staleTab.getByRole("button", { name: "Resend verification email" }).click();
    await expect(staleTab).toHaveURL((url) => url.pathname === sameInvitation);
    await expect(staleTab.getByRole("heading", { name: seat })).toBeVisible();

    await phoneContext.clearCookies();
    await mailTab.goto(link);
    await expect(mailTab.getByRole("heading", { name: "Your people are here." })).toBeVisible();
    expect((await mailTab.request.get("/api/session")).status()).toBe(401);

    // Opened somewhere else, the link verifies the address and asks for one sign-in.
    const signUpTab = await phoneContext.newPage();
    await createAccountWithForm(signUpTab, otherEmail, otherInvitation);
    const elsewhere = await otherContext.newPage();
    await elsewhere.goto(await emailLink(signUpTab, otherEmail, "Verify your Folkstead email"));
    await expect(elsewhere).toHaveURL((url) => url.pathname === "/sign-in" && url.searchParams.get("next") === otherInvitation);
    expect((await elsewhere.request.get("/api/session")).status()).toBe(401);
    expect((await signUpTab.request.get("/api/session")).status()).toBe(401);
    await signIn(elsewhere, otherEmail);
    await expect(elsewhere.getByRole("heading", { name: seat })).toBeVisible();
    expect(await elsewhere.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await Promise.all([phoneContext.close(), otherContext.close()]);
  }
});
