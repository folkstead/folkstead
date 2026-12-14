import { expect, it, vi } from "vitest";
import { container, root, visit, interact, element, write, submit, button, first, second, mockApi } from "../journey-harness";

it("offers the same generic invitation help for unavailable links, without community or recipient data", async () => {
  mockApi(() => Response.json({ name: "Private community", email: "private@example.test" }, { status: 404 }));
  await visit("/invitations/expired-or-other-recipient");
  expect(container.querySelector("h1")?.textContent).toBe("This invitation is unavailable.");
  expect(document.title).toBe("This invitation is unavailable \u00b7 Folkstead");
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
  let replacement: { id: string; email: string; status: string; deliveryStatus: string; expiresAt: string } | undefined;
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path && options?.method === "POST") {
      issued = true;
      return Response.json({ code: "INVITATION_DELIVERY_FAILED" }, { status: 502 });
    }
    if (url === path + "/" + failed.id + "/retry") {
      replacement = { ...failed, id: "32fefb6c-9f10-4216-ad72-e182c2e36d02", deliveryStatus: "sent" };
      return Response.json(replacement);
    }
    return Response.json(replacement ? [replacement, { ...failed, status: "revoked" }] : issued ? [failed] : []);
  });
  await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", failed.email));
  await interact(submit);
  expect(container.querySelector('[role="alert"]')?.textContent ?? "").toMatch(/couldn't deliver/i);
  expect(element("[name=email]", HTMLInputElement).value).toBe(failed.email);
  expect(container.textContent).toContain("Delivery failed");
  expect(container.querySelector(".member-rows .chip")?.getAttribute("data-tone")).toBe("danger");
  expect(container.textContent).not.toContain("Invitation sent.");
  await interact(() => button("Retry delivery to " + failed.email)?.click());
  expect(container.textContent).toContain("Invitation sent.");
  expect(Array.from(container.querySelectorAll(".member-rows .chip"), (element) => element.textContent)).toEqual(["Pending", "Revoked"]);
});

it("generates and copies a manual invitation link", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: "2026-12-17T00:00:00Z" };
  const inviteUrl = "http://localhost:3273/invitations/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO";
  const writeText = vi.fn<(message: string) => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Clipboard blocked"));
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === "/api/communities/" + second.slug) return Response.json(second);
    if (url === path + "/generate") return Response.json({ invitation: row, url: inviteUrl });
    return Response.json([row]);
  });
  try {
    const app = await visit("/c/sunday-table/invitations");
    await interact(() => write("[name=email]", row.email));
    await interact(() => button("Generate invite")?.click());
    const message = element("textarea", HTMLTextAreaElement);
    expect(message.readOnly).toBe(true);
    expect(message.value).toContain(inviteUrl);
    await interact(() => button("Copy invitation")?.click());
    expect(writeText).toHaveBeenCalledWith(message.value);
    expect(container.textContent).toContain("Invitation copied.");
    await interact(() => button("Copy invitation")?.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/copy it manually/i);
    expect(message.value).toContain(inviteUrl);
    await interact(() => { void app.navigate({ to: "/c/$slug/invitations", params: { slug: second.slug } }); });
    expect(container.querySelector("textarea")).toBeNull();
  } finally {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("uses invitation history to recover when generation and the first refresh both fail", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: "2026-12-17T00:00:00Z" };
  let reads = 0;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path + "/generate") return Promise.reject(new Error("Response lost"));
    if (++reads === 1) return Response.json([]);
    return reads === 2 ? new Response(null, { status: 503 }) : Response.json([row]);
  });
  await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", row.email.toUpperCase()));
  await interact(() => button("Generate invite")?.click());
  expect(button("Send invitation")?.disabled).toBe(true);
  expect(button("Generate invite")?.disabled).toBe(true);
  expect(element("[name=email]", HTMLInputElement).value).toBe(row.email.toUpperCase());
  await interact(() => button("Refresh invitations")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/revoke/i);
  expect(button("Revoke invitation for " + row.email)?.disabled).toBe(false);
});

it("focuses Refresh invitations on cancel when revocation and the list refresh both fail", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: "2026-12-17T00:00:00Z" };
  let offline = false;
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path + "/" + row.id && options?.method === "DELETE") offline = true;
    return offline ? new Response(null, { status: 503 }) : Response.json([row]);
  });
  await visit("/c/sunday-table/invitations");
  const revoke = button("Revoke invitation for " + row.email);
  await interact(() => revoke?.click());
  await interact(() => button("Confirm revocation")?.click());
  expect(revoke?.disabled).toBe(true);
  expect(button("Confirm revocation")?.disabled).toBe(true);
  const cancel = button("Cancel");
  cancel?.focus();
  await interact(() => cancel?.click());
  expect(button("Confirm revocation")).toBeUndefined();
  const refresh = button("Refresh invitations");
  expect(document.activeElement).toBe(refresh);
  offline = false;
  await interact(() => refresh?.click());
  expect(button("Revoke invitation for " + row.email)?.disabled).toBe(false);
});

it("hides a generated link when a revocation commits without a response", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: "2026-12-17T00:00:00Z" };
  let revoked = false;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path + "/generate") return Response.json({ invitation: row, url: "https://folkstead.example.test/invitations/test" });
    if (url === path + "/" + row.id) {
      revoked = true;
      return Promise.reject(new Error("Response lost"));
    }
    return Response.json([{ ...row, status: revoked ? "revoked" : "pending" }]);
  });
  await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", row.email));
  await interact(() => button("Generate invite")?.click());
  expect(button("Copy invitation")).toBeDefined();
  await interact(() => button("Revoke invitation for " + row.email)?.click());
  expect(revoked).toBe(false);
  await interact(() => button("Confirm revocation")?.click());
  expect(button("Copy invitation")).toBeUndefined();
  expect(container.querySelector(".member-rows .chip")?.textContent).toBe("Revoked");
});

it("refreshes the current invitation list after a send outlives its original route data", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const invited = { status: "pending", deliveryStatus: "sent", expiresAt: "2026-12-15T00:00:00Z" };
  const other = { ...invited, id: "a5dceb8e-dad9-46bd-be8b-f897ed577a35", email: "other@example.test" };
  const sent = { ...invited, id: "838bd124-ad56-4807-9730-d092377938ab", email: "sent@example.test" };
  const outgoing = Promise.withResolvers<Response>();
  let rows: typeof sent[] = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path && options?.method === "POST") return outgoing.promise;
    return Response.json(rows);
  });
  const app = await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", sent.email));
  await interact(submit);
  rows = [other];
  await interact(() => { void app.invalidate(); });
  expect(container.textContent).toContain(other.email);
  rows = [sent, other];
  await interact(() => outgoing.resolve(Response.json(sent)));
  expect(container.textContent).toContain(sent.email);
  expect(container.textContent).toContain(other.email);
  expect(element("[name=email]", HTMLInputElement).value).toBe("");
});

it("keeps the typed name and shows the server's duplicate-name error inline when joining", async () => {
  const message = "That name is already used in this community. Choose a different one.";
  let accepts = 0;
  mockApi((path, options) => {
    if (path === "/api/invitations/abc" && !options?.method) return Response.json({ name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone.", chatHistory: "all" });
    if (path === "/api/invitations/abc/accept") {
      accepts++;
      return accepts === 1
        ? Response.json({ code: "INVALID_INPUT", fieldErrors: { displayName: [message] } }, { status: 400 })
        : Response.json(first, { status: 201 });
    }
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return Response.json({ nextConfirmed: null, needsReply: [], changeNotices: [] });
  });
  const app = await visit("/invitations/abc");
  await interact(() => write("[name=displayName]", "ALDER"));
  await interact(() => {
    const consent = container.querySelector("[name=guidelinesAccepted]");
    if (consent instanceof HTMLInputElement) consent.click();
  });
  await interact(submit);
  const field = element("[name=displayName]", HTMLInputElement);
  expect(field.value).toBe("ALDER");
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(container.querySelector(".field .error, .error")?.textContent).toContain(message);
  expect(app.state.location.pathname).toBe("/invitations/abc");
  await interact(() => write("[name=displayName]", "Alder Two"));
  await interact(submit);
  expect(accepts).toBe(2);
  expect(app.state.location.pathname).toBe("/c/sunday-table/home");
});

it("announces a missing guidelines consent and keeps it described by the checkbox", async () => {
  const message = "Accept the guidelines to join.";
  mockApi((path, options) => {
    if (path === "/api/invitations/abc" && !options?.method) return Response.json({ name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone.", chatHistory: "all" });
    if (path === "/api/invitations/abc/accept") return Response.json({ code: "INVALID_INPUT", fieldErrors: { guidelinesAccepted: [message] } }, { status: 400 });
    return Response.json([]);
  });
  await visit("/invitations/abc");
  await interact(() => write("[name=displayName]", "ALDER"));
  await interact(submit);
  const alert = element("[role=alert]", HTMLElement);
  expect(alert.textContent).toBe(message);
  expect(alert.id).toBe("join-consent-error");
  expect(element("[name=guidelinesAccepted]", HTMLInputElement).getAttribute("aria-describedby")).toBe(alert.id);
});

it("tells the invitee which Chat history they will be able to read", async () => {
  const preview = (chatHistory: string) => Response.json({ name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone.", chatHistory });
  for (const [chatHistory, copy, other] of [
    ["all", "You’ll be able to read messages sent before you joined.", "You’ll see messages sent after you join."],
    ["after-join", "You’ll see messages sent after you join.", "You’ll be able to read messages sent before you joined."],
  ] as const) {
    mockApi((path) => path === "/api/invitations/abc" ? preview(chatHistory) : Response.json([]));
    await visit("/invitations/abc");
    expect(container.querySelector("form")?.textContent).toContain(copy);
    expect(container.querySelector("form")?.textContent).not.toContain(other);
    await interact(() => root.render(<></>));
  }
});

it("says nothing about Chat history when the community has Chat off", async () => {
  mockApi((path) => path === "/api/invitations/abc"
    ? Response.json({ name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone." })
    : Response.json([]));
  await visit("/invitations/abc");
  const form = container.querySelector("form")?.textContent ?? "";
  expect(form).toContain("Make room for everyone.");
  expect(form).not.toContain("messages sent");
  await interact(() => root.render(<></>));
});
