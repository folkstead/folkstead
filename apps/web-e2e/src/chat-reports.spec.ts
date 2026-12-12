import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { chatReportMineSchema } from "../../../libs/contracts/src/chat-report.js";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { createCommunity, invite, join, openAccountMenu, openMessageActions, signUp } from "./fixtures.js";

// Every journey below runs at phone width, where a report dialog or a review page is most likely to overflow.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const staffEmail = "chat-reports-staff@example.test";

function message(page: Page, body: string) {
  return page.getByRole("article").filter({ has: page.locator("p.reading-text").getByText(body, { exact: true }) });
}

async function openChat(page: Page) {
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Community Chat", exact: true })).toBeVisible();
}

async function send(page: Page, body: string) {
  await page.getByLabel("Message", { exact: true }).fill(body);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(message(page, body)).toBeVisible();
}

async function openActions(page: Page, body: string) {
  return openMessageActions(message(page, body));
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
}

/** Opens the report dialog from the keyboard: open the action sheet, focus Report, and press Enter. */
async function openReportPanel(page: Page, body: string) {
  const row = message(page, body);
  const { opener, sheet } = await openMessageActions(row);
  const report = sheet.getByRole("button", { name: "Report", exact: true });
  await report.focus();
  await report.press("Enter");
  return { row, opener, panel: row.getByRole("form", { name: "Report message" }) };
}

test("members report messages to owners or staff and reviewers resolve them", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const contexts = await Promise.all(Array.from({ length: 4 }, () => browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  })));
  try {
    const [alderContext, birchContext, staffContext, outsiderContext] = contexts;
    if (!alderContext || !birchContext || !staffContext || !outsiderContext) throw new Error("Expected four browser contexts");
    const alder = await alderContext.newPage();
    const birch = await birchContext.newPage();
    const staff = await staffContext.newPage();
    const outsider = await outsiderContext.newPage();
    const errors: string[] = [];
    for (const current of [page, alder, birch, staff, outsider]) current.on("pageerror", (error) => errors.push(error.message));

    const communityName = "Reports Garden";
    const alderEmail = "chat-reports-alder@example.test";
    const birchEmail = "chat-reports-birch@example.test";
    await signUp(page, "chat-reports-owner@example.test");
    await createCommunity(page, communityName, "Garden owner");
    const community = communitiesSchema.parse(await (await page.request.get("/api/me/communities")).json()).find((item) => item.name === communityName);
    if (!community) throw new Error("Expected the reports community");

    for (const [context, email, name] of [[alder, alderEmail, "Alder"], [birch, birchEmail, "Birch"]] as const) {
      const invitation = await invite(page, email);
      await signUp(context, email, new URL(invitation).pathname);
      await join(context, communityName, name);
      await openChat(context);
    }

    // Birch writes something Alder reports; Birch has no report action on that message.
    const reported = "That plan is a bad idea, and so are you.";
    await send(birch, reported);
    await expect(message(alder, reported)).toBeVisible();
    const { sheet: birchSheet } = await openActions(birch, reported);
    await expect(birchSheet.getByRole("button", { name: "Remove", exact: true })).toBeVisible();
    await expect(birchSheet.getByRole("button", { name: "Report", exact: true })).toHaveCount(0);
    await birch.keyboard.press("Escape");
    await expect(birchSheet).toBeHidden();

    // Alder reports it from the keyboard and sees exactly what will be shared.
    const { opener, panel } = await openReportPanel(alder, reported);
    await expect(panel).toContainText("This report goes to the owners of Reports Garden.");
    await expect(panel.getByRole("blockquote")).toHaveText(reported);
    await expect(panel).toContainText("Your name in this community: Alder");
    await expect(panel).toContainText("Owners can read the reported text for 30 days. Backups can keep it for up to 30 more days.");
    await expect(panel).toContainText("The author isn’t told, and the message isn’t removed.");
    await expectNoOverflow(alder);
    await panel.getByLabel("Reason (optional)").fill("Insulting a new member.");
    const sendReport = panel.getByRole("button", { name: "Send report", exact: true });
    await sendReport.focus();
    await sendReport.press("Enter");
    await expect(alder.getByText("Report sent.", { exact: true })).toBeVisible();
    await expect(panel).toHaveCount(0);
    await expect(opener).toBeFocused();

    // Birch sees nothing change, and Alder cannot report the same message twice.
    await expect(message(birch, reported)).toBeVisible();
    await expect(birch.getByText("Report sent.")).toHaveCount(0);
    const again = await openReportPanel(alder, reported);
    await expect(again.panel).toContainText("You already reported this message.");
    await expect(again.panel.getByRole("button", { name: "Send report" })).toHaveCount(0);
    await again.panel.getByRole("button", { name: "Close", exact: true }).click();
    await expect(again.panel).toHaveCount(0);

    // The owner sees the count on the Admin page, reads the evidence, acts in Chat, and records the outcome.
    await page.goto(`/c/${community.slug}/admin`);
    const reportsLink = page.getByRole("navigation", { name: "Admin sections" }).getByRole("link", { name: /^Reports/ });
    await expect(reportsLink).toContainText("1");
    await expect(reportsLink).toHaveAccessibleName(/^Reports\s*, 1 open$/);
    // The open report count stays on the Admin page. The Chat item may carry its own unread count.
    await expect(page.getByRole("navigation", { name: "Community mobile" }).locator(".community-mobile-more").getByText("1", { exact: true })).toHaveCount(0);
    await reportsLink.click();
    await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
    const row = page.getByRole("link", { name: /Alder reported Birch/ });
    await expect(row).toContainText("Community Chat");
    await expect(row).toContainText("Open");
    await expectNoOverflow(page);
    await row.click();
    await expect(page.getByRole("heading", { name: "Report Details", exact: true })).toBeVisible();
    await expect(page.getByRole("blockquote")).toHaveText(reported);
    await expect(page.getByText("Insulting a new member.", { exact: true })).toBeVisible();
    await expect(page.getByText("Reported by Alder about a message from Birch.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Members & Invitations", exact: true })).toBeVisible();
    await expectNoOverflow(page);
    await page.getByRole("link", { name: "View message in Chat", exact: true }).click();
    await expect(page.getByTestId("chat-context")).toBeVisible();
    const { sheet: target } = await openActions(page, reported);
    await target.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByLabel("Reason", { exact: true }).fill("Removed for tone.");
    await page.getByRole("button", { name: "Remove message", exact: true }).click();
    await expect(page.getByText("Message removed", { exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Report Details", exact: true })).toBeVisible();
    await expect(page.getByText("The message was removed.", { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Message removed" }).check();
    await page.getByLabel("Note (optional)").fill("Removed the message.");
    await page.getByRole("button", { name: "Mark resolved", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Resolved", exact: true })).toBeFocused();
    await expect(page.getByText("Removed the message.", { exact: true })).toBeVisible();
    await expect(page.getByText("Report resolved.", { exact: true })).toBeVisible();
    await expectNoOverflow(page);

    // Alder follows the report from the search page and sees it resolved.
    await alder.getByRole("link", { name: "Search Messages" }).click();
    await alder.getByRole("link", { name: "My Reports", exact: true }).click();
    await expect(alder.getByRole("heading", { name: "My Reports", exact: true })).toBeVisible();
    const mine = alder.getByRole("list", { name: "Your reports" }).getByRole("listitem");
    await expect(mine).toHaveCount(1);
    await expect(mine).toContainText("Community Chat");
    await expect(mine).toContainText("Resolved");
    await expectNoOverflow(alder);

    // The owner is the community's only owner, so a report about their message goes to platform staff alone.
    await openChat(page);
    await send(page, "Welcome to the garden, everyone.");
    await openChat(alder);
    const staffReport = await openReportPanel(alder, "Welcome to the garden, everyone.");
    await expect(staffReport.panel).toContainText("This report goes to Folkstead staff, because the message is from this community’s only owner. Staff see this report only, not the rest of the community.");
    await expect(staffReport.panel).toContainText("Staff can read the reported text for 30 days.");
    await expectNoOverflow(alder);
    await staffReport.panel.getByLabel("Reason (optional)").fill("Please look at this.");
    await staffReport.panel.getByRole("button", { name: "Send report", exact: true }).click();
    await expect(alder.getByText("Report sent.", { exact: true })).toBeVisible();

    const alderReports = chatReportMineSchema.parse(await (await alder.request.get(`/api/communities/${community.id}/chat/reports/mine`)).json());
    const staffItem = alderReports.items.find((item) => item.status === "open");
    if (!staffItem) throw new Error("Expected the open report about the owner");
    await page.goto(`/c/${community.slug}/admin`);
    await expect(page.getByRole("navigation", { name: "Admin sections" }).getByRole("link", { name: "Reports", exact: true })).toBeVisible();
    await page.goto(`/c/${community.slug}/admin/reports`);
    await expect(page.getByRole("link", { name: /reported Garden owner/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Alder reported Birch/ })).toBeVisible();
    expect((await page.request.get(`/api/communities/${community.id}/chat/reports/${staffItem.id}`)).status()).toBe(404);
    await page.goto(`/c/${community.slug}/admin/reports/${staffItem.id}`);
    await expect(page.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();

    // The configured staff account reviews that report, and nothing else in the community.
    await signUp(staff, staffEmail);
    await (await openAccountMenu(staff)).getByRole("link", { name: "Staff Reports", exact: true }).click();
    await expect(staff.getByRole("heading", { name: "Staff Reports", exact: true })).toBeVisible();
    await expect(staff.getByText("Staff can see reported messages only, and each view is logged.")).toBeVisible();
    const staffRow = staff.getByRole("link", { name: /Alder reported Garden owner/ });
    await expect(staffRow).toContainText("Reports Garden");
    await expect(staff.getByRole("link", { name: /reported Birch/ })).toHaveCount(0);
    await expectNoOverflow(staff);
    await staffRow.click();
    await expect(staff.getByRole("heading", { name: "Report Details", exact: true })).toBeVisible();
    await expect(staff.getByText("Reports Garden", { exact: false }).first()).toBeVisible();
    await expect(staff.getByRole("blockquote")).toHaveText("Welcome to the garden, everyone.");
    await expect(staff.getByText("Please look at this.", { exact: true })).toBeVisible();
    await expect(staff.getByRole("radio")).toHaveCount(3);
    await expect(staff.getByRole("radio", { name: "Community suspended" })).toBeVisible();
    await expect(staff.getByRole("radio", { name: "Account suspended" })).toBeVisible();
    await expectNoOverflow(staff);
    await staff.getByRole("radio", { name: "No action needed" }).check();
    await staff.getByRole("button", { name: "Mark resolved", exact: true }).click();
    await expect(staff.getByRole("heading", { name: "Resolved", exact: true })).toBeVisible();
    await staff.goto(`/c/${community.slug}/chat`);
    await expect(staff.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    expect((await staff.request.get(`/api/communities/${community.id}/chat/community/messages`)).status()).toBe(404);

    // Everyone else gets the standard unavailable page for staff and for another community's reports.
    await birch.goto("/staff/reports");
    await expect(birch.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    await expect(await openAccountMenu(birch)).not.toContainText("Staff Reports");
    expect((await birch.request.get("/api/staff/session")).ok()).toBe(true);
    expect((await birch.request.get("/api/staff/chat-reports")).status()).toBe(404);
    expect((await birch.request.get(`/api/communities/${community.id}/chat/reports`)).status()).toBe(404);
    expect((await birch.request.get(`/api/communities/${community.id}/chat/reports/summary`)).status()).toBe(404);

    await signUp(outsider, "chat-reports-outsider@example.test");
    await createCommunity(outsider, "Other Garden", "Other owner");
    for (const path of [`/c/${community.slug}/admin/reports`, `/c/${community.slug}/admin/reports/${staffItem.id}`, `/c/${community.slug}/chat/reports/mine`, `/staff/reports/${staffItem.id}`]) {
      await outsider.goto(path);
      await expect(outsider.getByRole("heading", { name: "This page is unavailable.", exact: true })).toBeVisible();
    }
    for (const path of [`/api/communities/${community.id}/chat/reports`, `/api/communities/${community.id}/chat/reports/mine`, `/api/communities/${community.id}/chat/reports/${staffItem.id}`, `/api/staff/chat-reports/${staffItem.id}`]) {
      expect((await outsider.request.get(path)).status()).toBe(404);
    }
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
