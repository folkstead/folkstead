import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { router } from "./router";

const { signup, verification } = vi.hoisted(() => ({
  signup: vi.fn<() => Promise<{ error: null }>>(),
  verification: vi.fn<() => Promise<{ error: { code: string } | null }>>(),
}));

vi.mock("./auth-client", () => ({
  auth: { signUp: { email: signup }, sendVerificationEmail: verification },
}));

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function visit(path: string) {
  const app = createRouter({ ...router.options, history: createMemoryHistory({ initialEntries: [path] }) });
  await interact(() => root.render(<RouterProvider router={app} />));
  return app;
}

function interact(action: () => void) {
  return act(() => {
    action();
    return Promise.resolve();
  });
}

function element<T extends Element>(selector: string, type: { new (): T }) {
  const found = container.querySelector(selector);
  if (found instanceof type) return found;
  throw new Error("Missing element: " + selector);
}

function write(selector: string, value: string) {
  const input = container.querySelector(selector);
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) throw new Error("Missing field: " + selector);
  const prototype = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function submit() {
  element("form", HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

function button(name: string) {
  return Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.trim() === name);
}

const first = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f",
  slug: "sunday-table",
  name: "Sunday Table",
  purpose: "Share food.",
  guidelines: "Make room for everyone.",
  theme: "clay",
  hasLogo: false,
  membership: { displayName: "North at the table", role: "owner" },
};
const second = {
  ...first,
  id: "f2bc488f-2120-4b20-b00d-cf188761c507",
  slug: "morning-grove",
  name: "Morning Grove",
  membership: { displayName: "North in the grove", role: "owner" },
};

function mockApi(handler: (path: string, options?: RequestInit) => Response | Promise<Response>) {
  const fetcher = vi.fn((path: string, options?: RequestInit) => {
    if (path === "/api/session") return Promise.resolve(Response.json({ email: "north@example.test" }));
    return Promise.resolve(handler(path, options));
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

async function fillCreation() {
  await interact(() => {
    write("[name=name]", first.name);
    write("[name=purpose]", first.purpose);
    write("[name=displayName]", first.membership.displayName);
  });
  await interact(() => button("Continue")?.click());
  expect(document.activeElement?.textContent).toBe("Make it feel like your place.");
  const clay = element('input[value="clay"]', HTMLInputElement);
  clay.focus();
  await interact(() => clay.click());
  expect(clay.checked).toBe(true);
  await interact(() => write("[name=guidelines]", first.guidelines));
}

it("keeps the invitation destination when verification mail fails and signup needs only one attempt", async () => {
  signup.mockResolvedValue({ error: null });
  verification.mockResolvedValueOnce({ error: { code: "DELIVERY_FAILED" } }).mockResolvedValue({ error: null });
  await visit("/sign-up?next=%2Finvitations%2Finvited-recipient");
  await interact(() => {
    write("[name=name]", "North");
    write("[name=email]", "north@example.test");
    write("[name=password]", "local-test-password");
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

it("offers the guided create flow from an empty communities list", async () => {
  mockApi(() => Response.json([]));
  await visit("/communities");
  expect(container.querySelector("h1")?.textContent).toBe("Your communities");
  expect(container.querySelector('a[href="/communities/new"]')?.textContent ?? "").toMatch(/create a community/i);
});

it("keeps a creation draft and blocks duplicate submissions while a request is pending", async () => {
  const response = Promise.withResolvers<Response>();
  const fetcher = mockApi((path) => {
    if (path === "/api/communities") return response.promise;
    return new Response(null, { status: 404 });
  });
  await visit("/communities/new");
  await fillCreation();
  await interact(() => {
    submit();
    submit();
  });
  expect(button("Create community")?.disabled).toBe(true);
  const creationCalls = fetcher.mock.calls.filter(([path]) => path === "/api/communities");
  expect(creationCalls).toHaveLength(1);
  expect(creationCalls[0]?.[1]?.body).toBe(JSON.stringify({
    name: first.name, purpose: first.purpose, displayName: first.membership.displayName,
    guidelines: first.guidelines, theme: "clay",
  }));
  await interact(() => response.resolve(Response.json({ code: "INVALID_INPUT", fieldErrors: { name: ["Choose a different name."] } }, { status: 400 })));
  expect(element("[name=name]", HTMLInputElement).value).toBe(first.name);
  expect(element("[name=name]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  expect(container.querySelector("#create-name-error")?.textContent).toBe("Choose a different name.");
  await interact(() => button("Continue")?.click());
  expect(element("[name=guidelines]", HTMLTextAreaElement).value).toBe(first.guidelines);
  expect(element('input[value="clay"]', HTMLInputElement).checked).toBe(true);
});

it("retries a failed logo separately from creating the community", async () => {
  let uploads = 0;
  const fetcher = mockApi((path) => {
    if (path === "/api/communities") return Response.json(first);
    if (path === "/api/communities/" + first.id + "/logo") {
      uploads++;
      return new Response(null, { status: uploads === 1 ? 500 : 204 });
    }
    if (path === "/api/communities/" + first.slug) return Response.json({ ...first, hasLogo: true });
    return Response.json([]);
  });
  await visit("/communities/new");
  await fillCreation();
  const logo = element('input[type="file"]', HTMLInputElement);
  const file = new File(["image"], "logo.png", { type: "image/png" });
  Object.defineProperty(logo, "files", { value: [file] });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-logo");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  await interact(() => logo.dispatchEvent(new Event("change", { bubbles: true })));
  await interact(submit);
  expect(container.querySelector('[role="alert"]')?.textContent ?? "").toMatch(/couldn't upload/i);
  await interact(() => button("Retry logo upload")?.click());
  expect(fetcher.mock.calls.filter(([path]) => path === "/api/communities")).toHaveLength(1);
  expect(uploads).toBe(2);
  expect(container.querySelector("h1")?.textContent).toMatch(/starts with an invitation/i);
  expect(container.querySelector('img[src="/api/communities/' + first.id + '/logo"]')).not.toBeNull();
});

it("offers the same generic invitation help for unavailable links, without community or recipient data", async () => {
  mockApi(() => Response.json({ name: "Private community", email: "private@example.test" }, { status: 404 }));
  await visit("/invitations/expired-or-other-recipient");
  expect(container.querySelector("h1")?.textContent).toBe("This invitation is unavailable.");
  expect(container.textContent).toMatch(/different email address/i);
  expect(container.textContent).not.toMatch(/Private community|private@example.test/);
  expect(button("Sign in with a different account")).toBeDefined();
});

it("carries invitation links through sign-in and account creation", async () => {
  mockApi(() => new Response(null, { status: 401 }));
  await visit("/invitations/welcome-recipient");
  expect(container.querySelector("h1")?.textContent).toBe("Your people are here.");
  const signupLink = container.querySelector('a[href^="/sign-up?"]');
  expect(signupLink?.textContent).toBe("Create an account");
  expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBe("/invitations/welcome-recipient");
});

it.each([
  { path: "/c/private-community/welcome", allowedCommunity: false },
  { path: "/c/sunday-table/conversations/32fefb6c-9f10-4216-ad72-e182c2e36d02", allowedCommunity: true },
  { path: "/c/sunday-table/invitations", allowedCommunity: true },
])("renders $path as unavailable without a route error report", async ({ path, allowedCommunity }) => {
  const reportError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  mockApi((url) => {
    if (allowedCommunity && url === "/api/communities/" + first.slug) return Response.json(first);
    return new Response(null, { status: 404 });
  });
  await visit(path);
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(button("Try again")).toBeUndefined();
  expect(reportError).not.toHaveBeenCalled();
});

it("shows failed invitation delivery and keeps the revoked link visible after replacing it", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const failed = {
    id: "80e00c4e-ecd4-4cca-9348-debd9889221a",
    email: "recipient@example.test",
    status: "pending",
    deliveryStatus: "failed",
    expiresAt: "2026-12-13T00:00:00Z",
  };
  let issued = false;
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path && options?.method === "POST") {
      issued = true;
      return Response.json({ code: "INVITATION_DELIVERY_FAILED" }, { status: 502 });
    }
    if (url === path + "/" + failed.id + "/retry") {
      return Response.json({ ...failed, id: "32fefb6c-9f10-4216-ad72-e182c2e36d02", deliveryStatus: "sent" });
    }
    return Response.json(issued ? [failed] : []);
  });
  await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", failed.email));
  await interact(submit);
  expect(container.querySelector('[role="alert"]')?.textContent ?? "").toMatch(/couldn't deliver/i);
  expect(element("[name=email]", HTMLInputElement).value).toBe(failed.email);
  expect(container.textContent).toContain("Delivery failed");
  expect(container.textContent).not.toContain("Invitation sent.");
  await interact(() => button("Retry delivery to " + failed.email)?.click());
  expect(container.textContent).toContain("Invitation sent.");
  expect(Array.from(container.querySelectorAll(".invitation-status"), (element) => element.textContent)).toEqual(["Pending", "revoked"]);
});

it("clears conversation drafts and shows the matching display name after community switching", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + second.slug) return Response.json(second);
    return Response.json({ items: [], nextCursor: null });
  });
  const app = await visit("/c/sunday-table/conversations");
  expect(container.textContent).toContain("Posting as North at the table");
  await interact(() => write("[name=title]", "Only for this community"));
  await interact(() => { void app.navigate({ to: "/c/$slug/conversations", params: { slug: second.slug } }); });
  expect(container.textContent).toContain("Posting as North in the grove");
  expect(container.textContent).not.toContain("North at the table");
  expect(element("[name=title]", HTMLInputElement).value).toBe("");
  await interact(() => { void app.navigate({ to: "/c/$slug/conversations", params: { slug: first.slug } }); });
  expect(element("[name=title]", HTMLInputElement).value).toBe("");
});
