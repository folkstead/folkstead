import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

const openPoll = async (page: Page) => {
  const actions = page.getByRole("button", { name: "Chat actions", exact: true });
  await actions.press("Enter");
  await page.getByRole("button", { name: "Create a poll", exact: true }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Create a Poll" });
  await expect(dialog.getByRole("textbox", { name: "Question" })).toBeFocused();
  return dialog;
};

const card = (page: Page, question: string) => page.getByRole("region", { name: question, exact: true });
const choice = (page: Page, question: string, label: string) => card(page, question).getByRole("button", { name: new RegExp("^" + label) });

async function postPoll(page: Page, question: string, live: boolean, longChoice = "Carrots") {
  const dialog = await openPoll(page);
  await dialog.getByLabel("Question").fill(question);
  await page.keyboard.press("Tab");
  await expect(dialog.getByLabel("Option 1", { exact: true })).toBeFocused();
  await dialog.getByLabel("Option 1", { exact: true }).fill("Peas");
  await dialog.getByLabel("Option 2", { exact: true }).fill(longChoice);
  if (live) await dialog.getByLabel("Show totals while voting is open").check();
  await dialog.getByRole("button", { name: "Create poll", exact: true }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(card(page, question)).toBeVisible();
}

test("members create and vote on polls across Chat feeds and direct messages with a phone keyboard", async ({ browser, page: owner }) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  try {
    const member = await phone.newPage();
    for (const page of [owner, member]) page.setDefaultTimeout(15_000);
    const email = "poll-voter@example.test";
    await signUp(owner, "poll-owner@example.test");
    await createCommunity(owner, "Poll Garden", "Garden owner");
    const invitation = await invite(owner, email);
    await signUp(member, email, new URL(invitation).pathname);
    await join(member, "Poll Garden", "Garden member");

    const chat = "/c/poll-garden/chat";
    await Promise.all([owner.goto(chat), member.goto(chat)]);
    const composer = member.getByRole("textbox", { name: "Message", exact: true });
    await composer.fill("Keep this draft");
    const dialog = await openPoll(member);
    await dialog.getByRole("button", { name: "Add option" }).press("Enter");
    await expect(dialog.getByLabel("Option 3", { exact: true })).toBeFocused();
    await dialog.getByRole("button", { name: "Remove option 3" }).press("Enter");
    await expect(dialog.getByLabel("Option 2", { exact: true })).toBeFocused();
    await dialog.getByRole("button", { name: "Add option" }).press("Enter");
    await dialog.getByRole("button", { name: "Add option" }).press("Enter");
    for (let remaining = 4; remaining > 2; remaining--) {
      await dialog.getByRole("button", { name: "Remove option 2" }).press("Enter");
      await expect(dialog.getByLabel("Option 1", { exact: true })).toBeFocused();
    }
    await member.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(member.getByRole("button", { name: "Chat actions", exact: true })).toBeFocused();

    const live = "What should we plant in the last raised bed by the community shed?";
    const longChoice = "Carrots that will have enough room in the deepest planter near the shed";
    await postPoll(member, live, true, longChoice);
    await expect(composer).toHaveValue("Keep this draft");
    await expect(card(owner, live).getByText("0 votes", { exact: true }).last()).toBeVisible();
    await choice(owner, live, "Peas").press("Enter");
    await expect(choice(owner, live, "Peas")).toHaveAttribute("aria-pressed", "true");
    await expect(choice(member, live, "Peas")).toHaveAccessibleName("Peas 1 vote");
    await expect(choice(member, live, "Peas")).toHaveAttribute("aria-pressed", "false");
    await choice(owner, live, "Carrots").press("Enter");
    await expect(choice(member, live, "Carrots")).toHaveAccessibleName(longChoice + " 1 vote");
    await expect(choice(member, live, "Peas")).toHaveAccessibleName("Peas 0 votes");
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const optionBox = await choice(member, live, "Carrots").boundingBox();
    expect(optionBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await member.setViewportSize({ width: 390, height: 844 });
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await card(member, live).getByRole("button", { name: "Close poll" }).press("Enter");
    await expect(card(member, live).getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await card(member, live).getByRole("button", { name: "Close poll" }).press("Enter");
    await expect(card(owner, live).getByText("Closed", { exact: true })).toBeVisible();
    await expect(choice(owner, live, "Carrots")).toHaveCount(0);
    await expect(card(owner, live).getByText("Your vote", { exact: true })).toBeVisible();

    await Promise.all([owner.goto(chat + "/announcements"), member.goto(chat + "/announcements")]);
    await expect(member.getByRole("button", { name: "Chat actions", exact: true })).toHaveCount(0);
    const hidden = "Which seed should we order?";
    await postPoll(owner, hidden, false);
    await choice(member, hidden, "Peas").press("Space");
    await expect(choice(member, hidden, "Peas")).toHaveAttribute("aria-pressed", "true");
    await expect(choice(owner, hidden, "Peas")).toHaveAttribute("aria-pressed", "false");
    await expect(card(member, hidden).getByText("Results appear when the poll closes.")).toBeVisible();
    await expect(card(member, hidden).getByRole("button", { name: "Close poll" })).toHaveCount(0);
    await card(owner, hidden).getByRole("button", { name: "Close poll" }).press("Enter");
    await card(owner, hidden).getByRole("button", { name: "Close poll" }).press("Enter");
    await expect(card(member, hidden).getByRole("status")).toHaveText("1 vote");

    await owner.getByRole("link", { name: "New message", exact: true }).click();
    await owner.getByRole("button", { name: "Garden member", exact: true }).click();
    await expect(owner.getByRole("heading", { name: "Garden member", exact: true })).toBeVisible();
    await member.goto(new URL(owner.url()).pathname);
    await expect(member.getByRole("heading", { name: "Garden owner", exact: true })).toBeVisible();
    const directDialog = await openPoll(owner);
    await expect(directDialog.getByText("Both participants see totals when the poll closes.", { exact: false })).toBeVisible();
    await expect(directDialog.getByText("The totals can reveal how the other person voted.", { exact: false })).toBeVisible();
    await owner.keyboard.press("Escape");
    await expect(directDialog).toBeHidden();
    const direct = "What should I bring for the two of us?";
    await postPoll(owner, direct, true);
    await expect(card(member, direct).getByText("Both participants can see the totals.", { exact: false })).toBeVisible();
    await choice(member, direct, "Carrots").press("Enter");
    await expect(choice(owner, direct, "Carrots")).toHaveAccessibleName("Carrots 1 vote");
    const hiddenDirect = "What should I bring next time?";
    await postPoll(owner, hiddenDirect, false);
    await choice(member, hiddenDirect, "Peas").press("Enter");
    await expect(card(owner, hiddenDirect).getByRole("status")).toHaveText("Both participants see totals when the poll closes.");
    await card(owner, hiddenDirect).getByRole("button", { name: "Close poll" }).press("Enter");
    await expect(card(owner, hiddenDirect).getByText("Both participants will see the totals.", { exact: false })).toBeVisible();
    await card(owner, hiddenDirect).getByRole("button", { name: "Close poll" }).press("Enter");
    await expect(card(member, hiddenDirect).getByText("Both participants can see the totals.", { exact: false })).toBeVisible();
    await expect(card(member, hiddenDirect).getByRole("status")).toHaveText("1 vote");
  } finally {
    await phone.close();
  }
});
