import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { createCommunityWithApi, inviteWithApi, join, joinWithApi, setFeature, signUp } from "./fixtures.js";

const sizes = [
  { name: "320px", viewport: { width: 320, height: 640 }, narrow: true },
  { name: "desktop", viewport: { width: 1280, height: 800 }, narrow: false },
] as const;

/** The navigation this width shows. A phone's More menu is part of it, so call `openMore` first to look under More. */
function navigation(page: Page, narrow: boolean) {
  return page.getByRole("navigation", { name: narrow ? "Community mobile" : "Community", exact: true });
}

async function openMore(page: Page, narrow: boolean) {
  if (!narrow) return;
  const more = navigation(page, narrow).getByRole("button", { name: "More", exact: true });
  if (await more.getAttribute("aria-expanded") !== "true") await more.click();
}

/** Every Chat entry this width offers: the tab, and on a phone the entry under More as well. */
async function chatEntries(page: Page, narrow: boolean) {
  await openMore(page, narrow);
  return navigation(page, narrow).getByRole("link", { name: "Chat", exact: true });
}

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const unavailable = (page: Page) => page.getByRole("heading", { name: "This page is unavailable.", exact: true });

for (const { name, viewport, narrow } of sizes) {
  test(`an owner turns Chat off and on, and members and other areas follow, at ${name}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const tag = narrow ? "narrow" : "wide";
    const context = (extra: Record<string, unknown> = {}) => browser.newContext({ viewport, ...(narrow ? { isMobile: true, hasTouch: true } : {}), ...extra });
    const ownerContext = await context();
    const memberContext = await context();
    const lateContext = await context();
    try {
      const owner = await ownerContext.newPage();
      const member = await memberContext.newPage();
      const late = await lateContext.newPage();
      const errors: string[] = [];
      for (const current of [owner, member, late]) current.on("pageerror", (error) => errors.push(error.message));
      const memberEmail = `chat-switch-member-${tag}@example.test`;
      const lateEmail = `chat-switch-late-${tag}@example.test`;
      await signUp(owner, `chat-switch-owner-${tag}@example.test`);
      await signUp(member, memberEmail);
      const community = await createCommunityWithApi(owner, "Chat Switch " + tag, "Olive Owner");
      const slug = community.slug;
      await joinWithApi(member, await inviteWithApi(owner, community.id, memberEmail), "Pat Member");
      const origin = new URL(owner.url()).origin;

      // History: a message in Community Chat, which the member has not read.
      const history = "Chat switch history " + tag;
      await owner.goto(`/c/${slug}/chat`);
      await owner.getByLabel("Message", { exact: true }).fill(history);
      await owner.getByRole("button", { name: "Send", exact: true }).click();
      await expect(owner.getByText(history, { exact: true })).toBeVisible();
      await expect(await chatEntries(owner, narrow)).toBeVisible();

      // While Chat is on, the member sees the tab, the unread count, and the Home card.
      await member.goto(`/c/${slug}/home`);
      await expect(member.getByRole("heading", { name: "Announcements & Chat", exact: true })).toBeVisible();
      await expect(await chatEntries(member, narrow)).toBeVisible();
      await expect(member.locator(".sr-only", { hasText: /\d+ unread in Chat/ })).toBeAttached();

      // A Meetup, for the checks below. Chat is still on, so it can be shared.
      const created = await owner.request.post(`/api/communities/${community.id}/meetups`, {
        headers: { origin, "idempotency-key": randomUUID() },
        data: { title: "Chat switch meetup " + tag, localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Garden gate" },
      });
      expect(created.status()).toBe(201);
      const meetupUrl = `/c/${slug}/meetups/${meetupWriteResultSchema.parse(await created.json()).id}`;
      await owner.goto(meetupUrl);
      await expect(owner.getByRole("button", { name: "Share in Community Chat", exact: true })).toBeVisible();

      // Off asks first, and names what members lose and that nothing is deleted.
      await owner.goto(`/c/${slug}/admin/features`);
      await expect(owner.getByRole("heading", { name: "Features", exact: true, level: 1 })).toBeVisible();
      await owner.getByRole("main").getByRole("link", { name: /^Chat On/ }).click();
      await expect(owner.getByRole("heading", { name: "Chat", exact: true, level: 1 })).toBeVisible();
      await owner.getByRole("radio", { name: "Off", exact: true }).check();
      await owner.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(owner.getByText("Turn off Chat?", { exact: true })).toBeVisible();
      const confirmation = owner.locator(".feature-confirm");
      await expect(confirmation.getByText(/Members no longer see the Chat tab, Community Chat, Announcements, or direct messages/)).toBeVisible();
      await expect(confirmation.getByText(/Nothing is deleted, and turning it on again brings everything back\. Members are not notified\./)).toBeVisible();
      if (narrow) expect(await noSidewaysScroll(owner)).toBe(true);
      await owner.getByRole("button", { name: "Turn off Chat", exact: true }).click();
      await expect(owner.getByText("Chat turned off.", { exact: true })).toBeVisible();

      // The owner's own tab goes at once, without a reload, on a phone from More as well.
      await expect(await chatEntries(owner, narrow)).toHaveCount(0);

      // The member loses the tab, the unread count, and the Home card, and the page asks Chat for nothing.
      const chatApi = new RegExp(`/api/communities/${community.id}/(chat|chat-arrivals|direct-messages)(/|$)`);
      const chatRequests: string[] = [];
      member.on("request", (request) => {
        if (chatApi.test(new URL(request.url()).pathname)) chatRequests.push(request.url());
      });
      await member.goto(`/c/${slug}/home`);
      await expect(member.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      await expect(member.getByRole("heading", { name: "Announcements & Chat", exact: true })).toHaveCount(0);
      await expect(await chatEntries(member, narrow)).toHaveCount(0);
      await expect(member.locator(".sr-only", { hasText: /unread in Chat/ })).toHaveCount(0);
      await member.waitForTimeout(500);
      expect(chatRequests).toEqual([]);

      // Old links, to Chat and to a direct message, are unavailable and ask for nothing.
      for (const path of ["chat", "chat/announcements", "chat/messages", "chat/messages/new", "chat/messages/" + randomUUID(), "chat/search?q=history"]) {
        await member.goto(`/c/${slug}/${path}`);
        await expect(unavailable(member), path).toBeVisible();
      }
      expect(chatRequests).toEqual([]);
      if (narrow) expect(await noSidewaysScroll(member)).toBe(true);

      // The account's Chat sounds setting belongs to the account, so it stays.
      await member.goto("/account/notifications");
      await expect(member.getByRole("heading", { name: "Chat Sounds", exact: true })).toBeVisible();

      // A Meetup is replied to without error, and offers no way to share it into Chat, to a member or the owner.
      await member.goto(meetupUrl);
      await expect(member.getByRole("heading", { name: "Chat switch meetup " + tag, level: 1 })).toBeVisible();
      await expect(member.getByRole("button", { name: "Share in Community Chat", exact: true })).toHaveCount(0);
      await member.getByRole("radio", { name: "Yes", exact: true }).check();
      await member.getByRole("button", { name: "Save RSVP", exact: true }).click();
      await expect(member.getByText("RSVP saved.", { exact: true })).toBeVisible();
      await owner.goto(meetupUrl);
      await expect(owner.getByRole("heading", { name: "Chat switch meetup " + tag, level: 1 })).toBeVisible();
      await expect(owner.getByRole("button", { name: "Share in Community Chat", exact: true })).toHaveCount(0);

      // A Meetup is saved without error: the owner changes where it meets.
      const meetupId = meetupUrl.split("/").at(-1) ?? "";
      const detail = meetupDetailSchema.parse(await (await owner.request.get(`/api/communities/${community.id}/meetups/${meetupId}`)).json());
      const edited = await owner.request.patch(`/api/communities/${community.id}/meetups/${meetupId}`, {
        headers: { origin, "idempotency-key": randomUUID() },
        data: { title: detail.title, localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Garden gate, east side", arrivalNote: "", expectedVersion: detail.version },
      });
      expect(edited.status(), "edit the meetup").toBeLessThan(300);

      // A Discussion offers no way to share into Chat either.
      await owner.goto(`/c/${slug}/conversations`);
      await owner.getByLabel("Topic", { exact: true }).fill("Chat switch topic " + tag);
      await owner.getByLabel("Your message", { exact: true }).fill("Which weekend suits everyone?");
      await owner.getByRole("button", { name: "Post discussion" }).click();
      await owner.getByRole("link", { name: "Chat switch topic " + tag, exact: true }).click();
      await expect(owner.getByRole("heading", { name: "Chat switch topic " + tag, level: 1 })).toBeVisible();
      await expect(owner.getByRole("button", { name: "Share in Community Chat", exact: true })).toHaveCount(0);

      // Open reports stay reachable for the owner.
      await owner.goto(`/c/${slug}/admin/reports`);
      await expect(owner.getByRole("heading", { name: "Reports", exact: true, level: 1 })).toBeVisible();

      // A new member accepts an invitation without error, and is not announced anywhere.
      const invitation = await inviteWithApi(owner, community.id, lateEmail);
      await signUp(late, lateEmail, new URL(invitation).pathname);
      await join(late, community.name, "Late Member");
      await expect(await chatEntries(late, narrow)).toHaveCount(0);

      // On again: the earlier message is there, and nothing was posted for the time Chat was off.
      await setFeature(owner, slug, "Chat", "On");
      await owner.goto(`/c/${slug}/chat`);
      await expect(owner.getByText(history, { exact: true })).toBeVisible();
      await expect(owner.getByText("Late Member joined the community.", { exact: true })).toHaveCount(0);
      await expect(owner.getByText(/is attending/)).toHaveCount(0);
      await expect(await chatEntries(owner, narrow)).toBeVisible();
      if (narrow) expect(await noSidewaysScroll(owner)).toBe(true);
      await member.goto(`/c/${slug}/home`);
      await expect(member.getByRole("heading", { name: "Announcements & Chat", exact: true })).toBeVisible();
      await expect(await chatEntries(member, narrow)).toBeVisible();
      await member.goto(`/c/${slug}/chat`);
      await expect(member.getByText(history, { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await ownerContext.close();
      await memberContext.close();
      await lateContext.close();
    }
  });
}
