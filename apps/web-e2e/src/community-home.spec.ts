import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { chatMessageSchema, chatReadPositionSchema } from "../../../libs/contracts/src/chat.js";
import type { ChatFeed } from "../../../libs/contracts/src/chat.js";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { memberAccessListSchema } from "../../../libs/contracts/src/members.js";
import { createCommunity, invite, join, signUp } from "./fixtures.js";

test.use({ viewport: { width: 390, height: 844 } });

async function resolve(page: Page, name: string) {
  const communities = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json());
  const community = communities.find((entry) => entry.name === name);
  if (!community) throw new Error("Expected community " + name);
  return community;
}

function actions(page: Page, communityId: string) {
  const origin = new URL(page.url()).origin;
  const path = `/api/communities/${communityId}`;
  return {
    path,
    async post(feed: ChatFeed, body: string) {
      const response = await page.request.post(`${path}/chat/${feed}/messages`, { headers: { origin, "idempotency-key": randomUUID() }, data: { body } });
      expect(response.status()).toBe(201);
      return chatMessageSchema.parse(await response.json());
    },
    async position(feed: ChatFeed) {
      return chatReadPositionSchema.parse(await (await page.request.get(`${path}/chat/${feed}/read`)).json()).sequence;
    },
  };
}

test("Home shows this community's unread feeds, leaves read positions alone, and retries beside Meetup content", async ({ page, browser }) => {
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await memberContext.newPage();
    const memberEmail = "home-unread-member@example.test";
    await signUp(page, "home-unread-owner@example.test");
    await createCommunity(page, "Home Unread Garden", "Garden owner");
    const gardenInvitation = await invite(page, memberEmail);
    await page.getByRole("link", { name: "Your Communities", exact: true }).click();
    await createCommunity(page, "Home Unread Orchard", "Orchard owner");
    const orchardInvitation = await invite(page, memberEmail);
    await signUp(member, memberEmail, new URL(gardenInvitation).pathname);
    await join(member, "Home Unread Garden", "Garden member");
    await member.goto(new URL(orchardInvitation).pathname);
    await join(member, "Home Unread Orchard", "Orchard member");

    const garden = await resolve(member, "Home Unread Garden");
    const orchard = await resolve(member, "Home Unread Orchard");
    const ownerGarden = actions(page, garden.id);
    const ownerOrchard = actions(page, orchard.id);
    const memberGarden = actions(member, garden.id);
    const origin = new URL(page.url()).origin;
    const proposed = await page.request.post(`${ownerGarden.path}/meetups`, {
      headers: { origin, "idempotency-key": randomUUID() },
      data: { title: "Garden proposal", localStart: "2040-01-15T10:00", planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Garden gate" },
    });
    expect(proposed.status()).toBe(201);

    await ownerGarden.post("announcements", "First garden announcement");
    const lastAnnouncement = await ownerGarden.post("announcements", "Second garden announcement");
    await ownerGarden.post("community", "A garden chat message");
    const recorded = { announcements: await memberGarden.position("announcements"), community: await memberGarden.position("community") };

    const home = (community: { slug: string }) => `/c/${community.slug}/home`;
    const feedRows = (target: Page) => {
      const region = target.getByRole("region", { name: "Announcements & Chat", exact: true });
      return { region, announcements: region.getByRole("link", { name: "Announcements", exact: true }), chat: region.getByRole("link", { name: "Community Chat", exact: true }) };
    };

    await member.goto(home(garden));
    let rows = feedRows(member);
    await expect(rows.announcements).toHaveAttribute("href", `/c/${garden.slug}/chat/announcements`);
    await expect(rows.announcements).toHaveAccessibleDescription("2 unread announcements");
    await expect(rows.chat).toHaveAttribute("href", `/c/${garden.slug}/chat`);
    await expect(rows.chat).toHaveAccessibleDescription("1 unread message");
    for (const link of [rows.announcements, rows.chat]) {
      expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    expect(await member.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);

    await member.reload();
    rows = feedRows(member);
    await expect(rows.announcements).toHaveAccessibleDescription("2 unread announcements");
    await expect(rows.chat).toHaveAccessibleDescription("1 unread message");
    expect(await memberGarden.position("announcements")).toBe(recorded.announcements);
    expect(await memberGarden.position("community")).toBe(recorded.community);

    await member.goto(home(orchard));
    const orchardRows = feedRows(member);
    await expect(orchardRows.announcements).toHaveAccessibleDescription("You’re caught up.");
    await expect(orchardRows.chat).toHaveAccessibleDescription("You’re caught up.");
    await ownerOrchard.post("announcements", "Orchard announcement");
    await ownerOrchard.post("community", "Orchard chat one");
    await ownerOrchard.post("community", "Orchard chat two");
    await member.reload();
    await expect(orchardRows.announcements).toHaveAccessibleDescription("1 unread announcement");
    await expect(orchardRows.chat).toHaveAccessibleDescription("2 unread messages");
    await member.goto(home(garden));
    await expect(rows.announcements).toHaveAccessibleDescription("2 unread announcements");
    await expect(rows.chat).toHaveAccessibleDescription("1 unread message");

    await rows.announcements.press("Enter");
    await expect(member).toHaveURL(new RegExp(`/c/${garden.slug}/chat/announcements$`));
    await expect(member.getByText("New messages", { exact: true })).toBeVisible();
    await expect(member.getByText("Second garden announcement", { exact: true })).toBeVisible();
    await expect.poll(() => memberGarden.position("announcements")).toBe(lastAnnouncement.sequence);
    await member.getByRole("link", { name: "Home", exact: true }).click();
    await expect(rows.announcements).toHaveAccessibleDescription("You’re caught up.");
    await expect(rows.announcements.locator(".unread-count")).toHaveCount(0);
    await expect(rows.chat).toHaveAccessibleDescription("1 unread message");
    expect(await memberGarden.position("community")).toBe(recorded.community);
    await member.goto(home(orchard));
    await expect(orchardRows.announcements).toHaveAccessibleDescription("1 unread announcement");
    await expect(orchardRows.chat).toHaveAccessibleDescription("2 unread messages");

    await member.goto(home(garden));
    await rows.chat.click();
    await expect(member).toHaveURL(new RegExp(`/c/${garden.slug}/chat$`));
    await expect(member.getByText("New messages", { exact: true })).toBeVisible();
    await expect.poll(() => memberGarden.position("community")).toBeGreaterThan(recorded.community);
    await member.getByRole("link", { name: "Home", exact: true }).click();
    await expect(rows.announcements).toHaveAccessibleDescription("You’re caught up.");
    await expect(rows.chat).toHaveAccessibleDescription("You’re caught up.");

    await memberGarden.post("community", "My own garden message");
    await member.reload();
    await expect(rows.chat).toHaveAccessibleDescription("You’re caught up.");

    await member.route("**/api/communities/*/chat/unread", (route) => route.fulfill({ status: 503 }));
    let priorities = 0;
    await member.route("**/meetups/priorities", (route) => {
      priorities++;
      return route.continue();
    });
    await member.reload();
    await expect(rows.region.getByRole("alert")).toBeVisible();
    await expect(member.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: /Garden proposal/ })).toBeVisible();
    await expect(rows.announcements).toHaveAttribute("href", `/c/${garden.slug}/chat/announcements`);
    await expect(rows.chat).toHaveAttribute("href", `/c/${garden.slug}/chat`);
    await member.unroute("**/api/communities/*/chat/unread");
    const before = priorities;
    await rows.region.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(rows.announcements).toHaveAccessibleDescription("You’re caught up.");
    await expect(rows.chat).toHaveAccessibleDescription("You’re caught up.");
    await expect(rows.region.getByRole("alert")).toHaveCount(0);
    await expect(member.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: /Garden proposal/ })).toBeVisible();
    expect(priorities).toBe(before);

    const roster = memberAccessListSchema.parse(await (await page.request.get(`${ownerGarden.path}/members/access`)).json());
    const membership = roster.members.find(({ displayName }) => displayName === "Garden member");
    if (!membership) throw new Error("Expected the Garden member");
    expect((await page.request.patch(`${ownerGarden.path}/members/${membership.membershipId}/access`, {
      headers: { origin, "idempotency-key": randomUUID() }, data: { status: "suspended", expectedAccessVersion: membership.accessVersion },
    })).status()).toBe(200);
    expect((await member.request.get(`${memberGarden.path}/chat/unread`)).status()).toBe(404);
    await member.goto(home(garden));
    await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await member.goto(home(orchard));
    await expect(orchardRows.announcements).toHaveAccessibleDescription("1 unread announcement");
    await expect(orchardRows.chat).toHaveAccessibleDescription("2 unread messages");
  } finally {
    await memberContext.close();
  }
});
