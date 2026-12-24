import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { z } from "zod";
import { communitySchema } from "../../../libs/contracts/src/community.js";
import { createOperationHeader } from "../../../libs/contracts/src/create-operation.js";
import { generatedInvitationSchema } from "#invitations/contracts";

const password = "local-e2e-strong-password";
export const guidelines = "Respect privacy and give everyone room to join the conversation.";

/**
 * Opens a message's action sheet from the keyboard, which works for the desktop hover toolbar and the touch-only
 * "Message actions" button alike. Returns the opener, which regains focus when the sheet closes, and the sheet.
 */
export async function openMessageActions(row: Locator) {
  const opener = row.getByRole("button", { name: "Message actions", exact: true });
  await opener.focus();
  await opener.press("Enter");
  const sheet = row.getByRole("dialog", { name: "Message actions" });
  await expect(sheet).toBeVisible();
  return { opener, sheet };
}

export async function emailLink(page: Page, email: string, subject: string) {
  const inbox = await page.context().newPage();
  try {
    await inbox.goto("/dev/inbox");
    const record = inbox.getByRole("article").filter({
      has: inbox.getByRole("heading", { name: subject, exact: true }),
      hasText: "To " + email,
    }).first();
    await expect(record).toBeVisible();
    const link = await record.getByRole("link", { name: "Open email link" }).getAttribute("href");
    if (!link) throw new Error("Expected a local email with a link");
    return link;
  } finally {
    await inbox.close();
  }
}

export async function signIn(page: Page, email: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

const inboxSchema = z.object({ messages: z.array(z.object({ to: z.string(), subject: z.string(), text: z.string() })) });

/**
 * Creates, verifies, and signs in an account through the auth API, then opens the page the
 * sign-in form leads to. The browser context shares the session cookie. Use signUpWithForm
 * where the sign-up and verification pages themselves are under test. Account setup is finished
 * unless `setup` is "open", so other journeys see the pages an established member sees.
 */
export async function signUp(page: Page, email: string, next?: string, { setup = "finished" }: { setup?: "finished" | "open" } = {}) {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error("Expected a Playwright baseURL");
  const headers = { origin: new URL(baseURL).origin };
  const request = page.context().request;
  const callbackURL = "/sign-in";
  const created = await request.post("/api/auth/sign-up/email", { headers, data: { name: "Platform test account", email, password, callbackURL, ageConfirmed: true } });
  expect(created.status(), "sign-up").toBe(200);
  const sent = await request.post("/api/auth/send-verification-email", { headers, data: { email, callbackURL } });
  expect(sent.status(), "verification mail").toBe(200);
  const { messages } = inboxSchema.parse(await (await request.get("/api/dev/inbox")).json());
  const mail = messages.findLast((message) => message.to === email && message.subject === "Verify your Folkstead email");
  const link = mail?.text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error("Expected a verification email for " + email);
  const verified = await request.get(new URL(link).pathname + new URL(link).search, { maxRedirects: 0 });
  expect(verified.status(), "verification").toBeLessThan(400);
  const signedIn = await request.post("/api/auth/sign-in/email", { headers, data: { email, password } });
  expect(signedIn.status(), "sign-in").toBe(200);
  if (setup === "finished") expect((await request.post("/api/account/setup/complete", { headers })).status(), "account setup").toBe(200);
  await page.goto(next ?? "/communities");
}

/** Fills and submits the sign-up form, ending on the inbox step. */
export async function createAccountWithForm(page: Page, email: string, next?: string) {
  const ending = next ? "?next=" + encodeURIComponent(next) : "";
  await page.goto("/sign-up" + ending);
  await page.getByLabel("Name", { exact: true }).fill("Platform test account");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("checkbox", { name: "I’m 18 or older" }).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Open the link we sent to finish, on this phone if you can.")).toBeVisible();
}

/**
 * Signs up through the sign-up form and verification email. An invitation signup arrives signed in at the invitation;
 * any other ends on a submitted sign-in form.
 */
export async function signUpWithForm(page: Page, email: string, next?: string) {
  await createAccountWithForm(page, email, next);
  await page.goto(await emailLink(page, email, "Verify your Folkstead email"));
  if (next?.startsWith("/invitations/")) {
    await expect(page).toHaveURL((url) => url.pathname === next);
    return;
  }
  await expect(page.getByRole("heading", { name: "Your people are here." })).toBeVisible();
  await signIn(page, email);
}

export async function createCommunity(page: Page, name: string, displayName: string, options: { logo?: boolean; retryCreation?: boolean; retryLogo?: boolean } = {}) {
  await page.getByRole("link", { name: "Create a community", exact: true }).click();
  await page.getByLabel("Community name (required)", { exact: true }).fill(name);
  await page.getByLabel("What brings you together?").fill("Neighbors sharing food and stories.");
  await page.getByLabel(/Your name in this community/).fill(displayName);
  await page.getByRole("button", { name: "Continue", exact: true }).press("Enter");
  const heading = page.getByRole("heading", { name: "Make it feel like your place." });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await page.getByRole("radio", { name: "Clay" }).check();
  await expect(page.getByRole("radio", { name: "Clay" })).toBeChecked();
  if (options.logo) {
    const image = await sharp({ create: { width: 12, height: 12, channels: 3, background: "#38563c" } }).png().toBuffer();
    await page.getByLabel(/Community logo/).setInputFiles({ name: "community.png", mimeType: "image/png", buffer: image });
  }
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await next.click();
  await page.getByLabel(/Community guidelines/).fill(guidelines);
  const submit = page.getByRole("button", { name: "Create community", exact: true });
  if (options.retryLogo) {
    await page.route("**/api/communities/*/logo", (route) => route.fulfill({ status: 500 }), { times: 1 });
  }
  if (options.retryCreation) {
    await page.route("**/api/communities", async (route) => {
      const committed = await route.fetch();
      expect(committed.status()).toBe(201);
      await route.abort();
    }, { times: 1 });
  }
  await submit.click();
  if (options.retryCreation) {
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByLabel(/Community guidelines/)).toHaveValue(guidelines);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByRole("radio", { name: "Clay" })).toBeChecked();
    await next.click();
    await expect(page.getByLabel(/Community guidelines/)).toHaveValue(guidelines);
    await submit.click();
  }
  if (options.retryLogo) {
    await expect(page.getByRole("heading", { name: "Community Logo", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Retry logo upload" }).click();
  }
  await expect(page.getByRole("heading", { name: `${name} is ready.`, exact: true })).toBeVisible();
  const slug = new URL(page.url()).pathname.split("/")[2];
  await finishCommunitySetup(page, name);
  // Journeys that create a community go on to invite people.
  await page.goto(`/c/${slug}/admin/members-and-invitations`);
  await expect(page.getByRole("heading", { name: "Members & Invitations", exact: true })).toBeVisible();
}

/** Finishes one community's setup through the API, so its Home is the one an established member sees. */
async function finishCommunitySetup(page: Page, name: string) {
  const communities = communitySchema.array().parse(await (await page.request.get("/api/me/communities")).json());
  const id = communities.findLast((community) => community.name === name)?.id;
  if (!id) throw new Error("Expected to belong to " + name);
  expect((await page.request.post(`/api/communities/${id}/setup/complete`, { headers: originHeader() })).status(), "community setup").toBe(200);
}

/** The Origin header the API's same-origin check expects from the test's requests. */
function originHeader() {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error("Expected a Playwright baseURL");
  return { origin: new URL(baseURL).origin };
}

/**
 * Creates a community through the API, for journeys about something else. The creation steps are a browser journey of
 * their own (createCommunity); repeating them here only spends the test's time budget.
 */
export async function createCommunityWithApi(page: Page, name: string, displayName: string) {
  const response = await page.request.post("/api/communities", {
    headers: { ...originHeader(), [createOperationHeader]: randomUUID() },
    data: { name, purpose: "Neighbors sharing food and stories.", displayName, guidelines, theme: "clay" },
  });
  expect(response.status(), "create community").toBe(201);
  const community = communitySchema.parse(await response.json());
  await finishCommunitySetup(page, name);
  return community;
}

/** Generates an invitation link for an email address through the API, without the owner's Members page or the local inbox. */
export async function inviteWithApi(page: Page, communityId: string, email: string) {
  const response = await page.request.post(`/api/communities/${communityId}/invitations/generate`, { headers: originHeader(), data: { email } });
  expect(response.status(), "invitation").toBe(201);
  return generatedInvitationSchema.parse(await response.json()).url;
}

/** Accepts an invitation link through the API, agreeing to the community guidelines the fixtures set. */
export async function joinWithApi(page: Page, invitation: string, displayName: string) {
  const token = new URL(invitation).pathname.split("/").at(-1);
  if (!token) throw new Error("Expected an invitation token in " + invitation);
  const response = await page.request.post(`/api/invitations/${token}/accept`, {
    headers: originHeader(), data: { displayName, guidelinesAccepted: true, guidelines },
  });
  expect(response.status(), "join").toBe(201);
  const community = communitySchema.parse(await response.json());
  await finishCommunitySetup(page, community.name);
  return community;
}

export async function invite(page: Page, email: string) {
  await page.getByLabel(/Their email address/).fill(email);
  await page.getByRole("radio", { name: /Email it for me/ }).check();
  await page.getByRole("button", { name: "Send email invitation" }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  return emailLink(page, email, "Your Folkstead invitation");
}

export async function join(page: Page, name: string, displayName: string) {
  await expect(page.getByRole("heading", { name: "A seat at " + name + "." })).toBeVisible();
  await expect(page.getByText(guidelines, { exact: true })).toBeVisible();
  await page.getByLabel(/Your name here/).fill(displayName);
  await page.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
  await page.getByRole("button", { name: "Join community" }).click();
  await skipSetup(page);
  await expect(page.locator(".home-greeting").filter({ hasText: ", " + displayName })).toBeVisible();
}

/** Finishes setup through the API for journeys whose focus begins after joining. */
export async function skipSetup(page: Page) {
  await expect(page).toHaveURL(/\/c\/[^/]+\/setup$/);
  const slug = new URL(page.url()).pathname.split("/")[2];
  const communities = communitySchema.array().parse(await (await page.request.get("/api/me/communities")).json());
  const community = communities.find((item) => item.slug === slug);
  if (!community) throw new Error("Expected the community that the member just joined");
  const headers = originHeader();
  expect((await page.request.post("/api/account/setup/complete", { headers })).status(), "account setup").toBe(200);
  expect((await page.request.post(`/api/communities/${community.id}/setup/complete`, { headers })).status(), "community setup").toBe(200);
  await page.goto(`/c/${community.slug}/home`);
  await expect(page).toHaveURL(/\/c\/[^/]+\/home$/);
}

/** Keep the shared bio empty until a field is shared. Call from Edit Profile. */
export async function hideJoinMonth(page: Page) {
  const sharing = page.getByRole("checkbox", { name: "Show when I joined this community", exact: true });
  await expect(sharing).toBeChecked();
  await sharing.click();
  await expect(page.getByText("Your join date is hidden on your profile.", { exact: true })).toBeVisible();
  await expect(sharing).not.toBeChecked();
}

export async function post(page: Page, title: string, body: string) {
  await page.getByRole("link", { name: "Discussions", exact: true }).click();
  if (await page.evaluate(() => matchMedia("(max-width: 620px)").matches)) {
    await page.getByRole("button", { name: "Start a discussion", exact: true }).click();
  }
  await page.getByLabel("Topic", { exact: true }).fill(title);
  await page.getByLabel("Your message", { exact: true }).fill(body);
  await page.getByRole("button", { name: "Post discussion" }).click();
  await page.getByRole("link", { name: title, exact: true }).click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
}

export async function fillDate(page: Page, name: string, format: "month-day" | "full-date") {
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: "Add Date Field", exact: true })).toBeVisible();
  await editor.getByLabel("Field name", { exact: true }).fill(name);
  await editor.getByLabel("Date format", { exact: true }).selectOption(format);
  await saveInspector(page, "Add field");
}

/**
 * Presses the inspector popup's button that saves to the server ("Add field" for a new field, "Save" for an existing one),
 * and waits for the save to finish and the popup to close.
 */
export async function saveInspector(page: Page, label: "Add field" | "Save" = "Save") {
  const dialog = page.getByRole("dialog");
  const [response] = await Promise.all([
    page.waitForResponse((request) => request.request().method() === "PUT" && request.url().endsWith("/profile-dates/settings")),
    dialog.getByRole("button", { name: label, exact: true }).click(),
  ]);
  expect(response.status()).toBe(200);
  await expect(dialog).toBeHidden();
}

/** Completes the Add Choice Field inspector with a name, a selection, and options, then adds the field. */
export async function fillChoice(page: Page, name: string, options: string[], selection: "single" | "multiple" = "multiple") {
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: "Add Choice Field", exact: true })).toBeVisible();
  await editor.getByLabel("Field name", { exact: true }).fill(name);
  await editor.getByLabel("Selection", { exact: true }).selectOption(selection);
  for (const [index, label] of options.entries()) {
    if (index > 0) await editor.getByRole("button", { name: "Add option", exact: true }).click();
    await editor.getByLabel("Option " + (index + 1), { exact: true }).fill(label);
  }
  await saveInspector(page, "Add field");
}

/** Completes the Add Text Field inspector with a name and length, then adds the field. */
export async function fillText(page: Page, name: string, length: "short" | "multiline") {
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: "Add Text Field", exact: true })).toBeVisible();
  await editor.getByLabel("Field name", { exact: true }).fill(name);
  await editor.getByLabel("Length", { exact: true }).selectOption(length);
  await saveInspector(page, "Add field");
}

/** Completes the Add Link Field inspector with a name, then adds the field. */
export async function fillLink(page: Page, name: string) {
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: "Add Link Field", exact: true })).toBeVisible();
  await editor.getByLabel("Field name", { exact: true }).fill(name);
  await saveInspector(page, "Add field");
}

/**
 * On Profile Fields, opens the member preview (the sample profile, or the sample Edit Profile form), runs the checks on
 * it, and returns to the editor.
 */
export async function inSampleView(page: Page, check: (view: Locator) => Promise<void>, show: "profile" | "form" = "profile") {
  const views = page.getByRole("group", { name: "View", exact: true });
  await views.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("region", { name: "Member preview", exact: true });
  await preview.getByRole("group", { name: "Preview", exact: true })
    .getByRole("button", { name: show === "profile" ? "Profile" : "Edit form", exact: true }).click();
  await check(preview);
  await views.getByRole("button", { name: "Edit", exact: true }).click();
}

export async function saveSettings(page: Page) {
  const [response] = await Promise.all([
    page.waitForResponse((request) => request.request().method() === "PUT" && request.url().endsWith("/profile-dates/settings")),
    page.getByRole("button", { name: "Save changes", exact: true }).click(),
  ]);
  expect(response.status()).toBe(200);
  await expect(page.getByText("Profile fields saved.", { exact: true })).toBeVisible();
}

/**
 * On the Features page, opens one feature's page at any depth. Sub-features sit behind a "Sub-features" button on each
 * parent's row, so collapsed buttons are expanded, outermost first, until the feature's link appears.
 */
export async function openFeature(page: Page, title: string) {
  const main = page.getByRole("main");
  const link = main.getByRole("link", { name: new RegExp(`^${title}`) });
  await expect(main.getByRole("heading", { name: "Features", level: 1 })).toBeVisible();
  // Each click moves a button from collapsed to expanded, so the first collapsed one is always a new one.
  const collapsed = main.getByRole("button", { name: /^Sub-features/, expanded: false });
  for (let clicks = 0; clicks < 20 && await link.count() === 0 && await collapsed.count() > 0; clicks++) await collapsed.first().click();
  await link.click();
}

/** As the community owner, turns one feature On or Off on its page under Admin, then Features, and waits for the confirmation. */
export async function setFeature(page: Page, slug: string, title: string, mode: "On" | "Off") {
  await page.goto(`/c/${slug}/admin/features`);
  await openFeature(page, title);
  await expect(page.getByRole("heading", { name: title, exact: true, level: 1 })).toBeVisible();
  const radio = page.getByRole("radio", { name: mode, exact: true });
  if (await radio.isChecked()) return;
  await radio.check();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  const saved = page.getByText(`${title} turned ${mode.toLowerCase()}.`, { exact: true });
  // Turning off a main area asks first; an extra or a sub-feature saves straight away.
  const confirm = page.getByRole("button", { name: `Turn off ${title}`, exact: true });
  await expect(saved.or(confirm).first()).toBeVisible();
  if (await confirm.isVisible()) await confirm.click();
  await expect(saved).toBeVisible();
}

/** Opens the header's account menu and returns it. On a phone this first leaves a deeper page, whose bar has no account menu. */
export async function openAccountMenu(page: Page) {
  await leaveDeeperPages(page);
  const trigger = page.getByRole("banner").getByRole("button", { name: "Account menu", exact: true });
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  return page.locator("#account-menu");
}

/**
 * On a phone a deeper page's bar holds only the way back, so follow it, as a member does, to a page whose bar has the
 * account menu. At other widths, and on main pages, this does nothing.
 */
async function leaveDeeperPages(page: Page) {
  const account = page.getByRole("banner").getByRole("button", { name: "Account menu", exact: true });
  const back = page.getByRole("banner").locator(".topbar-back");
  // A wider bar always has the account menu. Just after a test widens the window, the phone bar can still be there, so
  // following its way back would wait for a link that is about to go.
  const phone = (page.viewportSize()?.width ?? 1280) <= 620;
  for (let pages = 0; pages < 4; pages++) {
    await waitForRouteToSettle(page);
    await expect(phone ? account.or(back).first() : account).toBeVisible();
    if (await account.isVisible()) return;
    const left = page.url();
    await back.click();
    await expect(page).not.toHaveURL(left);
  }
  await expect(account).toBeVisible();
}

export async function signOut(page: Page) {
  await (await openAccountMenu(page)).getByRole("button", { name: "Sign out", exact: true }).click();
}

/** The header's community switcher button: "Communities" on platform pages, "{name}, switch community" inside one. */
export function communitySwitcherButton(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: /^Communities$|, switch community$/ });
}

/**
 * Waits until what just opened or moved is at rest, so it can be measured or pressed. It waits for a drawn frame first: a
 * style read before the first one can say that nothing is moving yet. Animations that never end, such as a spinner, do not count.
 */
export async function waitForAnimations(locator: Locator) {
  await expect(locator).toBeVisible();
  await locator.evaluate(async (element) => {
    await new Promise<void>((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => { resolve(); })); });
    const ending = element.getAnimations({ subtree: true }).filter((animation) => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime)));
    await Promise.allSettled(ending.map((animation) => animation.finished));
  });
}

/** Chooses one of a page's own actions, which a phone keeps in the bar's menu when there are several. */
export async function pickAction(page: Page, name: string) {
  const menu = page.getByRole("button", { name: "More actions", exact: true });
  const action = page.getByRole("button", { name, exact: true }).or(page.getByRole("link", { name, exact: true }));
  await expect(menu.or(action).first()).toBeVisible();
  if (await menu.isVisible()) await menu.click();
  await action.click();
}

/** Answers the question a hybrid Meetup asks after Yes or Maybe, and waits for the reply to be saved. */
export async function joinMeetup(page: Page, mode: "In person" | "Online") {
  const sheet = page.getByRole("dialog", { name: "How will you join?", exact: true });
  await waitForAnimations(sheet);
  await sheet.getByRole("radio", { name: mode, exact: true }).check();
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText("Reply saved.", { exact: true })).toBeVisible();
}

/** Opens More in the phone's tab bar and returns its sheet, at rest. */
export async function openMore(page: Page) {
  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  await nav.getByRole("button", { name: "More", exact: true }).click();
  const sheet = nav.getByRole("dialog", { name: "More", exact: true });
  await waitForAnimations(sheet);
  return sheet;
}

/** Fills a Meetup form's Date and Starts from one wall time, such as `2040-03-10T10:00`. */
export async function fillStart(page: Page, localStart: string) {
  const [date = "", time = ""] = localStart.split("T");
  await page.getByLabel("Date", { exact: true }).fill(date);
  await page.getByLabel("Starts", { exact: true }).fill(time);
}

export async function expectStart(page: Page, localStart: string) {
  const [date = "", time = ""] = localStart.split("T");
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue(date);
  await expect(page.getByLabel("Starts", { exact: true })).toHaveValue(time);
}

/** Finds a time zone by its city in a Meetup form's sheet and chooses it. */
export async function chooseZone(page: Page, city: string) {
  const row = page.getByRole("button", { name: /^Time zone / });
  await row.click();
  const sheet = page.getByRole("dialog", { name: "Time Zone", exact: true });
  await waitForAnimations(sheet);
  await sheet.getByLabel("Search by city or region", { exact: true }).fill(city);
  await sheet.getByRole("list", { name: "Matching time zones" }).getByRole("button", { name: new RegExp("^" + city + " ") }).click();
  await expect(sheet).toBeHidden();
  await expect(row).toHaveAccessibleName(new RegExp("^Time zone " + city));
}

/** Chooses how often a new Meetup repeats, in its sheet. */
export async function chooseRepeat(page: Page, label: "Does not repeat" | "Daily" | "Weekly" | `Monthly on the ${string}`) {
  const row = page.getByRole("button", { name: /^Repeat / });
  await row.click();
  const sheet = page.getByRole("dialog", { name: "Repeat", exact: true });
  await waitForAnimations(sheet);
  await sheet.getByRole("button", { name: label, exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(row).toHaveAccessibleName("Repeat " + label);
}

/** Opens the header's community switcher and returns its menu, at rest. */
export async function openCommunitySwitcher(page: Page) {
  const trigger = communitySwitcherButton(page);
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  const menu = page.locator("#community-switcher-menu");
  await waitForAnimations(menu);
  return menu;
}

/** Reaches the Your Communities page through the header switcher, at every width. */
export async function goToYourCommunities(page: Page) {
  await leaveDeeperPages(page);
  await (await openCommunitySwitcher(page)).getByRole("link", { name: "Your Communities", exact: true }).click();
}

/**
 * Waits for the current navigation to settle before a test scrolls the window. The router resets the window to the
 * top as it settles, in the same step that ends the pending state shown by <main aria-busy>, and a page's content
 * can appear before that. A scroll made earlier would be undone.
 */
export async function waitForRouteToSettle(page: Page) {
  await expect(page.getByRole("main")).not.toHaveAttribute("aria-busy");
}

/** Checks the painted outline against the scrollport that can clip it. */
export async function expectUnclippedFocusRing(target: Locator, clippingAncestor: string) {
  await expect(target).toBeFocused();
  const focus = await target.evaluate((element, selector) => {
    const container = element.closest(selector);
    if (!container) throw new Error("Expected a clipping ancestor for the focus ring");
    const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(element);
    const width = Number.parseFloat(outlineWidth);
    const outward = Math.max(0, width + Number.parseFloat(outlineOffset));
    const box = element.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    const left = bounds.left + container.clientLeft;
    const top = bounds.top + container.clientTop;
    const clipped = Math.max(
      left - box.left + outward,
      top - box.top + outward,
      box.right + outward - (left + container.clientWidth),
      box.bottom + outward - (top + container.clientHeight),
    );
    return { width, outlineStyle, clipped };
  }, clippingAncestor);
  expect(focus.width).toBeGreaterThanOrEqual(3);
  expect(focus.outlineStyle).toBe("solid");
  expect(focus.clipped, "the scrollport clips the keyboard focus ring").toBeLessThanOrEqual(1);
}

/** The page's one way back to its parent, which must be a full-size touch target. It is in the bar on phones. */
export async function backLink(page: Page, name: string) {
  const link = page.getByRole("link", { name, exact: true });
  await expect(link).toBeVisible();
  expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  return link;
}

/** The same link, which must be in the header's breadcrumb. */
export async function breadcrumbLink(page: Page, name: string) {
  const link = page.getByRole("navigation", { name: "Breadcrumb", exact: true }).getByRole("link", { name, exact: true });
  await expect(link).toBeVisible();
  expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  return link;
}

export const subscriptionKey = "synthetic-push-subscription";

/** Stands in for the browser's push service, which the test browser does not have. */
export async function stubBrowserPush(page: Page) {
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
