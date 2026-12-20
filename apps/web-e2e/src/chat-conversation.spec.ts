import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { chatMessageSchema, chatPageSchema, chatPhotoUploadSchema, chatReadPositionSchema } from "../../../libs/contracts/src/chat.js";
import { communityThemes } from "../../../libs/contracts/src/community.js";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";
import { contrast } from "./theme.js";

/** The API as one signed-in member sees it, for one community's Community Chat. */
function chatApi(page: Page, communityId: string) {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error("Expected a Playwright baseURL");
  const base = `/api/communities/${communityId}/chat/community`;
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
