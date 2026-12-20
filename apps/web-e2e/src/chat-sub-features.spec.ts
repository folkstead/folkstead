import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { createCommunityWithApi, inviteWithApi, joinWithApi, setFeature, signUp } from "./fixtures.js";

const sizes = [
  { name: "320px", viewport: { width: 320, height: 640 }, narrow: true },
  { name: "desktop", viewport: { width: 1280, height: 800 }, narrow: false },
] as const;

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const unavailable = (page: Page) => page.getByRole("heading", { name: "This page is unavailable.", exact: true });
const feeds = (page: Page) => page.getByRole("navigation", { name: "Chat feeds" });

async function send(page: Page, body: string) {
  await page.getByLabel("Message", { exact: true }).fill(body);
  // The composer renders an optimistic row. Wait for the write before navigating to another feed.
  const sent = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/messages"));
  await page.getByRole("button", { name: "Send", exact: true }).click();
  expect((await sent).ok()).toBe(true);
  await expect(page.getByText(body, { exact: true })).toBeVisible();
}

for (const { name, viewport, narrow } of sizes) {
  test(`an owner turns Chat's sub-features off and on, and members lose and regain what they hide, at ${name}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const tag = narrow ? "narrow" : "wide";
    const context = () => browser.newContext({ viewport, ...(narrow ? { isMobile: true, hasTouch: true } : {}) });
    const ownerContext = await context();
    const memberContext = await context();
    try {
      const owner = await ownerContext.newPage();
      const member = await memberContext.newPage();
      const errors: string[] = [];
      for (const current of [owner, member]) current.on("pageerror", (error) => errors.push(error.message));
      const memberEmail = `chat-sub-features-member-${tag}@example.test`;
      await signUp(owner, `chat-sub-features-owner-${tag}@example.test`);
      await signUp(member, memberEmail);
      const community = await createCommunityWithApi(owner, "Chat Sub " + tag, "Olive Owner");
      const slug = community.slug;
      await joinWithApi(member, await inviteWithApi(owner, community.id, memberEmail), "Pat Member");

      // A conversation with a few messages, an Announcement, and a photo in Community Chat.
      await member.goto(`/c/${slug}/chat/messages/new`);
      await member.getByLabel("Find a member").fill("olive");
      await member.getByRole("button", { name: "Olive Owner" }).click();
      await expect(member.getByRole("heading", { name: "Olive Owner", exact: true })).toBeVisible();
      const conversationPath = new URL(member.url()).pathname;
      await send(member, "Hello from Pat.");
      await send(member, "Is the hall free on Saturday?");
      await owner.goto(conversationPath);
      await send(owner, "Yes, it is free.");

      await owner.goto(`/c/${slug}/chat/announcements`);
      await send(owner, "The hall key is under the mat.");
      const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 56, g: 86, b: 60 } } }).jpeg().toBuffer();
      await owner.goto(`/c/${slug}/chat`);
      await owner.getByRole("button", { name: "Chat actions", exact: true }).click();
      await owner.locator("input[type=file]").setInputFiles({ name: "hall.jpg", mimeType: "image/jpeg", buffer: photo });
      await expect(owner.locator(".chat-photo-draft")).toBeVisible();
      await owner.getByRole("button", { name: "Send", exact: true }).click();
      const sentPhoto = (page: Page) => page.getByRole("button", { name: "Photo from Olive Owner. Open full size" });
      await expect(sentPhoto(owner)).toBeVisible();

      // The Features page lists three levels at 320px without scrolling sideways, and names what Attendance Notices needs.
      await owner.goto(`/c/${slug}/admin/features`);
      const chatRow = owner.getByRole("main").getByRole("listitem").filter({ has: owner.getByRole("link", { name: /^Chat/ }) }).first();
      await chatRow.getByRole("button", { name: /^Sub-features/ }).first().click();
      const messagesRow = chatRow.getByRole("listitem").filter({ has: owner.getByRole("link", { name: /^Direct Messages/ }) }).first();
      await expect(chatRow.getByRole("link", { name: /^Attendance Notices/ })).toContainText("Needs Meetups.");
      await expect(chatRow.getByRole("link", { name: /^Daily Roundup/ })).toContainText("Needs Meetups.");
      await expect(chatRow.getByRole("link", { name: /^Celebrations/ })).toContainText("Off");
      await messagesRow.getByRole("button", { name: /^Sub-features/ }).click();
      await expect(messagesRow.getByRole("link", { name: /^Photos in Direct Messages/ })).toBeVisible();
      expect(await noSidewaysScroll(owner)).toBe(true);
      await messagesRow.getByRole("link", { name: /^Photos in Direct Messages/ }).click();
      await expect(owner.getByRole("heading", { name: "Photos in Direct Messages", exact: true, level: 1 })).toBeVisible();
      expect(await noSidewaysScroll(owner)).toBe(true);

      // Direct Messages off: no section in Chat, an old link is unavailable, and a profile has no Message action.
      await member.goto(`/c/${slug}/members`);
      const profilePath = await member.getByRole("link", { name: /Olive Owner/ }).getAttribute("href");
      if (!profilePath) throw new Error("Expected the owner's profile link");
      await member.goto(profilePath);
      // On a phone, a profile's two actions are in the bar's menu.
      if (narrow) await member.getByRole("button", { name: "More actions", exact: true }).click();
      await expect(member.getByRole("button", { name: "Message", exact: true })).toBeVisible();
      await member.goto(`/c/${slug}/chat`);
      await expect(feeds(member).getByRole("link", { name: /^Direct Messages/ })).toBeVisible();
      await setFeature(owner, slug, "Direct Messages", "Off");
      await member.goto(`/c/${slug}/chat`);
      await expect(member.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      await expect(feeds(member).getByRole("link", { name: /^Direct Messages/ })).toHaveCount(0);
      await member.goto(conversationPath);
      await expect(unavailable(member)).toBeVisible();
      await member.goto(profilePath);
      await expect(member.getByRole("heading", { name: "Olive Owner", level: 1 })).toBeVisible();
      await expect(member.getByRole("button", { name: "Block", exact: true })).toBeVisible();
      await expect(member.getByRole("button", { name: "Message", exact: true })).toHaveCount(0);
      if (narrow) expect(await noSidewaysScroll(member)).toBe(true);

      // On again: the conversation returns with its whole history, and the Message action with it.
      await setFeature(owner, slug, "Direct Messages", "On");
      await member.goto(conversationPath);
      for (const body of ["Hello from Pat.", "Is the hall free on Saturday?", "Yes, it is free."]) await expect(member.getByText(body, { exact: true })).toBeVisible();
      await member.goto(profilePath);
      if (narrow) await member.getByRole("button", { name: "More actions", exact: true }).click();
      await expect(member.getByRole("button", { name: "Message", exact: true })).toBeVisible();

      // Photos in Community Chat off: a photo already sent is hidden, and a photo-only message says so.
      await member.goto(`/c/${slug}/chat`);
      await expect(sentPhoto(member)).toBeVisible();
      await setFeature(owner, slug, "Photos in Community Chat", "Off");
      await member.goto(`/c/${slug}/chat`);
      await expect(member.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      await expect(member.getByText("This photo is no longer available.", { exact: true })).toBeVisible();
      await expect(sentPhoto(member)).toHaveCount(0);
      await setFeature(owner, slug, "Photos in Community Chat", "On");
      await member.goto(`/c/${slug}/chat`);
      await expect(sentPhoto(member)).toBeVisible();
      await expect(member.getByText("This photo is no longer available.", { exact: true })).toHaveCount(0);

      // Announcements off: the link leaves Chat and the old address is unavailable. On again, the earlier post is back.
      await member.goto(`/c/${slug}/chat/announcements`);
      await expect(member.getByText("The hall key is under the mat.", { exact: true })).toBeVisible();
      await setFeature(owner, slug, "Announcements", "Off");
      await member.goto(`/c/${slug}/chat`);
      await expect(member.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
      await expect(feeds(member).getByRole("link", { name: /^Announcements/ })).toHaveCount(0);
      await member.goto(`/c/${slug}/chat/announcements`);
      await expect(unavailable(member)).toBeVisible();
      await setFeature(owner, slug, "Announcements", "On");
      await member.goto(`/c/${slug}/chat/announcements`);
      await expect(member.getByText("The hall key is under the mat.", { exact: true })).toBeVisible();
      await member.goto(`/c/${slug}/chat`);
      await expect(feeds(member).getByRole("link", { name: /^Announcements/ })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await ownerContext.close();
      await memberContext.close();
    }
  });
}
