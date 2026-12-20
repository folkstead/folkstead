import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, signIn, signUp } from "./fixtures.js";

const pagesTitle = "Community Pages";
const unavailable = "This page is unavailable.";

async function addPage(page: Page, title: string, body: string) {
  await page.getByRole("button", { name: "Add page", exact: true }).click();
  const form = page.getByRole("form", { name: "Add page" });
  const titleField = form.getByLabel("Title", { exact: true });
  await expect(titleField).toBeFocused();
  await titleField.fill(title);
  await form.getByLabel("Page text", { exact: true }).fill(body);
  await form.getByRole("button", { name: "Add page" }).click();
  await expect(page.getByRole("heading", { name: pagesTitle, level: 1 })).toBeVisible();
}

test("members read ordered plain-text pages from Home, and links survive edits and moves", async ({ page, browser, baseURL }) => {
  if (!baseURL) throw new Error("Missing journey base URL");
  await signUp(page, "pages-owner@example.test");
  const community = await createCommunityWithApi(page, "Garden Pages", "Garden Owner");
  const other = await createCommunityWithApi(page, "Other Garden Pages", "Other Owner");
  const root = "/c/" + community.slug;
  const editorPath = root + "/admin/community-pages";
  const first = "Garden guidelines";
  const second = "Garden expenses";
  const third = "Tool shed";
  const revised = "Garden guidelines for Saturday";
  const body = "Ask before picking.\n\n<strong>Rinse the tools.</strong> **Plain text.**\n" + "x".repeat(180);
  const memberEmail = "pages-member@example.test";
  const invitation = await inviteWithApi(page, community.id, memberEmail);
  const list = page.getByRole("list", { name: "Community pages in display order" });

  await page.goto(root + "/admin");
  await page.getByRole("link", { name: pagesTitle, exact: true }).click();
  await expect(page.getByText("No community pages yet.")).toBeVisible();
  await addPage(page, first, body);
  let delayNextRefresh = true;
  await page.route("**/settings/pages", async (route) => {
    if (route.request().method() !== "GET" || !delayNextRefresh) return route.fallback();
    delayNextRefresh = false;
    const response = await route.fetch();
    // Hold the second save's refreshed list so the third add can race it.
    await new Promise<void>((resolve) => setTimeout(resolve, 1_000));
    await route.fulfill({ response });
  });
  await addPage(page, second, "The seed budget is $24.");
  await addPage(page, third, "Borrow a rake.");
  await expect(list.getByRole("heading")).toHaveText([`1. ${first}`, `2. ${second}`, `3. ${third}`]);
  await expect(list.locator("time")).toHaveCount(3);

  await page.goto(root + "/home");
  await page.getByRole("link", { name: "About", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Our Purpose" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Our Guidelines" })).toBeVisible();
  const savedLink = await page.getByRole("link", { name: first, exact: true }).getAttribute("href");
  if (!savedLink) throw new Error("Expected a stable community page link");

  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto(editorPath);
  await page.getByRole("button", { name: `Edit ${first}` }).click();
  await expect(page.getByRole("heading", { name: "Edit Page", level: 1 })).toBeVisible();
  await expect(page.locator(".intro time")).toHaveAttribute("datetime", /T/);
  await page.getByLabel("Title", { exact: true }).fill(revised);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: pagesTitle, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: `Move ${revised} down` }).press("Enter");
  await expect(page.getByRole("button", { name: `Move ${revised} down` })).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Position 2 of 3." })).toHaveCount(1);
  await page.getByRole("button", { name: `Move ${revised} down` }).press("Enter");
  await expect(page.getByRole("button", { name: `Move ${revised} up` })).toBeFocused();
  await expect(list.getByRole("heading")).toHaveText([`1. ${second}`, `2. ${third}`, `3. ${revised}`]);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  const readerContext = await browser.newContext({ baseURL, viewport: { width: 320, height: 680 } });
  try {
    const reader = await readerContext.newPage();
    await reader.goto(savedLink);
    await expect.poll(() => new URL(reader.url()).searchParams.get("next")).toBe(savedLink);
    await expect(reader.getByText(revised, { exact: true })).toHaveCount(0);
    await signUp(reader, memberEmail, new URL(invitation).pathname);
    await reader.goto(invitation);
    await expect(reader.getByRole("heading", { name: `A seat at ${community.name}.` })).toBeVisible();
    await expect(reader.getByText(revised, { exact: true })).toHaveCount(0);
    await expect(reader.getByText("Ask before picking.", { exact: false })).toHaveCount(0);
    await reader.goto(savedLink);
    await expect(reader.getByRole("heading", { name: unavailable })).toBeVisible();
    await joinWithApi(reader, invitation, "Garden Member");
    await reader.goto(root + "/home");
    await reader.getByRole("link", { name: "About", exact: true }).press("Enter");
    const links = reader.getByRole("list", { name: "Community pages" }).getByRole("link");
    await expect(links).toHaveText([second, third, revised]);
    await expect(links.last()).toHaveAttribute("href", savedLink);
    await links.last().press("Enter");
    await expect(reader.getByRole("heading", { name: revised, level: 1 })).toBeVisible();
    const article = reader.getByRole("article");
    await expect(article).toHaveText(body);
    await expect(article.locator("strong")).toHaveCount(0);
    await expect(article.locator("p")).toHaveCSS("white-space", "pre-wrap");
    await expect.poll(() => reader.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await reader.getByRole("link", { name: "Back to About", exact: true }).press("Enter");
    await expect(links).toHaveCount(3);
    await readerContext.clearCookies();
    await reader.goto(savedLink);
    await expect(reader.getByRole("heading", { name: "Your people are here." })).toBeVisible();
    await signIn(reader, memberEmail);
    await expect(reader).toHaveURL(new URL(savedLink, baseURL).href);
    await expect(reader.getByRole("article")).toHaveText(body);
    await reader.goto(editorPath);
    await expect(reader.getByRole("heading", { name: unavailable })).toBeVisible();
  } finally {
    await readerContext.close();
  }

  await page.goto(editorPath);
  await page.getByRole("button", { name: `Edit ${revised}` }).click();
  await page.getByRole("button", { name: "Delete page" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this page?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  const deletion = Promise.withResolvers<void>();
  await page.route(`**/api/communities/${community.id}/settings/pages`, async (route) => {
    await deletion.promise;
    await route.fulfill({ status: 500 });
  }, { times: 1 });
  const saveBar = page.getByRole("region", { name: "Unsaved changes" });
  try {
    await dialog.getByRole("button", { name: "Delete page" }).press("Enter");
    await expect(page.getByRole("form", { name: "Edit page" }).getByRole("button", { name: "Delete page" })).toHaveAttribute("aria-busy", "true");
    await expect(saveBar).toHaveCount(0);
  } finally {
    deletion.resolve();
  }
  const deleteError = page.getByRole("form", { name: "Edit page" }).getByRole("alert");
  await expect(deleteError).toBeInViewport({ ratio: 1 });
  await expect(saveBar).toHaveCount(0);
  await page.getByRole("button", { name: "Delete page" }).click();
  await dialog.getByRole("button", { name: "Delete page" }).press("Enter");
  await expect(list.getByRole("heading")).toHaveText([`1. ${second}`, `2. ${third}`]);
  await page.goto(savedLink);
  await expect(page.getByRole("heading", { name: unavailable })).toBeVisible();
  await page.goto(`/c/${other.slug}/about`);
  await expect(page.getByText("No community pages yet.")).toBeVisible();
});

test("an open delegated editor keeps a stale draft and loses write access when Settings is revoked", async ({ page, browser, baseURL }) => {
  if (!baseURL) throw new Error("Missing journey base URL");
  await signUp(page, "pages-delegator@example.test");
  const community = await createCommunityWithApi(page, "Garden Editors", "Garden Owner");
  const root = "/c/" + community.slug;
  const editorPath = root + "/admin/community-pages";
  const address = "pages-editor@example.test";
  const title = "Handover";
  const invitation = await inviteWithApi(page, community.id, address);
  await page.goto(editorPath);
  await addPage(page, title, "Original notes.");
  const delegated = await browser.newContext({ baseURL, viewport: { width: 390, height: 680 } });
  try {
    const editor = await delegated.newPage();
    await signUp(editor, address);
    await joinWithApi(editor, invitation, "Page Editor");
    await page.goto(root + "/admin/members-and-invitations");
    const access = page.getByRole("region", { name: "Member Access", exact: true });
    await access.getByRole("button", { name: "Manage Page Editor" }).click();
    await access.getByRole("button", { name: "Make admin" }).click();
    await access.getByRole("heading", { name: "Make Page Editor an admin?" }).waitFor();
    await access.getByRole("button", { name: "Make admin" }).click();
    await expect(page.getByText("Page Editor is now an admin.", { exact: true })).toBeVisible();

    await editor.goto(root + "/admin");
    await editor.getByRole("link", { name: pagesTitle, exact: true }).click();
    await editor.getByRole("button", { name: `Edit ${title}` }).click();
    const draft = editor.getByLabel("Page text", { exact: true });
    await draft.fill("Copyable draft from the editor.");

    const secondTab = await page.context().newPage();
    try {
      await secondTab.goto(editorPath);
      await secondTab.getByRole("button", { name: `Edit ${title}` }).click();
      await secondTab.getByLabel("Page text", { exact: true }).fill("Published by the owner.");
      await secondTab.getByRole("button", { name: "Save changes" }).click();
      await expect(secondTab.getByRole("heading", { name: pagesTitle, level: 1 })).toBeVisible();
    } finally {
      await secondTab.close();
    }

    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(editor.getByRole("alert")).toContainText("These settings changed while you were editing.");
    await expect(draft).not.toBeEditable();
    await draft.selectText();
    await expect(draft).toHaveValue("Copyable draft from the editor.");
    await editor.getByRole("button", { name: "Discard draft and reload" }).click();
    await editor.getByRole("button", { name: `Edit ${title}` }).click();
    await expect(draft).toHaveValue("Published by the owner.");
    await draft.fill("Write made after revocation.");

    await access.getByRole("button", { name: "Admin permissions" }).click();
    const permission = page.getByRole("checkbox", { name: "Edit community settings", exact: false });
    await permission.click();
    await expect(permission).not.toBeChecked();
    const refused = editor.waitForResponse((response) => response.url().endsWith("/settings/pages") && response.request().method() === "PUT");
    await editor.getByRole("button", { name: "Save changes" }).click();
    expect((await refused).status()).toBe(404);
    await expect(editor.getByRole("alert")).toBeVisible();
    await editor.reload();
    await expect(editor.getByRole("heading", { name: unavailable })).toBeVisible();
    await editor.goto(root + "/admin");
    await expect(editor.getByRole("link", { name: pagesTitle, exact: true })).toHaveCount(0);
    await editor.goto(root + "/about");
    await editor.getByRole("link", { name: title, exact: true }).click();
    await expect(editor.getByRole("article")).toHaveText("Published by the owner.");
  } finally {
    await delegated.close();
  }
});
