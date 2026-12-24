import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { meetupWriteResultSchema } from "../../../libs/contracts/src/meetup.js";
import { chooseZone, createCommunity, createCommunityWithApi, fillStart, invite, inviteWithApi, join, joinWithApi, signUp } from "./fixtures.js";

const reasonLabel = "The time doesn’t work";

async function overflows(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}

for (const [name, viewport] of [["320px", { width: 320, height: 700 }], ["desktop", { width: 1280, height: 800 }]] as const) {
  test(`a member says No with a reason and the organizer sees the totals at ${name}`, async ({ page, browser }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    const memberContext = await browser.newContext({ viewport });
    try {
      const member = await memberContext.newPage();
      const errors: string[] = [];
      for (const current of [page, member]) current.on("pageerror", (error) => errors.push(error.message));
      const memberEmail = `decline-member-${name}@example.test`;
      await signUp(page, `decline-owner-${name}@example.test`);
      await createCommunity(page, "Decline Garden " + name, "Garden owner");
      const invitation = await invite(page, memberEmail);

      await page.getByRole("link", { name: "Meetups", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Meetups", exact: true, level: 1 })).toBeVisible();
      await page.getByRole("link", { name: "Propose a meetup", exact: true }).click();
      await page.getByLabel("Title", { exact: true }).fill("Seed swap");
      await fillStart(page, "2040-03-10T10:00");
      await chooseZone(page, "UTC");
      await page.getByLabel("Location", { exact: true }).fill("Library");
      await page.getByRole("button", { name: "Propose meetup", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Seed swap", exact: true })).toBeVisible();
      const detailPath = new URL(page.url()).pathname;
      await expect(page.getByText("Why people said No", { exact: true })).toHaveCount(0);

      await signUp(member, memberEmail, new URL(invitation).pathname);
      await join(member, "Decline Garden " + name, "Garden member");
      await member.goto(detailPath);
      await expect(member.getByRole("group", { name: "What’s in the way? (optional)" })).toHaveCount(0);
      const reply = member.getByRole("region", { name: "Your reply", exact: true });
      await reply.getByRole("button", { name: "No", exact: true }).click();
      await expect(reply.getByText("You can’t go", { exact: true })).toBeVisible();
      const group = member.getByRole("group", { name: "What’s in the way? (optional)" });
      await expect(group).toBeVisible();
      await expect(member.getByText("The organizer sees how many chose each reason, never who.", { exact: true })).toBeVisible();
      const reasons = reply.locator(".reply-chips").getByRole("button");
      await expect(reasons).toHaveCount(3);
      for (const reason of await reasons.all()) {
        const box = await reason.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
        await expect(reason).toHaveAttribute("aria-pressed", "false");
      }
      expect(await overflows(member)).toBe(false);
      // A reason saves as soon as it is tapped, and Change brings the reasons back to pick another.
      await group.getByRole("button", { name: "Not for me this time", exact: true }).click();
      await expect(group).toHaveCount(0);
      await expect(reply.getByText("Not for me this time", { exact: true })).toBeVisible();
      await reply.getByRole("button", { name: "Change", exact: true }).click();
      await expect(group.getByRole("button", { name: "Not for me this time", exact: true })).toHaveAttribute("aria-pressed", "true");
      expect(await overflows(member)).toBe(false);
      await group.getByRole("button", { name: reasonLabel, exact: true }).click();
      await expect(group).toHaveCount(0);
      await expect(reply.getByText(reasonLabel, { exact: true })).toBeVisible();
      await expect(member.getByText("Why people said No", { exact: true })).toHaveCount(0);

      await page.reload();
      const totals = page.locator(".decline-totals");
      await expect(totals.getByRole("heading", { name: "Why people said No", exact: true })).toBeVisible();
      await expect(totals.locator(".decline-total-rows > div").filter({ hasText: reasonLabel })).toContainText("1");
      await expect(totals.getByText("Totals only. Nobody’s reason is shown.", { exact: true })).toBeVisible();
      await expect(totals).not.toContainText("Garden member");
      await expect(page.getByText("Most who said No say the time doesn’t work.", { exact: true })).toBeVisible();
      expect(await overflows(page)).toBe(false);
      await page.getByRole("link", { name: "Change the time", exact: true }).click();
      await expect(page).toHaveURL(/\/edit$/);
      expect(await overflows(page)).toBe(false);

      // Changing the answer away from No drops the reason and its total.
      await reply.getByRole("button", { name: "Change", exact: true }).click();
      await reply.getByRole("button", { name: "Maybe", exact: true }).click();
      await expect(reply.getByText("You said maybe", { exact: true })).toBeVisible();
      await page.goto(detailPath);
      await expect(page.getByText("Why people said No", { exact: true })).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await memberContext.close();
    }
  });
}

for (const [name, viewport] of [["320px", { width: 320, height: 700 }], ["390px", { width: 390, height: 844 }]] as const) {
  test(`a member suggests another time and the organizer takes it up at ${name}`, async ({ page, browser }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    const memberContext = await browser.newContext({ viewport });
    try {
      const member = await memberContext.newPage();
      const errors: string[] = [];
      for (const current of [page, member]) current.on("pageerror", (error) => errors.push(error.message));
      // Unbroken names and a title that must wrap on a phone.
      const ownerName = "Wilhelmina".repeat(5);
      const memberName = "Montgomery".repeat(5);
      const title = "Seedswap".repeat(10);
      const memberEmail = `suggest-member-${name}@example.test`;
      await signUp(page, `suggest-owner-${name}@example.test`);
      await createCommunity(page, "Suggestion Garden " + name, ownerName);
      const invitation = await invite(page, memberEmail);
      await page.getByRole("link", { name: "Meetups", exact: true }).click();
      await page.getByRole("link", { name: "Propose a meetup", exact: true }).click();
      await page.getByLabel("Title", { exact: true }).fill(title);
      await fillStart(page, "2040-03-10T10:00");
      await chooseZone(page, "UTC");
      await page.getByLabel("Location", { exact: true }).fill("Library");
      await page.getByRole("button", { name: "Propose meetup", exact: true }).click();
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      const detailPath = new URL(page.url()).pathname;
      const inbox = page.getByRole("region", { name: "Time Suggestions", exact: true });
      await expect(inbox.getByText("No suggestions yet.", { exact: true })).toBeVisible();

      await signUp(member, memberEmail, new URL(invitation).pathname);
      await join(member, "Suggestion Garden " + name, memberName);
      await member.goto(detailPath);
      const reply = member.getByRole("region", { name: "Your reply", exact: true });
      await reply.getByRole("button", { name: "No", exact: true }).click();
      await member.getByRole("group", { name: "What’s in the way? (optional)" }).getByRole("button", { name: reasonLabel, exact: true }).click();
      await expect(member.getByText("Offer a time that works for you.", { exact: true })).toBeVisible();
      // Declining alone sends nothing.
      await page.reload();
      await expect(inbox.getByText("No suggestions yet.", { exact: true })).toBeVisible();

      await member.getByRole("button", { name: "Suggest another time", exact: true }).click();
      await expect(member.getByText(`In a small group, ${ownerName} may be able to guess your answer from the reply and reason totals.`, { exact: true })).toBeVisible();
      await expect(member.getByRole("heading", { name: "Suggest Another Time", exact: true })).toBeFocused();
      await fillStart(member, "2040-03-11T14:00");
      expect(await overflows(member)).toBe(false);
      await member.getByRole("button", { name: "Send suggestion", exact: true }).click();
      const own = member.getByRole("region", { name: "Your Suggestion", exact: true });
      await expect(own.getByRole("button", { name: "Edit suggestion", exact: true })).toBeFocused();
      expect(await overflows(member)).toBe(false);

      await page.reload();
      await expect(inbox.getByRole("heading", { name: memberName, exact: true })).toBeVisible();
      expect(await overflows(page)).toBe(false);
      await inbox.getByRole("link", { name: `Change the time to ${memberName}’s suggestion`, exact: true }).click();
      await expect(page.getByRole("heading", { name: "Edit Meetup", exact: true, level: 1 })).toBeAttached();
      await expect(page.getByLabel("Date", { exact: true })).toHaveValue("2040-03-11");
      await expect(page.getByLabel("Starts", { exact: true })).toHaveValue("14:00");
      expect(await overflows(page)).toBe(false);
      // Opening the form saved nothing.
      await page.goto(detailPath);
      await expect(inbox.getByRole("heading", { name: memberName, exact: true })).toBeVisible();

      await own.getByRole("button", { name: "Withdraw suggestion", exact: true }).click();
      expect(await member.getByRole("dialog").evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(false);
      await member.getByRole("dialog").getByRole("button", { name: "Withdraw suggestion", exact: true }).click();
      const another = member.getByRole("region", { name: "Another Time", exact: true });
      await expect(another.getByRole("button", { name: "Suggest another time", exact: true })).toBeFocused();
      // A Maybe says so in Your Reply, and the offer comes into view above the reply tray.
      await reply.getByRole("button", { name: "Change", exact: true }).click();
      await member.getByRole("dialog").getByRole("button", { name: "Maybe", exact: true }).click();
      await reply.getByRole("button", { name: reasonLabel, exact: true }).click();
      const prompt = another.getByText("Offer a time that works for you.", { exact: true });
      await expect(prompt).toBeInViewport();
      await expect.poll(() => prompt.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
      expect(await overflows(member)).toBe(false);
      await page.reload();
      await expect(inbox.getByText("No suggestions yet.", { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await memberContext.close();
    }
  });
}

for (const width of [320, 390]) {
  test(`a member names themselves on a No only when they choose, from every reply control at ${width}px`, async ({ page, browser, baseURL }) => {
    if (!baseURL) throw new Error("Expected an application URL");
    test.setTimeout(150_000);
    const viewport = { width, height: 740 };
    const context = await browser.newContext({ viewport, baseURL });
    try {
      await page.setViewportSize(viewport);
      const member = await context.newPage();
      const errors: string[] = [];
      for (const current of [page, member]) current.on("pageerror", (error) => errors.push(error.message));
      await signUp(page, `name-owner-${width}@example.test`);
      const community = await createCommunityWithApi(page, `Name Garden ${width}`, "Organizer Olive");
      const invitation = await inviteWithApi(page, community.id, `name-mae-${width}@example.test`);
      await signUp(member, `name-mae-${width}@example.test`);
      await joinWithApi(member, invitation, "Mae in the garden");

      const api = `/api/communities/${community.id}/meetups`;
      const ids: string[] = [];
      for (const [index, title] of ["Seed swap", "Garden walk", "Chat supper"].entries()) {
        const created = await page.request.post(api, {
          headers: { origin: new URL(page.url()).origin, "idempotency-key": randomUUID() },
          data: {
            title, description: "", localStart: `2040-06-0${index + 1}T10:00`, planningZone: "UTC", utcOffsetMinutes: 0,
            durationMinutes: 60, mode: "in-person", location: "Library",
          },
        });
        expect(created.status()).toBe(201);
        ids.push(meetupWriteResultSchema.parse(await created.json()).id);
      }
      const [seed, walk, supper] = ids;
      const named = page.getByRole("region", { name: "Who said no", exact: true });
      const show = member.getByRole("button", { name: "Show my name to the organizer", exact: true });
      const hide = member.getByRole("button", { name: "Hide my name", exact: true });
      const shared = member.getByText("Your name is shared with Organizer Olive.", { exact: true });
      const hint = "No saves without your name. Sharing it is optional.";
      async function organizerSees(id: string | undefined, names: boolean) {
        await page.goto(`/c/${community.slug}/meetups/${id}`);
        await expect(page.getByRole("region", { name: "Who’s coming", exact: true })).toContainText("1 can’t");
        await expect(named.getByText("Mae in the garden", { exact: true })).toHaveCount(names ? 1 : 0);
        expect(await overflows(page)).toBe(false);
      }

      // The Meetup page: No first saves without a name, and a reason never adds one.
      await member.goto(`/c/${community.slug}/meetups/${seed}`);
      const reply = member.getByRole("region", { name: "Your reply", exact: true });
      await expect(reply.getByText(hint, { exact: true })).toBeVisible();
      await reply.getByRole("button", { name: "No", exact: true }).click();
      await expect(show).toBeVisible();
      await expect(reply.getByText("Only Organizer Olive will see your name on this reply. In a small group, reason totals can let someone guess your reason.", { exact: true })).toBeVisible();
      expect(await overflows(member)).toBe(false);
      await organizerSees(seed, false);
      await show.click();
      await expect(shared.first()).toBeVisible();
      await expect(hide).toBeVisible();
      await organizerSees(seed, true);
      // A reason edit keeps the choice, and Hide takes it back without changing the answer or reason.
      await reply.getByRole("button", { name: reasonLabel, exact: true }).click();
      await expect(reply.getByText("Name shared with Organizer Olive.", { exact: true })).toBeVisible();
      await member.reload();
      await reply.getByRole("button", { name: "Change", exact: true }).click();
      const sheet = member.getByRole("dialog", { name: "Change Your Reply", exact: true });
      await expect(sheet.getByRole("button", { name: reasonLabel, exact: true })).toHaveAttribute("aria-pressed", "true");
      await sheet.getByRole("button", { name: "Hide my name", exact: true }).click();
      await expect(show).toBeVisible();
      await expect(reply.getByText(reasonLabel, { exact: true }).first()).toBeVisible();
      await organizerSees(seed, false);

      // Removing the reply and answering No again starts unnamed.
      await member.reload();
      await reply.getByRole("button", { name: "Change", exact: true }).click();
      await sheet.getByRole("button", { name: "Show my name to the organizer", exact: true }).click();
      await expect(hide).toBeVisible();
      await reply.getByRole("button", { name: "Change", exact: true }).click();
      await sheet.getByRole("button", { name: "Remove my reply", exact: true }).click();
      await reply.getByRole("button", { name: "No", exact: true }).click();
      await expect(show).toBeVisible();
      await organizerSees(seed, false);

      // Your Week uses the same control.
      await member.goto("/communities/dashboard");
      await member.getByRole("button", { name: /^Needs reply/ }).click();
      const row = member.getByRole("group", { name: `Reply to Garden walk in Name Garden ${width}` });
      await expect(row.getByText(hint, { exact: true })).toBeVisible();
      await row.getByRole("button", { name: "No", exact: true }).click();
      await row.getByRole("button", { name: "Show my name to the organizer", exact: true }).click();
      await expect(row.getByRole("button", { name: "Hide my name", exact: true })).toBeVisible();
      expect(await overflows(member)).toBe(false);
      await organizerSees(walk, true);

      // A shared card in Chat opens the same choice in its sheet, and the card itself names nobody.
      await page.goto(`/c/${community.slug}/meetups/${supper}`);
      await page.getByRole("button", { name: "Share in Community Chat", exact: true }).click();
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(page.getByRole("link", { name: "Chat supper", exact: true })).toBeVisible();
      const card = member.locator(".chat-meetup-reply");
      const shortHint = card.getByText("No is unnamed unless you share.", { exact: true });
      const chatCard = member.locator(".chat-card");
      let controls = Promise.withResolvers<void>();
      await member.route(/\/shared-meetup-reply(?:\.tsx|-)/, async (route) => {
        await controls.promise;
        await route.continue();
      });
      // Wider text wraps the name line with any font, so the card has to reserve its room rather than happen to fit it.
      async function openChat() {
        controls = Promise.withResolvers<void>();
        await member.goto(`/c/${community.slug}/chat`);
        await member.addStyleTag({ content: ".chat-meetup-reply .meta { letter-spacing: 2px; }" });
        await expect(chatCard.getByRole("status").filter({ hasText: "Loading reply controls" })).toBeVisible();
        const loading = await chatCard.boundingBox();
        controls.resolve();
        await expect(card.getByRole("button", { name: "No", exact: true })).toBeVisible();
        await expect.poll(() => chatCard.boundingBox()).toEqual(loading);
        return loading;
      }
      async function attendeeNames(mode: "on" | "off", expectedMode: "on" | "off") {
        const response = await page.request.patch(`/api/communities/${community.id}/features/attendee-names`, {
          headers: { origin: new URL(page.url()).origin }, data: { mode, expectedMode },
        });
        expect(response.ok()).toBe(true);
      }
      await attendeeNames("off", "on");
      await openChat();
      await expect(shortHint).toHaveCount(0);
      await attendeeNames("on", "off");
      const loading = await openChat();
      await expect(shortHint).toBeVisible();
      expect(await overflows(member)).toBe(false);
      await card.getByRole("button", { name: "No", exact: true }).click();
      const declined = member.getByRole("dialog", { name: "Can’t Go", exact: true });
      await declined.getByRole("button", { name: "Show my name to the organizer", exact: true }).click();
      await expect(declined.getByText("Your name is shared with Organizer Olive.", { exact: true })).toBeVisible();
      expect(await overflows(member)).toBe(false);
      await declined.getByRole("button", { name: "Close", exact: true }).click();
      await expect(card.getByText("You can’t go", { exact: true })).toBeVisible();
      await expect.poll(() => chatCard.boundingBox()).toEqual(loading);
      await expect(card.getByText("Mae in the garden")).toHaveCount(0);
      await organizerSees(supper, true);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
