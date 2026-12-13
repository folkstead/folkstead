import { expect, test as base } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { z } from "zod";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";

const widths = [
  { name: "phone", viewport: { width: 375, height: 812 } },
  { name: "desktop", viewport: { width: 1280, height: 800 } },
] as const;

function photo(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: { r: 56, g: 86, b: 60 } } }).jpeg().toBuffer();
}

for (const { name, viewport } of widths) {
  const test = base.extend<{ member: Page }>({
    member: async ({ browser }, use) => {
      const context = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
      await use(await context.newPage());
      await context.close();
    },
  });
  test.use({ viewport });

  /** Opens the photo full size, checks what the view offers for this width, and closes it back to the photo. */
  async function viewFullSize(page: Page, open: Locator, sender: string, caption: string) {
    await open.click();
    const viewer = page.getByRole("dialog", { name: "Photo from " + sender });
    await expect(viewer).toBeVisible();
    await expect(viewer.getByText(caption, { exact: true })).toBeVisible();
    const save = viewer.getByRole("link", { name: "Save", exact: true });
    await expect(save).toHaveAttribute("download", /.+/);
    const bytes = await page.request.get((await viewer.locator("img").getAttribute("src")) ?? "");
    expect(bytes.status()).toBe(200);
    expect(bytes.headers()["content-type"]).toBe("image/webp");
    const box = await viewer.boundingBox();
    if (viewport.width < 600) expect(box?.width).toBeGreaterThanOrEqual(viewport.width);
    else expect(box?.width).toBeLessThan(viewport.width);
    await viewer.getByRole("button", { name: "Close", exact: true }).click();
    await expect(viewer).toBeHidden();
    await expect(open).toBeFocused();
  }

  async function attach(page: Page, photoName: string) {
    await page.locator("input[type=file]").setInputFiles({ name: photoName, mimeType: "image/jpeg", buffer: await photo(1200, 800) });
    await expect(page.locator(".chat-photo-draft")).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove photo", exact: true })).toBeVisible();
  }

  async function turnOff(page: Page, communityId: string, slug: string, title: string, route: string, field: string) {
    await page.goto(`/c/${slug}/admin/privacy-and-access`);
    const form = page.getByRole("form", { name: title, exact: true });
    await form.getByRole("radio", { name: "Off", exact: true }).check();
    await form.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(async () => {
      const response = await page.request.get(`/api/communities/${communityId}/settings/${route}`);
      return z.record(z.string(), z.string()).parse(await response.json())[field];
    }).toBe("off");
  }

  /** Photos in Discussions is a sub-feature of Discussions on the Features page. */
  async function turnOffDiscussionPhotos(page: Page, slug: string) {
    await page.goto(`/c/${slug}/admin/features`);
    // Every main area with sub-features has its own button, so take the one inside the Discussions row.
    const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /^Discussions/ }) });
    await row.getByRole("button", { name: /^Sub-features/ }).click();
    await page.getByRole("link", { name: /^Photos in Discussions/ }).click();
    await page.getByRole("radio", { name: "Off", exact: true }).check();
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByText("Photos in Discussions turned off.", { exact: true })).toBeVisible();
  }

  test(`members post photos in a direct message, an Announcement, and a Discussion, then the owner turns two places off, and off hides Discussion photos (${name})`, async ({ page, member }) => {
    test.setTimeout(240_000);
    const memberEmail = `photos-everywhere-member-${name}@example.test`;
    await signUp(page, `photos-everywhere-owner-${name}@example.test`);
    const community = await createCommunityWithApi(page, `Photos Everywhere ${name}`, "Garden owner");
    const invitation = await inviteWithApi(page, community.id, memberEmail);
    await signUp(member, memberEmail);
    await joinWithApi(member, invitation, "Garden member");
    const slug = community.slug;

    // Direct message: the member starts a conversation and sends a photo with a caption; the owner opens it full size.
    await member.goto(`/c/${slug}/chat/messages/new`);
    await member.getByLabel("Find a member").fill("owner");
    await member.getByRole("button", { name: "Garden owner" }).click();
    await expect(member.getByRole("heading", { name: "Garden owner", level: 2 })).toBeVisible();
    const conversationUrl = new URL(member.url()).pathname;
    await member.getByRole("button", { name: "Chat actions", exact: true }).click();
    await expect(member.getByRole("button", { name: "Add a photo", exact: true })).toBeVisible();
    await expect(member.getByRole("link", { name: /^Share a (Meetup|Discussion)$/ })).toHaveCount(0);
    await attach(member, "soup.jpg");
    await member.getByLabel("Message (optional)").fill("Soup for the potluck");
    await member.getByRole("button", { name: "Send", exact: true }).click();
    const sentDirect = member.getByRole("button", { name: "Photo from Garden member: Soup for the potluck. Open full size" });
    await expect(sentDirect).toBeVisible();
    await expect(member.locator(".chat-photo-draft")).toHaveCount(0);
    await page.goto(conversationUrl);
    await viewFullSize(page, page.getByRole("button", { name: "Photo from Garden member: Soup for the potluck. Open full size" }), "Garden member", "Soup for the potluck");

    // Announcements: the owner posts a photo alone; the member reads and opens it. Members have no composer there.
    await page.goto(`/c/${slug}/chat/announcements`);
    await expect(page.getByRole("heading", { name: "Announcements", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Chat actions", exact: true }).click();
    await expect(page.getByRole("button", { name: "Add a photo", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Share a (Meetup|Discussion)$/ })).toHaveCount(0);
    await attach(page, "map.jpg");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByRole("button", { name: "Photo from Garden owner. Open full size" })).toBeVisible();
    await member.goto(`/c/${slug}/chat/announcements`);
    await expect(member.getByRole("button", { name: "Chat actions", exact: true })).toHaveCount(0);
    await viewFullSize(member, member.getByRole("button", { name: "Photo from Garden owner. Open full size" }), "Garden owner", "");

    // Discussion: the owner starts a topic and the member replies with a photo and a caption.
    await page.goto(`/c/${slug}/conversations`);
    await page.getByLabel("Topic", { exact: true }).fill("Garden day");
    await page.getByLabel("Your message", { exact: true }).fill("Which Saturday suits everyone?");
    await page.getByRole("button", { name: "Post discussion" }).click();
    await page.getByRole("link", { name: "Garden day", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Garden day", exact: true })).toBeVisible();
    const topicUrl = new URL(page.url()).pathname;
    await member.goto(topicUrl);
    await expect(member.getByRole("heading", { name: "Garden day", exact: true })).toBeVisible();
    await attach(member, "bed.jpg");
    await member.getByLabel(/^Reply to this discussion/).fill("Here is the bed");
    await member.getByRole("button", { name: "Reply", exact: true }).click();
    await expect(member.getByText("Reply posted.", { exact: true })).toBeVisible();
    await expect(member.locator(".chat-photo-draft")).toHaveCount(0);
    await member.reload();
    await page.reload();
    await viewFullSize(page, page.getByRole("button", { name: "Photo from Garden member: Here is the bed. Open full size" }), "Garden member", "Here is the bed");

    // The owner turns direct-message photos off on Privacy & Access and Discussion photos off on the Features page.
    // Direct-message photos already sent stay; Discussion photos already posted are hidden. Add a photo goes away in both.
    await turnOff(page, community.id, slug, "Photos in Direct Messages", "direct-message-photos", "directMessagePhotos");
    await turnOffDiscussionPhotos(page, slug);

    await member.goto(conversationUrl);
    await expect(sentDirect).toBeVisible();
    await expect(member.getByLabel("Message", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: "Chat actions", exact: true })).toHaveCount(0);
    await expect(member.locator("input[type=file]")).toHaveCount(0);

    await member.goto(topicUrl);
    await expect(member.getByLabel("Reply to this discussion")).toBeVisible();
    await expect(member.getByText("Here is the bed", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: "Photo from Garden member: Here is the bed. Open full size" })).toHaveCount(0);
    await expect(member.getByRole("button", { name: "Add a photo", exact: true })).toHaveCount(0);
    await member.goto(`/c/${slug}/conversations`);
    await expect(member.getByLabel("Topic", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: "Add a photo", exact: true })).toHaveCount(0);

    // Community Chat is a separate switch and still takes photos.
    await member.goto(`/c/${slug}/chat`);
    await member.getByRole("button", { name: "Chat actions", exact: true }).click();
    await expect(member.getByRole("button", { name: "Add a photo", exact: true })).toBeVisible();
  });
}
