import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { breadcrumbLink, createCommunity, goToYourCommunities, signIn, signOut, signUp } from "./fixtures.js";

test("owners manage community settings without publishing drafts or changing community links", async ({ page }) => {
  test.setTimeout(90_000);
  // Each repeat of this journey (--repeat-each) gets its own account and community, so the community link is known.
  const repeat = test.info().repeatEachIndex;
  const tag = repeat === 0 ? "" : " " + String(repeat + 1);
  const name = "Neighborhood Table" + tag;
  const slug = "neighborhood-table" + tag.replace(" ", "-");
  const email = "community-admin" + tag.replace(" ", "-") + "@example.test";
  await signUp(page, email);
  await createCommunity(page, name, "Organizer", { logo: true });
  const community = "/c/" + slug;
  const admin = community + "/admin";
  await page.getByRole("link", { name: "Admin", exact: true }).click();
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Community Settings", level: 2 })).toBeVisible();
  await expect(main.getByRole("heading", { name: "People and Moderation", level: 2 })).toBeVisible();
  for (const section of ["Community Details", "Appearance", "Privacy & Access", "Members & Invitations", "Profile Fields"]) {
    await expect(main.getByRole("link", { name: section, exact: true })).toBeVisible();
  }

  await main.getByRole("link", { name: "Appearance", exact: true }).click();
  const frame = page.locator(".community-view");
  const preview = main.getByRole("complementary");
  const saveBar = main.getByRole("region", { name: "Unsaved changes" });
  await expect(saveBar).toHaveCount(0);
  await expect(frame).toHaveAttribute("data-theme", "clay");
  await expect(preview).toHaveAttribute("data-mode", "light");
  await page.getByRole("radio", { name: "Grove", exact: true }).check();
  await expect(saveBar).toBeVisible();
  await expect(preview).toHaveCSS("border-top-color", "rgb(56, 86, 60)");
  await expect(frame.getByRole("link", { name: "Admin", exact: true })).toHaveCSS("color", "rgb(121, 70, 53)");
  await page.getByRole("radio", { name: "Ink", exact: true }).check();
  await expect(preview).toHaveAttribute("data-theme", "ink");
  await expect(frame).toHaveAttribute("data-theme", "clay");
  await (await breadcrumbLink(page, "Back to Admin")).click();
  const discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
  await discard.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByRole("radio", { name: "Ink", exact: true })).toBeChecked();
  await (await breadcrumbLink(page, "Back to Admin")).click();
  await discard.getByRole("button", { name: "Discard changes" }).click();
  await expect(discard).toHaveCount(0);
  await main.getByRole("link", { name: "Appearance", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Clay", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "Ink", exact: true }).check();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(frame).toHaveAttribute("data-theme", "ink");
  await page.reload();
  await expect(page.getByRole("radio", { name: "Ink", exact: true })).toBeChecked();

  const otherTab = await page.context().newPage();
  try {
    await page.getByRole("radio", { name: "Grove", exact: true }).check();
    await otherTab.goto(admin + "/appearance");
    await otherTab.getByRole("radio", { name: "Clay", exact: true }).check();
    await otherTab.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(otherTab.locator(".community-view")).toHaveAttribute("data-theme", "clay");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("These settings changed while you were editing.");
    await expect(page.getByRole("radio", { name: "Grove", exact: true })).toBeChecked();
    await page.getByRole("button", { name: "Discard draft and reload", exact: true }).click();
    await expect(page.getByRole("radio", { name: "Clay", exact: true })).toBeChecked();
    await page.getByRole("radio", { name: "Ink", exact: true }).check();
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(frame).toHaveAttribute("data-theme", "ink");
  } finally {
    await otherTab.close();
  }

  await (await breadcrumbLink(page, "Back to Admin")).click();
  await main.getByRole("link", { name: "Community Details", exact: true }).click();
  await page.getByLabel("Community name", { exact: true }).fill("New " + name);
  await page.getByLabel("Community purpose", { exact: true }).fill("Share meals and learn from each other.");
  await page.getByLabel("Community guidelines", { exact: true }).fill("Ask before sharing someone’s story.");
  const logo = await sharp({ create: { width: 24, height: 24, channels: 3, background: "blue" } }).png().toBuffer();
  const currentLogo = main.locator("img.mark");
  await expect.poll(() => currentLogo.evaluate((image) => image instanceof HTMLImageElement ? image.naturalWidth : 0)).toBe(12);
  const file = page.getByLabel("Community logo", { exact: true });
  const replacement = { name: "replacement.png", mimeType: "image/png", buffer: logo };
  const saveLogo = page.getByRole("button", { name: "Save logo", exact: true });
  await file.setInputFiles(replacement);
  const logoEditor = await page.context().newPage();
  try {
    const otherLogo = await sharp({ create: { width: 18, height: 18, channels: 3, background: "red" } }).png().toBuffer();
    await logoEditor.goto(admin + "/community-details");
    await logoEditor.getByLabel("Community logo", { exact: true }).setInputFiles({ name: "other.png", mimeType: "image/png", buffer: otherLogo });
    await logoEditor.getByRole("button", { name: "Save logo", exact: true }).click();
    await expect(logoEditor.getByText("Community logo saved.", { exact: true })).toBeVisible();
    await saveLogo.click();
    await expect(page.getByRole("alert")).toContainText("The community logo changed");
    await expect(file).toHaveValue(/replacement\.png$/);
    await expect(saveLogo).toBeDisabled();
    await page.getByRole("button", { name: "Discard file and reload", exact: true }).click();
    await expect(file).toHaveValue("");
    await expect.poll(() => currentLogo.evaluate((image) => image instanceof HTMLImageElement ? image.naturalWidth : 0)).toBe(18);
  } finally {
    await logoEditor.close();
  }
  await file.setInputFiles(replacement);
  await saveLogo.click();
  await expect(page.getByText("Community logo saved.", { exact: true })).toBeVisible();
  await expect.poll(() => currentLogo.evaluate((image) => image instanceof HTMLImageElement ? image.naturalWidth : 0)).toBe(24);
  await expect(page.getByLabel("Community name", { exact: true })).toHaveValue("New " + name);
  const summary = await page.request.get("/api/communities/" + slug);
  expect(await summary.json()).toHaveProperty("name", name);
  await page.getByRole("form", { name: "Community Details" }).getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Community details saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Community name", { exact: true })).toHaveValue("New " + name);
  await expect(page.getByLabel("Community purpose", { exact: true })).toHaveValue("Share meals and learn from each other.");
  await expect(page.getByLabel("Community guidelines", { exact: true })).toHaveValue("Ask before sharing someone’s story.");
  await expect(page).toHaveURL(new RegExp(admin + "/community-details$"));

  await (await breadcrumbLink(page, "Back to Admin")).click();
  await main.getByRole("link", { name: "Privacy & Access", exact: true }).click();
  await expect(page.getByText(/members can share an individual date with members they select or with all community members, when the field allows it/i)).toBeVisible();
  await main.getByRole("link", { name: "Profile Fields", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add date", exact: true })).toBeVisible();
  await (await breadcrumbLink(page, "Back to Admin")).click();
  await main.getByRole("link", { name: "Privacy & Access", exact: true }).click();
  await expect(page.getByText(/archiving a field clears its existing sharing choices/i)).toBeVisible();
  await main.getByRole("link", { name: "Members & Invitations", exact: true }).click();
  await page.getByLabel("Their email address", { exact: true }).fill("new-neighbor@example.test");
  await page.getByRole("button", { name: "Create invitation link", exact: true }).click();
  await expect(page.getByRole("region", { name: "Invitation message", exact: true })).toContainText(new RegExp("join New " + name));
  await page.goto(community + "/invitations");
  await expect(page).toHaveURL(new RegExp(admin + "/members-and-invitations$"));
  const invitation = main.getByText("new-neighbor@example.test", { exact: true });
  await expect(invitation).toBeVisible();
  await expect(invitation).toHaveCSS("font-size", "17px");
  const directory = main.getByRole("link", { name: "View member directory", exact: true });
  await expect(directory).toBeVisible();
  await directory.click();
  await expect(page).toHaveURL(new RegExp(community + "/members$"));
  await expect(main.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
  const roster = main.getByRole("list", { name: "Members", exact: true });
  await expect(roster.getByRole("link", { name: "Organizer (You) Owner", exact: true })).toBeVisible();
  await expect(roster.getByRole("listitem")).toHaveCount(1);

  await goToYourCommunities(page);
  const card = main.getByRole("listitem").filter({ hasText: "New " + name });
  await expect(card).toHaveAttribute("data-theme", "ink");
  await expect(card).toContainText("Share meals and learn from each other.");
  await createCommunity(page, "Other Table", "Other organizer");
  await page.getByRole("link", { name: "Admin", exact: true }).click();
  await main.getByRole("link", { name: "Appearance", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Clay", exact: true })).toBeChecked();
  await expect(page.locator(".community-view")).toHaveAttribute("data-theme", "clay");

  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in/);
  for (const section of ["appearance", "privacy-and-access", "members-and-invitations", "community-details"]) {
    const path = admin + "/" + section;
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get("next")).toBe(path);
  }
  await signIn(page, email);
  await expect(page).toHaveURL(new RegExp(admin + "/community-details$"));
});
