import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { chatPageSchema } from "../../../libs/contracts/src/chat.js";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

function message(page: Page, body: string) {
  return page.getByRole("article").filter({
    has: page.locator("p.reading-text").getByText(body, { exact: true }),
  });
}

async function openChat(page: Page) {
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Chat", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
}

async function expectChatLayout(page: Page, feeds: "left" | "top") {
  const feedList = page.getByRole("navigation", { name: "Chat feeds" });
  const panel = page.getByRole("heading", { name: /^(Community Chat|Announcements)$/ }).locator("../..");
  const messageField = page.getByLabel("Message", { exact: true });
  const send = page.getByRole("button", { name: "Send", exact: true });

  await expect(messageField).toBeInViewport({ ratio: 1 });
  await expect(send).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => scrollY)).toBe(0);

  const [feedBox, panelBox] = await Promise.all([feedList.boundingBox(), panel.boundingBox()]);
  expect(feedBox).not.toBeNull();
  expect(panelBox).not.toBeNull();
  if (!feedBox || !panelBox) throw new Error("Expected chat layout geometry");

  if (feeds === "left") {
    expect(feedBox.x + feedBox.width).toBeLessThanOrEqual(panelBox.x);
    expect(Math.abs(feedBox.y - panelBox.y)).toBeLessThanOrEqual(1);
  } else {
    expect(feedBox.y + feedBox.height).toBeLessThanOrEqual(panelBox.y);
    for (const link of await feedList.getByRole("link").all()) {
      const box = await link.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
  }
}

async function send(page: Page, body: string) {
  await page.getByLabel("Message", { exact: true }).fill(body);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(message(page, body)).toBeVisible();
}

async function openActions(page: Page, body: string) {
  const row = message(page, body);
  const actions = row.locator("details");
  if (await actions.getAttribute("open") === null) {
    await row.getByText("Actions", { exact: true }).click();
  }
  return row;
}

test("members share live chat while announcements, history, moderation and links stay scoped", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const outsiderContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const outsider = await outsiderContext.newPage();
    const errors: string[] = [];
    for (const current of [page, member, outsider]) current.on("pageerror", error => errors.push(error.message));

    const communityName = "Chat Garden";
    const memberEmail = "chat-member@example.test";
    await signUp(page, "chat-owner@example.test");
    await createCommunity(page, communityName, "Garden owner");
    const communities = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
    const community = communities.find(item => item.name === communityName);
    if (!community) throw new Error("Expected the chat community");

    await openChat(page);
    await expectChatLayout(page, "left");
    await send(page, "The welcome table opens at nine.");
    const chatPath = new URL(page.url()).pathname;

    await page.getByRole("link", { name: "Invitations", exact: true }).click();
    const invitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, communityName, "Garden member");
    const joinedSnapshot = chatPageSchema.parse(await (await member.request.get(
      `/api/communities/${community.id}/chat/community/messages`,
    )).json());
    expect(joinedSnapshot.items.some(item => item.body === "The welcome table opens at nine.")).toBe(true);
    expect(joinedSnapshot.unreadCount).toBe(0);
    expect(joinedSnapshot.firstUnreadSequence).toBeNull();
    await openChat(member);
    await expect(message(member, "The welcome table opens at nine.")).toBeVisible();
    await expectChatLayout(member, "top");
    await expect(member.getByText("New messages", { exact: true })).toHaveCount(0);
    await openChat(page);

    // Only messages created after membership begins contribute to this member's unread resume.
    await member.getByRole("link", { name: "Meetups", exact: true }).click();
    await send(page, "Please bring a mug if you have one.");
    const unreadSnapshot = chatPageSchema.parse(await (await member.request.get(
      `/api/communities/${community.id}/chat/community/messages`,
    )).json());
    const firstUnread = unreadSnapshot.items.find(item => item.body === "Please bring a mug if you have one.");
    if (!firstUnread) throw new Error("Expected the post-join unread message");
    expect(unreadSnapshot.unreadCount).toBe(1);
    expect(unreadSnapshot.firstUnreadSequence).toBe(firstUnread.sequence);
    await openChat(member);
    await expect(member.getByText("New messages", { exact: true })).toBeVisible();
    await expect(message(member, "Please bring a mug if you have one.")).toBeVisible();

    // A member send reaches the owner's already-open timeline without a reload.
    await send(member, "I can bring soup.");
    const memberMessage = message(member, "I can bring soup.");
    const ownerCopy = message(page, "I can bring soup.");
    await expect(ownerCopy).toBeVisible();
    await expect(ownerCopy.getByText("Garden member", { exact: true })).toBeVisible();
    await openActions(page, "I can bring soup.");
    await expect(ownerCopy.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);

    await openActions(member, "I can bring soup.");
    await memberMessage.getByRole("button", { name: "Edit", exact: true }).click();
    await member.getByLabel("Edit message", { exact: true }).fill("I can bring tomato soup.");
    await member.getByRole("button", { name: "Save changes", exact: true }).click();
    const editedMemberMessage = message(member, "I can bring tomato soup.");
    await expect(editedMemberMessage).toContainText("Edited");
    await expect(message(page, "I can bring tomato soup.")).toBeVisible();

    await openActions(page, "I can bring tomato soup.");
    await message(page, "I can bring tomato soup.").getByRole("button", { name: "Reply", exact: true }).click();
    await send(page, "That will be perfect.");
    const quotedReply = message(page, "That will be perfect.");
    await expect(quotedReply.getByText("I can bring tomato soup.", { exact: true })).toBeVisible();
    await expect(quotedReply.getByText("Edited", { exact: true })).toBeVisible();

    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(page.url()).origin });
    await openActions(page, "That will be perfect.");
    await quotedReply.getByRole("button", { name: "Copy link", exact: true }).click();
    const copiedLink = await page.evaluate(() => navigator.clipboard.readText());
    expect(new URL(copiedLink).searchParams.get("message")).toBeTruthy();
    const linked = await page.context().newPage();
    await linked.goto(copiedLink);
    await expect(message(linked, "That will be perfect.")).toBeVisible();
    await linked.close();

    // Announcements are readable by every member but only writable by an owner.
    await page.getByRole("link", { name: "Announcements", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();
    await member.getByRole("link", { name: "Announcements", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();
    await expect(member.getByLabel("Message", { exact: true })).toHaveCount(0);
    await expect(member.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
    await send(page, "The garden closes early on Friday.");
    await expect(message(member, "The garden closes early on Friday.")).toBeVisible();

    // Owner moderation keeps timeline position while removing live text and quoted content.
    await page.getByRole("link", { name: "Community Chat", exact: true }).click();
    await openActions(page, "I can bring tomato soup.");
    await message(page, "I can bring tomato soup.").getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByLabel("Reason", { exact: true }).fill("The author asked for this to be removed.");
    await page.getByRole("button", { name: "Remove message", exact: true }).click();
    await expect(page.getByText("Message removed", { exact: true })).toBeVisible();
    await expect(page.getByText("Original message unavailable", { exact: true })).toBeVisible();
    await expect(page.getByText("I can bring tomato soup.", { exact: true })).toHaveCount(0);
    await member.getByRole("link", { name: "Community Chat", exact: true }).click();
    await expect(member.getByText("Message removed", { exact: true })).toBeVisible();
    await expect(member.getByText("Original message unavailable", { exact: true })).toBeVisible();

    await signUp(outsider, "chat-outsider@example.test");
    await expect(outsider.getByRole("heading", { name: "No communities yet", exact: true })).toBeVisible();
    expect((await outsider.request.get(`/api/communities/${community.id}/chat/community/messages`)).status()).toBe(404);
    await outsider.goto(chatPath);
    await expect(outsider.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(outsider.getByText("The welcome table opens at nine.", { exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
    await outsiderContext.close();
  }
});

test("a lost send response retries once while reconnect catch-up preserves the reader's place", async ({ page, browser }) => {
  test.setTimeout(75_000);
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const member = await memberContext.newPage();
    const communityName = "Reliable Chat";
    const memberEmail = "chat-retry-member@example.test";
    await signUp(page, "chat-retry-owner@example.test");
    await createCommunity(page, communityName, "Reliable owner");
    const invitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(invitation).pathname);
    await join(member, communityName, "Reliable member");
    await openChat(page);
    await openChat(member);

    let releaseResponse: (() => void) | undefined;
    let markStarted: (() => void) | undefined;
    const responseHeld = new Promise<void>(resolve => { markStarted = resolve; });
    const release = new Promise<void>(resolve => { releaseResponse = resolve; });
    await member.route("**/api/communities/*/chat/community/messages", async route => {
      markStarted?.();
      await release;
      const committed = await route.fetch();
      expect(committed.status()).toBe(201);
      await route.abort();
    }, { times: 1 });

    const firstAttempt = "Please send this only once.";
    const laterDraft = "This newer draft must stay in the composer.";
    await member.getByLabel("Message", { exact: true }).fill(firstAttempt);
    const sendAttempt = member.getByRole("button", { name: "Send", exact: true }).click();
    await responseHeld;
    await member.getByLabel("Message", { exact: true }).fill(laterDraft);
    releaseResponse?.();
    await sendAttempt;

    const failed = message(member, firstAttempt);
    await expect(failed.getByText("Failed to send", { exact: true })).toBeVisible();
    await expect(member.getByLabel("Message", { exact: true })).toHaveValue(laterDraft);
    await failed.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(message(member, firstAttempt)).toHaveCount(1);
    await expect(message(member, firstAttempt).getByText("Failed to send", { exact: true })).toHaveCount(0);
    await expect(member.getByLabel("Message", { exact: true })).toHaveValue(laterDraft);
    await expect(message(page, firstAttempt)).toHaveCount(1);

    for (let index = 1; index <= 12; index++) {
      await send(page, `History message ${String(index).padStart(2, "0")}`);
    }
    await expect(message(member, "History message 12")).toBeVisible();
    const timeline = member.getByRole("feed", { name: "Chat messages" });
    const before = await timeline.evaluate(element => {
      element.scrollTop = 24;
      return { top: element.scrollTop, scrollable: element.scrollHeight > element.clientHeight };
    });
    expect(before.scrollable).toBe(true);

    await memberContext.setOffline(true);
    await send(page, "Posted while the member is offline.");
    await memberContext.setOffline(false);
    await member.bringToFront();
    await expect(message(member, "Posted while the member is offline.")).toBeVisible({ timeout: 15_000 });
    await expect(member.getByRole("button", { name: "Jump to new messages", exact: true })).toBeVisible();
    const afterTop = await timeline.evaluate(element => element.scrollTop);
    expect(Math.abs(afterTop - before.top)).toBeLessThanOrEqual(2);
  } finally {
    await memberContext.close();
  }
});
