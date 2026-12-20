import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { directConversationListSchema } from "#direct-messages/contracts";
import { communitySwitcherButton, createCommunity, expectUnclippedFocusRing, invite, join, openCommunitySwitcher, openMessageActions, setFeature, signUp } from "./fixtures.js";

const unavailablePage = "This page is unavailable.";
const cannotSend = "You can’t send messages in this conversation.";

function message(page: Page, body: string) {
  return page.getByRole("article").filter({ has: page.locator(".message-text").getByText(body, { exact: true }) });
}

async function openActions(page: Page, body: string) {
  return openMessageActions(message(page, body));
}

async function openChat(page: Page) {
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
}

/** Direct conversations offer photos and polls. */
async function expectDirectActions(page: Page) {
  await page.getByRole("button", { name: "Chat actions", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add a photo", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create a poll", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Share a (Meetup|Discussion)$/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Add a photo", exact: true })).toHaveCount(0);
}

async function expectNoOverflow(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

const feeds = (page: Page) => page.getByRole("navigation", { name: "Chat feeds" });
const chatBadge = (page: Page) => page.getByRole("navigation", { name: "Community", exact: true }).getByRole("link", { name: "Chat", exact: true }).locator(".unread-count");
const mobileChatBadge = (page: Page) => page.getByRole("navigation", { name: "Community mobile" }).getByRole("link", { name: "Chat", exact: true }).locator(".unread-count");

test("two members message each other privately, with mute, block, reports, and an owner switch", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
    browser.newContext({ viewport: { width: 1280, height: 800 } }),
    browser.newContext({ viewport: { width: 1280, height: 800 } }),
  ]);
  try {
    const [aspenContext, birchContext, outsiderContext] = contexts;
    if (!aspenContext || !birchContext || !outsiderContext) throw new Error("Expected three browser contexts");
    const aspen = await aspenContext.newPage();
    const birch = await birchContext.newPage();
    const outsider = await outsiderContext.newPage();
    const errors: string[] = [];
    for (const current of [page, aspen, birch, outsider]) current.on("pageerror", (error) => errors.push(error.message));

    const communityName = "Direct Garden";
    const ownerName = "GardenOwnerWithAnUnbrokenDisplayNameForTheRecipientPicker";
    const aspenEmail = "dm-aspen@example.test";
    const birchEmail = "dm-birch@example.test";
    await signUp(page, "dm-owner@example.test");
    await createCommunity(page, communityName, ownerName);
    const community = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json()).find((item) => item.name === communityName);
    if (!community) throw new Error("Expected the direct messages community");
    for (const [context, email, name] of [[aspen, aspenEmail, "Aspen"], [birch, birchEmail, "Birch"]] as const) {
      const invitation = await invite(page, email);
      await signUp(context, email, new URL(invitation).pathname);
      await join(context, communityName, name);
    }
    // Birch rests on Community Chat, where the direct-message stream is open and the Chat badge updates live.
    await openChat(birch);
    await expect(feeds(birch).getByRole("link", { name: "Messages" })).toBeVisible();
    await expect(birch.getByRole("link", { name: "New message" })).toBeVisible();

    // Aspen starts a conversation on a phone, using the keyboard for the picker.
    await openChat(aspen);
    const tab = feeds(aspen).getByRole("link", { name: "Direct Messages", exact: true });
    await expect(tab).toBeVisible();
    await expect(tab).toHaveText("Messages");
    await tab.click();
    await expect(aspen.getByRole("heading", { name: "Direct Messages", level: 2 })).toBeVisible();
    await expect(aspen.getByRole("heading", { name: "No conversations yet" })).toBeVisible();
    await expect(aspen.getByText("Choose a member to start a private conversation.")).toBeVisible();
    await expectNoOverflow(aspen, 390);
    const newMessage = aspen.locator("main").getByRole("link", { name: "New message", exact: true });
    await expect(aspen.getByRole("banner").getByRole("link", { name: "New message" })).toBeVisible();
    await newMessage.focus();
    await newMessage.press("Enter");
    await expect(aspen.getByRole("heading", { name: "New Message", level: 1 })).toBeFocused();
    await aspen.getByRole("link", { name: "Cancel", exact: true }).tap();
    await expect(newMessage).toBeFocused();
    await newMessage.tap();
    await expect(aspen.getByRole("heading", { name: "New Message", level: 1 })).toBeFocused();
    const filter = aspen.getByLabel("Find a member");
    const ownerOption = aspen.getByRole("button", { name: ownerName, exact: true });
    await expect(ownerOption).toBeVisible();
    await aspen.keyboard.press("Tab");
    await expectUnclippedFocusRing(filter, ".chat-dm-picker");
    await filter.fill("bir");
    await expect(aspen.getByRole("button", { name: "Birch" })).toBeVisible();
    await expect(aspen.getByRole("button", { name: "Aspen" })).toHaveCount(0);
    await expect(ownerOption).toHaveCount(0);
    await expectNoOverflow(aspen, 390);
    await filter.press("Tab");
    await expect(aspen.getByRole("link", { name: "Cancel", exact: true })).toBeFocused();
    await aspen.keyboard.press("Tab");
    await expect(aspen.getByRole("button", { name: "Birch" })).toBeFocused();
    await aspen.keyboard.press("Enter");
    await expect(aspen.getByRole("heading", { name: "Birch", level: 1 })).toBeAttached();
    await expect(aspen.getByRole("banner").getByText("Birch", { exact: true })).toBeVisible();
    const conversationUrl = aspen.url();
    const conversationId = new URL(conversationUrl).pathname.split("/").at(-1);
    if (!conversationId) throw new Error("Expected a conversation id in the address");
    await expect(aspen.getByLabel("Message", { exact: true })).toHaveAttribute("placeholder", "Message Birch");
    await expect(aspen.getByRole("navigation", { name: "Chat feeds" })).toBeHidden();
    await expect(aspen.getByRole("link", { name: "Back to Messages" })).toBeVisible();
    await expect(aspen.getByRole("link", { name: "Search Messages" })).toHaveCount(0);
    await expectDirectActions(aspen);
    await sendAs(aspen, "Hello Birch, welcome.");
    await expectNoOverflow(aspen, 390);

    // Birch sees the badge and the conversation arrive on Community Chat without reloading.
    await expect(chatBadge(birch)).toHaveText("1");
    const railLink = feeds(birch).getByRole("link", { name: /^Aspen/ });
    await expect(railLink).toContainText("1");
    await expect(feeds(birch).getByRole("link", { name: "Direct Messages, 1 unread" })).toBeVisible();
    await railLink.click();
    await expect(birch.getByRole("heading", { name: "Aspen", level: 2 })).toBeVisible();
    await expect(message(birch, "Hello Birch, welcome.")).toBeVisible();
    await expect(birch.getByRole("separator", { name: "New messages", exact: true })).toBeVisible();
    await expect(chatBadge(birch)).toHaveCount(0);
    for (const noun of ["Pinned Messages", "Search Messages"]) await expect(birch.getByText(noun, { exact: true })).toHaveCount(0);
    await expectDirectActions(birch);

    // Birch replies with a quote and reacts; Aspen receives both live.
    const { sheet: replySheet } = await openActions(birch, "Hello Birch, welcome.");
    await replySheet.getByRole("button", { name: "Reply", exact: true }).click();
    await sendAs(birch, "Thanks, Aspen. Glad to be here.");
    await expect(message(birch, "Thanks, Aspen. Glad to be here.").locator(".chat-quote")).toContainText("Hello Birch, welcome.");
    await expect(message(aspen, "Thanks, Aspen. Glad to be here.")).toBeVisible();
    await expect(message(aspen, "Thanks, Aspen. Glad to be here.").locator(".chat-quote")).toContainText("Hello Birch, welcome.");
    const { sheet: reactSheet } = await openActions(birch, "Hello Birch, welcome.");
    const options = reactSheet.locator(".chat-reaction-option");
    await expect(options).toHaveCount(6);
    const [first, last] = [await options.first().boundingBox(), await options.last().boundingBox()];
    expect(first && last && Math.abs(first.y - last.y) < 1).toBe(true);
    await reactSheet.getByRole("button", { name: "Like", exact: true }).click();
    await expect(message(aspen, "Hello Birch, welcome.").getByRole("button", { name: "Like, 1 reaction" })).toBeVisible();
    const { sheet: handsSheet } = await openActions(birch, "Hello Birch, welcome.");
    await handsSheet.getByRole("button", { name: "Folded hands", exact: true }).click();
    await expect(message(aspen, "Hello Birch, welcome.").getByRole("button", { name: "Folded hands, 1 reaction" })).toBeVisible();

    // Nobody else can see, open, or ask for it: the owner and another community's member get the unavailable page.
    await openChat(page);
    await expect(feeds(page).getByRole("link", { name: /Aspen|Birch/ })).toHaveCount(0);
    await expect(feeds(page).getByText("No conversations yet.")).toBeVisible();
    await expect(chatBadge(page)).toHaveCount(0);
    await page.goto(`/c/${community.slug}/chat/messages`);
    const desktopStart = page.getByText("New message", { exact: true });
    await expect(desktopStart).toBeVisible();
    await expect(page.getByRole("link", { name: "New message", exact: true })).toHaveCount(2);
    await desktopStart.press("Enter");
    await expect(page.getByRole("heading", { name: "New Message", level: 2 })).toBeFocused();
    await page.getByRole("link", { name: "Cancel", exact: true }).press("Enter");
    await expect(desktopStart).toBeFocused();
    await page.reload();
    await expect(desktopStart).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.goto(`/c/${community.slug}/chat/messages/${conversationId}`);
    await expect(page.getByRole("heading", { name: unavailablePage, exact: true })).toBeVisible();
    for (const path of [`/api/communities/${community.id}/direct-messages/${conversationId}`, `/api/communities/${community.id}/direct-messages/${conversationId}/messages`]) {
      expect((await page.request.get(path)).status()).toBe(404);
    }
    const ownerList = directConversationListSchema.parse(await (await page.request.get(`/api/communities/${community.id}/direct-messages`)).json());
    expect(ownerList.items).toEqual([]);
    await signUp(outsider, "dm-outsider@example.test");
    await createCommunity(outsider, "Other Orchard", "Orchard owner");
    const orchardInvitation = await invite(outsider, aspenEmail);
    await outsider.goto(`/c/${community.slug}/chat/messages/${conversationId}`);
    await expect(outsider.getByRole("heading", { name: unavailablePage, exact: true })).toBeVisible();
    expect((await outsider.request.get(`/api/communities/${community.id}/direct-messages/${conversationId}`)).status()).toBe(404);
    expect((await outsider.request.get(`/api/communities/${community.id}/direct-messages`)).status()).toBe(404);

    // Mute keeps the conversation listed with its count but out of the Chat badge, and tells nobody.
    await birch.getByRole("button", { name: "More actions" }).click();
    await birch.getByRole("button", { name: "Mute", exact: true }).click();
    await expect(birch.getByText("Conversation muted.", { exact: true })).toBeVisible();
    await openChat(birch);
    await expect(feeds(birch).getByRole("link", { name: /^Aspen/ })).toContainText("muted");
    await sendAs(aspen, "A quiet note.");
    await expect(feeds(birch).getByRole("link", { name: /^Aspen/ })).toContainText("1");
    await expect(chatBadge(birch)).toHaveCount(0);
    await expect(aspen.getByText(/muted/i)).toHaveCount(0);
    await feeds(birch).getByRole("link", { name: /^Aspen/ }).click();
    await birch.getByRole("button", { name: "More actions" }).click();
    await birch.getByRole("button", { name: "Unmute", exact: true }).click();
    await expect(birch.getByText("Conversation unmuted.", { exact: true })).toBeVisible();

    // Aspen posts in Community Chat, then sees the badge on the Messages tab at the narrowest phone width.
    const back = aspen.getByRole("link", { name: "Back to Messages" });
    const conversationActions = aspen.getByRole("button", { name: "More actions", exact: true });
    await conversationActions.press("Shift+Tab");
    await expectUnclippedFocusRing(back, ".topbar");
    await aspen.keyboard.press("Tab");
    await expectUnclippedFocusRing(conversationActions, ".topbar");
    await aspen.keyboard.press("Shift+Tab");
    await expect(back).toBeFocused();
    await aspen.keyboard.press("Enter");
    const conversation = aspen.getByRole("list", { name: "Conversations" }).getByRole("link", { name: /^Birch/ });
    await expect(conversation).toContainText("You: A quiet note.");
    await expectNoOverflow(aspen, 390);
    await expect(aspen.locator("main").getByRole("link", { name: "New message", exact: true })).toHaveCount(0);
    // New message is in the bar, so the feed tabs lead into the list.
    await expect(aspen.getByRole("banner").getByRole("link", { name: "New message" })).toBeVisible();
    await feeds(aspen).getByRole("link", { name: "Direct Messages" }).press("Tab");
    await expectUnclippedFocusRing(conversation, ".chat-dm-list");
    await openChat(aspen);
    await sendAs(aspen, "Still here in the open chat.");
    await sendAs(birch, "Replying while you read Community Chat.");
    await expect(feeds(aspen).getByRole("link", { name: "Direct Messages, 1 unread" })).toBeVisible();
    await expect(mobileChatBadge(aspen)).toHaveText("1");
    await aspen.setViewportSize({ width: 320, height: 710 });
    const tabs = feeds(aspen).getByRole("link");
    await expect(tabs).toHaveCount(3);
    await expect.poll(async () => {
      const boxes = await Promise.all((await tabs.all()).map((link) => link.boundingBox()));
      const search = await aspen.getByRole("link", { name: "Search Messages" }).boundingBox();
      return new Set(boxes.map((box) => box?.y)).size === 1
        && boxes.every((box) => (box?.height ?? 99) >= 44 && (box?.height ?? 99) <= 46 && (box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 999) <= 320)
        && (search?.y ?? 999) + (search?.height ?? 999) <= (boxes[0]?.y ?? 0);
    }).toBe(true);
    expect(await feeds(aspen).evaluate((nav) => nav.scrollWidth <= nav.clientWidth)).toBe(true);
    await expectNoOverflow(aspen, 320);
    // The six reactions stay in one row inside the sheet at the narrowest phone width.
    const { sheet: narrowSheet } = await openActions(aspen, "Still here in the open chat.");
    const narrow = await narrowSheet.locator(".chat-reaction-option").evaluateAll((items) => items.map((item) => item.getBoundingClientRect()));
    expect(narrow).toHaveLength(6);
    expect(new Set(narrow.map(({ top }) => Math.round(top))).size).toBe(1);
    expect(Math.max(...narrow.map(({ right }) => right))).toBeLessThanOrEqual(320);
    expect(Math.min(...narrow.map(({ width }) => width))).toBeGreaterThanOrEqual(30);
    await narrowSheet.getByRole("button", { name: "Close", exact: true }).click();
    await aspen.setViewportSize({ width: 390, height: 844 });

    // Birch blocks Aspen. Aspen sees only a neutral notice; Aspen's open-chat post stays visible to Birch.
    await birch.getByRole("button", { name: "More actions" }).click();
    await birch.getByRole("button", { name: "Block", exact: true }).click();
    await expect(birch.getByRole("group").filter({ hasText: "Block Aspen?" })).toContainText(
      "Block Aspen? Neither of you will be able to send messages here. Aspen won’t be told. Their posts in Community Chat and Announcements stay visible.");
    await birch.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(birch.getByRole("group").filter({ hasText: "Block Aspen?" })).toHaveCount(0);
    await birch.getByRole("button", { name: "More actions" }).click();
    await birch.getByRole("button", { name: "Block", exact: true }).click();
    await birch.getByRole("group").filter({ hasText: "Block Aspen?" }).getByRole("button", { name: "Block", exact: true }).click();
    await expect(birch.getByText("You blocked Aspen.", { exact: true })).toBeVisible();
    await expect(birch.getByLabel("Message", { exact: true })).toHaveCount(0);
    await aspen.goto(conversationUrl);
    await expect(aspen.getByText(cannotSend, { exact: true })).toBeVisible();
    await expect(aspen.getByLabel("Message", { exact: true })).toHaveCount(0);
    await expect(aspen.locator("main")).not.toContainText(/block/i);
    await expect(message(aspen, "Hello Birch, welcome.")).toBeVisible();
    await expectNoOverflow(aspen, 390);
    await openChat(birch);
    await expect(message(birch, "Still here in the open chat.")).toBeVisible();
    await birch.goto(conversationUrl);
    await expect(birch.getByText("You blocked Aspen.", { exact: true })).toBeVisible();
    await birch.getByRole("button", { name: "Unblock", exact: true }).click();
    await expect(birch.getByLabel("Message", { exact: true })).toBeVisible();
    await aspen.reload();
    await sendAs(aspen, "Back again, thanks for unblocking.");
    await expect(message(birch, "Back again, thanks for unblocking.")).toBeVisible();

    // Aspen opens the block confirmation on a phone: nothing overflows, and Cancel leaves everything as it was.
    await aspen.getByRole("button", { name: "More actions" }).click();
    await aspen.getByRole("button", { name: "Block", exact: true }).click();
    await expect(aspen.getByRole("group").filter({ hasText: "Block Birch?" })).toBeVisible();
    await expectNoOverflow(aspen, 390);
    await aspen.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(aspen.getByRole("button", { name: "More actions" })).toBeFocused();

    // Aspen reports one of Birch's messages: only that message is shared, and the owner sees no way back to the conversation.
    const reported = "Thanks, Aspen. Glad to be here.";
    const { sheet: reportSheet } = await openActions(aspen, reported);
    await reportSheet.getByRole("button", { name: "Report", exact: true }).click();
    const panel = message(aspen, reported).getByRole("form", { name: "Report message" });
    await expect(panel).toContainText("Only this message is shared, not the rest of the conversation.");
    await expect(panel).toContainText("This report goes to the owners of Direct Garden.");
    await expect(panel.getByRole("blockquote")).toHaveText(reported);
    await expectNoOverflow(aspen, 390);
    await panel.getByLabel("Reason (optional)").fill("Please look at this.");
    await panel.getByRole("button", { name: "Send report", exact: true }).click();
    await expect(aspen.getByText("Report sent.", { exact: true })).toBeVisible();
    await aspen.goto(`/c/${community.slug}/chat/reports/mine`);
    const mine = aspen.getByRole("list", { name: "Your reports" }).getByRole("listitem");
    await expect(mine).toContainText("Direct message");
    await expect(mine.getByRole("link")).toHaveCount(0);

    await page.goto(`/c/${community.slug}/admin/reports`);
    const row = page.getByRole("link", { name: /Aspen reported Birch/ });
    await expect(row).toContainText("Direct message");
    await row.click();
    await expect(page.getByRole("heading", { name: "Report Details", exact: true })).toBeVisible();
    await expect(page.getByRole("blockquote")).toHaveText(reported);
    await expect(page.getByText("Hello Birch, welcome.")).toHaveCount(0);
    await expect(page.getByText("Please look at this.", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "View message in Chat" })).toHaveCount(0);
    await expect(page.getByRole("radio")).toHaveCount(2);
    await expect(page.getByRole("radio", { name: "No action needed" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Member access changed" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Message removed" })).toHaveCount(0);

    // The owner turns Direct Messages off on the Features page: conversations are hidden, and nothing is deleted.
    await setFeature(page, community.slug, "Direct Messages", "Off");
    for (const member of [aspen, birch]) {
      await member.goto(conversationUrl);
      await expect(member.getByRole("heading", { name: unavailablePage, exact: true })).toBeVisible();
      await expect(member.getByLabel("Message", { exact: true })).toHaveCount(0);
      await expect(message(member, "Hello Birch, welcome.")).toHaveCount(0);
    }
    await birch.goto(`/c/${community.slug}/chat/messages/new`);
    await expect(birch.getByRole("heading", { name: unavailablePage, exact: true })).toBeVisible();
    await birch.goto(`/c/${community.slug}/chat/messages`);
    await expect(birch.getByRole("heading", { name: unavailablePage, exact: true })).toBeVisible();
    await expect(birch.getByRole("link", { name: "New message" })).toHaveCount(0);
    await birch.goto(`/c/${community.slug}/chat`);
    await expect(feeds(birch).getByRole("link", { name: "Messages" })).toHaveCount(0);
    await expect(birch.getByRole("link", { name: "New message" })).toHaveCount(0);
    expect((await birch.request.get(`/api/communities/${community.id}/direct-messages`)).status()).toBe(404);
    await setFeature(page, community.slug, "Direct Messages", "On");
    await aspen.reload();
    await expect(aspen.getByLabel("Message", { exact: true })).toBeVisible();
    await expect(message(aspen, "Hello Birch, welcome.")).toBeVisible();
    await birch.goto(`/c/${community.slug}/chat`);
    await expect(birch.getByRole("link", { name: "New message" })).toBeVisible();

    await aspen.goto(orchardInvitation);
    await join(aspen, "Other Orchard", "Orchard member");
    await openChat(aspen);
    const switcher = await openCommunitySwitcher(aspen);
    await switcher.getByRole("link", { name: communityName, exact: true }).click();
    await expect(communitySwitcherButton(aspen)).toHaveAccessibleName(`${communityName}, switch community`);
    await feeds(aspen).getByRole("link", { name: "Direct Messages", exact: true }).click();
    await expect(aspen.getByRole("list", { name: "Conversations" })).toContainText("Birch");
    const returnSwitcher = await openCommunitySwitcher(aspen);
    await returnSwitcher.getByRole("link", { name: "Other Orchard", exact: true }).click();
    await expect(communitySwitcherButton(aspen)).toHaveAccessibleName("Other Orchard, switch community");
    await feeds(aspen).getByRole("link", { name: "Direct Messages", exact: true }).click();
    await expect(aspen.getByRole("list", { name: "Conversations" })).toHaveCount(0);
    await newMessage.tap();
    await expect(aspen.getByLabel("Find a member")).toHaveValue("");
    await expect(aspen.getByRole("button", { name: "Orchard owner", exact: true })).toBeVisible();
    await expect(aspen.getByRole("button", { name: "Birch", exact: true })).toHaveCount(0);

    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

async function sendAs(page: Page, body: string) {
  await page.getByLabel("Message", { exact: true }).fill(body);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(message(page, body)).toBeVisible();
}
