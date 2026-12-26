import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { chatPageSchema } from "../../../libs/contracts/src/chat.js";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunity, expectUnclippedFocusRing, invite, join, openMessageActions, post, signUp, waitForAnimations, waitForRouteToSettle } from "./fixtures.js";

function message(page: Page, body: string) {
  return page.getByRole("article").filter({
    has: page.locator(".message-text").getByText(body, { exact: true }),
  });
}

/** The community the page is in. A repeated run leaves others with the same name on the server, so its name cannot tell. */
async function currentCommunity(page: Page) {
  const slug = new URL(page.url()).pathname.split("/")[2];
  const communities = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
  const community = communities.find((item) => item.slug === slug);
  if (!community) throw new Error("Expected a community page, not " + page.url());
  return community;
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
  // The saved message takes the place of the pending copy.
  await expect(page.locator(".chat-outbound")).toHaveCount(0);
}

async function openActions(page: Page, body: string) {
  return (await openMessageActions(message(page, body))).sheet;
}

test("Chat navigation and search fit phone and desktop viewports", async ({ page }) => {
  await signUp(page, "chat-layout-owner@example.test");
  await createCommunity(page, "Chat Layout Garden", "Layout owner");
  await openChat(page);

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 710 });
    const feeds = page.getByRole("navigation", { name: "Chat feeds" });
    await expect(feeds.getByRole("link")).toHaveCount(3);
    const search = page.getByRole("link", { name: "Search Messages" });
    await expect(search).toHaveCount(1);
    const searchBox = await search.boundingBox();
    expect(searchBox?.width).toBeGreaterThanOrEqual(44);
    expect(searchBox?.height).toBeGreaterThanOrEqual(44);
    expect((searchBox?.x ?? 0) + (searchBox?.width ?? 0)).toBeLessThanOrEqual(width);
    const account = await page.getByRole("banner").getByRole("button", { name: "Account menu", exact: true }).boundingBox();
    expect((searchBox?.x ?? 0) + (searchBox?.width ?? 0), "Search sits beside Account").toBeLessThanOrEqual(account?.x ?? 0);
    const tabs = await feeds.getByRole("link").all();
    const tabBoxes = await Promise.all(tabs.map((tab) => tab.boundingBox()));
    expect(new Set(tabBoxes.map((box) => box?.y)).size).toBe(1);
    expect((searchBox?.y ?? 0) + (searchBox?.height ?? 0), "Search is in the bar above the tabs").toBeLessThanOrEqual(tabBoxes[0]?.y ?? 0);
    // One band: the tabs join the place bar with no gap and in its tint, and every label shows whole.
    const bar = page.getByRole("banner");
    const barBox = await bar.boundingBox();
    const feedsBox = await feeds.boundingBox();
    expect(Math.abs((barBox?.y ?? 0) + (barBox?.height ?? 0) - (feedsBox?.y ?? -99))).toBeLessThanOrEqual(1);
    expect(feedsBox?.width).toBe(width);
    // The bar fades to its tint, so wait for the colors to settle.
    const background = (element: Element) => getComputedStyle(element).backgroundColor;
    await expect.poll(async () => await bar.evaluate(background) === await feeds.evaluate(background)).toBe(true);
    expect(await feeds.locator(".chat-feed-name").evaluateAll((names) => names.every((name) => name.scrollWidth <= name.clientWidth))).toBe(true);
    await expect(feeds.getByRole("link").first()).toBeVisible();
    const boxes = () => feeds.evaluate((nav) => {
      const bounds = nav.getBoundingClientRect();
      return [...nav.querySelectorAll("a")].map((link) => {
        const box = link.getBoundingClientRect();
        return { height: box.height, left: box.left - bounds.left, right: box.right - bounds.right };
      });
    });
    await expect.poll(async () => {
      const current = await boxes();
      return current.length === 3 && current.every((box) => box.height >= 44 && box.left >= 0 && box.right <= 1);
    }).toBe(true);
    // The label stays on one line (it truncates before it wraps), so the tab never grows past its 44px row.
    await expect.poll(async () => (await feeds.getByRole("link", { name: "Announcements" }).boundingBox())?.height).toBeLessThanOrEqual(46);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const [actionsBox, fieldBox, sendBox] = await Promise.all([
      page.getByRole("button", { name: "Chat actions", exact: true }).boundingBox(),
      page.getByLabel("Message", { exact: true }).boundingBox(),
      page.getByRole("button", { name: "Send", exact: true }).boundingBox(),
    ]);
    if (!actionsBox || !fieldBox || !sendBox) throw new Error("Expected the composer controls");
    expect(actionsBox.x + actionsBox.width).toBeLessThanOrEqual(fieldBox.x);
    expect(fieldBox.x + fieldBox.width).toBeLessThanOrEqual(sendBox.x);
    for (const box of [actionsBox, sendBox]) expect(Math.abs(box.y + box.height - (fieldBox.y + fieldBox.height))).toBeLessThanOrEqual(1);
    await waitForRouteToSettle(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => {
      const send = await page.getByRole("button", { name: "Send", exact: true }).boundingBox();
      const mobileNav = await page.getByRole("navigation", { name: "Community mobile" }).boundingBox();
      if (!send || !mobileNav) throw new Error("Expected composer and mobile navigation");
      return send.y + send.height - mobileNav.y;
    }).toBeLessThanOrEqual(0);
    await expect.poll(async () => {
      const composer = await page.locator(".chat-composer").boundingBox();
      const mobileNav = await page.getByRole("navigation", { name: "Community mobile" }).boundingBox();
      if (!composer || !mobileNav) throw new Error("Expected composer and mobile navigation");
      return Math.abs(composer.y + composer.height - mobileNav.y);
    }).toBeLessThanOrEqual(1);

    await search.click();
    const card = page.locator(".chat-search-panel");
    const input = page.getByLabel("Search messages", { exact: true });
    const [cardBox, inputBox] = await Promise.all([card.boundingBox(), input.boundingBox()]);
    if (!cardBox || !inputBox) throw new Error("Expected search card and input");
    expect(inputBox.x - cardBox.x).toBeGreaterThanOrEqual(13);
    expect(cardBox.x + cardBox.width - inputBox.x - inputBox.width).toBeGreaterThanOrEqual(13);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await feeds.getByRole("link", { name: "Community Chat" }).click();
    // The search page's rail also has three links, so wait for the feed before counting tabs again.
    await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
  }

  await page.setViewportSize({ width: 320, height: 844 });
  const longMessage = "A long note for neighbors:\n" + "https://example.test/" + "very-long-unbroken-path/".repeat(6);
  await send(page, longMessage);
  const sheet = await openActions(page, longMessage);
  await sheet.getByRole("button", { name: "Pin for everyone" }).click();
  await expect(page.locator(".chat-pin-preview")).toBeVisible();
  const phone = await Promise.all([
    page.locator(".chat-pins summary").boundingBox(), page.locator(".chat-panel").boundingBox(),
    page.getByLabel("Message", { exact: true }).boundingBox(), page.getByRole("button", { name: "Send", exact: true }).boundingBox(),
  ]);
  const [strip, panel, field, sendButton] = phone;
  if (!strip || !panel || !field || !sendButton) throw new Error("Expected phone chat geometry");
  expect(strip.height).toBe(44);
  expect(panel.x).toBe(0);
  expect(panel.width).toBe(320);
  expect(sendButton.x).toBeGreaterThanOrEqual(field.x + field.width);
  expect(Math.abs(sendButton.y + sendButton.height - (field.y + field.height))).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 1024, height: 768 });
  const pinSummary = page.locator(".chat-pins summary");
  const newMessage = page.getByRole("link", { name: "New message", exact: true });
  const searchLink = page.getByRole("link", { name: "Search Messages", exact: true });
  const chatHeading = page.getByRole("heading", { name: "Community Chat", exact: true });
  // The desktop header replaces the phone's after the resize, with its own search link, and a box is read only once.
  const desktopSearch = page.locator(".chat-search-link");
  await expect(desktopSearch).toBeVisible();
  await expect(searchLink).toHaveCount(1);
  for (const part of [chatHeading, pinSummary, searchLink]) await expect(part).toBeVisible();
  const [heading, desktopStrip, search] = await Promise.all([
    chatHeading.boundingBox(),
    pinSummary.boundingBox(), searchLink.boundingBox(),
  ]);
  if (!heading || !desktopStrip || !search) throw new Error("Expected desktop header geometry");
  const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
  expect(Math.abs(middle(heading) - middle(search))).toBeLessThanOrEqual(2);
  expect(Math.abs(middle(desktopStrip) - middle(search))).toBeLessThanOrEqual(2);
  await expect(newMessage).toBeVisible();
  await pinSummary.press("Tab");
  await expectUnclippedFocusRing(newMessage, ".chat-panel");
  await page.keyboard.press("Tab");
  await expectUnclippedFocusRing(searchLink, ".chat-panel");
  await pinSummary.click();
  const [content, desktopPanel, openSearch] = await Promise.all([
    page.locator(".chat-pins-content").boundingBox(), page.locator(".chat-panel").boundingBox(), searchLink.boundingBox(),
  ]);
  if (!content || !desktopPanel || !openSearch) throw new Error("Expected open pins geometry");
  expect(content.y).toBeGreaterThanOrEqual(openSearch.y + openSearch.height - 1);
  expect(content.width).toBeGreaterThan(desktopPanel.width * 0.9);
  await pinSummary.click();
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(desktopSearch).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Community mobile" })).toBeVisible();
  await pinSummary.click();
  await expect(page.locator(".chat-pin-preview")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await waitForRouteToSettle(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const composer = await page.getByRole("button", { name: "Send", exact: true }).boundingBox();
  const bottomNav = await page.getByRole("navigation", { name: "Community mobile" }).boundingBox();
  if (!composer || !bottomNav) throw new Error("Expected composer above mobile navigation");
  expect(composer.y + composer.height).toBeLessThanOrEqual(bottomNav.y);

  await searchLink.click();
  await page.getByLabel("Search messages", { exact: true }).fill("long note");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const resultLink = page.getByRole("region", { name: "Search results" }).getByRole("link", { name: "View in conversation" });
  await expect(resultLink).toBeVisible();
  await waitForRouteToSettle(page);
  await resultLink.evaluate((element) => element.scrollIntoView({ block: "center" }));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect.poll(async () => {
    const [resultBox, navBox] = await Promise.all([resultLink.boundingBox(), page.getByRole("navigation", { name: "Community mobile" }).boundingBox()]);
    if (!resultBox || !navBox) throw new Error("Expected result link above mobile navigation");
    return resultBox.y + resultBox.height - navBox.y;
  }).toBeLessThanOrEqual(0);

  await page.setViewportSize({ width: 1024, height: 768 });
  const card = await page.locator(".chat-search-panel").boundingBox();
  const input = await page.getByLabel("Search messages", { exact: true }).boundingBox();
  if (!card || !input) throw new Error("Expected desktop search card and input");
  expect(input.x - card.x).toBeGreaterThanOrEqual(19);
  expect(input.width).toBeGreaterThanOrEqual(card.width * 0.6);
});

test("members share a Meetup and see live status and reaction changes", async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const context = await browser.newContext({ timezoneId: "Asia/Tokyo", viewport: { width: 320, height: 844 } });
  const releaseReplyControls = Promise.withResolvers<void>();
  try {
    const member = await context.newPage();
    await member.route(/\/shared-meetup-reply(?:\.tsx|-)/, async (route) => {
      await releaseReplyControls.promise;
      await route.continue();
    });
    const email = "chat-meetup-reader@example.test";
    const communityName = "Chat Meetup Garden";
    const title = "Neighborhood garden planning and seed exchange";
    await signUp(page, "chat-meetup-owner@example.test");
    await createCommunity(page, communityName, "Garden owner");
    const invitation = await invite(page, email);
    await signUp(member, email, new URL(invitation).pathname);
    await join(member, communityName, "Garden member");
    await openChat(member);
    const community = await currentCommunity(page);
    const base = `/api/communities/${community.id}/meetups`;
    const headers = () => ({ origin: new URL(page.url()).origin, "idempotency-key": randomUUID() });
    const created = await page.request.post(base, { headers: headers(), data: {
      title, localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
      durationMinutes: 60, mode: "in-person", location: "Garden gate",
    } });
    expect(created.status()).toBe(201);
    const { id } = meetupWriteResultSchema.parse(await created.json());
    const meetupUrl = `/c/${community.slug}/meetups/${id}`;
    await page.goto(meetupUrl);
    const share = page.getByRole("button", { name: "Share in Community Chat", exact: true });
    await share.click();
    await expect(page.getByLabel("Message (optional)", { exact: true })).toBeFocused();
    await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
    const send = page.getByRole("button", { name: "Send", exact: true });
    const mobileNav = page.getByRole("navigation", { name: "Community mobile" });
    const [sendBox, navBox] = await Promise.all([send.boundingBox(), mobileNav.boundingBox()]);
    if (!sendBox || !navBox) throw new Error("Expected Send and the fixed mobile navigation to be present");
    expect(sendBox.y + sendBox.height).toBeLessThanOrEqual(navBox.y);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.getByRole("button", { name: "Remove attachment", exact: true }).click();
    await expect(send).toBeDisabled();
    await expect(member.getByRole("link", { name: title, exact: true })).toHaveCount(0);
    await page.goto(meetupUrl);
    await share.click();
    await send.click();

    const chatUrl = `/api/communities/${community.id}/chat/community/messages`;
    expect((await page.request.post(chatUrl, { headers: headers(), data: { meetupId: id, body: "A second share" } })).status()).toBe(201);
    const cardLinks = member.getByRole("link", { name: title, exact: true });
    await expect(cardLinks).toHaveCount(2);
    const cardLink = cardLinks.first();
    const memberRows = member.getByRole("article").filter({ has: cardLinks });
    const memberRow = memberRows.first();
    const secondCard = memberRows.last().locator(".chat-card");
    await expect(cardLink).toHaveAttribute("href", meetupUrl);
    await expect(memberRow.locator(".chat-card time")).toContainText(/Jan 16.*5:00/);
    await expect(memberRow).not.toContainText(/Asia\/Tokyo|GMT/);
    await expect(memberRow.getByText("Proposed", { exact: true })).toBeVisible();
    const card = memberRow.locator(".chat-card");
    await card.scrollIntoViewIfNeeded();
    await expect(card.getByRole("status").filter({ hasText: "Loading reply controls" })).toBeVisible();
    const loading = await card.boundingBox();
    releaseReplyControls.resolve();
    const yes = card.getByRole("button", { name: "Yes", exact: true });
    await expect(yes).toHaveClass(/button--secondary/);
    await expect.poll(() => card.boundingBox()).toEqual(loading);
    await yes.scrollIntoViewIfNeeded();
    const before = await card.boundingBox();
    await yes.click();
    await expect(card.getByText("You’re going", { exact: true })).toBeVisible();
    await expect(secondCard.getByText("You’re going", { exact: true })).toBeVisible();
    await expect.poll(() => card.boundingBox()).toEqual(before);
    const change = card.getByRole("button", { name: "Change", exact: true });
    await expect(card.locator(".reply")).not.toHaveAttribute("data-settling", "");
    await change.scrollIntoViewIfNeeded();
    const beforeChange = await card.boundingBox();
    await change.click();
    const editReply = member.getByRole("dialog", { name: "Change Your Reply" });
    await waitForAnimations(editReply);
    await expect(editReply.getByText("Saved reply: Yes", { exact: true })).toBeVisible();
    await expect.poll(() => card.boundingBox()).toEqual(beforeChange);
    await editReply.getByRole("button", { name: "No", exact: true }).click();
    const reason = member.getByRole("dialog", { name: "Can’t Go" });
    await waitForAnimations(reason);
    await reason.getByRole("button", { name: "The time doesn’t work" }).click();
    await expect(reason).toBeHidden();
    await expect(card.getByText("You can’t go", { exact: true })).toBeVisible();
    await expect(secondCard.getByText("You can’t go", { exact: true })).toBeVisible();
    await expect.poll(() => card.boundingBox()).toEqual(beforeChange);
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await change.click();
    await waitForAnimations(editReply);
    await editReply.getByRole("button", { name: "Remove my reply" }).click();
    await expect(editReply).toBeHidden();
    await expect(card.getByText("Can you make it?", { exact: true })).toBeFocused();
    await card.getByRole("button", { name: "Maybe", exact: true }).click();
    await expect(secondCard.getByText("You said maybe", { exact: true })).toBeVisible();
    const { sheet: reactionSheet } = await openMessageActions(memberRow);
    await reactionSheet.getByRole("button", { name: "Celebrate", exact: true }).click();
    const ownChip = memberRow.getByRole("button", { name: "Celebrate, 1 reaction" });
    await expect(ownChip).toHaveAttribute("aria-pressed", "true");
    const ownerRow = page.getByRole("article").filter({ has: page.getByRole("link", { name: title, exact: true }) }).first();
    await expect(ownerRow.getByText("Organizing", { exact: true })).toBeVisible();
    await expect(ownerRow.getByText("You said maybe", { exact: true })).toHaveCount(0);
    const anotherChip = ownerRow.getByRole("button", { name: "Celebrate, 1 reaction" });
    await expect(anotherChip).toHaveAttribute("aria-pressed", "false");
    await ownChip.press("Enter");
    await expect(memberRow.getByRole("button", { name: "Message actions", exact: true })).toBeFocused();
    await expect(anotherChip).toHaveCount(0);
    const { sheet: laughSheet } = await openMessageActions(memberRow);
    await laughSheet.getByRole("button", { name: "Laugh", exact: true }).click();
    await expect(memberRow.getByRole("button", { name: "Laugh, 1 reaction" })).toHaveAttribute("aria-pressed", "true");
    await expect(ownerRow.getByRole("button", { name: "Laugh, 1 reaction" })).toHaveAttribute("aria-pressed", "false");

    expect((await page.request.post(base + "/" + id + "/confirm", { headers: headers(), data: { expectedVersion: 1 } })).status()).toBe(200);
    await expect(memberRow.getByText("Confirmed", { exact: true })).toBeVisible();
    await change.focus();
    expect((await page.request.post(base + "/" + id + "/cancel", { headers: headers(), data: { expectedVersion: 2 } })).status()).toBe(200);
    await expect(memberRow.getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(cardLink).toBeFocused();
    await cardLink.click();
    await expect(member.getByRole("heading", { name: title, exact: true })).toBeVisible();
  } finally {
    releaseReplyControls.resolve();
    await context.close();
  }
});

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
    const community = await currentCommunity(page);

    await openChat(page);
    await expectChatLayout(page, "left");
    await send(page, "The welcome table opens at nine.");
    const chatPath = new URL(page.url()).pathname;

    await page.getByRole("link", { name: "Admin", exact: true }).click();
    await page.getByRole("link", { name: "Members & Invitations", exact: true }).click();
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
    await expect(member.getByRole("separator", { name: "New messages", exact: true })).toHaveCount(0);
    await openChat(page);

    // Only messages created after membership begins contribute to this member's unread resume.
    await member.getByRole("link", { name: "Meetups", exact: true }).click();
    // Chat stays mounted, and marks live messages read, until the next page has loaded.
    await expect(member.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
    await send(page, "Please bring a mug if you have one.");
    const unreadSnapshot = chatPageSchema.parse(await (await member.request.get(
      `/api/communities/${community.id}/chat/community/messages`,
    )).json());
    const firstUnread = unreadSnapshot.items.find(item => item.body === "Please bring a mug if you have one.");
    if (!firstUnread) throw new Error("Expected the post-join unread message");
    expect(unreadSnapshot.unreadCount).toBe(1);
    expect(unreadSnapshot.firstUnreadSequence).toBe(firstUnread.sequence);
    await openChat(member);
    await expect(member.getByRole("separator", { name: "New messages", exact: true })).toBeVisible();
    await expect(message(member, "Please bring a mug if you have one.")).toBeVisible();

    // A member send reaches the owner's already-open timeline without a reload.
    await send(member, "I can bring soup.");
    const ownerCopy = message(page, "I can bring soup.");
    await expect(ownerCopy).toBeVisible();
    await expect(ownerCopy.getByText("Garden member", { exact: true })).toBeVisible();
    const ownerSheet = await openActions(page, "I can bring soup.");
    await expect(ownerCopy.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await expect(ownerSheet.getByRole("button", { name: "Report", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ownerSheet).toBeHidden();

    const memberSheet = await openActions(member, "I can bring soup.");
    await memberSheet.getByRole("button", { name: "Edit", exact: true }).click();
    await member.getByLabel("Edit message", { exact: true }).fill("I can bring tomato soup.");
    await member.getByRole("button", { name: "Save changes", exact: true }).click();
    const editedMemberMessage = message(member, "I can bring tomato soup.");
    await expect(editedMemberMessage).toContainText("Edited");
    await expect(message(page, "I can bring tomato soup.")).toBeVisible();

    const replySheet = await openActions(page, "I can bring tomato soup.");
    await replySheet.getByRole("button", { name: "Reply", exact: true }).click();
    await send(page, "That will be perfect.");
    const quotedReply = message(page, "That will be perfect.");
    await expect(quotedReply.getByText("I can bring tomato soup.", { exact: true })).toBeVisible();
    await expect(quotedReply.getByText("Edited", { exact: true })).toBeVisible();

    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(page.url()).origin });
    const copySheet = await openActions(page, "That will be perfect.");
    await copySheet.getByRole("button", { name: "Copy link", exact: true }).click();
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
    const removeSheet = await openActions(page, "I can bring tomato soup.");
    await removeSheet.getByRole("button", { name: "Remove", exact: true }).click();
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

    // The live update would settle the message by itself, so it waits until the member has pressed Retry.
    const retried = Promise.withResolvers<void>();
    await member.route(/\/changes\?/, async (route) => { await retried.promise; await route.continue(); });
    const firstAttempt = "Please send this only once.";
    const laterDraft = "This newer draft must stay in the composer.";
    await member.getByLabel("Message", { exact: true }).fill(firstAttempt);
    const sendAttempt = member.getByRole("button", { name: "Send", exact: true }).click();
    await responseHeld;
    await member.getByLabel("Message", { exact: true }).fill(laterDraft);
    releaseResponse?.();
    await sendAttempt;

    const failed = message(member, firstAttempt);
    await expect(failed.getByText("This may not have been sent.", { exact: true })).toBeVisible();
    await expect(member.getByLabel("Message", { exact: true })).toHaveValue(laterDraft);
    await failed.getByRole("button", { name: "Retry", exact: true }).click();
    retried.resolve();
    await expect(message(member, firstAttempt)).toHaveCount(1);
    await expect(message(member, firstAttempt).getByText("This may not have been sent.", { exact: true })).toHaveCount(0);
    await expect(member.getByLabel("Message", { exact: true })).toHaveValue(laterDraft);
    await expect(message(page, firstAttempt)).toHaveCount(1);

    for (let index = 1; index <= 12; index++) {
      await send(page, `History message ${String(index).padStart(2, "0")}`);
    }
    await expect(message(member, "History message 12")).toBeVisible();
    const timeline = member.getByRole("feed", { name: "Chat messages" });
    // New messages scroll into view smoothly while the member follows; let that finish before they scroll away.
    await expect.poll(() => timeline.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThanOrEqual(2);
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
    await expect(member.getByRole("button", { name: "Jump to bottom", exact: true })).toBeVisible();
    const afterTop = await timeline.evaluate(element => element.scrollTop);
    expect(Math.abs(afterTop - before.top)).toBeLessThanOrEqual(2);
  } finally {
    await memberContext.close();
  }
});

test("search opens both feeds in context and pins update for another member", async ({ page, browser }) => {
  test.setTimeout(75_000);
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const member = await memberContext.newPage();
    const name = "Finding Chat Garden";
    const email = "chat-finding-member@example.test";
    await signUp(page, "chat-finding-owner@example.test");
    await createCommunity(page, name, "Search owner");
    const invitation = await invite(page, email);
    await signUp(member, email, new URL(invitation).pathname);
    await join(member, name, "Search member");
    await openChat(page);
    await openChat(member);
    await send(page, "The library key is in the blue box.");
    await page.getByRole("link", { name: "Announcements", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();
    await send(page, "Library hours begin at noon.");

    await member.getByRole("link", { name: "Search Messages" }).click();
    await expect(member.getByRole("heading", { name: "Search Messages" })).toBeVisible();
    await member.getByLabel("Search messages", { exact: true }).fill("library");
    await member.getByRole("button", { name: "Search", exact: true }).press("Enter");
    const results = member.getByRole("region", { name: "Search results" });
    await expect(results.getByRole("article")).toHaveCount(2);
    await expect(results).toContainText("Community Chat");
    await expect(results).toContainText("Announcements");
    await results.getByRole("article").filter({ hasText: "Library hours" }).getByRole("link", { name: "View in conversation" }).click();
    await expect(member.getByTestId("chat-context")).toBeVisible();
    await expect(message(member, "Library hours begin at noon.")).toBeVisible();
    await expect(member.getByLabel("Message", { exact: true })).toHaveCount(0);
    await member.getByRole("link", { name: "Return to chat" }).click();
    await expect(member.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();

    const ownerRow = message(page, "Library hours begin at noon.");
    await (await openActions(page, "Library hours begin at noon.")).getByRole("button", { name: "Pin for everyone" }).click();
    const reopened = await openActions(page, "Library hours begin at noon.");
    await expect(reopened.getByRole("button", { name: "Unpin for everyone" })).toBeVisible();
    await page.keyboard.press("Escape");
    const memberPins = member.locator(".chat-pins");
    await expect(memberPins.getByText("Pinned Messages", { exact: true })).toBeVisible();
    await memberPins.locator("summary").press("Enter");
    await expect(memberPins.getByText("Library hours begin at noon.")).toBeVisible();
    await expect(memberPins.getByRole("link", { name: "View in conversation" })).toBeVisible();
    const memberSheet = await openActions(member, "Library hours begin at noon.");
    await expect(memberSheet.getByRole("button", { name: "Pin for everyone" })).toHaveCount(0);
    await member.keyboard.press("Escape");
    await expect(memberSheet).toBeHidden();
    await member.getByRole("link", { name: "Community Chat", exact: true }).click();
    await expect(member.getByRole("button", { name: "Send", exact: true })).toBeInViewport();
    await member.getByRole("link", { name: "Announcements", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();

    await (await openActions(page, "Library hours begin at noon.")).getByRole("button", { name: "Unpin for everyone" }).click();
    // With no pins left the strip goes away entirely.
    await expect(memberPins).toHaveCount(0);
    await (await openActions(page, "Library hours begin at noon.")).getByRole("button", { name: "Pin for everyone" }).click();
    await member.locator(".chat-pins summary").press("Enter");
    await expect(memberPins.getByText("Library hours begin at noon.")).toBeVisible();
    await member.getByRole("link", { name: "Search Messages" }).click();
    await expect(member.getByRole("heading", { name: "Search Messages" })).toBeVisible();
    await member.getByLabel("Search messages", { exact: true }).fill("library");
    await member.getByRole("button", { name: "Search", exact: true }).click();
    await expect(member.getByRole("region", { name: "Search results" }).getByRole("article")).toHaveCount(2);
    await (await openActions(page, "Library hours begin at noon.")).getByRole("button", { name: "Remove", exact: true }).click();
    await ownerRow.getByRole("button", { name: "Remove message", exact: true }).click();
    await expect(member.getByRole("region", { name: "Search results" }).getByRole("article")).toHaveCount(1);
    await member.getByRole("link", { name: "Announcements", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();
    await expect(member.locator(".chat-pins")).toHaveCount(0);
    await member.getByRole("link", { name: "Search Messages" }).click();
    await expect(member.getByRole("heading", { name: "Search Messages" })).toBeVisible();
    await member.getByLabel("Search messages", { exact: true }).fill("not-present-anywhere");
    await member.getByRole("button", { name: "Search", exact: true }).click();
    await expect(member.getByText("No messages found.")).toBeVisible();
    await expect(member.getByRole("navigation", { name: "Community mobile" })).toBeVisible();
  } finally { await memberContext.close(); }
});

const listBody = "3. Third\n4. Fourth\n\n- Chips";

/** The site reset removes list markers, so message text has to restore them, with room for a number such as "10.". */
async function expectListMarkers(text: Locator) {
  const numbered = text.locator("ol");
  await expect(numbered).toHaveCSS("list-style-type", "decimal");
  await expect(numbered).toHaveAttribute("start", "3");
  await expect(text.locator("ul")).toHaveCSS("list-style-type", "disc");
  const { indent, marker } = await numbered.evaluate((list) => {
    const context = document.createElement("canvas").getContext("2d");
    if (!context) throw new Error("Expected a canvas");
    const style = getComputedStyle(list);
    context.font = style.fontSize + " " + style.fontFamily;
    return { indent: parseFloat(style.paddingInlineStart), marker: context.measureText("10. ").width };
  });
  expect(indent).toBeGreaterThanOrEqual(marker);
}

test("Markdown renders in Chat and Discussions while quotes and search results stay plain text", async ({ page }) => {
  await signUp(page, "chat-formatting-owner@example.test");
  await createCommunity(page, "Formatting Garden", "Format owner");
  await openChat(page);
  await page.getByLabel("Message", { exact: true }).fill("**Bold** and _soft_ with https://example.com and [bad](javascript:alert(1))");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const formatted = page.getByRole("article").filter({ has: page.locator(".message-text strong") });
  await expect(formatted.locator("strong")).toHaveText("Bold");
  await expect(formatted.locator("em")).toHaveText("soft");
  const link = formatted.getByRole("link", { name: "https://example.com" });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow");
  await expect(formatted.getByRole("link")).toHaveCount(1);
  await expect(formatted.locator(".message-text")).toContainText("bad");
  const timestamp = formatted.locator("time");
  await expect(timestamp).toHaveCSS("font-size", "12px");
  await expect(timestamp).toHaveCSS("font-weight", "400");
  await expect(timestamp).toHaveCSS("font-variant-numeric", "tabular-nums");
  await expect(formatted.locator(".message-text")).toHaveCSS("font-size", "16px");
  const divider = page.getByRole("separator", { name: "Today", exact: true });
  await expect(divider).toHaveCSS("font-size", "12px");
  await expect(divider).toHaveCSS("font-weight", "600");

  await (await openMessageActions(formatted)).sheet.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(page.locator(".chat-replying")).toContainText("Replying to Format owner: Bold and soft with https://example.com and bad");
  await send(page, "Noted.");
  const quote = message(page, "Noted.").locator(".chat-quote");
  await expect(quote).toContainText("Bold and soft with https://example.com and bad");
  await expect(quote).not.toContainText("*");
  await expect(quote.getByText("Bold and soft with https://example.com and bad")).toHaveCSS("line-height", "18.2px");
  expect((await quote.getByRole("link").boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await page.getByLabel("Message", { exact: true }).fill(listBody);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".chat-outbound")).toHaveCount(0);
  await expectListMarkers(page.getByRole("article").filter({ hasText: "Fourth" }).locator(".message-text"));

  await page.getByRole("link", { name: "Search Messages" }).click();
  await page.getByLabel("Search messages", { exact: true }).fill("bold");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const result = page.getByRole("region", { name: "Search results" }).getByRole("article");
  await expect(result).toHaveCount(1);
  await expect(result).toContainText("Bold and soft with https://example.com and bad");
  await expect(result).not.toContainText("**");

  await page.getByRole("link", { name: "Discussions", exact: true }).click();
  await post(page, "Formatting check", "Plain **start** of a topic");
  await expect(page.locator(".message-text strong")).toHaveText("start");
  await page.getByLabel("Reply to this discussion").fill("A _soft_ reply");
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(page.getByText("Reply posted.", { exact: true })).toBeVisible();
  await expect(page.locator(".reply-list .message-text em")).toHaveText("soft");
  await page.getByLabel("Reply to this discussion").fill(listBody);
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  const listed = page.locator(".reply-list .message-text").filter({ hasText: "Fourth" });
  await expect(listed).toBeVisible();
  // A fresh load of the topic, without visiting Chat first, has the same styles.
  await page.reload();
  await expectListMarkers(listed);
});

test("touch tablets fill the shell edge to edge and dock Chat without changing desktop", async ({ page, browser }) => {
  const tabletContext = await browser.newContext({ viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true });
  try {
    const tablet = await tabletContext.newPage();
    await signUp(tablet, "chat-tablet-owner@example.test");
    await createCommunity(tablet, "Tablet Garden", "Tablet owner");

    // Touch tablet portrait & landscape: scaled 18px base, single-row top tabs, full-bleed shell, flush Chat split view.
    for (const viewport of [{ width: 820, height: 1180 }, { width: 1180, height: 820 }]) {
      await tablet.setViewportSize(viewport);
      await tablet.getByRole("link", { name: "Home", exact: true }).click();
      await expect(tablet.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
      expect(await tablet.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe("18px");
      const homeShell = await tablet.locator(".shell").boundingBox();
      const homeBrand = await tablet.getByRole("banner").getByRole("link", { name: "folkstead", exact: true }).boundingBox();
      const homeNavLinks = await tablet.getByRole("navigation", { name: "Community", exact: true }).getByRole("link").all();
      const homeNavBoxes = await Promise.all(homeNavLinks.map((link) => link.boundingBox()));
      const homeNav = homeNavBoxes[0];
      if (!homeShell || !homeBrand || !homeNav) throw new Error("Expected tablet Home geometry");
      expect(homeShell.x).toBe(0);
      expect(homeShell.width).toBe(viewport.width);
      expect(new Set(homeNavBoxes.map((box) => box?.y)).size).toBe(1);

      await openChat(tablet);
      const chatShell = await tablet.locator(".shell").boundingBox();
      const chatBrand = await tablet.getByRole("banner").getByRole("link", { name: "folkstead", exact: true }).boundingBox();
      const chatNav = await tablet.getByRole("navigation", { name: "Community", exact: true }).getByRole("link", { name: "Home", exact: true }).boundingBox();
      const feeds = await tablet.getByRole("navigation", { name: "Chat feeds" }).boundingBox();
      const panel = await tablet.locator(".chat-panel").boundingBox();
      if (!chatShell || !chatBrand || !chatNav || !feeds || !panel) throw new Error("Expected tablet Chat geometry");
      expect(chatShell.x).toBe(0);
      expect(chatShell.width).toBe(viewport.width);
      expect(Math.abs(chatBrand.x - homeBrand.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(chatNav.x - homeNav.x)).toBeLessThanOrEqual(1);
      expect(feeds.x).toBe(0);
      expect(Math.abs(feeds.x + feeds.width - panel.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(panel.x + panel.width - viewport.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(panel.y + panel.height - viewport.height)).toBeLessThanOrEqual(1);
      expect(await tablet.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    }

    await send(tablet, "Checking tablet landscape bubble measure.");
    const sent = message(tablet, "Checking tablet landscape bubble measure.");
    const bubble = await sent.boundingBox();
    if (!bubble) throw new Error("Expected a tablet chat bubble");
    expect(bubble.width).toBeLessThanOrEqual(42 * 18 + 1);
  } finally {
    await tabletContext.close();
  }

  // Desktop at the same 1180x820 viewport keeps the 16px base, centered 960px shell, and carded Chat panel.
  await page.setViewportSize({ width: 1180, height: 820 });
  await signUp(page, "chat-desktop-width@example.test");
  await createCommunity(page, "Desktop Width Garden", "Desktop owner");
  await openChat(page);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe("16px");
  const desktopShell = await page.locator(".shell").boundingBox();
  const desktopPanel = await page.locator(".chat-panel").boundingBox();
  if (!desktopShell || !desktopPanel) throw new Error("Expected desktop Chat geometry");
  expect(desktopShell.width).toBe(960);
  expect(desktopShell.x).toBeGreaterThan(0);
  expect(desktopPanel.x + desktopPanel.width).toBeLessThan(1180);
  expect(desktopPanel.y + desktopPanel.height).toBeLessThan(820);
});
