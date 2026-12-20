import { randomUUID } from "node:crypto";
import { expect, test as base, type Page } from "@playwright/test";
import { chatMessageSchema, chatReadPositionSchema } from "../../../libs/contracts/src/chat.js";
import type { ChatFeed } from "../../../libs/contracts/src/chat.js";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { memberAccessListSchema } from "#members/contracts";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";
import { expectSummaryLayout } from "./summary-layout.js";

const phone = { width: 390, height: 844 };

/**
 * A second member in a browser context of their own. As a fixture, its context closes in teardown, like the built-in page:
 * closing a context also saves its trace, which takes seconds and is not part of what the test checks.
 */
const test = base.extend<{ member: Page }>({
  member: async ({ browser }, use) => {
    const context = await browser.newContext({ viewport: phone, timezoneId: "UTC" });
    await use(await context.newPage());
    await context.close();
  },
});

test.use({ viewport: phone });

test("the featured Next Meetup keeps its countdown as prominent as its start", async ({ page, member }) => {
  const email = "home-next-summary@example.test";
  await signUp(page, "home-next-summary-owner@example.test");
  const garden = await createCommunityWithApi(page, "Home Next Garden", "Garden owner");
  const invitation = await inviteWithApi(page, garden.id, email);
  await signUp(member, email);
  await joinWithApi(member, invitation, "Garden member");
  const path = actions(page, garden.id).path + "/meetups";
  const headers = () => ({ origin: new URL(page.url()).origin, "idempotency-key": randomUUID() });
  const proposal = await page.request.post(path, { headers: headers(), data: {
    title: "Garden breakfast", localStart: "2040-01-15T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
    durationMinutes: 60, mode: "in-person", location: "Garden gate",
  } });
  expect(proposal.status()).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await proposal.json());
  expect((await page.request.post(`${path}/${id}/confirm`, { headers: headers(), data: { expectedVersion: 1 } })).status()).toBe(200);
  await member.clock.setFixedTime(new Date("2040-01-11T12:00:00Z"));
  await member.goto(`/c/${garden.slug}/home`);
  await expect(member.getByRole("region", { name: "Needs Your Reply", exact: true })).toHaveCount(0);
  const next = member.getByRole("region", { name: "Next Meetup", exact: true });
  await expect(next.getByRole("heading", { name: "Garden breakfast" })).toBeVisible();
  const summary = next.locator(".summary-phrases");
  await expect(summary.locator("time")).toHaveText("Sunday, 10:00 AM");
  const countdown = summary.getByText("in 4 days");
  await expect(countdown).toBeVisible();
  await member.evaluate(async () => { await document.fonts.ready; });
  const readText = (element: Element) => {
    const { color, fontSize } = getComputedStyle(element);
    const baselineMarker = document.createElement("span");
    baselineMarker.style.display = "inline-block";
    element.append(baselineMarker);
    const baseline = baselineMarker.getBoundingClientRect().bottom;
    baselineMarker.remove();
    return { color, fontSize, baseline };
  };
  const startText = await summary.locator("time").evaluate(readText);
  expect(await countdown.evaluate(readText)).toEqual(startText);
  await expectSummaryLayout(member, summary, ["Sunday, 10:00 AM", "in 4 days", "60 min"]);
  const desktopTime = await summary.locator("time").evaluate(readText);
  const duration = await summary.getByText("60 min").evaluate(readText);
  expect(duration.baseline).toBe(desktopTime.baseline);
  expect(parseFloat(duration.fontSize)).toBeLessThan(parseFloat(desktopTime.fontSize));
  const enlarged = await member.addStyleTag({ content: ":root { font-size: 200%; }" });
  try {
    const divider = summary.locator(".summary-phrase").filter({ has: member.getByText("in 4 days") }).locator(".summary-divider");
    // Isolate the same-line baseline check from actual wrapping, which is checked below at 320px.
    const singleLine = await member.addStyleTag({ content: `
      .community-home-next .summary-phrases { flex-wrap: nowrap; inline-size: max-content; white-space: nowrap; }
      .community-home-next .summary-phrase { flex-shrink: 0; }
    ` });
    try {
      const gaps = await summary.evaluate(async (element) => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        await document.fonts.ready;
        const time = element.querySelector("time");
        const countdown = element.querySelector(".meetup-start-countdown");
        const divider = countdown?.closest(".summary-phrase")?.querySelector(".summary-divider");
        if (!time || !countdown || !divider) throw new Error("Expected the featured meetup's timing summary");
        function mark(part: Element) {
          const marker = document.createElement("span");
          marker.style.display = "inline-block";
          part.append(marker);
          return marker;
        }
        const start = mark(time);
        const remaining = mark(countdown);
        const dot = mark(divider);
        try {
          // Read all three baselines from the same layout after inserting every marker.
          const countdownBaseline = remaining.getBoundingClientRect().bottom;
          return {
            countdown: Math.abs(countdownBaseline - start.getBoundingClientRect().bottom),
            divider: Math.abs(dot.getBoundingClientRect().bottom - countdownBaseline),
          };
        } finally {
          for (const marker of [start, remaining, dot]) marker.remove();
        }
      });
      expect(gaps.countdown, "the countdown shares the start baseline").toBeLessThan(1);
      expect(gaps.divider, "the divider shares the countdown baseline").toBeLessThan(1);
    } finally {
      await singleLine.evaluate((element) => element.parentNode?.removeChild(element));
    }
    await member.setViewportSize({ width: 320, height: 844 });
    const dividerEdge = await divider.evaluate((element) => element.getBoundingClientRect().right);
    const summaryEdge = await summary.evaluate((element) => element.getBoundingClientRect().left);
    expect(dividerEdge).toBeLessThanOrEqual(summaryEdge + 1);
  } finally {
    await enlarged.evaluate((element) => element.parentNode?.removeChild(element));
  }
});

test("a reply stays on Home through a live update, and the next invitation takes its place on return", async ({ page, member }) => {
  const email = "home-inline-reply-member@example.test";
  await signUp(page, "home-inline-reply-owner@example.test");
  const garden = await createCommunityWithApi(page, "Home Replies Garden", "Garden owner");
  const invitation = await inviteWithApi(page, garden.id, email);
  await signUp(member, email);
  await joinWithApi(member, invitation, "Garden member");
  const owner = actions(page, garden.id);
  const origin = new URL(page.url()).origin;
  const location = "GardenGate".repeat(12);
  for (const [title, day] of [["First invitation", "15"], ["Second invitation", "16"]]) {
    const response = await page.request.post(`${owner.path}/meetups`, {
      headers: { origin, "idempotency-key": randomUUID() },
      data: { title, localStart: `2040-01-${day}T10:00`, planningZone: "UTC", utcOffsetMinutes: 0,
        durationMinutes: 60, mode: "in-person", location },
    });
    expect(response.status()).toBe(201);
  }
  await member.clock.setFixedTime(new Date("2040-01-11T12:00:00Z"));
  await member.goto(`/c/${garden.slug}/home`);
  const feature = member.getByRole("region", { name: "Needs Your Reply", exact: true });
  await expect(feature.getByRole("heading", { name: "First invitation" })).toBeVisible();
  await expectSummaryLayout(member, feature.locator(".summary-phrases"), ["Sunday, 10:00 AM", "in 4 days", "60 min", "In person", location]);
  await member.setViewportSize(phone);
  await feature.getByRole("button", { name: "Yes", exact: true }).click();
  await expect(feature.getByText("You’re going", { exact: true })).toBeVisible();
  await owner.post("announcements", "A new announcement after replying");
  await expect(member.getByRole("region", { name: "Unread", exact: true })).toContainText("1 unread announcement");
  await expect(feature.getByRole("heading", { name: "First invitation" })).toBeVisible();
  await expect(feature.getByRole("button", { name: "Change", exact: true })).toBeVisible();
  await member.getByRole("link", { name: "Meetups", exact: true }).click();
  await expect(member.getByRole("heading", { name: "Meetups", exact: true, level: 1 })).toBeVisible();
  await member.getByRole("link", { name: "Home", exact: true }).click();
  await expect(feature.getByRole("heading", { name: "Second invitation" })).toBeVisible();
  await expect(feature.getByText("You’re going", { exact: true })).toHaveCount(0);
});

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

test("Home shows this community's unread feeds, leaves read positions alone, and retries beside Meetup content", async ({ page, member }) => {
  const memberEmail = "home-unread-member@example.test";
  // Creating and joining communities are journeys of their own, so this one sets them up through the API.
  await signUp(page, "home-unread-owner@example.test");
  const garden = await createCommunityWithApi(page, "Home Unread Garden", "Garden owner");
  const orchard = await createCommunityWithApi(page, "Home Unread Orchard", "Orchard owner");
  const gardenInvitation = await inviteWithApi(page, garden.id, memberEmail);
  const orchardInvitation = await inviteWithApi(page, orchard.id, memberEmail);
  await signUp(member, memberEmail);
  await joinWithApi(member, gardenInvitation, "Garden member");
  await joinWithApi(member, orchardInvitation, "Orchard member");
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
    const region = target.getByRole("region", { name: "Unread", exact: true });
    return { region, announcements: region.getByRole("link", { name: "Announcements", exact: true }), chat: region.getByRole("link", { name: "Community Chat", exact: true }) };
  };

  await member.goto(home(garden));
  let rows = feedRows(member);
  await expect(rows.announcements).toHaveAttribute("href", `/c/${garden.slug}/chat/announcements`);
  await expect(rows.announcements).toHaveAccessibleDescription("2 unread announcements");
  await expect(rows.chat).toHaveAttribute("href", `/c/${garden.slug}/chat`);
  await expect(rows.chat).toHaveAccessibleDescription("1 unread message");
  await expect(rows.region).not.toContainText("Second garden announcement");
  await expect(rows.region).not.toContainText("A garden chat message");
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
  await expect(orchardRows.announcements).toHaveCount(0);
  await expect(orchardRows.chat).toHaveCount(0);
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
  await expect(member.getByText("Unread", { exact: true })).toHaveCount(2);
  await expect(member.getByText("Second garden announcement", { exact: true })).toBeVisible();
  await expect.poll(() => memberGarden.position("announcements")).toBe(lastAnnouncement.sequence);
  await member.getByRole("link", { name: "Home", exact: true }).click();
  await expect(rows.announcements).toHaveCount(0);
  await expect(rows.announcements.locator(".unread-count")).toHaveCount(0);
  await expect(rows.chat).toHaveAccessibleDescription("1 unread message");
  expect(await memberGarden.position("community")).toBe(recorded.community);
  await member.goto(home(orchard));
  await expect(orchardRows.announcements).toHaveAccessibleDescription("1 unread announcement");
  await expect(orchardRows.chat).toHaveAccessibleDescription("2 unread messages");

  await member.goto(home(garden));
  await rows.chat.click();
  await expect(member).toHaveURL(new RegExp(`/c/${garden.slug}/chat$`));
  await expect(member.getByRole("separator", { name: "New messages", exact: true })).toBeVisible();
  await expect.poll(() => memberGarden.position("community")).toBeGreaterThan(recorded.community);
  await member.getByRole("link", { name: "Home", exact: true }).click();
  await expect(rows.announcements).toHaveCount(0);
  await expect(rows.chat).toHaveCount(0);

  await memberGarden.post("community", "My own garden message");
  await member.reload();
  await expect(rows.chat).toHaveCount(0);

  // One request carries every card's data, so when it fails every card shows its error and one retry reloads them all.
  // An opening live stream also reads Home again a moment later, which is not part of the retry. Holding the stream
  // unanswered keeps that read out of the count.
  const liveStream = /\/api\/communities\/[^/]+\/events(\?|$)/;
  let heldStreams = 0;
  await member.route(liveStream, () => { heldStreams++; });
  let homeReads = 0;
  let homeFails = true;
  await member.route("**/api/communities/*/home", (route) => {
    homeReads++;
    return homeFails ? route.fulfill({ status: 503 }) : route.continue();
  });
  await member.reload();
  const nextMeetup = member.getByRole("region", { name: "Next Meetup", exact: true });
  await expect(rows.region.getByRole("alert")).toBeVisible();
  await expect(nextMeetup.getByRole("alert")).toBeVisible();
  await expect(rows.announcements).toHaveCount(0);
  await expect(rows.chat).toHaveCount(0);
  await expect.poll(() => heldStreams).toBeGreaterThan(0);
  homeFails = false;
  const before = homeReads;
  await rows.region.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(rows.announcements).toHaveCount(0);
  await expect(rows.chat).toHaveCount(0);
  await expect(rows.region.getByRole("alert")).toHaveCount(0);
  await expect(nextMeetup.getByRole("alert")).toHaveCount(0);
  await expect(member.getByRole("region", { name: "Needs Your Reply", exact: true }).getByRole("link", { name: /Garden proposal/ })).toBeVisible();
  // The retry is one more request for the whole page, not one per card.
  expect(homeReads).toBe(before + 1);
  await member.unroute("**/api/communities/*/home");
  await member.unroute(liveStream);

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
});
