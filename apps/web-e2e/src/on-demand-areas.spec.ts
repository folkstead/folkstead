import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";

/*
 * Each area's pages download when a member first opens the area, and never for an area that is off. The development
 * server serves every module as its own file, so the browser asks for an area's pages module by its source path.
 */

const directoryModule = "/libs/members/web/src/members-pages";
const meetupsModule = "/libs/meetups/web/src/meetups-pages";
const discussionsModule = "/libs/discussions/web/src/discussions-pages";
const discussionsHomeModule = "/libs/discussions/web/src/discussions-home";

function tab(page: Page, label: string) {
  return page.getByRole("navigation", { name: "Community", exact: true }).getByRole("link", { name: label, exact: true });
}

test("a member downloads an area's pages once, when first opening it, and never an area's while it is off", async ({ browser }) => {
  test.setTimeout(150_000);
  const ownerContext = await browser.newContext();
  const memberContext = await browser.newContext();
  try {
    const owner = await ownerContext.newPage();
    const member = await memberContext.newPage();
    await signUp(owner, "on-demand-owner@example.test");
    await signUp(member, "on-demand-member@example.test");
    const community = await createCommunityWithApi(owner, "On Demand", "Olive Owner");
    await joinWithApi(member, await inviteWithApi(owner, community.id, "on-demand-member@example.test"), "Pat Member");
    const slug = community.slug;
    const origin = new URL(owner.url()).origin;
    const setFeature = async (feature: "members-directory" | "discussions", mode: "on" | "off", expectedMode: "on" | "off") => {
      const response = await owner.request.patch(`/api/communities/${community.id}/features/${feature}`, { headers: { origin }, data: { mode, expectedMode } });
      expect(response.ok(), `turn ${feature} ${mode}`).toBe(true);
    };

    const urls: string[] = [];
    member.on("request", (request) => urls.push(request.url()));
    const requestsFor = (module: string) => urls.filter((url) => url.includes(module));

    await setFeature("members-directory", "off", "on");
    await setFeature("discussions", "off", "on");

    // Home first, without pointing at any tab: Meetups' pages are not downloaded yet.
    await member.goto(`/c/${slug}/home`);
    await expect(member.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    expect(requestsFor(meetupsModule)).toEqual([]);

    // Opening Meetups downloads its pages once.
    await tab(member, "Meetups").click();
    await expect(member.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
    expect(requestsFor(meetupsModule)).toHaveLength(1);

    // Every other area the member can open, with the directory and Discussions off.
    await expect(tab(member, "Discussions")).toHaveCount(0);
    for (const { label, path } of [{ label: "Chat", path: "chat" }, { label: "Profile", path: "profile/view" }]) {
      await tab(member, label).click();
      await expect(member).toHaveURL(new RegExp(`/c/${slug}/${path}$`));
      await expect(member.getByRole("main")).toBeVisible();
    }
    await tab(member, "Home").click();
    await expect(member.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    await tab(member, "Meetups").click();
    await expect(member.getByRole("heading", { name: "Meetups", exact: true })).toBeVisible();
    expect(requestsFor(meetupsModule)).toHaveLength(1);
    expect(requestsFor(directoryModule)).toEqual([]);

    // Discussions' old address answers that it is unavailable, without downloading any of Discussions.
    await member.goto(`/c/${slug}/conversations`);
    await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    expect(requestsFor(discussionsModule)).toEqual([]);
    expect(requestsFor(discussionsHomeModule)).toEqual([]);

    // With Discussions on again, opening it downloads its pages once.
    await setFeature("discussions", "on", "off");
    await member.goto(`/c/${slug}/home`);
    await expect(member.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    await tab(member, "Discussions").click();
    await expect(member.getByRole("heading", { name: "Discussions", exact: true, level: 1 })).toBeVisible();
    expect(requestsFor(discussionsModule)).toHaveLength(1);

    // With the directory on, opening Members downloads its pages once, and coming back to it downloads nothing more.
    await setFeature("members-directory", "on", "off");
    await member.goto(`/c/${slug}/home`);
    await expect(member.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    expect(requestsFor(directoryModule)).toEqual([]);
    await tab(member, "Members").click();
    await expect(member.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
    expect(requestsFor(directoryModule)).toHaveLength(1);
    await tab(member, "Home").click();
    await expect(member.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    await tab(member, "Members").click();
    await expect(member.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
    expect(requestsFor(directoryModule)).toHaveLength(1);
  } finally {
    await ownerContext.close();
    await memberContext.close();
  }
});

test("a community with Meetups off downloads no Meetups file, not even for an old Meetups link", async ({ browser }) => {
  test.setTimeout(150_000);
  const ownerContext = await browser.newContext();
  const memberContext = await browser.newContext();
  try {
    const owner = await ownerContext.newPage();
    const member = await memberContext.newPage();
    await signUp(owner, "on-demand-meetups-owner@example.test");
    await signUp(member, "on-demand-meetups-member@example.test");
    const community = await createCommunityWithApi(owner, "On Demand Meetups Off", "Olive Owner");
    await joinWithApi(member, await inviteWithApi(owner, community.id, "on-demand-meetups-member@example.test"), "Pat Member");
    const slug = community.slug;
    const off = await owner.request.patch(`/api/communities/${community.id}/features/meetups`, {
      headers: { origin: new URL(owner.url()).origin }, data: { mode: "off", expectedMode: "on" },
    });
    expect(off.ok(), "turn meetups off").toBe(true);

    const urls: string[] = [];
    member.on("request", (request) => urls.push(request.url()));

    // Home, Edit Profile, Chat, and an old Meetup link and poll link download none of Meetups' pages or cards. Chat's own pages may
    // import small shared pieces of Meetups, so only the area's page and card modules are counted.
    await member.goto(`/c/${slug}/home`);
    await expect(member.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    await expect(tab(member, "Meetups")).toHaveCount(0);
    await expect(member.getByRole("main").getByRole("link", { name: /^(New quick invite|Quick Invites|Propose a meetup)$/ })).toHaveCount(0);
    for (const path of ["profile", "chat", "meetups", "meetups/find-a-time"]) {
      await member.goto(`/c/${slug}/${path}`);
      await expect(member.getByRole("main")).toBeVisible();
    }
    await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    const downloaded = urls.filter((url) => /\/libs\/meetups\/web\/src\/(meetups-pages|poll-pages|meetups-home|shared-meetup-reply|reply-control)/.test(url));
    expect(downloaded).toEqual([]);
  } finally {
    await ownerContext.close();
    await memberContext.close();
  }
});

test("a community with Chat off downloads no Chat page, frame, or Home card file, and Chat's files come back with the switch", async ({ browser }) => {
  test.setTimeout(150_000);
  const ownerContext = await browser.newContext();
  const memberContext = await browser.newContext();
  try {
    const owner = await ownerContext.newPage();
    const member = await memberContext.newPage();
    await signUp(owner, "on-demand-chat-owner@example.test");
    await signUp(member, "on-demand-chat-member@example.test");
    const community = await createCommunityWithApi(owner, "On Demand Chat Off", "Olive Owner");
    await joinWithApi(member, await inviteWithApi(owner, community.id, "on-demand-chat-member@example.test"), "Pat Member");
    const slug = community.slug;
    const origin = new URL(owner.url()).origin;
    const setChat = async (mode: "on" | "off", expectedMode: "on" | "off") => {
      const response = await owner.request.patch(`/api/communities/${community.id}/features/chat`, { headers: { origin }, data: { mode, expectedMode } });
      expect(response.ok(), `turn chat ${mode}`).toBe(true);
    };
    await setChat("off", "on");

    const urls: string[] = [];
    member.on("request", (request) => urls.push(request.url()));
    // The pages, the frame's unread count and arrival sound, Home's card, and the Message action on a profile.
    const chatModules = /\/libs\/chat\/web\/src\/(chat-pages|chat-frame|chat-home|direct-messages\.tsx)/;
    const chatDownloads = (module: string) => urls.filter((url) => url.includes("/libs/chat/web/src/" + module));

    // Home, the directory, a member's profile, and every old Chat link download none of Chat's files.
    await member.goto(`/c/${slug}/home`);
    await expect(member.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    await expect(tab(member, "Chat")).toHaveCount(0);
    await tab(member, "Members").click();
    await expect(member.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
    await member.getByRole("link", { name: /Olive Owner/ }).click();
    await expect(member.getByRole("heading", { name: "Olive Owner", level: 1 })).toBeVisible();
    await expect(member.getByRole("button", { name: "Message", exact: true })).toHaveCount(0);
    for (const path of ["chat", "chat/announcements", "chat/messages", "chat/messages/new", "chat/search?q=garden"]) {
      await member.goto(`/c/${slug}/${path}`);
      await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    }
    expect(urls.filter((url) => chatModules.test(url))).toEqual([]);

    // With Chat on again, its frame and Home card download with the community, and opening Chat downloads its pages once.
    await setChat("on", "off");
    await member.goto(`/c/${slug}/home`);
    await expect(member.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
    expect(chatDownloads("chat-frame").length).toBeGreaterThan(0);
    expect(chatDownloads("chat-home").length).toBeGreaterThan(0);
    expect(chatDownloads("chat-pages")).toEqual([]);
    await tab(member, "Chat").click();
    await expect(member.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
    expect(chatDownloads("chat-pages")).toHaveLength(1);
  } finally {
    await ownerContext.close();
    await memberContext.close();
  }
});
