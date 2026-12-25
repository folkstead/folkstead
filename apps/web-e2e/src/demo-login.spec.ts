import { expect, test } from "@playwright/test";

const demo = "https://dev.folkstead.app/dev/demo";

for (const width of [320, 1280]) {
  test(`offers the demo site beside sign-in at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    // The demo is another site: answer it here so this journey never reaches it.
    let referrer: string | undefined = "no visit";
    await page.route("https://dev.folkstead.app/**", async (route) => {
      referrer = await route.request().headerValue("referer") ?? undefined;
      await route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Demo stand-in</title><h1>Demo stand-in</h1>" });
    });
    await page.goto("/sign-in?next=%2Fhelp");
    const link = page.getByRole("link", { name: "Demo Login", exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAccessibleDescription("Explore sample communities without an account.");
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await page.getByLabel("Email address or username").fill("demo-login-browser@example.test");
    await page.getByLabel("Password").fill("local-e2e-strong-password");
    await page.getByLabel("Password").press("Enter");
    await expect(page.getByText("We couldn't sign you in. Check your email and password and try again.")).toBeVisible();

    await link.click();
    await expect(page).toHaveURL(demo);
    await expect(page.getByRole("heading", { name: "Demo stand-in" })).toBeVisible();
    expect(referrer).toBeUndefined();
    await page.goBack();
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fhelp$/);
    await expect(link).toBeVisible();
  });
}
