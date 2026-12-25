import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { memberAccessListSchema } from "#members/contracts";
import { createCommunity, invite, join, openMessageActions, post, signUp } from "./fixtures.js";

const longTitle = "Planning the long garden discussion ".repeat(4).slice(0, 119) + "!";
const longTopic = "How should we plan the garden? ".repeat(10).trim();
const longReply = "I can bring seedlings and help label the seed packets. ".repeat(6).trim();

async function openChat(page: Page) {
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Chat", exact: true })).toBeVisible();
}

function shareRow(page: Page, title: string) {
  return page.getByRole("article").filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

function composerStatus(page: Page) {
  return page.locator(".chat-composer [role='status'].sr-only");
}

async function phoneMember(browser: { newContext: (options: object) => Promise<BrowserContext> }) {
  return browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
}

async function scenario(page: Page, member: Page, label: string, title = longTitle, body = "How should we plan the garden?") {
  const community = "Share " + label;
  const memberEmail = `share-${label.toLowerCase()}-member@example.test`;
  await signUp(page, `share-${label.toLowerCase()}-owner@example.test`);
  await createCommunity(page, community, label + " owner");
  const invitation = await invite(page, memberEmail);
  await signUp(member, memberEmail, new URL(invitation).pathname);
  await join(member, community, label + " member");
  await post(page, title, body);
  return { community, topicUrl: new URL(page.url()).pathname };
}

async function expectFullPost(post: Locator, content: string, excerptHeight: number) {
  await expect(post).toHaveText(content);
  await expect(post).toHaveCSS("font-size", "16px");
  await expect(post).toHaveCSS("-webkit-line-clamp", "none");
  const { clientHeight, scrollHeight } = await post.evaluate(element => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight }));
  expect(clientHeight).toBeGreaterThan(excerptHeight);
  expect(scrollHeight).toBe(clientHeight);
}

test("two sessions share a discussion, open it from Chat, and reply", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const context = await phoneMember(browser);
  try {
    const member = await context.newPage();
    const { topicUrl } = await scenario(page, member, "Alpha", longTitle, longTopic);
    await openChat(member);

    const share = page.getByRole("button", { name: "Share in Community Chat", exact: true });
    await share.focus();
    await share.press("Enter");
    await expect(page.getByLabel("Message (optional)", { exact: true })).toBeFocused();
    await expect(page.getByRole("link", { name: longTitle, exact: true })).toBeVisible();
    await expect(composerStatus(page)).toContainText("Discussion attached");
    await page.getByRole("button", { name: "Remove attachment", exact: true }).click();
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
    await expect(member.getByRole("link", { name: longTitle, exact: true })).toHaveCount(0);

    await page.getByRole("link", { name: "Discussions", exact: true }).click();
    const heading = page.getByRole("heading", { name: longTitle, exact: true });
    const discussion = page.getByRole("article").filter({ has: heading });
    const excerpt = discussion.getByText(longTopic, { exact: true });
    await expect(excerpt).toHaveCSS("font-size", "16px");
    await expect(excerpt).toHaveCSS("-webkit-line-clamp", "2");
    const { clientHeight: excerptHeight, scrollHeight } = await excerpt.evaluate(element => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight }));
    expect(scrollHeight).toBeGreaterThan(excerptHeight);
    await expect(discussion).toHaveCSS("row-gap", "4px");
    await expect(discussion.getByText("Alpha owner", { exact: true })).toHaveCSS("font-weight", "400");
    const titleLink = heading.getByRole("link");
    await expect(titleLink).toHaveCSS("font-size", "17px");
    await discussion.hover();
    await expect(discussion).toHaveCSS("box-shadow", "none");
    await page.getByRole("button", { name: "Refresh", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(titleLink).toBeFocused();
    expect(await titleLink.evaluate(element => {
      const ring = getComputedStyle(element, "::after");
      return { inset: ring.inset, outline: ring.outlineStyle };
    })).toEqual({ inset: "0px", outline: "solid" });
    await titleLink.press("Enter");
    await page.getByRole("button", { name: "Share in Community Chat", exact: true }).click();
    await page.getByLabel("Message (optional)", { exact: true }).fill("Worth a read");
    await page.getByRole("button", { name: "Send", exact: true }).click();

    const link = member.getByRole("link", { name: longTitle, exact: true });
    const row = shareRow(member, longTitle);
    await expect(row.getByText("Discussion", { exact: true })).toBeVisible();
    await expect(row.getByText("Worth a read", { exact: true })).toBeVisible();
    await expect(row.getByText("Discussion", { exact: true })).toHaveCSS("font-size", "14px");
    await expect(link).toHaveCSS("font-size", "17px");
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(link).toHaveAttribute("href", topicUrl);
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    await link.focus();
    await link.press("Enter");
    await expect(member.getByRole("heading", { name: longTitle, exact: true })).toBeVisible();
    await expectFullPost(member.locator("article.post > .message-text"), longTopic, excerptHeight);
    await member.getByLabel("Reply to this discussion").fill(longReply);
    await member.getByRole("button", { name: "Reply", exact: true }).click();
    await expect(member.getByText("Reply posted.", { exact: true })).toBeVisible();
    await expect(member.getByLabel("Reply to this discussion")).toBeFocused();
    await expectFullPost(member.locator(".reply-list .post > .message-text"), longReply, excerptHeight);
    await page.goto(topicUrl);
    await expect(page.getByText(longReply, { exact: true })).toBeVisible();

    await member.getByRole("button", { name: "Share in Community Chat", exact: true }).click();
    const send = member.getByRole("button", { name: "Send", exact: true });
    const nav = member.getByRole("navigation", { name: "Community mobile" });
    await expect(member.locator(".chat-composer").getByRole("link", { name: longTitle, exact: true })).toBeVisible();
    const [sendBox, navBox] = await Promise.all([send.boundingBox(), nav.boundingBox()]);
    if (!sendBox || !navBox) throw new Error("Expected Send and the fixed mobile navigation to be present");
    expect(sendBox.y + sendBox.height).toBeLessThanOrEqual(navBox.y);
    expect(await member.evaluate(() => scrollY)).toBe(0);
  } finally {
    await context.close();
  }
});

test("a lost send response retries a discussion share once and keeps the later draft", async ({ page, browser }) => {
  const context = await phoneMember(browser);
  try {
    const member = await context.newPage();
    const title = "Retry the garden discussion";
    await scenario(page, member, "Bravo", title);
    await openChat(page);
    const nav = member.getByRole("navigation", { name: "Community mobile", exact: true });
    await nav.getByRole("link", { name: "Discussions", exact: true }).click();
    const titleLink = member.getByRole("link", { name: title, exact: true });
    const discussion = member.getByRole("article").filter({ has: titleLink });
    const excerpt = discussion.getByText("How should we plan the garden?", { exact: true });
    await excerpt.scrollIntoViewIfNeeded();
    const titleBottom = await titleLink.evaluate(link => {
      const text = document.createRange();
      text.selectNodeContents(link);
      return text.getBoundingClientRect().bottom;
    });
    const [metadataBox, excerptBox] = await Promise.all([discussion.locator(".meta").boundingBox(), excerpt.boundingBox()]);
    if (!metadataBox || !excerptBox) throw new Error("Expected the discussion metadata and excerpt");
    expect(metadataBox.y - titleBottom).toBeLessThanOrEqual(8);
    await expect(discussion.locator("time")).toHaveCSS("white-space", "nowrap");
    await member.touchscreen.tap(excerptBox.x + excerptBox.width / 2, excerptBox.y + excerptBox.height / 2);
    // The live update would settle the message by itself, so it waits until the member has pressed Retry.
    const retried = Promise.withResolvers<void>();
    await member.route(/\/changes\?/, async (route) => { await retried.promise; await route.continue(); });
    let lost = false;
    await member.route("**/api/communities/*/chat/community/messages", async (route) => {
      if (lost || route.request().method() !== "POST") { await route.continue(); return; }
      lost = true;
      const committed = await route.fetch();
      expect(committed.status()).toBe(201);
      await route.abort();
    });
    await member.getByRole("button", { name: "Share in Community Chat", exact: true }).click();
    await member.getByRole("button", { name: "Send", exact: true }).click();
    await expect(member.getByText("This may not have been sent.", { exact: true })).toBeVisible();
    await member.getByLabel("Message", { exact: true }).fill("A later draft");
    await member.getByRole("button", { name: "Retry", exact: true }).click();
    retried.resolve();
    await expect(member.getByText("This may not have been sent.", { exact: true })).toHaveCount(0);
    await expect(member.getByRole("link", { name: title, exact: true })).toHaveCount(1);
    await expect(page.getByRole("link", { name: title, exact: true })).toHaveCount(1);
    await expect(member.getByLabel("Message", { exact: true })).toHaveValue("A later draft");
  } finally {
    await context.close();
  }
});

test("a second attachment asks which one to keep and leaves the caption alone", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const context = await browser.newContext();
  try {
    const member = await context.newPage();
    const title = "Choose the garden discussion";
    const { community } = await scenario(page, member, "Charlie", title);
    const communities = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
    const row = communities.find(({ name }) => name === community);
    if (!row) throw new Error("Expected the scenario community");
    const meetupTitle = "Garden gate meetup";
    const created = await page.request.post(`/api/communities/${row.id}/meetups`, {
      headers: { origin: new URL(page.url()).origin, "idempotency-key": randomUUID() },
      data: { title: meetupTitle, localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
        durationMinutes: 60, mode: "in-person", location: "Garden gate" },
    });
    expect(created.status()).toBe(201);
    const { id } = meetupWriteResultSchema.parse(await created.json());

    await page.goto(`/c/${row.slug}/meetups/${id}`);
    await page.getByRole("button", { name: "Share in Community Chat", exact: true }).click();
    await page.getByLabel("Message (optional)", { exact: true }).fill("Both are for Saturday");
    await page.getByRole("link", { name: "Discussions", exact: true }).click();
    await page.getByRole("link", { name: title, exact: true }).click();
    await page.getByRole("button", { name: "Share in Community Chat", exact: true }).click();

    const prompt = page.getByRole("group", { name: "A message can have one attachment. Choose which to keep." });
    await expect(prompt).toBeFocused();
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
    await expect(page.getByLabel("Message (optional)", { exact: true })).toHaveValue("Both are for Saturday");
    await page.setViewportSize({ width: 390, height: 844 });
    const nav = page.getByRole("navigation", { name: "Community mobile" });
    const [field, send, navBox] = await Promise.all([
      page.getByLabel("Message (optional)", { exact: true }).boundingBox(),
      page.getByRole("button", { name: "Send", exact: true }).boundingBox(),
      nav.boundingBox(),
    ]);
    if (!field || !send || !navBox) throw new Error("Expected the composer and fixed mobile navigation");
    expect(field.y + field.height).toBeLessThanOrEqual(navBox.y);
    expect(send.y + send.height).toBeLessThanOrEqual(navBox.y);
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole("button", { name: /^Keep Meetup/ })).toBeVisible();
    await expect(prompt.getByRole("button", { name: /^Keep discussion/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const sendButton = page.getByRole("button", { name: "Send", exact: true });
    await sendButton.scrollIntoViewIfNeeded();
    const [small, bar] = await Promise.all([sendButton.boundingBox(), nav.boundingBox()]);
    if (!small || !bar) throw new Error("Expected Send and the fixed mobile navigation");
    expect(small.y + small.height).toBeLessThanOrEqual(bar.y);
    await page.setViewportSize({ width: 1280, height: 800 });

    await prompt.getByRole("button", { name: /^Keep discussion/ }).click();
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await expect(page.locator(".chat-composer").getByRole("link", { name: title, exact: true })).toBeVisible();
    await expect(page.locator(".chat-composer").getByRole("link", { name: meetupTitle, exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const shared = shareRow(page, title);
    await expect(shared.getByText("Both are for Saturday", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: meetupTitle, exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("a foreign or missing discussion is refused alike, removal hides the card, and lost access stops sharing", async ({ page, browser }) => {
  // Two accounts and two communities set up through the app: about 20 seconds alone, past 45 on a busy runner.
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const context = await browser.newContext();
  try {
    const member = await context.newPage();
    const memberEmail = "share-delta-member@example.test";
    const title = "North only discussion";
    await signUp(page, "share-delta-owner@example.test");
    await signUp(member, memberEmail);
    await createCommunity(page, "Delta North", "North owner");
    await member.goto(await invite(page, memberEmail));
    await join(member, "Delta North", "North member");
    await post(member, title, "Only North can read this.");
    const topicUrl = new URL(member.url()).pathname;
    const topicId = topicUrl.split("/").at(-1);
    if (!topicId) throw new Error("Expected a topic ID");
    await page.goto("/communities");
    await createCommunity(page, "Delta South", "South owner");
    await member.goto(await invite(page, memberEmail));
    await join(member, "Delta South", "South member");

    const rows = communitiesSchema.parse(await (await member.request.get("/api/me/communities")).json());
    const north = rows.find(({ name }) => name === "Delta North");
    const south = rows.find(({ name }) => name === "Delta South");
    if (!north || !south) throw new Error("Expected both memberships");
    const origin = new URL(member.url()).origin;
    const share = (communityId: string, threadId: string) => member.request.post(`/api/communities/${communityId}/chat/community/messages`, {
      headers: { origin, "idempotency-key": randomUUID() }, data: { threadId },
    });
    const foreign = await share(south.id, topicId);
    const missing = await share(south.id, randomUUID());
    expect(foreign.status()).toBe(404);
    expect(missing.status()).toBe(404);
    expect(await foreign.json()).toEqual(await missing.json());
    await member.goto(`/c/${south.slug}/chat`);
    // The refused share posted nothing: South Chat holds only the join notice.
    await expect(member.getByText("South member joined the community.", { exact: true })).toBeVisible();
    await expect(member.locator("article.chat-message")).toHaveCount(0);

    await page.goto(`/c/${north.slug}/chat`);
    await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
    await member.goto(topicUrl);
    await member.getByRole("button", { name: "Share in Community Chat", exact: true }).click();
    await member.getByRole("button", { name: "Send", exact: true }).click();
    await expect(shareRow(member, title)).toBeVisible();
    await expect(shareRow(page, title)).toBeVisible();
    const memberRow = shareRow(member, title);
    const { sheet } = await openMessageActions(memberRow);
    await sheet.getByRole("button", { name: "Remove", exact: true }).click();
    await memberRow.getByRole("button", { name: "Remove message", exact: true }).click();
    await expect(member.getByText("Message removed", { exact: true })).toBeVisible();
    await expect(page.getByText("Message removed", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: title, exact: true })).toHaveCount(0);

    const roster = memberAccessListSchema.parse(await (await page.request.get(`/api/communities/${north.id}/members/access`)).json());
    const access = roster.members.find(({ displayName }) => displayName === "North member");
    if (!access) throw new Error("Expected the member's access row");
    expect((await page.request.patch(`/api/communities/${north.id}/members/${access.membershipId}/access`, {
      headers: { origin, "idempotency-key": randomUUID() }, data: { status: "suspended", expectedAccessVersion: access.accessVersion },
    })).status()).toBe(200);
    expect((await share(north.id, topicId)).status()).toBe(404);
    await member.goto(`/c/${north.slug}/chat`);
    await expect(member.getByRole("heading", { name: "This page is unavailable." })).toBeVisible();
    await member.goto(topicUrl);
    await expect(member.getByRole("heading", { name: "This page is unavailable." })).toBeVisible();
    await member.goto(`/c/${south.slug}/chat`);
    await expect(member.getByRole("heading", { name: "Chat", exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});
