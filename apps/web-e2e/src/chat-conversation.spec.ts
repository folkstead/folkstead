import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Locator, Page, Route } from "@playwright/test";
import sharp from "sharp";
import { chatMessageSchema, chatPageSchema, chatPhotoUploadSchema, chatReadPositionSchema } from "../../../libs/contracts/src/chat.js";
import { communityThemes } from "../../../libs/contracts/src/community.js";
import { createCommunityWithApi, inviteWithApi, joinWithApi, openMessageActions, signUp, waitForAnimations } from "./fixtures.js";
import { contrast } from "./theme.js";

/** The API as one signed-in member sees it, for one community's Community Chat or Announcements. */
function chatApi(page: Page, communityId: string, feed = "community") {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error("Expected a Playwright baseURL");
  const base = `/api/communities/${communityId}/chat/${feed}`;
  const headers = () => ({ origin: new URL(baseURL).origin, "idempotency-key": randomUUID() });
  return {
    async say(body: string, extra: Record<string, string> = {}) {
      const response = await page.request.post(base + "/messages", { headers: headers(), data: { body, ...extra } });
      expect(response.status(), "send " + body).toBe(201);
      return chatMessageSchema.parse(await response.json());
    },
    async photo(width: number, height: number) {
      const data = await sharp({ create: { width, height, channels: 3, background: { r: 56, g: 86, b: 60 } } }).jpeg().toBuffer();
      const response = await page.request.post(base + "/photos", { headers: { ...headers(), "content-type": "image/jpeg" }, data });
      expect(response.status(), "upload a photo").toBe(201);
      return chatPhotoUploadSchema.parse(await response.json()).id;
    },
    async react(messageId: string) {
      const response = await page.request.put(`${base}/messages/${messageId}/reactions`, { headers: headers(), data: { emoji: "love", active: true, operationKey: randomUUID() } });
      expect(response.ok(), "react").toBe(true);
    },
    async readSequence() { return chatReadPositionSchema.parse(await (await page.request.get(base + "/read")).json()).sequence; },
    async window() { return chatPageSchema.parse(await (await page.request.get(base + "/messages")).json()); },
  };
}

function row(page: Page, body: string) {
  return page.getByRole("article").filter({ has: page.locator(".message-text").getByText(body, { exact: true }) });
}

const timeline = (page: Page) => page.getByRole("feed", { name: "Chat messages" });

/** Text colors on the surface each one is painted on, by name. */
function painted(message: Locator) {
  return message.evaluate((element) => {
    const surface = (from: Element | null): string => {
      for (let at = from; at; at = at.parentElement) {
        const color = getComputedStyle(at).backgroundColor;
        if (color !== "rgba(0, 0, 0, 0)") return color;
      }
      throw new Error("Expected a painted surface");
    };
    const parts = { words: ".message-text", quote: ".chat-quote p", link: ".message-text a", mention: ".message-mention", code: ".message-text code", reaction: ".chat-reaction" };
    const bubble = element.querySelector(".chat-bubble");
    if (!bubble) throw new Error("Expected a bubble");
    return {
      bubble: getComputedStyle(bubble).backgroundColor,
      text: Object.entries(parts).map(([name, selector]) => {
        const part = element.querySelector(selector);
        if (!part) throw new Error("Expected " + name);
        return { name, color: getComputedStyle(part).color, surface: surface(part) };
      }),
    };
  });
}

test("both kinds of bubble are readable in every palette and mode, and fit a 320px phone", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  try {
    const member = await context.newPage();
    await signUp(page, "bubble-owner@example.test");
    const community = await createCommunityWithApi(page, "Bubble Garden", "Olive");
    await signUp(member, "bubble-member@example.test");
    await joinWithApi(member, await inviteWithApi(page, community.id, "bubble-member@example.test"), "Birch");
    const owner = chatApi(page, community.id);
    const own = chatApi(member, community.id);
    const word = "Supercalifragilisticexpialidocious".repeat(4);
    const first = await owner.say(word);
    const body = (name: string) => `Hello @${name}, see https://example.test and \`code\``;
    const theirs = await owner.say(body("Birch"), { quoteMessageId: first.id });
    const mine = await own.say(body("Olive"), { quoteMessageId: first.id });
    for (const message of [theirs, mine]) await own.react(message.id);

    await member.goto(`/c/${community.slug}/chat`);
    const bubbles = { card: member.locator("#message-" + theirs.id), secondary: member.locator("#message-" + mine.id) };
    await expect(bubbles.secondary).toBeVisible();

    // A long unbroken word wraps inside its bubble, and nothing widens the page.
    const long = row(member, word);
    const [bubble, line] = await Promise.all([long.locator(".chat-bubble").boundingBox(), long.locator(".message-text").boundingBox()]);
    if (!bubble || !line) throw new Error("Expected the long word");
    expect(line.x + line.width).toBeLessThanOrEqual(bubble.x + bubble.width);
    expect(line.height).toBeGreaterThan(40);
    expect(await timeline(member).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    // Others sit at the start and the member's own at the end, each at most 88% of the timeline's width.
    const room = await member.locator(".chat-messages").boundingBox();
    const [left, right] = await Promise.all([bubbles.card, bubbles.secondary].map((item) => item.locator(".chat-bubble").boundingBox()));
    if (!room || !left || !right) throw new Error("Expected bubble geometry");
    expect(left.x + left.width - room.x).toBeLessThanOrEqual(room.width * 0.88 + 1);
    expect(right.width).toBeLessThanOrEqual(room.width * 0.88 + 1);
    expect(Math.abs(right.x + right.width - room.x - room.width)).toBeLessThanOrEqual(1);

    // A reaction overlaps the bubble's lower edge and keeps a 44px target under the finger.
    const reaction = bubbles.card.locator(".chat-reaction").first();
    await reaction.scrollIntoViewIfNeeded();
    const [edge, pill] = await Promise.all([bubbles.card.locator(".chat-bubble").boundingBox(), reaction.boundingBox()]);
    if (!edge || !pill) throw new Error("Expected a reaction");
    expect(pill.y).toBeLessThan(edge.y + edge.height);
    const reached = await reaction.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return [box.top - 3, box.bottom + 11].map((y) => { const hit = document.elementFromPoint(box.x + box.width / 2, y); return hit !== null && element.contains(hit); });
    });
    expect(reached, "28px pill, 4px above it and 12px below").toEqual([true, true]);

    await member.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
    for (const theme of communityThemes) for (const mode of ["light", "dark"]) {
      await member.evaluate(([palette, shade]) => {
        document.documentElement.dataset.mode = shade;
        const view = document.querySelector<HTMLElement>(".community-view");
        if (!view) throw new Error("Expected the community");
        view.dataset.theme = palette;
      }, [theme, mode] as const);
      const [card, secondary] = await Promise.all([painted(bubbles.card), painted(bubbles.secondary)]);
      expect(card.bubble, `${theme} ${mode} bubbles differ`).not.toBe(secondary.bubble);
      for (const [surface, bubbleColors] of Object.entries({ card, secondary })) for (const part of bubbleColors.text) {
        expect(contrast(part.color, part.surface), `${theme} ${mode} ${part.name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  } finally {
    await context.close();
  }
});

test("the reader's place holds while messages load, arrive, and change size around it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 740 }, isMobile: true, hasTouch: true });
  try {
    const member = await context.newPage();
    await signUp(page, "place-owner@example.test");
    const community = await createCommunityWithApi(page, "Place Garden", "Olive");
    await signUp(member, "place-member@example.test");
    await joinWithApi(member, await inviteWithApi(page, community.id, "place-member@example.test"), "Birch");
    const owner = chatApi(page, community.id);
    const reader = chatApi(member, community.id);
    const note = (index: number) => "Note " + String(index).padStart(2, "0");
    for (let index = 1; index <= 60; index++) await owner.say(note(index));
    // Birch has read as far as note 40, so Chat opens at note 41.
    const loaded = (await reader.window()).items;
    const read = loaded.find((item) => item.body === note(40));
    if (!read) throw new Error("Expected note 40");
    const { baseURL } = test.info().project.use;
    if (!baseURL) throw new Error("Expected a Playwright baseURL");
    expect((await member.request.put(`/api/communities/${community.id}/chat/community/read`, { headers: { origin: new URL(baseURL).origin }, data: { sequence: read.sequence } })).ok()).toBe(true);

    await member.goto(`/c/${community.slug}/chat`);
    await expect(member.getByRole("separator", { name: "New messages", exact: true })).toBeInViewport();
    await expect(row(member, note(41))).toBeInViewport({ ratio: 1 });
    const jump = member.getByRole("button", { name: "Jump to bottom", exact: true });
    await expect(jump).toBeVisible();
    const jumpBox = await jump.boundingBox();
    expect(jumpBox?.width).toBe(44);
    expect(jumpBox?.height).toBe(44);

    const top = async (body: string) => {
      const box = await row(member, body).locator(".message-text").boundingBox();
      if (!box) throw new Error("Expected " + body);
      return box.y;
    };
    /** Runs something that changes the timeline, waits for it to show, and checks that the words being read did not move. */
    const holds = async (what: string, body: string, change: () => Promise<void>) => {
      const before = await top(body);
      await change();
      await member.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
      expect(Math.abs(await top(body) - before), what).toBeLessThanOrEqual(1);
    };
    const firstInView = () => timeline(member).evaluate((host) => {
      const start = host.getBoundingClientRect().top;
      const words = [...host.querySelectorAll(".message-text")].find((item) => item.getBoundingClientRect().top >= start);
      if (!words?.textContent) throw new Error("Expected a message in view");
      return words.textContent;
    });

    // Earlier messages load above the reader. The oldest one loaded stops being the first of its group.
    const older = member.getByRole("button", { name: "Load earlier messages", exact: true });
    await timeline(member).evaluate((host) => { host.scrollTop = 0; });
    await expect(older).toBeInViewport();
    await holds("loading earlier messages", await firstInView(), async () => {
      await older.click();
      await expect(row(member, note(1))).toBeAttached();
    });

    // Messages arrive below while the reader is up the timeline: the place holds and the count on the button rises.
    await timeline(member).evaluate((host) => { host.scrollTop = host.scrollHeight / 2; });
    await member.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
    const reading = await firstInView();
    const progress = await reader.readSequence();
    const unread = async () => Number.parseInt(await jump.getAttribute("aria-description") ?? "0", 10);
    const waiting = await unread();
    for (const extra of [1, 2, 3]) {
      await holds(`live message ${extra}`, reading, async () => {
        await owner.say("Live " + extra);
        await expect.poll(unread).toBe(waiting + extra);
      });
    }
    expect(await reader.readSequence(), "arrivals are not read").toBe(progress);

    // A taller composer and the phone's keyboard take room from below.
    const field = member.getByLabel("Message", { exact: true });
    await holds("a growing composer", reading, async () => { await field.fill("One\nTwo\nThree\nFour\nFive"); });
    await holds("the keyboard opening", reading, async () => { await member.setViewportSize({ width: 390, height: 460 }); });
    await holds("the keyboard closing", reading, async () => { await member.setViewportSize({ width: 390, height: 740 }); });
    await expect(field).toHaveValue("One\nTwo\nThree\nFour\nFive");
    await field.fill("");

    // The button goes to the newest message, and only now is everything read.
    await jump.click();
    await expect(row(member, "Live 3")).toBeInViewport({ ratio: 1 });
    await expect(jump).toBeHidden();
    await expect.poll(() => reader.readSequence()).toBeGreaterThan(progress);

    // A photo that loads late keeps the place of what is below it.
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await member.route(/\/messages\/[^/]+\/photo/, async (route) => { await held; await route.continue(); });
    await owner.say("The view", { photoId: await owner.photo(900, 1200) });
    for (let index = 1; index <= 3; index++) await owner.say("After " + index);
    await expect(row(member, "After 3")).toBeInViewport();
    await timeline(member).evaluate((host) => { host.scrollTop -= 40; });
    await expect(jump).toBeVisible();
    await holds("a late photo", "After 2", async () => {
      release?.();
      await expect.poll(() => row(member, "The view").locator(".chat-photo img").evaluate((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0)).toBe(true);
    });
  } finally {
    await context.close();
  }
});

test("Announcements open at the newest post, keep their unread dots and the reader's place, and mark nothing read from a link", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 740 }, isMobile: true, hasTouch: true });
  try {
    const member = await context.newPage();
    const errors: string[] = [];
    member.on("pageerror", (error) => errors.push(error.message));
    await signUp(page, "board-owner@example.test");
    const community = await createCommunityWithApi(page, "Board Garden", "Olive");
    await signUp(member, "board-member@example.test");
    await joinWithApi(member, await inviteWithApi(page, community.id, "board-member@example.test"), "Birch");
    const owner = chatApi(page, community.id, "announcements");
    const reader = chatApi(member, community.id, "announcements");
    const post = (index: number) => "Post " + String(index).padStart(2, "0");
    const address = `/c/${community.slug}/chat/announcements`;
    const posts = member.getByRole("article");
    const dots = member.getByText("Unread", { exact: true });
    const earlier = member.getByRole("separator", { name: "Earlier", exact: true });
    const settled = () => member.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
    const scroll = async (to: "top" | "end") => { await timeline(member).evaluate((host, end) => { host.scrollTop = end ? host.scrollHeight : 0; }, to === "end"); await settled(); };
    const top = async (body: string) => {
      const box = await row(member, body).locator(".message-text").boundingBox();
      if (!box) throw new Error("Expected " + body);
      return box.y;
    };

    // Nothing posted yet: a member who cannot post sees who does.
    await member.goto(address);
    await expect(member.getByRole("heading", { name: "No announcements yet", exact: true })).toBeVisible();
    await expect(member.getByText("Owners, and admins they choose, post here. Everyone can react.", { exact: true })).toBeVisible();
    await expect(member.getByLabel("Message", { exact: true })).toHaveCount(0);
    await member.goto("about:blank");

    // More unread posts than one page. The newest is first, and a linked post says nothing about what was read.
    const sent = [];
    for (let index = 1; index <= 58; index++) sent.push(await owner.say(post(index)));
    const linked = sent[29];
    const newest = sent.at(-1);
    if (!linked || !newest) throw new Error("Expected the posts");
    const before = await reader.readSequence();
    await member.goto(`${address}?message=${linked.id}`);
    await expect(row(member, post(30))).toBeInViewport({ ratio: 1 });
    await expect(row(member, post(31))).toBeAttached();
    expect(await top(post(31))).toBeLessThan(await top(post(30)));
    const load = member.getByRole("button", { name: "Load newer announcements", exact: true });
    await scroll("top");
    const held = await posts.first().locator(".message-text").textContent();
    if (!held) throw new Error("Expected the newest loaded post");
    const at = await top(held);
    await load.click();
    await expect(row(member, post(58))).toBeAttached();
    await settled();
    expect(Math.abs(await top(held) - at), "newer posts load above the reader").toBeLessThanOrEqual(1);
    expect(await reader.readSequence(), "a linked post marks nothing read").toBe(before);

    // A route refresh fetches the window around the linked post again. Both ends stay loaded and the reader stays put.
    await scroll("end");
    const earliest = member.getByRole("button", { name: "Load earlier announcements", exact: true });
    await earliest.click();
    await expect(row(member, post(1))).toBeAttached();
    await settled();
    const linkedAt = await top(post(9));
    const refreshed = member.waitForResponse((response) => response.url().includes("/messages?around=" + linked.id));
    await member.evaluate(() => { window.dispatchEvent(new PopStateEvent("popstate")); });
    await (await refreshed).finished();
    await settled();
    await expect(load).toHaveCount(0);
    await expect(earliest).toHaveCount(0);
    expect(Math.abs(await top(post(9)) - linkedAt), "a refresh leaves the reader in place").toBeLessThanOrEqual(1);

    await member.goto(address);
    await expect(posts.first()).toContainText(post(58));
    await expect(posts.first()).toBeInViewport({ ratio: 1 });
    await expect(dots).toHaveCount(50);
    await expect(member.getByRole("button", { name: "Jump to newest", exact: true })).toBeHidden();
    // Seeing the newest post reads up to it, and the dots stay.
    await expect.poll(() => reader.readSequence()).toBe(newest.sequence);
    await expect(dots).toHaveCount(50);

    // Older posts load at the end, below the reader, with their dots.
    await scroll("end");
    const last = await top(post(9));
    await member.getByRole("button", { name: "Load earlier announcements", exact: true }).click();
    await expect(row(member, post(1))).toBeAttached();
    await settled();
    expect(Math.abs(await top(post(9)) - last), "older posts load below the reader").toBeLessThanOrEqual(1);
    await expect(dots).toHaveCount(58);

    // Coming back, they are read. Two new ones have dots that stay while scrolling and are gone on return.
    const away = async () => {
      await member.getByRole("link", { name: "Meetups", exact: true }).click();
      await expect(member.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
    };
    const back = async () => {
      await member.getByRole("link", { name: "Chat", exact: true }).click();
      await member.getByRole("link", { name: /^Announcements/ }).click();
      await expect(posts.first()).toBeVisible();
    };
    await away();
    await owner.say("Gate code changes");
    await owner.say("Seed swap on Sunday");
    await back();
    await expect(posts.first()).toContainText("Seed swap on Sunday");
    await expect(dots).toHaveCount(2);
    await expect(earlier).toBeInViewport();
    await scroll("end");
    await scroll("top");
    await expect(dots).toHaveCount(2);

    // A post that arrives while the reader is at the top, or further down, joins above without moving them.
    const jump = member.getByRole("button", { name: "Jump to newest", exact: true });
    const reading = await reader.readSequence();
    for (const body of ["Water is off today", "Water is back"]) {
      const at = await top("Gate code changes");
      await owner.say(body);
      await expect(row(member, body)).toBeAttached();
      await settled();
      expect(Math.abs(await top("Gate code changes") - at), body).toBeLessThanOrEqual(1);
    }
    expect(await reader.readSequence(), "a post above the screen is not read").toBe(reading);
    await expect(jump).toHaveAttribute("aria-description", "2 new messages");
    await jump.click();
    await expect(row(member, "Water is back")).toBeInViewport({ ratio: 1 });
    await expect(jump).toBeHidden();
    await expect.poll(() => reader.readSequence()).toBeGreaterThan(reading);
    await away();
    await back();
    await expect(posts.first()).toContainText("Water is back");
    await expect(dots).toHaveCount(0);
    await expect(earlier).toHaveCount(0);

    // Community Chat still opens at its newest message, at the bottom.
    const chat = chatApi(page, community.id);
    for (let index = 1; index <= 20; index++) await chat.say("Chat " + index);
    await member.goto(`/c/${community.slug}/chat`);
    await expect(posts.last()).toContainText("Chat 20");
    await expect(posts.first()).toContainText("Chat 1");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

for (const { width, height, reducedMotion } of [
  { width: 820, height: 1180, reducedMotion: "no-preference" },
  { width: 390, height: 844, reducedMotion: "reduce" },
] as const) {
  test(`a touch that opens message actions activates nothing underneath it at ${width}px`, async ({ page, browser }) => {
    await signUp(page, `sheet-release-${width}@example.test`);
    const community = await createCommunityWithApi(page, `Sheet Garden ${width}`, "Olive");
    const owner = chatApi(page, community.id);
    for (let index = 0; index < 15; index += 1) {
      await owner.say(`Message ${index}. Bring a spade, gloves and something warm to drink. Share the extra supplies at the welcome table.`);
    }
    const context = await browser.newContext({
      storageState: await page.context().storageState(), viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion,
    });
    try {
      const touchPage = await context.newPage();
      await touchPage.goto(`/c/${community.slug}/chat`);
      const rows = touchPage.locator("article.chat-message");
      const opener = rows.last().locator(".chat-message-more");
      await opener.focus();
      await opener.press("Enter");
      const sheet = touchPage.getByRole("dialog", { name: "Message Actions", exact: true });
      const edit = sheet.getByRole("button", { name: "Edit", exact: true });
      await expect(edit).toBeVisible();
      const hitBox = await edit.boundingBox();
      if (!hitBox) throw new Error("Expected the Edit action");
      await touchPage.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      const hit = await touchPage.locator(".chat-bubble").evaluateAll((bubbles, box) => {
        for (const bubble of bubbles) {
          const rect = bubble.getBoundingClientRect();
          const left = Math.max(rect.left, box.x);
          const right = Math.min(rect.right, box.x + box.width);
          const top = Math.max(rect.top, box.y);
          const bottom = Math.min(rect.bottom, box.y + box.height);
          if (right - left < 8 || bottom - top < 8) continue;
          const x = (left + right) / 2;
          const y = (top + bottom) / 2;
          const row = bubble.closest("article");
          if (row && document.elementFromPoint(x, y)?.closest(".chat-bubble") === bubble) return { x, y, id: row.id };
        }
        return null;
      }, hitBox);
      if (!hit) throw new Error("Expected a message directly beneath Edit");

      const cdp = await context.newCDPSession(touchPage);
      const row = touchPage.locator("#" + hit.id);
      const editor = row.getByRole("textbox", { name: "Edit message" });
      for (const hold of [false, true]) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: hit.x, y: hit.y }] });
        if (hold) await expect(row.getByRole("dialog", { name: "Message Actions" })).toBeVisible();
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expect(row.getByRole("dialog", { name: "Message Actions" })).toBeVisible();
        await expect(touchPage.locator("dialog[open]")).toHaveCount(1);
        await expect(editor).toHaveCount(0);
        await edit.tap();
        await expect(editor).toBeFocused();
        await row.getByRole("button", { name: "Cancel", exact: true }).tap();
        await expect(editor).toHaveCount(0);
      }
    } finally {
      await context.close();
    }
  });
}

test("tapping or holding a message on a 320px phone opens its actions once and keeps the reading position", async ({ page, browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, permissions: ["clipboard-read", "clipboard-write"] });
  try {
    const member = await context.newPage();
    await signUp(page, "hold-owner@example.test");
    const community = await createCommunityWithApi(page, "Hold Garden", "Olive");
    await signUp(member, "hold-member@example.test");
    await joinWithApi(member, await inviteWithApi(page, community.id, "hold-member@example.test"), "Birch");
    const owner = chatApi(page, community.id);
    const words = "**Bring** a spade, gloves and something warm to drink";
    const original = await owner.say(words);
    await member.goto(`/c/${community.slug}/chat`);
    const held = member.getByRole("article").filter({ hasText: "a spade" });
    const body = held.locator(".message-text");
    const box = await body.boundingBox();
    if (!box) throw new Error("Expected the message");
    const touch = await context.newCDPSession(member);
    const sheet = held.getByRole("dialog", { name: "Message Actions", exact: true });
    const timeline = member.locator(".chat-timeline");
    const readingPosition = await timeline.evaluate((element) => element.scrollTop);
    await body.tap();
    await expect(sheet).toBeVisible();
    await expect(member.locator("dialog[open]")).toHaveCount(1);
    await sheet.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(sheet).toBeHidden();
    await expect(held).toBeFocused();
    expect(await timeline.evaluate((element) => element.scrollTop)).toBe(readingPosition);
    const hold = async () => {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 20, y: box.y + box.height / 2 }] });
      await expect(sheet).toBeVisible();
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await waitForAnimations(sheet);
      // Lifting the finger neither closes the sheet nor opens another.
      await expect(member.locator("dialog[open]")).toHaveCount(1);
    };
    await hold();
    await expect(sheet.getByRole("blockquote")).toHaveText("Bring a spade, gloves and something warm to drink");
    await expect(sheet.locator(".sheet-rows button")).toHaveText(["Reply", "Copy text", "Copy link", "Report"]);
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const reactions = await sheet.locator(".chat-reaction-option").evaluateAll((items) => items.map((item) => item.getBoundingClientRect()));
    expect(reactions).toHaveLength(6);
    expect(new Set(reactions.map(({ top }) => Math.round(top))).size, "one row").toBe(1);
    for (const { width, height } of reactions) expect(Math.min(width, height)).toBeGreaterThanOrEqual(43.9);
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(held.locator(":scope:focus, :focus")).toHaveCount(1);

    await hold();
    await sheet.getByRole("button", { name: "Copy text", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(member.getByText("Text copied.", { exact: true })).toBeVisible();
    expect(await member.evaluate(() => navigator.clipboard.readText())).toBe(words);

    await owner.say("I have a spare spade.", { quoteMessageId: original.id });
    const reply = member.getByRole("article").filter({ hasText: "I have a spare spade." });
    await reply.locator(".chat-quote").getByRole("link").tap();
    await expect(member).toHaveURL(new RegExp("message=" + original.id));
    await expect(sheet).toBeHidden();

    // The owner may also pin and remove, and the last row is still reachable on a short phone.
    await page.setViewportSize({ width: 320, height: 480 });
    await page.goto(`/c/${community.slug}/chat`);
    const { sheet: owned } = await openMessageActions(page.locator("#message-" + original.id));
    await waitForAnimations(owned);
    await expect(owned.locator(".sheet-rows button")).toHaveText(["Reply", "Edit", "Copy text", "Copy link", "Pin for everyone", "Remove"]);
    const remove = owned.getByRole("button", { name: "Remove", exact: true });
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeInViewport({ ratio: 1 });
  } finally {
    await context.close();
  }
});

/** Scrolls up from the newest message. While the layout settles, the timeline stays pinned there and undoes a single scroll, so this tries again. */
async function scrollUp(page: Page, jump: Locator) {
  await expect(async () => {
    await timeline(page).evaluate((element) => { element.scrollTop = element.scrollHeight / 3; });
    await expect(jump).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 5_000 });
}

/** Checks that the confirmation is wholly on the screen and meets none of the controls, once it has followed the composer. */
async function expectClear(page: Page, size: string, controls: Record<string, Locator>) {
  await expect(async () => {
    const message = await page.locator(".toast").boundingBox();
    const viewport = page.viewportSize();
    if (!message || !viewport) throw new Error("Expected the confirmation");
    expect(message.y, size).toBeGreaterThanOrEqual(0);
    expect(message.y + message.height, size).toBeLessThanOrEqual(viewport.height);
    for (const [name, control] of Object.entries(controls)) {
      const box = await control.boundingBox();
      if (!box) throw new Error("Expected the " + name);
      const apart = message.y + message.height <= box.y || message.y >= box.y + box.height || message.x + message.width <= box.x || message.x >= box.x + box.width;
      expect(apart, `${size}: the confirmation meets the ${name}`).toBe(true);
    }
  }).toPass({ timeout: 2_000 });
}

test("a hung request for new messages offers a retry that nothing in the timeline covers at 320px", async ({ page, browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  try {
    const member = await context.newPage();
    await signUp(page, "hung-owner@example.test");
    const community = await createCommunityWithApi(page, "Hung Garden", "Olive");
    await signUp(member, "hung-member@example.test");
    await joinWithApi(member, await inviteWithApi(page, community.id, "hung-member@example.test"), "Birch");
    const owner = chatApi(page, community.id);
    for (let count = 1; count <= 12; count++) await owner.say(`Earlier ${count}\n\nwith more to say`);

    await member.clock.install();
    await member.goto(`/c/${community.slug}/chat`);
    await expect(timeline(member)).toBeVisible();
    await member.getByRole("textbox", { name: "Message" }).fill("On my way");
    // The first request gets no answer. The next ones do.
    const held = member.waitForRequest(/\/changes\?/);
    await member.route(/\/changes\?/, () => undefined, { times: 1 });
    await owner.say("Late news");
    await held;
    await member.clock.fastForward(30_000);
    const retry = member.getByRole("button", { name: "Retry catch-up" });
    await expect(retry).toBeVisible();

    // The line with a sender's name comes in front of its own bubble, but not of the retry.
    const covered = await retry.evaluate((button) => {
      const name = document.querySelector(".chat-message-meta");
      const scroller = name?.closest(".chat-timeline");
      if (!name || !scroller) throw new Error("Expected a sender's name");
      const box = button.getBoundingClientRect();
      const line = name.getBoundingClientRect();
      scroller.scrollTop += line.y + line.height / 2 - box.y - box.height / 2;
      const moved = name.getBoundingClientRect();
      if (moved.bottom < box.top || moved.top > box.bottom) throw new Error("Expected the name behind the retry");
      return [.1, .3, .5, .7, .9].filter((part) => !button.contains(document.elementFromPoint(box.x + box.width * part, moved.y + moved.height / 2)));
    });
    expect(covered).toEqual([]);
    await retry.tap();
    await expect(row(member, "Late news")).toHaveCount(1);
    await expect(retry).toHaveCount(0);
    await expect(member.getByRole("textbox", { name: "Message" })).toHaveValue("On my way");
  } finally {
    await context.close();
  }
});

test("a message that hangs while sending can be retried at 320px with the keyboard open, and is posted once", async ({ page, browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 420 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  try {
    const member = await context.newPage();
    await signUp(page, "hanging-owner@example.test");
    const community = await createCommunityWithApi(page, "Hanging Garden", "Olive");
    await signUp(member, "hanging-member@example.test");
    await joinWithApi(member, await inviteWithApi(page, community.id, "hanging-member@example.test"), "Birch");
    const owner = chatApi(page, community.id);
    for (let count = 1; count <= 8; count++) await owner.say(`Earlier ${count}\n\nwith more to say`);

    await member.clock.install();
    await member.goto(`/c/${community.slug}/chat`);
    const composer = member.getByRole("textbox", { name: "Message" });
    const words = "On my way, and I am bringing the big soup pot";
    await composer.fill(words);
    // The server takes the message, but neither its answer nor the live update reaches the member.
    await member.route(/\/changes\?/, () => undefined);
    const taken = Promise.withResolvers<string | undefined>();
    await member.route(/\/chat\/community\/messages$/, async (route) => {
      await route.fetch();
      taken.resolve(route.request().headers()["idempotency-key"]);
    }, { times: 1 });
    await member.getByRole("button", { name: "Send", exact: true }).tap();
    const key = await taken.promise;
    await composer.fill("Save me a seat");
    await member.clock.fastForward(15_000);

    const waiting = member.locator(".chat-outbound");
    await expect(waiting.getByText("This is taking longer than usual.", { exact: true })).toBeVisible();
    await expect(member.getByText("Failed to send")).toHaveCount(0);
    for (const name of ["Retry", "Discard"]) {
      const choice = waiting.getByRole("button", { name, exact: true });
      // A member at the newest message sees all of it without scrolling, clear of the composer.
      await expect(choice).toBeInViewport({ ratio: 1 });
      const box = await choice.boundingBox();
      expect(box?.height, name).toBeGreaterThanOrEqual(44);
      expect(box?.width, name).toBeGreaterThanOrEqual(44);
      expect(await choice.evaluate((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }), name).toBe(true);
    }
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    const again = member.waitForRequest((request) => request.method() === "POST" && /\/chat\/community\/messages$/.test(request.url()));
    await waiting.getByRole("button", { name: "Retry", exact: true }).tap();
    expect((await again).headers()["idempotency-key"]).toBe(key);
    await expect(waiting).toHaveCount(0);
    await expect(row(member, words)).toHaveCount(1);
    await expect(composer).toHaveValue("Save me a seat");
    await member.getByRole("button", { name: "Send", exact: true }).tap();
    await expect(row(member, "Save me a seat")).toHaveCount(1);

    await page.goto(`/c/${community.slug}/chat`);
    await expect(row(page, "Save me a seat")).toHaveCount(1);
    await expect(row(page, words)).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("earlier messages and the Messages list recover from requests that hang at 320px", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  try {
    const member = await context.newPage();
    await signUp(page, "stalled-owner@example.test");
    const community = await createCommunityWithApi(page, "Stalled Garden", "Olive");
    await signUp(member, "stalled-member@example.test");
    await joinWithApi(member, await inviteWithApi(page, community.id, "stalled-member@example.test"), "Birch");
    const own = chatApi(member, community.id);
    for (let count = 1; count <= 55; count++) await own.say(`Earlier ${count}`);

    await member.clock.install();
    await member.goto(`/c/${community.slug}/chat`);
    await expect(row(member, "Earlier 55")).toBeVisible();
    await member.getByRole("textbox", { name: "Message" }).fill("On my way");
    // The first request gets no answer. The next ones do.
    const asked = member.waitForRequest(/beforeSequence=/);
    await member.route(/beforeSequence=/, () => undefined, { times: 1 });
    const load = member.getByRole("button", { name: "Load earlier messages" });
    await load.tap();
    await asked;
    await expect(load).toBeDisabled();
    await member.clock.fastForward(30_000);
    await expect(load).toBeEnabled();
    // The error floats over the load button, so it offers the same request itself.
    await expect(member.getByTestId("chat-status")).toContainText("We couldn’t load earlier messages. Try again.");
    await member.getByRole("button", { name: "Try again" }).tap();
    await expect(row(member, "Earlier 1")).toHaveCount(1);
    // Catch-up can have been under way as the clock moved on, and then has an error of its own.
    await expect(member.getByTestId("chat-status")).not.toContainText("We couldn’t load earlier messages.");
    await expect(member.getByRole("textbox", { name: "Message" })).toHaveValue("On my way");

    // The list can read again by itself, so every read waits until the tap. Otherwise the button could go away under it.
    let stalled = true;
    const held: Route[] = [];
    await member.route(/direct-messages\?limit=50$/, async (route) => {
      if (stalled) held.push(route);
      else await route.continue();
    });
    const list = member.waitForRequest(/direct-messages\?limit=50$/);
    await member.goto(`/c/${community.slug}/chat/messages`);
    await list;
    await member.clock.fastForward(30_000);
    await expect(member.getByRole("alert")).toHaveText("We couldn’t load your direct messages.");
    await member.getByRole("button", { name: "Try again" }).tap();
    stalled = false;
    // Chat has cancelled the reads it gave up, and those cannot go on.
    await Promise.all(held.map((route) => route.continue().catch(() => undefined)));
    await expect(member.getByRole("heading", { name: "No conversations yet" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("a confirmation stays clear of the composer while a member writes, and goes back after Chat", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  try {
    const member = await context.newPage();
    await signUp(member, "composer-toast@example.test");
    const community = await createCommunityWithApi(member, "Toast Garden", "Olive");
    const owner = chatApi(member, community.id);
    for (let index = 1; index <= 20; index++) await owner.say("Note " + index);

    const toast = member.locator(".toast");
    const usual = () => toast.evaluate((element) => getComputedStyle(element).bottom);
    await member.goto(`/c/${community.slug}/home`);
    const home = await usual();

    await member.goto(`/c/${community.slug}/chat`);
    const field = member.locator(".chat-composer-field");
    const input = member.getByRole("textbox", { name: "Message", exact: true });
    const send = member.getByRole("button", { name: "Send", exact: true });
    const jump = member.getByRole("button", { name: "Jump to bottom", exact: true });
    const long = "A draft that keeps going\nonto a second line\nand a third\nand a fourth";
    for (const { width, height, draft } of [
      { width: 320, height: 740, draft: "A draft I am writing" },
      { width: 320, height: 740, draft: long },
      { width: 390, height: 844, draft: "A draft I am writing" },
      // About what an open on-screen keyboard leaves of a small phone.
      { width: 320, height: 400, draft: long },
      { width: 1280, height: 800, draft: long },
    ]) {
      const size = `${width}x${height}, ${draft.split("\n").length} lines`;
      await member.setViewportSize({ width, height });
      await input.fill(draft);
      await scrollUp(member, jump);
      const shown = member.getByRole("article").filter({ hasText: "Note 9" }).first();
      const { sheet } = await openMessageActions(shown);
      const position = await timeline(member).evaluate((element) => element.scrollTop);
      await sheet.getByRole("button", { name: "Copy text", exact: true }).click();
      await expect(toast).toHaveText("Text copied.");
      await expectClear(member, size, { field, "Send button": send, "jump button": jump });
      await expect(input).toHaveValue(draft);
      expect(await timeline(member).evaluate((element) => element.scrollTop), size).toBe(position);
    }

    await member.setViewportSize({ width: 320, height: 740 });
    await member.getByRole("navigation", { name: "Community mobile" }).getByRole("link", { name: "Home", exact: true }).click();
    await expect(member).toHaveURL(new RegExp("/home$"));
    await expect.poll(usual).toBe(home);
  } finally {
    await context.close();
  }
});

test("a wide, tall, or pushed confirmation keeps off the jump button and stays on the screen", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  try {
    const member = await context.newPage();
    await signUp(member, "wide-toast@example.test");
    const community = await createCommunityWithApi(member, "Wide Garden", "Olive");
    await signUp(page, "wide-toast-friend@example.test");
    await joinWithApi(page, await inviteWithApi(member, community.id, "wide-toast-friend@example.test"), "Birch");
    const toast = member.locator(".toast");
    const jump = member.getByRole("button", { name: "Jump to bottom", exact: true });
    const input = member.getByRole("textbox", { name: /^Message/ });
    const controls = { field: member.locator(".chat-composer-field"), "Send button": member.getByRole("button", { name: "Send", exact: true }) };

    // A direct conversation's longer confirmation is wide enough to reach the jump button.
    await member.goto(`/c/${community.slug}/chat/messages/new`);
    await member.getByRole("button", { name: "Birch", exact: true }).click();
    await expect(input).toBeVisible();
    await expect(member).toHaveURL(/chat\/messages\/[0-9a-f-]{36}$/);
    const conversation = new URL(member.url()).pathname.split("/").at(-1);
    const { baseURL } = test.info().project.use;
    if (!baseURL || !conversation) throw new Error("Expected a conversation");
    for (let index = 1; index <= 30; index++) {
      const response = await member.request.post(`/api/communities/${community.id}/direct-messages/${conversation}/messages`, {
        headers: { origin: new URL(baseURL).origin, "idempotency-key": randomUUID() }, data: { body: "Note " + index },
      });
      expect(response.status(), "send").toBe(201);
    }
    await member.reload();
    for (const { width, height } of [{ width: 320, height: 740 }, { width: 390, height: 844 }]) {
      await member.setViewportSize({ width, height });
      await expect(member.getByRole("article").filter({ hasText: "Note 30" })).toBeInViewport();
      await scrollUp(member, jump);
      for (const action of ["Mute", "Unmute"]) {
        await member.getByRole("button", { name: "More actions" }).click();
        await member.getByRole("button", { name: action, exact: true }).click();
        await expect(toast).toHaveText(`Conversation ${action.toLowerCase()}d.`);
      }
      await expectClear(member, `${width}x${height}`, { ...controls, "jump button": jump });
      // Above the button, whatever the words and the font make the confirmation's width.
      await expect(async () => {
        const [message, button] = await Promise.all([toast.boundingBox(), jump.boundingBox()]);
        if (!message || !button) throw new Error("Expected the confirmation and the button");
        expect(message.y + message.height).toBeLessThanOrEqual(button.y);
      }).toPass({ timeout: 2_000 });
      await timeline(member).evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await expect(jump).toBeHidden();
    }

    // A reply, a photo, and four lines make the composer most of a short screen.
    const owner = chatApi(member, community.id);
    for (let index = 1; index <= 20; index++) await owner.say("Note " + index);
    const pinned = "Pinned: " + "the gate code changes on the first of the month. ".repeat(6);
    await owner.say(pinned);
    await member.setViewportSize({ width: 320, height: 740 });
    await member.goto(`/c/${community.slug}/chat`);
    await (await openMessageActions(member.getByRole("article").filter({ hasText: "Pinned:" }))).sheet.getByRole("button", { name: "Pin for everyone" }).click();
    await expect(member.locator(".chat-pin-preview")).toBeVisible();
    await member.setViewportSize({ width: 320, height: 400 });
    const copy = async () => {
      const { sheet } = await openMessageActions(member.getByRole("article").filter({ hasText: "Note 9" }).first());
      await sheet.getByRole("button", { name: "Copy text", exact: true }).click();
      await expect(toast).toHaveText("Text copied.");
    };
    await (await openMessageActions(member.getByRole("article").filter({ hasText: "Note 20" }))).sheet.getByRole("button", { name: "Reply", exact: true }).click();
    await member.locator(".chat-composer input[type=file]").setInputFiles({
      name: "garden.jpg", mimeType: "image/jpeg", buffer: await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 56, g: 86, b: 60 } } }).jpeg().toBuffer(),
    });
    await input.fill("A draft that keeps going\nonto a second line\nand a third\nand a fourth");
    await copy();
    await expectClear(member, "a tall composer", {});

    // With the pins open and the page at its top, the composer is below the screen's end.
    await member.reload();
    await member.locator(".chat-pins summary").click();
    await expect(member.locator(".chat-pins-content")).toBeVisible();
    await copy();
    await member.evaluate(() => window.scrollTo(0, 0));
    await expectClear(member, "open pins", { "tab bar": member.getByRole("navigation", { name: "Community mobile" }) });
  } finally {
    await context.close();
  }
});
