import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { breadcrumbLink, createCommunityWithApi, inviteWithApi, joinWithApi, signUp, waitForRouteToSettle } from "./fixtures.js";

const sizes = [
  { name: "320px", viewport: { width: 320, height: 640 }, narrow: true },
  { name: "desktop", viewport: { width: 1280, height: 800 }, narrow: false },
] as const;

/** Members is a tab on desktop and an entry under More on a phone. */
async function membersEntry(page: Page, narrow: boolean) {
  if (!narrow) return page.getByRole("navigation", { name: "Community", exact: true }).getByRole("link", { name: "Members", exact: true });
  const more = page.getByRole("navigation", { name: "Community mobile", exact: true }).getByRole("button", { name: "More", exact: true });
  if (await more.getAttribute("aria-expanded") !== "true") await more.click();
  return page.getByRole("navigation", { name: "Community mobile", exact: true }).getByRole("link", { name: "Members", exact: true });
}

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const { name, viewport, narrow } of sizes) {
  test(`an owner turns the Members Directory off and on, and members follow, at ${name}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const tag = narrow ? "narrow" : "wide";
    const slug = "features-" + tag;
    const ownerContext = await browser.newContext({ viewport, ...(narrow ? { isMobile: true, hasTouch: true } : {}) });
    const memberContext = await browser.newContext({ viewport, ...(narrow ? { isMobile: true, hasTouch: true } : {}) });
    try {
      const owner = await ownerContext.newPage();
      const member = await memberContext.newPage();
      await signUp(owner, `features-owner-${tag}@example.test`);
      await signUp(member, `features-member-${tag}@example.test`);
      const community = await createCommunityWithApi(owner, "Features " + tag, "Olive Owner");
      expect(community.slug).toBe(slug);
      expect(community.features).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"]);
      await joinWithApi(member, await inviteWithApi(owner, community.id, `features-member-${tag}@example.test`), "Pat Member");

      // Before: the member sees the tab and the directory, and learns the owner's profile link.
      await member.goto(`/c/${slug}/home`);
      await expect(await membersEntry(member, narrow)).toBeVisible();
      await (await membersEntry(member, narrow)).click();
      await expect(member.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
      const profileLink = member.getByRole("link", { name: /Olive Owner/ });
      const profilePath = await profileLink.getAttribute("href");
      expect(profilePath).toMatch(new RegExp(`^/c/${slug}/members/[0-9a-f-]+$`));
      await profileLink.click();
      await expect(await breadcrumbLink(member, "Back to Members")).toHaveAttribute("href", `/c/${slug}/members`);

      // The owner finds the switch under Admin, then Features.
      await owner.goto(`/c/${slug}/admin`);
      await owner.getByRole("main").getByRole("link", { name: "Features", exact: true }).click();
      await expect(owner.getByRole("heading", { name: "Features", exact: true, level: 1 })).toBeVisible();
      await expect(owner.getByRole("heading", { name: "Main Areas", exact: true })).toBeVisible();
      await expect(owner.getByRole("heading", { name: "Extras", exact: true })).toBeVisible();
      const row = owner.getByRole("main").getByRole("link", { name: /^Members Directory/ });
      await expect(row).toContainText("On");
      if (narrow) expect(await noSidewaysScroll(owner)).toBe(true);
      await row.click();
      await expect(owner.getByRole("heading", { name: "Members Directory", exact: true, level: 1 })).toBeVisible();
      await (await breadcrumbLink(owner, "Back to Features")).waitFor();
      if (narrow) expect(await noSidewaysScroll(owner)).toBe(true);

      // Off asks first, names what members lose, and saves nothing until confirmed.
      await owner.getByRole("radio", { name: "Off", exact: true }).check();
      await owner.getByRole("button", { name: "Save changes", exact: true }).click();
      const confirmation = owner.getByText("Turn off Members Directory?", { exact: true });
      await expect(confirmation).toBeVisible();
      const lead = owner.locator(".feature-confirm");
      await expect(lead.getByText(/Members no longer see the Members tab or the list of members\./)).toBeVisible();
      await expect(lead.getByText(/Nothing is deleted, and turning it on again brings everything back\. Members are not notified\./)).toBeVisible();
      await expect(owner.getByRole("button", { name: "Turn off Members Directory", exact: true })).toBeFocused();
      if (narrow) expect(await noSidewaysScroll(owner)).toBe(true);
      await owner.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(confirmation).toHaveCount(0);
      await expect(owner.getByRole("button", { name: "Save changes", exact: true })).toBeFocused();
      await expect(owner.getByRole("radio", { name: "Off", exact: true })).toBeChecked();
      await owner.getByRole("button", { name: "Save changes", exact: true }).click();
      await owner.getByRole("button", { name: "Turn off Members Directory", exact: true }).click();
      await expect(owner.getByText("Members Directory turned off.", { exact: true })).toBeVisible();

      // The owner's own tab goes at once, without a reload.
      await expect(owner.getByRole("navigation", { name: "Community", exact: true }).getByRole("link", { name: "Members", exact: true })).toHaveCount(0);
      if (narrow) {
        await owner.getByRole("navigation", { name: "Community mobile", exact: true }).getByRole("button", { name: "More", exact: true }).click();
        await expect(owner.getByRole("navigation", { name: "Community mobile", exact: true }).getByRole("link", { name: "Members", exact: true })).toHaveCount(0);
      }

      // The member loses the tab and the list, and keeps profiles and New Message.
      await member.goto(`/c/${slug}/home`);
      await expect(member.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      if (narrow) {
        await member.getByRole("navigation", { name: "Community mobile", exact: true }).getByRole("button", { name: "More", exact: true }).click();
        await expect(member.getByRole("navigation", { name: "Community mobile", exact: true }).getByRole("link", { name: "Discussions", exact: true })).toBeVisible();
      }
      await expect(await membersEntry(member, narrow)).toHaveCount(0);
      await member.goto(`/c/${slug}/members`);
      await expect(member.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
      await member.goto(profilePath ?? "");
      await expect(member.getByRole("heading", { name: "Olive Owner", level: 1 })).toBeVisible();
      await expect(member.getByRole("link", { name: "Back to Members", exact: true })).toHaveCount(0);
      const header = member.getByRole("banner");
      // With no directory to go back to, a phone's way back is Home; wider screens keep the brand and the tabs.
      if (narrow) await expect(await breadcrumbLink(member, "Back to Home")).toHaveAttribute("href", `/c/${slug}/home`);
      else await expect(header.getByRole("link", { name: "folkstead", exact: true })).toHaveAttribute("href", "/communities");
      if (narrow) {
        await member.addStyleTag({ content: "main > :last-child::after { content: ''; display: block; height: 1600px; }" });
        await waitForRouteToSettle(member);
        await member.evaluate(() => window.scrollTo(0, 400));
        await expect(header.locator(".topbar-title")).toHaveText("Olive Owner");
      }
      await member.goto(`/c/${slug}/chat/messages/new`);
      await expect(member.getByText("Olive Owner", { exact: true }).first()).toBeVisible();

      // Turning it on needs no confirmation, and the tab returns.
      await owner.goto(`/c/${slug}/admin/features/members-directory`);
      await owner.getByRole("radio", { name: "On", exact: true }).check();
      await owner.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(owner.getByText("Members Directory turned on.", { exact: true })).toBeVisible();
      await expect(owner.getByText("Turn off Members Directory?", { exact: true })).toHaveCount(0);
      await member.goto(`/c/${slug}/home`);
      await expect(await membersEntry(member, narrow)).toBeVisible();
    } finally {
      await ownerContext.close();
      await memberContext.close();
    }
  });
}
