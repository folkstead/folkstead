import { expect, it, vi } from "vitest";
import type * as Platform from "#platform/web";
import { container, root, visit, interact, element, write, submit, button, first, second, mockApi } from "../journey-harness";

const native = vi.hoisted(() => ({ active: false, openDraft: vi.fn<(message: string) => Promise<void>>() }));

vi.mock("#platform/web", async (importOriginal) => {
  const original = await importOriginal<typeof Platform>();
  return { ...original, get isNative() { return native.active; }, openNativeSmsDraft: native.openDraft };
});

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
  mockApi((url) => new Response(null, { status: url.endsWith("/enrollment") ? 404 : 401 }));
  await visit("/invitations/welcome-recipient");
  expect(container.querySelector("h1")?.textContent).toBe("Your people are here.");
  const signupLink = container.querySelector('a[href^="/sign-up?"]');
  expect(signupLink?.textContent).toBe("Create an account");
  expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBe("/invitations/welcome-recipient");
});

it("requires age confirmation before submitting invitation enrollment and describes the error", async () => {
  const path = "/api/invitations/age-check/enrollment";
  const fetcher = mockApi((url, options) => {
    if (url === path && !options?.method) return Response.json({ name: first.name, purpose: first.purpose, guidelines: first.guidelines });
    if (url === path) return new Response(null, { status: 503 });
    return new Response(null, { status: 401 });
  });
  await visit("/invitations/age-check");
  const age = element("[name=ageConfirmed]", HTMLInputElement);
  expect(age.required).toBe(true);
  expect(age.validity.valueMissing).toBe(true);

  await interact(submit);
  const ageError = element("#join-age-error", HTMLElement);
  expect(ageError.textContent).toBe("Confirm you’re 18 or older to create an account.");
  expect(age.getAttribute("aria-invalid")).toBe("true");
  expect(age.getAttribute("aria-describedby")).toBe(ageError.id);
  expect(container.textContent).toContain("Enter the name you’d like to use here.");
  expect(container.textContent).toContain("Accept the guidelines to join.");

  await interact(() => {
    write("[name=username]", "willow");
    write("[name=password]", "long-test-password");
    write("[name=displayName]", "Willow");
    element("[name=guidelinesAccepted]", HTMLInputElement).click();
    submit();
  });
  expect(fetcher.mock.calls.some(([url, options]) => url === path && options?.method === "POST")).toBe(false);
  await interact(() => {
    age.click();
    submit();
  });
  const posts = fetcher.mock.calls.filter(([url, options]) => url === path && options?.method === "POST");
  expect(posts).toHaveLength(1);
  const body = posts[0]?.[1]?.body;
  expect(JSON.parse(typeof body === "string" ? body : "null")).toMatchObject({ ageConfirmed: true });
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
  await interact(() => element('input[name=delivery][value=email]', HTMLInputElement).click());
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
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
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
    await interact(() => button("Create invitation link")?.click());
    const message = element(".invitation-message", HTMLElement).textContent ?? "";
    expect(message).toContain(inviteUrl);
    expect(container.querySelector("textarea")).toBeNull();
    await interact(() => button("Copy invitation")?.click());
    expect(writeText).toHaveBeenCalledWith(message);
    expect(container.textContent).toContain("Invitation copied.");
    await interact(() => button("Copy invitation")?.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/select the full message/i);
    await interact(() => button("Select full message")?.click());
    const selection = element("textarea", HTMLTextAreaElement);
    expect(selection.readOnly).toBe(true);
    expect(selection.value.slice(selection.selectionStart, selection.selectionEnd)).toBe(message);
    expect(document.activeElement).toBe(selection);
    await interact(() => { void app.navigate({ to: "/c/$slug/invitations", params: { slug: second.slug } }); });
    expect(container.querySelector("textarea")).toBeNull();
  } finally {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("shows private labels and a fallback for unbound invitations in the admin list", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = {
    id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: null, recipientLabel: "Neighborhood contact",
    status: "pending", deliveryStatus: "not_requested", expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  };
  let revoked = false;
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path + "/" + row.id && options?.method === "DELETE") {
      revoked = true;
      return new Response(null, { status: 204 });
    }
    return Response.json([
      { ...row, status: revoked ? "revoked" : "pending" },
      { ...row, id: "32fefb6c-9f10-4216-ad72-e182c2e36d02", recipientLabel: null },
    ]);
  });
  await visit("/c/sunday-table/invitations");
  expect(container.textContent).toContain("Neighborhood contact");
  expect(button("Revoke invitation link")).toBeDefined();
  await interact(() => button("Revoke invitation for Neighborhood contact")?.click());
  await interact(() => button("Confirm revocation")?.click());
  expect(revoked).toBe(true);
  expect(button("Revoke invitation for Neighborhood contact")).toBeUndefined();
  expect(button("Revoke invitation link")).toBeDefined();
});

it("adds a member directly, warns about a taken name and follows the owner's current joining requirement", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = {
    id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: null, recipientLabel: "Willow",
    status: "pending", deliveryStatus: "not_requested", expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  };
  const url = "https://folkstead.example.test/invitations/direct";
  let emailPolicy = "no-email-required";
  let adds = 0;
  const fetcher = mockApi((requested) => {
    if (requested === "/api/communities/" + first.slug) return Response.json({ ...first, emailPolicy });
    if (requested === path + "/direct-member") {
      if (++adds === 1) return Response.json({ invitation: row, url, nameTaken: true }, { status: 201 });
      emailPolicy = "verified-email-required";
      return Response.json({ code: "UNBOUND_INVITATIONS_DISABLED" }, { status: 409 });
    }
    return Response.json(adds ? [row] : []);
  });
  await visit("/c/sunday-table/invitations");
  const field = () => Array.from(container.querySelectorAll("label")).find(({ textContent }) => textContent === "Display name");
  const type = (value: string) => interact(() => write("[id='" + (field()?.htmlFor ?? "") + "']", value));
  await type("  Willow ");
  await interact(() => button("Create link")?.click());
  const body = fetcher.mock.calls.find(([requested]) => requested === path + "/direct-member")?.[1]?.body;
  expect(JSON.parse(typeof body === "string" ? body : "null")).toMatchObject({ displayName: "Willow" });
  expect(element(".invitation-message", HTMLElement).textContent).toContain(url);
  expect(container.textContent).toContain("Someone in this community already uses the name “Willow”.");
  expect(button("Revoke invitation for Willow")).toBeDefined();
  await interact(() => button("Dismiss")?.click());
  expect(container.textContent).not.toContain("already uses the name");

  await type("Bramble");
  await interact(() => button("Create link")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/now requires a verified email/);
  expect(button("Create link")).toBeUndefined();
  expect(container.textContent).toContain("members can’t be added directly");
});

it("offers Add a Member Directly only to admins with the permission", async () => {
  const adminPermissions = {
    announcements: true, settings: true, profileFields: true, activityLog: true, removeMembers: true, memberReminders: true, addMembers: false,
  };
  let allowed = false;
  mockApi((url) => url === "/api/communities/" + first.slug
    ? Response.json({
      ...first, emailPolicy: "no-email-required",
      membership: { displayName: "North", role: "admin", adminPermissions: { ...adminPermissions, addMembers: allowed } },
    })
    : Response.json([]));
  const app = await visit("/c/sunday-table/invitations");
  expect(container.textContent).toContain("Invite People");
  expect(container.textContent).not.toContain("Add a Member Directly");
  allowed = true;
  await interact(() => { void app.invalidate(); });
  expect(container.textContent).toContain("Add a Member Directly");
  expect(button("Create link")).toBeDefined();
});

it("fills in the suggested name, which the person can change before joining", async () => {
  let accepted: unknown;
  mockApi((path, options) => {
    if (path === "/api/invitations/abc") {
      return Response.json({ name: first.name, purpose: first.purpose, guidelines: first.guidelines, proposedDisplayName: "Willow" });
    }
    if (path === "/api/invitations/abc/accept") {
      accepted = JSON.parse(typeof options?.body === "string" ? options.body : "null");
      return Response.json(first, { status: 201 });
    }
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return Response.json({ nextConfirmed: null, needsReply: [], changeNotices: [] });
  });
  await visit("/invitations/abc");
  const form = element("form", HTMLFormElement);
  expect(element("[name=displayName]", HTMLInputElement).value).toBe("Willow");
  expect(form.textContent).toContain("You can change this suggested name.");
  // A suggestion nobody has touched is not a draft to protect.
  expect(form.hasAttribute("data-release-editing")).toBe(false);
  await interact(() => write("[name=displayName]", "Willow Two"));
  expect(form.hasAttribute("data-release-editing")).toBe(true);
  await interact(() => element("[name=guidelinesAccepted]", HTMLInputElement).click());
  await interact(submit);
  expect(accepted).toMatchObject({ displayName: "Willow Two" });
});

it("keeps the generated link when the Android SMS app is unavailable and can retry the complete draft", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = {
    id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test",
    status: "pending", deliveryStatus: "not_requested",
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  };
  const fetcher = mockApi((requested) => {
    if (requested === "/api/communities/" + first.slug) return Response.json(first);
    if (requested === path + "/generate") return Response.json({
      invitation: row, url: "https://folkstead.example.test/invitations/android-draft",
    });
    return Response.json([row]);
  });
  native.active = true;
  native.openDraft.mockRejectedValueOnce(new Error("No messaging app could open the draft.")).mockResolvedValueOnce(undefined);
  try {
    await visit("/c/sunday-table/invitations");
    await interact(() => write("[name=email]", row.email));
    await interact(() => button("Create invitation link")?.click());
    expect(native.openDraft).not.toHaveBeenCalled();
    const text = button("Text invitation");
    await interact(() => text?.click());
    const result = element('section[aria-label="Invitation message"]', HTMLElement);
    expect(result.querySelector("[role=alert]")?.textContent).toContain("We couldn’t open sharing.");
    expect(button("Copy invitation")).toBeDefined();
    const retry = Array.from(result.querySelectorAll("button")).find((item) => item.textContent === "Try again");
    expect(retry).toBeDefined();
    retry?.focus();
    await interact(() => retry?.click());
    expect(result.querySelector("[role=alert]")).toBeNull();
    expect(document.activeElement).toBe(text);
    expect(native.openDraft).toHaveBeenCalledTimes(2);
    expect(native.openDraft).toHaveBeenNthCalledWith(1, expect.stringContaining("/invitations/android-draft"));
    expect(native.openDraft).toHaveBeenNthCalledWith(2, native.openDraft.mock.calls[0]?.[0]);
    expect(fetcher.mock.calls.filter(([requested]) => requested === path + "/generate")).toHaveLength(1);
  } finally {
    native.active = false;
  }
});

it("uses invitation history to recover when generation and the first refresh both fail", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
  let reads = 0;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path + "/generate") return Promise.reject(new Error("Response lost"));
    if (url !== path) return Response.json([]);
    if (++reads === 1) return Response.json([]);
    return reads === 2 ? new Response(null, { status: 503 }) : Response.json([row]);
  });
  await visit("/c/sunday-table/invitations");
  await interact(() => write("[name=email]", row.email.toUpperCase()));
  await interact(() => button("Create invitation link")?.click());
  expect(element("fieldset.invitation-delivery", HTMLFieldSetElement).disabled).toBe(true);
  expect(button("Create invitation link")?.disabled).toBe(true);
  expect(element("[name=email]", HTMLInputElement).value).toBe(row.email.toUpperCase());
  await interact(() => button("Refresh invitations")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/revoke/i);
  expect(button("Revoke invitation for " + row.email)?.disabled).toBe(false);
});

it("focuses Refresh invitations on cancel when revocation and the list refresh both fail", async () => {
  const path = "/api/communities/" + first.id + "/invitations";
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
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
  const row = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", email: "recipient@example.test", status: "pending", deliveryStatus: "not_requested", expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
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
  await interact(() => button("Create invitation link")?.click());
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
  await interact(() => element('input[name=delivery][value=email]', HTMLInputElement).click());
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
  expect(app.state.location.pathname).toBe("/c/sunday-table/setup");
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

it("keeps joining disabled during a slow acceptance and clears the form when the invite becomes unavailable", async () => {
  const path = "/api/invitations/abc";
  const response = Promise.withResolvers<Response>();
  let accepts = 0;
  mockApi((url) => {
    if (url === path) return Response.json({ name: first.name, purpose: first.purpose, guidelines: first.guidelines });
    if (url === path + "/accept") {
      accepts++;
      return response.promise;
    }
    return Response.json([]);
  });
  await visit("/invitations/abc");
  const consent = element("[name=guidelinesAccepted]", HTMLInputElement);
  const displayName = element("[name=displayName]", HTMLInputElement);
  await interact(() => write("[name=displayName]", "Alder"));
  await interact(() => consent.click());
  await interact(submit);
  expect(button("Join community")?.getAttribute("aria-busy")).toBe("true");
  expect(button("Join community")?.disabled).toBe(true);
  expect(displayName.disabled).toBe(true);
  expect(displayName.value).toBe("Alder");
  expect(consent.disabled).toBe(true);
  expect(consent.checked).toBe(true);
  await interact(submit);
  expect(accepts).toBe(1);

  await interact(() => response.resolve(new Response(null, { status: 404 })));
  expect(container.querySelector("h1")?.textContent).toBe("This invitation is unavailable.");
  expect(button("Join community")).toBeUndefined();
  expect(button("Reload guidelines")).toBeUndefined();
  expect(container.querySelector("[name=displayName], [name=guidelinesAccepted]")).toBeNull();
});

it("blocks stale consent after a failed refresh and accepts only the guidelines loaded by retrying", async () => {
  const path = "/api/invitations/abc";
  const preview = { name: first.name, purpose: first.purpose, guidelines: first.guidelines };
  const updated = { ...preview, guidelines: "Ask before sharing someone’s story." };
  const reload = Promise.withResolvers<Response>();
  let reads = 0;
  let accepts = 0;
  const fetcher = mockApi((url) => {
    if (url === path) {
      if (++reads === 1) return Response.json(preview);
      return reads === 2 ? new Response(null, { status: 503 }) : reload.promise;
    }
    if (url === path + "/accept") {
      return ++accepts === 1
        ? Response.json({ code: "INVITATION_GUIDELINES_CHANGED" }, { status: 409 })
        : Response.json(first, { status: 201 });
    }
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return Response.json({ nextConfirmed: null, needsReply: [], changeNotices: [] });
  });
  const app = await visit("/invitations/abc");
  const consent = element("[name=guidelinesAccepted]", HTMLInputElement);
  const displayName = element("[name=displayName]", HTMLInputElement);
  await interact(() => write("[name=displayName]", "Alder"));
  await interact(() => consent.click());
  await interact(submit);
  expect(consent.checked).toBe(false);
  expect(consent.disabled).toBe(true);
  expect(button("Join community")?.disabled).toBe(true);
  expect(button("Reload guidelines")?.disabled).toBe(false);

  await interact(() => button("Reload guidelines")?.click());
  expect(button("Reload guidelines")?.getAttribute("aria-busy")).toBe("true");
  expect(button("Reload guidelines")?.disabled).toBe(true);
  expect(button("Join community")?.disabled).toBe(true);
  expect(button("Join community")?.hasAttribute("aria-busy")).toBe(false);
  expect(consent.disabled).toBe(true);
  await interact(submit);
  expect(accepts).toBe(1);

  await interact(() => reload.resolve(Response.json(updated)));
  expect(container.querySelector("form")?.textContent).toContain(updated.guidelines);
  expect(displayName.value).toBe("Alder");
  expect(consent.disabled).toBe(false);
  expect(consent.checked).toBe(false);
  expect(button("Reload guidelines")).toBeUndefined();
  await interact(submit);
  expect(accepts).toBe(1);
  await interact(() => consent.click());
  await interact(submit);
  const request = fetcher.mock.calls.findLast(([url]) => url === path + "/accept");
  expect(request?.[1]?.body).toBe(JSON.stringify({ displayName: "Alder", guidelinesAccepted: true, guidelines: updated.guidelines }));
  expect(accepts).toBe(2);
  expect(app.state.location.pathname).toBe("/c/sunday-table/setup");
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
