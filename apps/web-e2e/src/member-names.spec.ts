import { expect, test } from "@playwright/test";
import { memberDirectorySchema } from "#members/contracts";
import { createCommunity, guidelines, hideJoinMonth, invite, join, signUp, skipSetup } from "./fixtures.js";

const taken = "That name is already used in this community. Choose a different one.";

test("member names are unique within a community, reusable across communities, and owners are labeled", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const firstContext = await browser.newContext();
  const secondContext = await browser.newContext({ viewport: { width: 320, height: 844 } });
  try {
    const first = await firstContext.newPage();
    const second = await secondContext.newPage();
    const secondEmail = "names-second@example.test";
    await signUp(page, "names-owner@example.test");
    await signUp(first, "names-first@example.test");
    await signUp(second, secondEmail);

    await createCommunity(page, "Name Table", "Olive Owner");
    await first.goto(await invite(page, "names-first@example.test"));
    await join(first, "Name Table", "Pat Fisher");
    const secondLink = await invite(page, secondEmail);

    await second.goto(secondLink);
    await expect(second.getByRole("heading", { name: "A seat at Name Table." })).toBeVisible();
    const name = second.getByLabel(/Your name here/);
    await name.fill("  pat   FISHER ");
    await second.getByRole("checkbox", { name: "I agree to these community guidelines." }).check();
    await expect(second.getByText(guidelines, { exact: true })).toBeVisible();
    await second.getByRole("button", { name: "Join community" }).click();
    await expect(second.getByText(taken, { exact: true })).toBeVisible();
    await expect(name).toHaveValue("  pat   FISHER ");
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(second).toHaveURL(/\/invitations\//);
    await name.fill("Robin Reed");
    await second.getByRole("button", { name: "Join community" }).click();
    await skipSetup(second);
    await expect(second.getByText(/Good (?:morning|afternoon|evening), Robin Reed$/)).toBeVisible();

    const badgeLabel = "AvailableToTalkAboutYourCommunityAndUpcomingEvents";
    const badges = [{ feature: "available-to-call", label: badgeLabel }];
    const directoryRoute = "**/api/communities/*/members";
    await second.route(directoryRoute, async (route) => {
      const response = await route.fetch();
      const directory = memberDirectorySchema.parse(await response.json());
      await route.fulfill({ response, json: {
        ...directory, members: directory.members.map((member) => member.owner ? { ...member, badges } : member),
      } });
    });
    await second.goto("/c/name-table/members");
    const owner = second.getByRole("listitem").filter({ hasText: "Olive Owner" });
    await expect(owner.getByText("Owner", { exact: true })).toBeVisible();
    const ownerLink = owner.getByRole("link", { name: `Olive Owner Owner ${badgeLabel}`, exact: true });
    await expect(ownerLink).toBeVisible();
    const directoryBadge = ownerLink.getByText(badgeLabel, { exact: true });
    await expect(directoryBadge).toBeVisible();
    const badgeFit = await directoryBadge.evaluate((element) => {
      const row = element.closest("li")?.getBoundingClientRect();
      if (!row) throw new Error("Expected the badge inside a directory row.");
      const badge = element.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(element);
      const lines = Array.from(text.getClientRects());
      return {
        inRow: badge.left >= row.left && badge.right <= row.right && badge.top >= row.top && badge.bottom <= row.bottom,
        wraps: lines.length > 1,
        textFits: lines.every((line) => line.left >= badge.left && line.right <= badge.right && line.top >= badge.top && line.bottom <= badge.bottom),
      };
    });
    expect(badgeFit).toEqual({ inRow: true, wraps: true, textFits: true });
    await expect(second.getByRole("listitem").filter({ hasText: "Pat Fisher" }).getByText("Owner", { exact: true })).toHaveCount(0);
    const memberName = second.getByText("Pat Fisher", { exact: true });
    await expect(memberName).toHaveCSS("font-size", "17px");
    await expect(memberName).toHaveCSS("font-weight", "600");
    const self = second.getByRole("listitem").filter({ hasText: "Robin Reed" }).getByText("(You)", { exact: true });
    await expect(self).toHaveCSS("font-size", "14px");
    await expect(self).toHaveCSS("font-weight", "400");
    expect(await second.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await second.unroute(directoryRoute);

    const badgeRoute = "**/api/communities/*/members/*/profile";
    await second.route(badgeRoute, async (route) => {
      const response = await route.fetch();
      const profile: unknown = await response.json();
      if (!response.ok() || !profile || typeof profile !== "object") throw new Error("Expected a shared member profile.");
      await route.fulfill({ response, json: { ...profile, badges } });
    });
    await ownerLink.click();
    const badge = second.locator(".masthead").getByText(badgeLabel, { exact: true });
    await expect(badge).toBeVisible();
    expect(await badge.evaluate((element) => element.getBoundingClientRect().right <= innerWidth)).toBe(true);
    expect(await second.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(second.locator(".masthead time")).toHaveText(/^[A-Z][a-z]+ \d{4}$/);
    await expect(second.getByText("Nothing shared with you yet")).toHaveCount(0);
    await page.goto("/c/name-table/profile#privacy");
    await hideJoinMonth(page);
    await second.reload();
    await expect(second.locator(".masthead time")).toHaveCount(0);
    const empty = second.getByRole("heading", { name: "Nothing shared with you yet" }).locator("..");
    await expect(empty).toBeVisible();
    // Measure together because the Message action can appear below the masthead after it loads.
    const gaps = await badge.or(empty).evaluateAll(([badgeElement, emptyPanel]) => {
      if (!badgeElement || !emptyPanel) throw new Error("Expected to see the profile badge and the following panel.");
      const action = document.querySelector(".profile-actions")?.getBoundingClientRect();
      const masthead = badgeElement.closest(".masthead")?.getBoundingClientRect();
      if (!masthead) throw new Error("Expected the badge in the masthead.");
      return {
        padding: masthead.bottom - badgeElement.getBoundingClientRect().bottom,
        end: emptyPanel.getBoundingClientRect().top - (action ?? masthead).bottom,
      };
    });
    expect(gaps.padding).toBeCloseTo(22, 0);
    expect(gaps.end).toBeGreaterThanOrEqual(0);
    await second.unroute(badgeRoute);

    await page.goto("/communities");
    await createCommunity(page, "Name Garden", "Olive Owner");
    await second.goto(await invite(page, secondEmail));
    await join(second, "Name Garden", "Pat Fisher");
    await second.goto("/c/name-table/profile");
    await expect(second.getByText("Changes here apply to your profile in Name Table.")).toBeVisible();
    const nameRow = second.getByRole("button", { name: /^Display name/ });
    await nameRow.click();
    await expect(second.getByText("Everyone in this community can see this name.")).toBeVisible();
    const editName = second.getByRole("textbox", { name: "Display name" });
    await editName.fill("pat   FISHER");
    await second.getByRole("button", { name: "Save display name" }).click();
    await expect(second.getByText(taken, { exact: true })).toBeVisible();
    await expect(editName).toHaveValue("pat   FISHER");
    await editName.fill("Robin in Name Table");
    await second.getByRole("button", { name: "Save display name" }).click();
    await expect(second.getByText("Display name saved.", { exact: true })).toBeVisible();
    await expect(nameRow).toContainText("Robin in Name Table");
    await expect(nameRow).toBeFocused();
    await second.getByRole("link", { name: "View profile", exact: true }).click();
    await expect(second.getByRole("heading", { name: "Robin in Name Table" })).toBeVisible();
    await second.goto("/c/name-garden/profile/view");
    await expect(second.getByRole("heading", { name: "Pat Fisher", exact: true })).toBeVisible();
  } finally {
    await firstContext.close();
    await secondContext.close();
  }
});
