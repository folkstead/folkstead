import { expect, it } from "vitest";
import { button, element, first, home, homePath, interact, mockApi, signOutRequest, visit } from "../journey-harness";

it("forgets a community return when history is revisited after sign-out, even for the same account", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === homePath) return Response.json(home());
    return new Response(null, { status: 404 });
  });
  const app = await visit("/c/" + first.slug + "/home");
  const accountMenu = () => element('button[aria-label="Account menu"]', HTMLButtonElement);
  const back = () => element(".back-link", HTMLAnchorElement);
  await interact(() => accountMenu().click());
  await interact(() => element('#account-menu a[href="/account/notifications"]', HTMLAnchorElement).click());
  expect(back().textContent).toBe("Back to Home");
  const origin = app.state.location.state.accountSettingsOrigin;
  expect(origin).toBeTypeOf("string");

  signOutRequest.mockResolvedValue({ error: null });
  await interact(() => accountMenu().click());
  await interact(() => button("Sign out")?.click());
  expect(app.state.location.pathname).toBe("/sign-in");

  if (!origin) throw new Error("Expected the original history key");
  await interact(() => { void app.navigate({ to: "/account/notifications", state: { accountSettingsOrigin: origin } }); });
  expect(back().textContent).toBe("Back to Your Communities");
  expect(back().getAttribute("href")).toBe("/communities");
});
