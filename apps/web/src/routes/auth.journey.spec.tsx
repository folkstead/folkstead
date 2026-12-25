import { expect, it, vi } from "vitest";
import { signup, verification, container, visit, interact, element, write, submit, button, mockApi } from "../journey-harness";
import type * as Platform from "#platform/web";

const native = vi.hoisted(() => ({ active: false }));
vi.mock("#platform/web", async (importOriginal) => {
  const original = await importOriginal<typeof Platform>();
  return { ...original, get isNative() { return native.active; } };
});

const demoLogin = () => [...container.querySelectorAll("a")].find((link) => link.textContent === "Demo Login");

it("starts a signed-out invitation at account creation and preserves the return on explicit sign-in", async () => {
  const next = "/invitations/invited-recipient";
  mockApi((path) => new Response(null, { status: path.endsWith("/enrollment") ? 404 : 401 }));
  const app = await visit(next);
  expect(app.state.location.pathname).toBe("/sign-up");
  expect(app.state.location.search).toEqual({ next });
  expect(container.querySelector("h1")?.textContent).toBe("You’re invited to a community on Folkstead.");
  expect(button("Create account")).toBeDefined();
  expect(container.textContent).toContain("Already have an account?");
  const signIn = element('.auth-links a[href^="/sign-in"]', HTMLAnchorElement);
  await interact(() => signIn.click());
  expect(app.state.location.pathname).toBe("/sign-in");
  expect(app.state.location.search).toEqual({ next });
  expect(container.textContent).not.toContain("A Community of Your Own");
  expect(container.textContent).toContain("If the invitation message names an email address, use that address.");
});

it("uses ordinary account creation when the supplied return is outside Folkstead", async () => {
  mockApi(() => new Response(null, { status: 401 }));
  await visit("/sign-up?next=https%3A%2F%2Fexample.test%2Finvitations%2Finvited-recipient");
  expect(container.querySelector("h1")?.textContent).toBe("Create Your Account");
  expect(element('.auth-links a[href^="/sign-in"]', HTMLAnchorElement).getAttribute("href")).toBe("/sign-in");
});

it("returns to explicit sign-in if the session expires while joining", async () => {
  const next = "/invitations/invited-recipient";
  const guidelines = "Make room for everyone.";
  mockApi((path) => path === "/api" + next
    ? Response.json({ name: "Sunday Table", purpose: "Share food.", guidelines })
    : new Response(null, { status: 401 }));
  const app = await visit(next);
  await interact(() => {
    write("[name=displayName]", "Jamie");
    element("[name=guidelinesAccepted]", HTMLInputElement).click();
  });
  await interact(submit);
  expect(app.state.location.pathname).toBe("/sign-in");
  expect(app.state.location.search).toEqual({ next });
});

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
  expect(signup).toHaveBeenCalledWith(expect.objectContaining({ ageConfirmed: true }));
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
  expect(container.querySelector('[role="status"]')?.textContent).toContain("We sent another verification email.");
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

const inboxStep = "Open the link we sent to finish, on this phone if you can.";

async function signUpThroughForm(email: string) {
  await interact(() => {
    write("[name=name]", "North");
    write("[name=email]", email);
    write("[name=password]", "local-test-password");
    element('[name="ageConfirmed"]', HTMLInputElement).click();
    submit();
  });
}

it("names the address to check and returns to registration to correct it", async () => {
  signup.mockResolvedValue({ error: null });
  verification.mockResolvedValue({ error: null });
  const app = await visit("/sign-up?next=%2Finvitations%2Finvited-recipient");
  await signUpThroughForm("nroth@example.test");
  expect(container.querySelector("h1")?.textContent).toBe("Check Your Email");
  expect(container.textContent).toContain("nroth@example.test");
  expect(container.textContent).toContain(inboxStep);
  // The submit button is gone and the address is the same, so the step takes focus to be announced.
  expect(document.activeElement).toBe(element("h1", HTMLElement));
  expect(button("Resend verification email")?.disabled).toBe(false);
  await interact(() => button("Wrong address?")?.click());
  expect(app.state.location.pathname).toBe("/sign-up");
  expect(app.state.location.search).toEqual({ next: "/invitations/invited-recipient" });
  const email = element("[name=email]", HTMLInputElement);
  expect(email.value).toBe("nroth@example.test");
  expect(document.activeElement).toBe(email);
  expect(element("[name=name]", HTMLInputElement).value).toBe("North");
  expect(container.textContent).not.toContain(inboxStep);
  await signUpThroughForm("north@example.test");
  expect(container.textContent).toContain("north@example.test");
  expect(container.textContent).not.toContain("nroth@example.test");
  expect(verification).toHaveBeenLastCalledWith({
    email: "north@example.test",
    callbackURL: "/sign-in?next=%2Finvitations%2Finvited-recipient",
  });
});

it("claims no mail was sent until a resend succeeds", async () => {
  signup.mockResolvedValue({ error: null });
  verification.mockResolvedValue({ error: { code: "DELIVERY_FAILED" } });
  await visit("/sign-up");
  await signUpThroughForm("north@example.test");
  const failure = () => container.querySelector('[role="alert"]')?.textContent ?? "";
  expect(document.activeElement).toBe(element("h1", HTMLElement));
  expect(failure()).toMatch(/couldn't send verification/i);
  expect(container.textContent).not.toContain(inboxStep);
  await interact(() => button("Resend verification email")?.click());
  expect(failure()).toMatch(/couldn't send verification/i);
  expect(container.textContent).not.toContain(inboxStep);
  verification.mockResolvedValue({ error: null });
  await interact(() => button("Resend verification email")?.click());
  expect(failure()).toBe("");
  expect(container.textContent).toContain(inboxStep);
  expect(container.querySelector('[role="status"]')?.textContent).toContain("We sent another verification email.");
});

it("moves a tab left on the inbox step to its invitation once this browser is signed in", async () => {
  const assign = vi.fn<(url: string) => void>();
  signup.mockResolvedValue({ error: null });
  verification.mockResolvedValue({ error: null });
  await visit("/sign-up?next=%2Finvitations%2Finvited-recipient");
  await signUpThroughForm("north@example.test");
  // The link, opened in another tab, verified the address and signed this browser in.
  verification.mockResolvedValue({ error: { code: "EMAIL_ALREADY_VERIFIED" } });
  vi.stubGlobal("location", { ...window.location, assign });
  await interact(() => button("Resend verification email")?.click());
  expect(assign).toHaveBeenCalledWith("/invitations/invited-recipient");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it.each(["/sign-in", "/sign-up", "/sign-in?next=%2Fhelp"])("offers the demo site from %s without carrying anything from the page", async (path) => {
  mockApi(() => new Response(null, { status: 401 }));
  await visit(path);
  const link = demoLogin();
  expect(link?.getAttribute("href")).toBe("https://dev.folkstead.app/dev/demo");
  expect(link?.getAttribute("target")).toBeNull();
  const description = document.getElementById(link?.getAttribute("aria-describedby") ?? "");
  expect(description?.textContent).toBe("Explore sample communities without an account.");
});

it.each([
  "/forgot-password",
  "/reset-password?token=example",
  "/sign-in?next=%2Finvitations%2Finvited-recipient",
  "/sign-up?next=%2Finvitations%2Finvited-recipient",
])("offers no demo on %s", async (path) => {
  mockApi(() => new Response(null, { status: 401 }));
  await visit(path);
  expect(container.querySelector("h1")).not.toBeNull();
  expect(demoLogin()).toBeUndefined();
});

it("drops the demo once signup asks the person to check their email", async () => {
  signup.mockResolvedValue({ error: null });
  verification.mockResolvedValue({ error: null });
  await visit("/sign-up");
  expect(demoLogin()).toBeDefined();
  await signUpThroughForm("north@example.test");
  expect(container.querySelector("h1")?.textContent).toBe("Check Your Email");
  expect(demoLogin()).toBeUndefined();
});

it.each(["/sign-in", "/sign-up"])("offers no demo on %s in the phone app", async (path) => {
  native.active = true;
  try {
    mockApi(() => new Response(null, { status: 401 }));
    await visit(path);
    expect(button(path === "/sign-in" ? "Sign in" : "Create account")).toBeDefined();
    expect(demoLogin()).toBeUndefined();
  } finally {
    native.active = false;
  }
});
