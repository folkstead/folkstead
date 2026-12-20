import { expect, test } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, openMore, signUp, signUpWithForm } from "./fixtures.js";

const question = "How do I change my profile?";
const profileAnswer = "how-do-i-change-my-profile";
const privacyAnswer = "who-can-see-my-profile-answers";

test("a signed-out answer link returns to the same answer after sign-up", async ({ page }) => {
  await page.goto("/help#" + profileAnswer);
  await expect(page.getByRole("heading", { name: "Your people are here.", exact: true })).toBeVisible();
  await expect(page.getByText(question, { exact: true })).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).searchParams.get("next")).toBe("/help#" + profileAnswer);
  await signUpWithForm(page, "help-new-member@example.test", "/help#" + profileAnswer);
  await expect(page).toHaveURL(new RegExp("/help#" + profileAnswer + "$"));
  await expect(page.getByText(question, { exact: true })).toBeFocused();
  await expect(page.getByRole("link", { name: "who can see your answers" })).toBeVisible();
});

test("account and community Help use the same topics and support keyboard answer links at phone width", async ({ page, browser }) => {
  await signUp(page, "help-owner@example.test");
  const community = await createCommunityWithApi(page, "Help Garden", "Olive Owner");
  await page.goto("/c/" + community.slug + "/home");

  const desktop = page.getByRole("navigation", { name: "Community", exact: true });
  await desktop.getByRole("link", { name: "Help", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Help", level: 1 })).toBeVisible();
  const topics = page.getByRole("navigation", { name: "Help topics" }).getByRole("link");
  await expect(topics).toHaveText(["Getting Started", "Meetups", "Making Plans", "Staying Connected", "Privacy and Safety", "Troubleshooting"]);
  await expect(desktop.getByRole("link", { name: "Help", exact: true })).toHaveAttribute("aria-current", "page");

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 640 });
    const mobile = page.getByRole("navigation", { name: "Community mobile" });
    const more = mobile.getByRole("button", { name: "More", exact: true });
    await openMore(page);
    const help = mobile.getByRole("link", { name: "Help", exact: true });
    await expect(help).toHaveAttribute("aria-current", "page");
    await help.press("Enter");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }

  await topics.getByText("Getting Started", { exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Getting Started", exact: true })).toBeFocused();
  const profile = page.getByText(question, { exact: true });
  await profile.press("Enter");
  await page.keyboard.press("Tab");
  const related = page.getByRole("link", { name: "who can see your answers" });
  await expect(related).toBeFocused();
  await related.press("Enter");
  await expect(page).toHaveURL(new RegExp("/c/" + community.slug + "/help#" + privacyAnswer + "$"));
  const privacy = page.getByText("Who can see my profile answers?", { exact: true });
  await expect(privacy).toBeFocused();
  await expect(privacy).toBeInViewport();
  await expect(page.getByRole("link", { name: "Link to this answer: Who can see my profile answers?" })).toHaveAttribute("href", "/c/" + community.slug + "/help#" + privacyAnswer);
  await page.reload();
  await expect(privacy).toBeFocused();
  await expect(page.getByText("A required answer can still be private.", { exact: false })).toBeVisible();

  await page.getByRole("banner").getByRole("link", { name: /^Back to / }).press("Enter");
  await page.getByRole("button", { name: "Account menu" }).press("Enter");
  await page.getByRole("link", { name: "Help", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/help$/);
  expect(new URL(page.url()).pathname).toBe("/help");
  await expect(topics).toHaveCount(6);
  await expect(page.getByRole("navigation", { name: "Community mobile" })).toHaveCount(0);

  await page.addStyleTag({ content: "html { font-size: 200%; --font-sans: Verdana, sans-serif; }" });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.goto("/c/" + community.slug + "/help#" + privacyAnswer);
  await expect(page.getByText("Who can see my profile answers?", { exact: true })).toBeFocused();
  await page.addStyleTag({ content: "html { font-size: 200%; --font-sans: Verdana, sans-serif; }" });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  const outsider = await browser.newContext();
  try {
    const outsiderPage = await outsider.newPage();
    await signUp(outsiderPage, "help-outsider@example.test", "/c/" + community.slug + "/help#" + privacyAnswer);
    await expect(outsiderPage.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(outsiderPage.getByRole("navigation", { name: "Help topics" })).toHaveCount(0);
    await outsiderPage.goto("/help#" + privacyAnswer);
    await expect(outsiderPage.getByText("Who can see my profile answers?", { exact: true })).toBeFocused();
  } finally {
    await outsider.close();
  }
});

test("owners publish ordered community questions and members can open stable plain-text answer links", async ({ page, browser }) => {
  await signUp(page, "help-writer@example.test");
  const community = await createCommunityWithApi(page, "Garden Club Help", "Garden Owner");
  const other = await createCommunityWithApi(page, "Other Help Club", "Other Owner");
  const helpPath = `/c/${community.slug}/help`;
  const adminPath = `/c/${community.slug}/admin`;
  const editorPath = adminPath + "/help-questions";
  const firstQuestion = "Where do we meet?";
  const secondQuestion = "What should I bring?";
  const thirdQuestion = "Who opens the gate?";
  const revisedQuestion = "Where do we meet on Saturdays?";
  const answer = "At the west gate.\n<strong>Bring gloves.</strong>";
  const invitation = await inviteWithApi(page, community.id, "help-reader@example.test");

  await page.goto(adminPath);
  await page.getByRole("link", { name: "Help Questions", exact: true }).click();
  const editor = page.getByRole("list", { name: "Help questions in display order" });
  const add = page.getByRole("button", { name: "Add question" });
  const save = page.getByRole("button", { name: "Save changes" });
  for (const [questionText, answerText] of [[firstQuestion, answer], [secondQuestion, "A water bottle."], [thirdQuestion, "The host."]] as const) {
    await add.click();
    const row = editor.getByRole("listitem").last();
    await expect(row.getByLabel("Question", { exact: true })).toBeFocused();
    await row.getByLabel("Question", { exact: true }).fill(questionText);
    await row.getByLabel("Answer", { exact: true }).fill(answerText);
  }
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Help questions saved." })).toBeVisible();
  await expect(page.locator("form[aria-busy=false]")).toBeVisible();

  await page.goto(helpPath);
  const topics = page.getByRole("navigation", { name: "Help topics" }).getByRole("link");
  await expect(topics.first()).toHaveText(community.name);
  const local = page.getByRole("region", { name: community.name, exact: true });
  await expect(local.locator("summary")).toHaveText([firstQuestion, secondQuestion, thirdQuestion]);
  // The owner wrote this name, so it keeps its case. Headings the product names are labels.
  await expect(local.getByRole("heading", { name: community.name, exact: true })).toHaveCSS("text-transform", "none");
  await expect(page.getByRole("heading", { name: "Getting Started", exact: true })).toHaveCSS("text-transform", "uppercase");
  await local.getByText(firstQuestion, { exact: true }).click();
  const link = await local.getByRole("link", { name: `Link to this answer: ${firstQuestion}` }).getAttribute("href");
  if (!link) throw new Error("Expected a permanent community answer link");

  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto(editorPath);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await editor.getByRole("group", { name: "Question 1", exact: true }).getByLabel("Question", { exact: true }).fill(revisedQuestion);
  await page.getByRole("button", { name: "Move question 1 down" }).press("Enter");
  await expect(page.getByRole("button", { name: "Move question 2 down" })).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Position 2 of 3." })).toHaveCount(1);
  await page.getByRole("button", { name: "Move question 2 up" }).press("Enter");
  await expect(page.getByRole("button", { name: "Move question 1 down" })).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Position 1 of 3." })).toHaveCount(1);
  await page.getByRole("button", { name: "Move question 2 up" }).press("Enter");
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Help questions saved." })).toBeVisible();
  await expect(page.locator("form[aria-busy=false]")).toBeVisible();

  const memberContext = await browser.newContext({ viewport: { width: 390, height: 680 } });
  try {
    const member = await memberContext.newPage();
    await signUp(member, "help-reader@example.test");
    await joinWithApi(member, invitation, "Garden Member");
    await member.goto(link);
    await expect(member.getByText(revisedQuestion, { exact: true })).toBeFocused();
    const localTopic = member.getByRole("region", { name: community.name, exact: true });
    await expect(localTopic.locator("summary")).toHaveText([secondQuestion, revisedQuestion, thirdQuestion]);
    const opened = localTopic.locator("details").filter({ has: member.getByText(revisedQuestion, { exact: true }) });
    await expect(opened.getByText(answer, { exact: true })).toBeVisible();
    await expect(opened.locator("strong")).toHaveCount(0);
    await expect(localTopic.getByRole("link", { name: `Link to this answer: ${revisedQuestion}` })).toHaveAttribute("href", link);
    await member.goto(editorPath);
    await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
  } finally {
    await memberContext.close();
  }

  await page.goto(editorPath);
  const secondRow = editor.getByRole("group", { name: "Question 2", exact: true });
  const staleQuestion = secondRow.getByLabel("Question", { exact: true });
  const staleAnswer = secondRow.getByLabel("Answer", { exact: true });
  await staleQuestion.fill("Question from my draft");
  await staleAnswer.fill("Answer from my draft");
  await page.route(`**/api/communities/${community.id}/settings/help`, (route) => route.fulfill({
    status: 409, json: { code: "COMMUNITY_SETTINGS_CONFLICT" },
  }), { times: 1 });
  await save.click();
  await expect(page.getByRole("alert")).toContainText("These settings changed while you were editing.");
  await expect(staleQuestion).not.toBeEditable();
  await expect(staleAnswer).not.toBeEditable();
  await staleAnswer.selectText();
  await expect(staleAnswer).toBeFocused();
  await expect(staleAnswer).toHaveValue("Answer from my draft");
  await page.getByRole("button", { name: "Discard draft and reload" }).click();
  await expect(staleQuestion).toHaveValue(revisedQuestion);

  await page.goto(`/c/${other.slug}/help`);
  await expect(topics.first()).toHaveText("Getting Started");
  await expect(page.getByText(revisedQuestion, { exact: true })).toHaveCount(0);
  await page.goto("/help");
  await expect(topics).toHaveCount(6);
  await expect(page.getByText(revisedQuestion, { exact: true })).toHaveCount(0);
});

test("community Help retries a question service failure and blocks access errors", async ({ page }) => {
  await signUp(page, "help-retry@example.test");
  const community = await createCommunityWithApi(page, "Help Desk", "Help Desk Owner");
  const path = `/c/${community.slug}/help`;
  const endpoint = `**/api/communities/${community.id}/help`;
  const localAnswer = { id: "9bb6996d-4b33-4b10-9b23-c3c068671240", question: "Where is the desk?", answer: "Inside the front door." };
  await page.route(endpoint, (route) => route.fulfill({ status: 200, json: { questions: [localAnswer] } }));
  // Routes run in reverse registration order, so the first request gets the transient failure.
  await page.route(endpoint, (route) => route.fulfill({ status: 503 }), { times: 1 });

  await page.goto(`${path}#community-question-${localAnswer.id}`);
  const topics = page.getByRole("navigation", { name: "Help topics" });
  await expect(topics.getByRole("link").first()).toHaveText("Getting Started");
  await expect(page.getByRole("alert")).toContainText("Community questions are unavailable.");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(topics.getByRole("link").first()).toHaveText(community.name);
  await expect(page.getByText(localAnswer.question, { exact: true })).toBeFocused();

  for (const status of [401, 403, 404]) {
    await page.route(endpoint, (route) => route.fulfill({ status }), { times: 1 });
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "This page is unavailable." })).toBeVisible();
    await expect(topics).toHaveCount(0);
  }
});
