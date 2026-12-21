import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createCommunityWithApi, inviteWithApi, joinWithApi, saveInspector, setFeature, signUp } from "./fixtures.js";

async function addContactWidget(page: Page, kind: "phone" | "email", name: string) {
  const addButton = page.getByRole("region", { name: "Widget Toolbox" }).getByRole("button", { name: "Add " + kind, exact: true });
  await expect(addButton).toBeEnabled();
  await addButton.press("Enter");
  const inspector = page.getByRole("dialog");
  await expect(inspector.getByRole("heading", { name: "Add " + (kind === "phone" ? "Phone" : "Email") + " Field", exact: true })).toBeVisible();
  await inspector.getByLabel("Field name", { exact: true }).fill(name);
  await saveInspector(page, "Add field");
}

test("blocking from a member profile works even when Direct Messages is off and stays scoped to one community", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "block-owner@example.test");
  const cedar = await createCommunityWithApi(page, "Cedar Hall", "Owner");
  const maple = await createCommunityWithApi(page, "Maple Hall", "Owner");

  const inviteAliceA = await inviteWithApi(page, cedar.id, "block-alice@example.test");
  const inviteBobA = await inviteWithApi(page, cedar.id, "block-bob@example.test");
  const inviteAliceB = await inviteWithApi(page, maple.id, "block-alice@example.test");
  const inviteBobB = await inviteWithApi(page, maple.id, "block-bob@example.test");

  await page.goto(`/c/${cedar.slug}/admin/profile-fields`);
  await addContactWidget(page, "phone", "Mobile phone");
  await addContactWidget(page, "email", "Contact email");
  await page.goto(`/c/${maple.slug}/admin/profile-fields`);
  await addContactWidget(page, "phone", "Mobile phone");

  // Turn Direct Messages off in Cedar Hall; profile blocking must still work.
  await setFeature(page, cedar.slug, "Direct Messages", "Off");

  const aliceContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const bobContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const alice = await aliceContext.newPage();
    const bob = await bobContext.newPage();

    await signUp(alice, "block-alice@example.test");
    await joinWithApi(alice, inviteAliceA, "Alice");
    await joinWithApi(alice, inviteAliceB, "Alice Maple");

    await signUp(bob, "block-bob@example.test");
    await joinWithApi(bob, inviteBobA, "Bob");
    await joinWithApi(bob, inviteBobB, "Bob Maple");

    // Alice shares community-wide phone and Selected Members email (to Bob) in Cedar Hall, and community-wide phone in Maple Hall.
    await alice.goto(`/c/${cedar.slug}/profile`);
    const phoneForm = alice.getByRole("form", { name: "Mobile phone", exact: true });
    await phoneForm.getByRole("button", { expanded: false }).first().click();
    await phoneForm.getByLabel("Mobile phone", { exact: true }).fill("(415) 555-0199");
    await phoneForm.getByRole("radio", { name: "Community members", exact: true }).check();
    await phoneForm.getByRole("button", { name: "Save and share", exact: true }).click();
    await expect(alice.getByText("Mobile phone saved.", { exact: true })).toBeVisible();

    const emailForm = alice.getByRole("form", { name: "Contact email", exact: true });
    await emailForm.getByRole("button", { expanded: false }).first().click();
    await emailForm.getByLabel("Contact email", { exact: true }).fill("alice@example.test");
    await emailForm.getByRole("radio", { name: "Selected members", exact: true }).check();
    await emailForm.getByRole("button", { name: "Choose members", exact: true }).click();
    await emailForm.getByRole("checkbox", { name: "Bob" }).check();
    await emailForm.getByRole("button", { name: "Done", exact: true }).click();
    await emailForm.getByRole("button", { name: "Save for selected members", exact: true }).click();
    await expect(alice.getByText("Contact email saved.", { exact: true })).toBeVisible();

    await alice.goto(`/c/${maple.slug}/profile`);
    const maplePhone = alice.getByRole("form", { name: "Mobile phone", exact: true });
    await maplePhone.getByRole("button", { expanded: false }).first().click();
    await maplePhone.getByLabel("Mobile phone", { exact: true }).fill("(415) 555-0188");
    await maplePhone.getByRole("radio", { name: "Community members", exact: true }).check();
    await maplePhone.getByRole("button", { name: "Save and share", exact: true }).click();
    await expect(alice.getByText("Mobile phone saved.", { exact: true })).toBeVisible();

    // Bob visits Alice's profile in Cedar Hall, sees both phone and Selected Members email, then blocks her (with Direct Messages off).
    await bob.goto(`/c/${cedar.slug}/members`);
    await bob.getByRole("link", { name: "Alice" }).click();
    await expect(bob.getByRole("link", { name: "(415) 555-0199", exact: true })).toBeVisible();
    await expect(bob.getByRole("link", { name: "alice@example.test", exact: true })).toBeVisible();

    const moreActions = bob.getByRole("button", { name: "More actions", exact: true });
    await moreActions.click();
    await bob.getByRole("button", { name: "Block", exact: true }).click();
    await expect(bob.getByRole("heading", { name: "Block Alice in Cedar Hall?" })).toBeVisible();
    expect(await bob.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await bob.getByRole("button", { name: "Confirm block", exact: true }).click();
    await expect(bob.getByText("Blocked Alice.", { exact: true })).toBeVisible();
    await expect(bob.getByRole("link", { name: "(415) 555-0199", exact: true })).toHaveCount(0);
    await expect(bob.getByRole("link", { name: "alice@example.test", exact: true })).toHaveCount(0);
    await moreActions.click();
    await expect(bob.getByRole("button", { name: "Unblock", exact: true })).toBeVisible();

    // Maple Hall is completely unaffected by the Cedar Hall block.
    await bob.goto(`/c/${maple.slug}/members`);
    await bob.getByRole("link", { name: "Alice Maple" }).click();
    await expect(bob.getByRole("link", { name: "(415) 555-0188", exact: true })).toBeVisible();
    // Message stays with the profile, and Block stays in the phone bar's menu.
    await expect(bob.locator(".profile-actions").getByRole("button", { name: "Message", exact: true })).toBeVisible();
    await moreActions.click();
    await expect(bob.getByRole("button", { name: "Block", exact: true })).toBeVisible();

    // Back in Cedar Hall: unblocking restores community-wide phone, while Selected Members email stays permanently revoked.
    await bob.goto(`/c/${cedar.slug}/members`);
    await bob.getByRole("link", { name: "Alice" }).click();
    await moreActions.click();
    await bob.getByRole("button", { name: "Unblock", exact: true }).click();
    await expect(bob.getByText("Unblocked Alice.", { exact: true })).toBeVisible();
    await expect(bob.getByRole("link", { name: "(415) 555-0199", exact: true })).toBeVisible();
    await expect(bob.getByRole("link", { name: "alice@example.test", exact: true })).toHaveCount(0);
  } finally {
    await aliceContext.close();
    await bobContext.close();
  }
});
