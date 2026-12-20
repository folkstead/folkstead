import { expect, test } from "@playwright/test";
import { openAccountMenu, signUp } from "./fixtures.js";

const documents = [
  { title: "Terms of Service", path: "/terms", section: "Your Account and Communities" },
  { title: "Privacy Policy", path: "/privacy", section: "Children’s Privacy" },
  { title: "How to Delete Your Account", path: "/account-deletion", section: "If You Can’t Sign In" },
];

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("reads all three public documents signed out on a phone", async ({ page }) => {
  for (const { path, title, section } of documents) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: section })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("link", { name: "folkstead", exact: true })).toHaveAttribute("href", "/communities");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  }
  await expect(page.getByRole("link", { name: "privacy@folkstead.app" }).first()).toHaveAttribute("href", "mailto:privacy@folkstead.app");
  await page.getByRole("link", { name: "Privacy Policy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByText("Effective [Effective date]", { exact: true })).toBeVisible();
  await expect(page.getByText(/^\[Operator legal name\] operates Folkstead\./)).toBeVisible();

  for (const source of ["/sign-in", "/sign-up"]) {
    await page.goto(source);
    const links = page.getByRole("navigation", { name: "Legal information" });
    for (const { path, title } of documents) {
      await expect(links.getByRole("link", { name: title, exact: true })).toHaveAttribute("href", path);
    }
    await links.getByRole("link", { name: "Terms of Service" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeVisible();
    await expect(page.getByText(/governed by \[Governing law\]/)).toBeVisible();
    await page.getByRole("link", { name: "How to Delete Your Account", exact: true }).click();
    await expect(page).toHaveURL(/\/account-deletion$/);
  }
});

test("requires age confirmation before submitting the signup form", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Name", { exact: true }).fill("Example member");
  await page.getByLabel("Email address").fill("confirm-age-browser@example.test");
  await page.getByLabel("Password").fill("local-e2e-strong-password");
  const age = page.getByRole("checkbox", { name: "I’m 18 or older" });
  const createAccount = page.getByRole("button", { name: "Create account" });
  await expect(age).not.toBeChecked();
  await createAccount.click();
  await expect(age).toBeFocused();
  await age.check();
  await createAccount.click();
  await expect(page.getByRole("heading", { name: "Check Your Email" })).toBeVisible();
});

test("finds legal links in the signed-in Account menu", async ({ page }) => {
  await signUp(page, "legal-menu-browser@example.test");
  await openAccountMenu(page);
  for (const { path, title } of documents) {
    await expect(page.getByRole("link", { name: title, exact: true })).toHaveAttribute("href", path);
  }
  await page.getByRole("link", { name: "How to Delete Your Account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "How to Delete Your Account" })).toBeVisible();
  await expect(page.getByText(/Until self-service deletion is available/)).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();
});
