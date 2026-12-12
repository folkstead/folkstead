import { expect, test } from "@playwright/test";
import { createCommunity, guidelines, invite, join, signUp } from "./fixtures.js";

const taken = "That name is already used in this community. Choose a different one.";

test("member names are unique within a community, reusable across communities, and owners are labeled", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const firstContext = await browser.newContext();
  const secondContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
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
    await expect(second.getByText("Welcome, Robin Reed.", { exact: true })).toBeVisible();

    await second.goto("/c/name-table/members");
    const owner = second.getByRole("listitem").filter({ hasText: "Olive Owner" });
    await expect(owner.getByText("Owner", { exact: true })).toBeVisible();
    await expect(second.getByRole("link", { name: "Olive Owner Owner", exact: true })).toBeVisible();
    await expect(second.getByRole("listitem").filter({ hasText: "Pat Fisher" }).getByText("Owner", { exact: true })).toHaveCount(0);
    await expect(second.getByRole("listitem").filter({ hasText: "Robin Reed" })).toContainText("(You)");
    expect(await second.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.goto("/communities");
    await createCommunity(page, "Name Garden", "Olive Owner");
    await second.goto(await invite(page, secondEmail));
    await join(second, "Name Garden", "Pat Fisher");
  } finally {
    await firstContext.close();
    await secondContext.close();
  }
});
