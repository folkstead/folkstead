import { expect, test } from "@playwright/test";
import type { Page, Request } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, openCommunitySwitcher, signUp } from "./fixtures.js";

const sizes = [
  { name: "320px", viewport: { width: 320, height: 640 }, narrow: true },
  { name: "desktop", viewport: { width: 1280, height: 800 }, narrow: false },
] as const;

/** The tabs a member sees, in order, and the route each leads to. Members is off here, and a member has no Admin. */
const tabs = [
  { label: "Home", path: "home" },
  { label: "Meetups", path: "meetups" },
  { label: "Chat", path: "chat" },
  { label: "Discussions", path: "conversations" },
  { label: "Profile", path: "profile" },
  { label: "Help", path: "help" },
] as const;

const phoneBarTabs = 3;

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Every link a member can reach in the community navigation, in order: the desktop tabs, or the phone bar and then More. */
async function navigationLinks(page: Page, narrow: boolean) {
  if (!narrow) return (await page.getByRole("navigation", { name: "Community", exact: true }).getByRole("link").allInnerTexts()).map((text) => text.trim());
  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  const bar = (await nav.getByRole("link").allInnerTexts()).map((text) => text.trim());
  await nav.getByRole("button", { name: "More", exact: true }).click();
  // The page behind the sheet is inert, so the bar's own links are read before it opens.
  const all = [...bar, ...(await nav.getByRole("dialog", { name: "More", exact: true }).getByRole("link").allInnerTexts()).map((text) => text.trim())];
  await page.keyboard.press("Escape");
  expect(bar).toHaveLength(phoneBarTabs);
  return all;
}

async function openTab(page: Page, narrow: boolean, label: string) {
  if (!narrow) return page.getByRole("navigation", { name: "Community", exact: true }).getByRole("link", { name: label, exact: true }).click();
  const nav = page.getByRole("navigation", { name: "Community mobile", exact: true });
  const index = tabs.findIndex((tab) => tab.label === label);
  if (index >= phoneBarTabs) await nav.getByRole("button", { name: "More", exact: true }).click();
  return nav.getByRole("link", { name: label, exact: true }).click();
}

/** Home has settled when its unread card has its counts. */
async function homeSettled(page: Page) {
  await expect(page.getByRole("heading", { name: "Next Meetup", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Announcements & Chat", exact: true }).getByRole("link", { name: "Community Chat", exact: true })).toHaveAccessibleDescription("You’re caught up.");
}

for (const { name, viewport, narrow } of sizes) {
  test(`a community with the Members Directory off makes no directory request, at ${name}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const tag = narrow ? "narrow" : "wide";
    const options = { viewport, ...(narrow ? { isMobile: true, hasTouch: true } : {}) };
    const ownerContext = await browser.newContext(options);
    const memberContext = await browser.newContext(options);
    try {
      const owner = await ownerContext.newPage();
      const member = await memberContext.newPage();
      await signUp(owner, `areas-owner-${tag}@example.test`);
      await signUp(member, `areas-member-${tag}@example.test`);
      const community = await createCommunityWithApi(owner, "Areas " + tag, "Olive Owner");
      await joinWithApi(member, await inviteWithApi(owner, community.id, `areas-member-${tag}@example.test`), "Pat Member");
      const slug = community.slug;
      const origin = new URL(owner.url()).origin;
      const feature = `/api/communities/${community.id}/features/members-directory`;
      const setDirectory = async (mode: "on" | "off", expectedMode: "on" | "off") => {
        const response = await owner.request.patch(feature, { headers: { origin }, data: { mode, expectedMode } });
        expect(response.ok(), `turn the directory ${mode}`).toBe(true);
      };

      // Only the directory list is the endpoint under test: choices, a member's own profile, and a profile by id are other endpoints.
      // Every attempt counts for the directory, even one that is cancelled. Home counts the requests that finished: the dev
      // build mounts a page twice under StrictMode, which cancels the first read.
      const requests: Request[] = [];
      const finished: Request[] = [];
      const paths = (list: Request[]) => list.map((request) => ({ method: request.method(), path: new URL(request.url()).pathname }));
      const directoryList = () => paths(requests).filter(({ method, path }) => method === "GET" && path === `/api/communities/${community.id}/members`);
      const homeReads = () => paths(finished).filter(({ method, path }) => method === "GET" && path === `/api/communities/${community.id}/home`);

      await setDirectory("off", "on");
      member.on("request", (request) => requests.push(request));
      member.on("requestfinished", (request) => finished.push(request));

      // Home: one request for the whole page, however many cards it draws, plus at most one catch-up when the live stream first opens.
      await member.goto(`/c/${slug}/home`);
      await homeSettled(member);
      expect(homeReads().length).toBeGreaterThanOrEqual(1);
      expect(homeReads().length).toBeLessThanOrEqual(2);
      if (narrow) expect(await noSidewaysScroll(member)).toBe(true);

      // The tabs: no Members anywhere, and the rest in order.
      expect(await navigationLinks(member, narrow)).toEqual(tabs.map(({ label }) => label));
      if (narrow) expect(await noSidewaysScroll(member)).toBe(true);

      // Every remaining tab, Home last so it loads a second time (with the live stream already open).
      for (const { label, path } of tabs.slice(1)) {
        await openTab(member, narrow, label);
        await expect(member).toHaveURL(new RegExp(`/c/${slug}/${path}$`));
        await expect(member.getByRole("main")).toBeVisible();
      }
      const beforeReturnHome = homeReads().length;
      expect(beforeReturnHome).toBeLessThanOrEqual(2);
      await openTab(member, narrow, "Home");
      await expect(member).toHaveURL(new RegExp(`/c/${slug}/home$`));
      await homeSettled(member);
      expect(homeReads()).toHaveLength(beforeReturnHome + 1);

      // The community switcher, and the directory's address typed in directly.
      await openCommunitySwitcher(member);
      await member.keyboard.press("Escape");
      await member.goto(`/c/${slug}/members`);
      await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
      expect(directoryList()).toEqual([]);

      // The check is real: with the directory on again the tab returns, and opening it makes exactly that request.
      await setDirectory("on", "off");
      requests.length = 0;
      finished.length = 0;
      await member.goto(`/c/${slug}/home`);
      await homeSettled(member);
      expect(homeReads().length).toBeGreaterThanOrEqual(1);
      expect(homeReads().length).toBeLessThanOrEqual(2);
      expect(directoryList()).toEqual([]);
      const labels = await navigationLinks(member, narrow);
      expect(labels).toEqual(["Home", "Meetups", "Chat", "Discussions", "Members", "Profile", "Help"]);
      if (narrow) {
        const nav = member.getByRole("navigation", { name: "Community mobile", exact: true });
        await nav.getByRole("button", { name: "More", exact: true }).click();
        await nav.getByRole("link", { name: "Members", exact: true }).click();
      } else {
        await member.getByRole("navigation", { name: "Community", exact: true }).getByRole("link", { name: "Members", exact: true }).click();
      }
      await expect(member.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
      await expect.poll(() => directoryList().length).toBe(1);
    } finally {
      await ownerContext.close();
      await memberContext.close();
    }
  });
}
