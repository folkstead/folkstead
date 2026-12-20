import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { chatPageSchema } from "../../../libs/contracts/src/chat.js";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, invite, join, openMessageActions, signUp } from "./fixtures.js";

function message(page: Page, body: string) {
  return page.getByRole("article").filter({
    has: page.locator(".message-text").getByText(body, { exact: true }),
  });
}

async function openChat(page: Page) {
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
}

async function send(page: Page, body: string) {
  await page.getByLabel("Message", { exact: true }).fill(body);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(message(page, body)).toBeVisible();
}

async function search(page: Page, text: string) {
  await page.getByRole("link", { name: "Search Messages" }).click();
  await expect(page.getByRole("heading", { name: "Search Messages" })).toBeVisible();
  await page.getByLabel("Search messages", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Search", exact: true }).press("Enter");
}

test("an owner limits Chat history for new members while earlier members keep theirs", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const earlyContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const newContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const early = await earlyContext.newPage();
    const late = await newContext.newPage();
    const errors: string[] = [];
    for (const current of [page, early, late]) current.on("pageerror", (error) => errors.push(error.message));

    const name = "History Garden";
    const earlyEmail = "chat-history-early@example.test";
    const lateEmail = "chat-history-late@example.test";
    await signUp(page, "chat-history-owner@example.test");
    await createCommunity(page, name, "History owner");
    const community = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json()).find((item) => item.name === name);
    if (!community) throw new Error("Expected the history community");

    // An earlier member joins under the default and is told the history is readable.
    const earlyInvitation = await invite(page, earlyEmail);
    await signUp(early, earlyEmail, new URL(earlyInvitation).pathname);
    await expect(early.getByText("You’ll be able to read messages sent before you joined.", { exact: false })).toBeVisible();
    await join(early, name, "Early member");

    await openChat(page);
    await send(page, "Old greenhouse plan.");
    await page.getByRole("link", { name: "Announcements", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();
    await send(page, "Old frost warning.");
    const communityMessages = `/api/communities/${community.id}/chat/community/messages`;
    const oldMessage = chatPageSchema.parse(await (await page.request.get(communityMessages)).json()).items.find((item) => item.body === "Old greenhouse plan.");
    if (!oldMessage) throw new Error("Expected the old message");

    // The owner switches the rule with the keyboard on a phone-width screen.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${community.slug}/admin/privacy-and-access`);
    await expect(page.getByRole("heading", { name: "Privacy & Access", exact: true })).toBeVisible();
    const everything = page.getByRole("radio", { name: "All messages", exact: true });
    const afterJoin = page.getByRole("radio", { name: "Only messages sent after they join", exact: true });
    const save = page.getByRole("form", { name: "Chat History" }).getByRole("button", { name: "Save changes", exact: true });
    await expect(page.getByRole("group", { name: "Chat history for new members" })).toBeVisible();
    await expect(everything).toBeChecked();
    await expect(save).toBeDisabled();
    await expect(page.getByText("Changing this applies to people who join from now on. Current members keep the history they can already read.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await everything.focus();
    await page.keyboard.press("ArrowDown");
    await expect(afterJoin).toBeChecked();
    await expect(afterJoin).toBeFocused();
    await expect(save).toBeEnabled();
    await page.keyboard.press("Tab");
    await expect(save).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Chat history setting saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(afterJoin).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 720 });

    // A member who joins now sees the matching copy and only what is sent afterwards.
    await page.goto(`/c/${community.slug}/admin/members-and-invitations`);
    const lateInvitation = await invite(page, lateEmail);
    await signUp(late, lateEmail, new URL(lateInvitation).pathname);
    await expect(late.getByText("You’ll see messages sent after you join.", { exact: false })).toBeVisible();
    await expect(late.getByText("read messages sent before you joined", { exact: false })).toHaveCount(0);
    await join(late, name, "New member");
    await openChat(late);
    // Only the join notice is visible; no earlier message is.
    await expect(late.getByText("New member joined the community.", { exact: true })).toBeVisible();
    await expect(late.locator("article.chat-message")).toHaveCount(0);
    await expect(late.getByText("Old greenhouse plan.", { exact: true })).toHaveCount(0);
    await late.getByRole("link", { name: "Announcements", exact: true }).click();
    await expect(late.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();
    await expect(late.getByText("No announcements yet", { exact: true })).toBeVisible();
    await expect(late.getByText("Old frost warning.", { exact: true })).toHaveCount(0);

    // A link to an earlier message is unavailable, and search finds nothing.
    await late.goto(`/c/${community.slug}/chat?message=${oldMessage.id}`);
    await expect(late.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    expect((await late.request.get(`${communityMessages}?around=${oldMessage.id}`)).status()).toBe(404);
    await late.goto(`/c/${community.slug}/chat`);
    await search(late, "greenhouse");
    await expect(late.getByText("No messages found.")).toBeVisible();

    // The earlier member still reads everything, and a reply to an old message shows as unavailable to the new member.
    await openChat(early);
    await expect(message(early, "Old greenhouse plan.")).toBeVisible();
    await search(early, "greenhouse");
    await expect(early.getByRole("region", { name: "Search results" }).getByRole("article")).toHaveCount(1);
    await early.goto(`/c/${community.slug}/chat`);
    const oldRow = message(early, "Old greenhouse plan.");
    const { sheet } = await openMessageActions(oldRow);
    await sheet.getByRole("button", { name: "Reply", exact: true }).click();
    await send(early, "Thanks for the plan.");
    await openChat(late);
    await expect(message(late, "Thanks for the plan.")).toBeVisible();
    await expect(late.getByText("Original message unavailable", { exact: true })).toBeVisible();
    await expect(late.getByText("Old greenhouse plan.", { exact: true })).toHaveCount(0);

    // New messages reach the new member live.
    await page.goto(`/c/${community.slug}/chat`);
    await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
    await send(page, "Welcome, new neighbors.");
    await expect(message(late, "Welcome, new neighbors.")).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await earlyContext.close();
    await newContext.close();
  }
});
