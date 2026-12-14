import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, openAccountMenu, signUp } from "./fixtures.js";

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
  test(`staff make the Members Directory unavailable to one community and available again, at ${name}`, async ({ browser }) => {
    test.setTimeout(180_000);
    const tag = narrow ? "narrow" : "wide";
    const mobile = narrow ? { isMobile: true, hasTouch: true } : {};
    const contexts = await Promise.all(Array.from({ length: 5 }, () => browser.newContext({ viewport, ...mobile })));
    try {
      const [ownerAContext, memberAContext, ownerBContext, memberBContext, staffContext] = contexts;
      if (!ownerAContext || !memberAContext || !ownerBContext || !memberBContext || !staffContext) throw new Error("Expected five browser contexts");
      const [ownerA, memberA, ownerB, memberB, staff] = await Promise.all(contexts.map((context) => context.newPage()));
      if (!ownerA || !memberA || !ownerB || !memberB || !staff) throw new Error("Expected five pages");

      // Two communities, each with an owner and a member.
      const emails = { ownerA: `avail-owner-a-${tag}@example.test`, memberA: `avail-member-a-${tag}@example.test`, ownerB: `avail-owner-b-${tag}@example.test`, memberB: `avail-member-b-${tag}@example.test` };
      await signUp(ownerA, emails.ownerA);
      await signUp(memberA, emails.memberA);
      await signUp(ownerB, emails.ownerB);
      await signUp(memberB, emails.memberB);
      const communityA = await createCommunityWithApi(ownerA, "Avail A " + tag, "Alder Owner");
      const communityB = await createCommunityWithApi(ownerB, "Avail B " + tag, "Birch Owner");
      await joinWithApi(memberA, await inviteWithApi(ownerA, communityA.id, emails.memberA), "Ash Member");
      await joinWithApi(memberB, await inviteWithApi(ownerB, communityB.id, emails.memberB), "Beech Member");

      // Staff reach the community from the account menu.
      await signUp(staff, `feature-availability-staff-${tag}@example.test`);
      await (await openAccountMenu(staff)).getByRole("link", { name: "Staff Communities", exact: true }).click();
      await expect(staff.getByRole("heading", { name: "Staff Communities", exact: true, level: 1 })).toBeVisible();
      if (narrow) expect(await noSidewaysScroll(staff)).toBe(true);
      await staff.getByRole("main").getByRole("link", { name: new RegExp("^" + communityA.name) }).click();
      await expect(staff.getByRole("heading", { name: communityA.name, exact: true, level: 1 })).toBeVisible();
      await expect(staff.getByText("No changes yet.", { exact: true })).toBeVisible();
      if (narrow) expect(await noSidewaysScroll(staff)).toBe(true);
      const directory = staff.getByLabel("Members Directory", { exact: true });
      await expect(staff.getByLabel("Members Directory", { exact: true })).toHaveAccessibleDescription("Available to this community.");
      await directory.selectOption({ label: "Not available" });
      await staff.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(staff.getByText(`${communityA.name} saved.`, { exact: true })).toBeVisible();
      await expect(staff.getByText("Locked: Not included in your plan.", { exact: true })).toBeVisible();
      const changes = staff.getByRole("region", { name: "Recent Changes" });
      await expect(changes.getByText("Members Directory changed from Follow plan to Not available.", { exact: true })).toBeVisible();
      await expect(changes.getByText(/Platform test account/)).toBeVisible();
      if (narrow) expect(await noSidewaysScroll(staff)).toBe(true);

      // The owner of A sees the feature locked, and not as a link.
      await ownerA.goto(`/c/${communityA.slug}/admin/features`);
      const lockedRow = ownerA.getByRole("main").getByRole("listitem").filter({ hasText: "Members Directory" }).first();
      await expect(lockedRow.locator(".feature-locked")).toHaveCSS("row-gap", "4px");
      await expect(lockedRow).toContainText("Locked");
      await expect(lockedRow).toContainText("Not included in your plan");
      await expect(ownerA.getByRole("main").getByRole("link", { name: /^Members Directory/ })).toHaveCount(0);
      if (narrow) expect(await noSidewaysScroll(ownerA)).toBe(true);

      // A's member loses the Members entry and the page.
      await memberA.goto(`/c/${communityA.slug}/home`);
      await expect(memberA.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      await expect(await membersEntry(memberA, narrow)).toHaveCount(0);
      await memberA.goto(`/c/${communityA.slug}/members`);
      await expect(memberA.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();

      // Community B is unaffected.
      await memberB.goto(`/c/${communityB.slug}/home`);
      await expect(await membersEntry(memberB, narrow)).toBeVisible();
      await (await membersEntry(memberB, narrow)).click();
      await expect(memberB.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
      await expect(memberB.getByRole("link", { name: /Birch Owner/ })).toBeVisible();
      await ownerB.goto(`/c/${communityB.slug}/admin/features`);
      const rowB = ownerB.getByRole("main").getByRole("link", { name: /^Members Directory/ });
      await expect(rowB).toHaveCSS("row-gap", "4px");
      await expect(rowB).toContainText("On");

      // Staff make it available again; the member's entry and the same directory return.
      await staff.getByLabel("Members Directory", { exact: true }).selectOption({ label: "Follow plan" });
      await staff.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(staff.getByLabel("Members Directory", { exact: true })).toHaveAccessibleDescription("Available to this community.");
      await expect(changes.getByText("Members Directory changed from Not available to Follow plan.", { exact: true })).toBeVisible();
      await memberA.goto(`/c/${communityA.slug}/home`);
      await expect(await membersEntry(memberA, narrow)).toBeVisible();
      await (await membersEntry(memberA, narrow)).click();
      await expect(memberA.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
      await expect(memberA.getByRole("link", { name: /Alder Owner/ })).toBeVisible();
      await ownerA.goto(`/c/${communityA.slug}/admin/features`);
      await expect(ownerA.getByRole("main").getByRole("link", { name: /^Members Directory/ })).toContainText("On");

      // Owners are not staff.
      await ownerA.goto("/staff/communities");
      await expect(ownerA.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
}
