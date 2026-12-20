import { expect, it } from "vitest";
import { currentTermsVersion } from "@folkstead/contracts/legal";
import { signup, verification, container, visit, interact, element, write, submit, button, mockApi } from "../journey-harness";

it("requires age confirmation and passes it to email signup", async () => {
  signup.mockResolvedValue({ error: null });
  verification.mockResolvedValue({ error: null });
  await visit("/sign-up");
  const confirmation = container.querySelector<HTMLInputElement>('[type="checkbox"][name="ageConfirmed"]');
  expect(confirmation?.labels?.item(0)?.textContent).toBe("I’m 18 or older");
  expect(confirmation?.required).toBe(true);
  expect(confirmation?.validity.valueMissing).toBe(true);
  await interact(() => {
    write("[name=name]", "North");
    write("[name=email]", "north@example.test");
    write("[name=password]", "local-test-password");
    submit();
  });
  expect(signup).not.toHaveBeenCalled();
  const error = element("#signup-age-error", HTMLElement);
  expect(error.textContent).toBe("Confirm you’re 18 or older to create an account.");
  expect(confirmation?.getAttribute("aria-invalid")).toBe("true");
  expect(confirmation?.getAttribute("aria-describedby")).toBe(error.id);
  await interact(() => {
    confirmation?.click();
    submit();
  });
  expect(signup).toHaveBeenCalledWith(expect.objectContaining({ ageConfirmed: true, termsVersion: currentTermsVersion }));
});

it("keeps the invitation destination when verification mail fails and signup needs only one attempt", async () => {
  signup.mockResolvedValue({ error: null });
  verification.mockResolvedValueOnce({ error: { code: "DELIVERY_FAILED" } }).mockResolvedValue({ error: null });
  await visit("/sign-up?next=%2Finvitations%2Finvited-recipient");
  await interact(() => {
    write("[name=name]", "North");
    write("[name=email]", "north@example.test");
    write("[name=password]", "local-test-password");
    element('[name="ageConfirmed"]', HTMLInputElement).click();
    submit();
  });
  expect(container.querySelector('[role="alert"]')?.textContent ?? "").toMatch(/couldn't send verification/i);
  const resend = button("Resend verification email");
  expect(resend?.disabled).toBe(false);
  await interact(() => resend?.click());
  expect(container.querySelector('[role="status"]')?.textContent).toMatch(/check your email/i);
  expect(signup).toHaveBeenCalledTimes(1);
  expect(verification).toHaveBeenLastCalledWith({
    email: "north@example.test",
    callbackURL: "/sign-in?next=%2Finvitations%2Finvited-recipient",
  });
});

it("states the password rule and uses Title Case titles on the signed-out pages", async () => {
  mockApi(() => new Response(null, { status: 401 }));
  await visit("/sign-up");
  expect(container.querySelector("h1")?.textContent).toBe("Create Your Account");
  expect(document.title).toBe("Create Your Account \u00b7 Folkstead");
  expect(container.querySelector("#" + CSS.escape(element("[name=password]", HTMLInputElement).getAttribute("aria-describedby") ?? ""))?.textContent).toBe("Use at least 8 characters.");
});

it("names the password reset page for what it does", async () => {
  mockApi(() => new Response(null, { status: 401 }));
  await visit("/forgot-password");
  expect(container.querySelector("h1")?.textContent).toBe("Reset Your Password");
  expect(container.querySelector("main .intro p")?.textContent).toMatch(/send you a link/);
});

it("starts a new account at its own setup when nothing else brought the person here", async () => {
  signup.mockResolvedValue({ error: null });
  verification.mockResolvedValue({ error: null });
  await visit("/sign-up");
  expect(container.querySelector('.auth-links a[href^="/sign-in"]')?.getAttribute("href")).toBe("/sign-in");
  await interact(() => {
    write("[name=name]", "North");
    write("[name=email]", "north@example.test");
    write("[name=password]", "local-test-password");
    element('[name="ageConfirmed"]', HTMLInputElement).click();
    submit();
  });
  expect(verification).toHaveBeenLastCalledWith({ email: "north@example.test", callbackURL: "/sign-in?next=%2Faccount%2Fsetup" });
  expect(container.querySelector('.auth-links a[href^="/sign-in"]')?.getAttribute("href")).toBe("/sign-in?next=%2Faccount%2Fsetup");
});
