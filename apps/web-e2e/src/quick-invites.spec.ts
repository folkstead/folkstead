import { expect, test } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";

for (const width of [320, 1280]) {
  test(`posts a quick invite, responds from Chat, and moves a cancelled invite to history at ${width}px`, async ({ browser }) => {
    test.setTimeout(90_000);
    const viewport = { width, height: 800 };
    const ownerContext = await browser.newContext({ viewport, hasTouch: width === 320, isMobile: width === 320 });
    const memberContext = await browser.newContext({ viewport, hasTouch: width === 320, isMobile: width === 320 });
    try {
      const organizer = await ownerContext.newPage();
      const member = await memberContext.newPage();
      const email = `quick-invite-member-${width}@example.test`;
      await signUp(organizer, `quick-invite-organizer-${width}@example.test`);
      const community = await createCommunityWithApi(organizer, "Quick Invite Garden " + width, "Olive Organizer");
      await signUp(member, email);
      await joinWithApi(member, await inviteWithApi(organizer, community.id, email), "Alex Member");
      const root = "/c/" + community.slug;
      const title = "Coffee in an hour?";
      await member.goto(root + "/chat");
      await organizer.goto(root + "/home");
      await organizer.getByRole("link", { name: "Anyone free?", exact: true }).click();
      await expect(organizer.getByRole("heading", { name: "New Quick Invite" })).toBeVisible();
      await organizer.getByLabel("Title", { exact: true }).fill(title);
      await organizer.getByLabel("Place name").fill("Garden cafe");
      if (width === 320) {
        await organizer.route("**/api/communities/*/meetups/quick-invites", async (route) => {
          const response = await route.fetch();
          expect(response.status()).toBe(201);
          await route.abort();
        }, { times: 1 });
      }
      await organizer.getByRole("button", { name: "Post invite" }).click();
      if (width === 320) {
        await expect(organizer.getByLabel("Title", { exact: true })).toBeDisabled();
        await organizer.getByRole("button", { name: "Retry save" }).click();
      }
      await expect(organizer.getByRole("heading", { name: title })).toBeVisible();
      const detail = organizer.url();

      const card = member.locator(".chat-card").filter({ hasText: title });
      await expect(card).toBeVisible();
      await card.getByRole("button", { name: "I’m interested", exact: true }).click();
      await expect(card.getByRole("button", { name: "Message Olive Organizer", exact: true })).toBeVisible();
      await expect(card.getByRole("button", { name: "Interested · Undo", exact: true })).toHaveAttribute("aria-pressed", "true");
      await organizer.reload();
      await expect(organizer.getByText("Alex Member", { exact: true })).toBeVisible();
      await organizer.getByRole("link", { name: "Edit invite" }).click();
      await organizer.getByLabel("Title", { exact: true }).fill("Tea in an hour?");
      await organizer.getByRole("button", { name: "Save changes" }).click();
      await expect(organizer.getByRole("heading", { name: "Tea in an hour?" })).toBeVisible();
      await expect(member.locator(".chat-card").getByRole("link", { name: "Tea in an hour?" })).toBeVisible();

      await member.getByRole("button", { name: "Message Olive Organizer", exact: true }).click();
      await expect(member).toHaveURL(/\/chat\/messages\/[^/]+$/);
      await expect(member.getByPlaceholder("Message Olive Organizer", { exact: true })).toBeVisible();
      await member.goto(root + "/chat");
      await expect(member.locator(".chat-card").getByRole("link", { name: "Tea in an hour?" })).toBeVisible();

      await organizer.goto(root + "/home");
      await expect(organizer.getByRole("region", { name: "Quick Invites", exact: true }).getByRole("link", { name: /Tea in an hour/ })).toBeVisible();
      await organizer.goto(detail);
      await organizer.getByRole("button", { name: "Cancel invite", exact: true }).click();
      await organizer.getByRole("button", { name: "Yes, cancel invite", exact: true }).click();
      await expect(member.getByText("This invite was cancelled.", { exact: true })).toBeVisible();
      await organizer.goto(root + "/meetups");
      await organizer.getByRole("link", { name: "Quick Invites", exact: true }).click();
      await expect(organizer.getByRole("heading", { name: "No active invites" })).toBeVisible();
      const createTray = organizer.getByRole("region", { name: "Create a quick invite" });
      await expect(createTray).toHaveCSS("position", width === 320 ? "fixed" : "static");
      await expect(createTray.getByRole("link", { name: "New quick invite" })).toBeVisible();
      await organizer.getByRole("link", { name: "History", exact: true }).click();
      await expect(organizer.getByRole("link", { name: "Tea in an hour?", exact: true })).toBeVisible();
      await expect(organizer.getByText("Cancelled", { exact: true })).toBeVisible();
      expect(await organizer.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    } finally {
      await Promise.all([ownerContext.close(), memberContext.close()]);
    }
  });
}
