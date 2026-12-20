import { expect, it, vi } from "vitest";
import { setDisplayMode } from "#platform/web";
import { container, visit, interact, element, button, first, second, mockApi, remountRoot } from "../../journey-harness";

const noStatus = { lastActiveOn: null, setupStatus: "pending", usualTimesSet: false, notificationsStatus: "unknown" };

it("refreshes member access without showing an older roster after a suspension", async () => {
  const base = "/api/communities/" + first.id;
  const active = { membershipId: second.id, displayName: "Neighbor", role: "member", status: "active", accessVersion: 0 };
  const suspended = { ...active, status: "suspended", accessVersion: 1 };
  const olderRead = Promise.withResolvers<Response>();
  let rows: typeof active[] = [];
  let delayNextRead = false;
  vi.stubGlobal("fetch", (url: string, options?: RequestInit) => {
    if (url === "/api/session") return Response.json({ id: "north", email: "north@example.test" });
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "/invitations") return Response.json([]);
    if (url === base + "/members/access") {
      if (delayNextRead) {
        delayNextRead = false;
        return olderRead.promise;
      }
      return Response.json({ members: rows.map((row) => ({ ...row, ...noStatus })) });
    }
    if (url === base + "/members/" + active.membershipId + "/access" && options?.method === "PATCH") {
      rows = [suspended];
      return Response.json(suspended);
    }
    throw new Error("Unexpected API path " + url);
  });
  const app = await visit("/c/sunday-table/admin/members-and-invitations");
  rows = [active];
  await interact(() => { void app.invalidate(); });
  expect(button("Manage")).toBeDefined();

  await interact(() => button("Manage")?.click());
  await interact(() => button("Suspend access")?.click());
  delayNextRead = true;
  await interact(() => { void app.invalidate(); });
  await interact(() => button("Confirm suspension")?.click());
  await interact(() => olderRead.resolve(Response.json({ members: [{ ...active, ...noStatus }] })));
  expect(button("Manage")).toBeUndefined();
  await interact(() => button("Suspended")?.click());
  await interact(() => button("Manage")?.click());
  expect(button("Restore access")).toBeDefined();
});

function mockAdmin(chatHistory: { value: string; patch?: (body: unknown) => Response } = { value: "all" }) {
  const base = "/api/communities/" + first.id;
  return mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "/invitations") return Response.json([]);
    if (url === base + "/notifications/limit") return Response.json({ limit: "full" });
    if (url === base + "/notifications/check-ins") return Response.json({ enabled: false, title: "Daily check-in", message: "Say hello." });
    if (url === base + "/settings/chat-history") {
      return options?.method === "PATCH" && chatHistory.patch ? chatHistory.patch(JSON.parse(typeof options.body === "string" ? options.body : "null")) : Response.json({ chatHistory: chatHistory.value });
    }
    throw new Error("Unexpected API path " + url);
  });
}

function sample() {
  return element("aside.preview", HTMLElement);
}

it("previews a theme in light and dark without saving or changing the display mode", async () => {
  const fetcher = mockAdmin();
  await visit("/c/sunday-table/admin/appearance");
  expect(sample().dataset.theme).toBe("clay");
  expect(sample().dataset.mode).toBe("light");
  const pageMode = document.documentElement.dataset.mode;
  await interact(() => button("Dark")?.click());
  expect(sample().dataset.mode).toBe("dark");
  expect(document.documentElement.dataset.mode).toBe(pageMode);
  expect(localStorage.getItem("folkstead.display-mode")).toBeNull();
  expect(button("Save changes") ?? null).toBeNull();
  expect(fetcher.mock.calls.every(([, options]) => (options?.method ?? "GET") === "GET")).toBe(true);
  await interact(() => element('input[value="ink"]', HTMLInputElement).click());
  expect(sample().dataset.theme).toBe("ink");
  expect(sample().dataset.mode).toBe("dark");
  expect(button("Save changes")?.disabled).toBe(false);
});

it("the preview follows the viewer's mode until a preview mode is chosen", async () => {
  mockAdmin();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  try {
    await visit("/c/sunday-table/admin/appearance");
    await interact(() => setDisplayMode("dark"));
    expect(sample().dataset.mode).toBe("dark");
    await interact(() => button("Light")?.click());
    expect(sample().dataset.mode).toBe("light");
    await interact(() => setDisplayMode("light"));
    await interact(() => setDisplayMode("dark"));
    expect(sample().dataset.mode).toBe("light");
  } finally {
    setDisplayMode("light");
    localStorage.clear();
  }
});

it("the account menu’s choice starts in light mode on a dark device, switches the mode, and saves the choice for this browser", async () => {
  mockAdmin();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("prefers-color-scheme"), addEventListener: () => undefined, removeEventListener: () => undefined }));
  const choice = (label: string) => {
    const found = Array.from(container.querySelectorAll<HTMLButtonElement>('#account-menu [aria-label="Display mode"] button')).find((entry) => entry.textContent === label);
    if (!found) throw new Error("Expected the choice " + label);
    return found;
  };
  try {
    setDisplayMode("light");
    localStorage.clear();
    await visit("/c/sunday-table/admin/appearance");
    expect(document.documentElement.dataset.mode).toBe("light");
    expect(container.querySelector("header button.display-mode")).toBeNull();
    await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
    expect(choice("Light").getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem("folkstead.display-mode")).toBeNull();

    await interact(() => choice("Dark").click());
    expect(document.documentElement.dataset.mode).toBe("dark");
    expect(localStorage.getItem("folkstead.display-mode")).toBe("dark");
    expect(choice("Dark").getAttribute("aria-pressed")).toBe("true");

    await interact(() => choice("Light").click());
    expect(document.documentElement.dataset.mode).toBe("light");
    expect(localStorage.getItem("folkstead.display-mode")).toBe("light");
    expect(choice("Light").getAttribute("aria-pressed")).toBe("true");
  } finally {
    setDisplayMode("light");
    localStorage.clear();
  }
});

it("keeps theme option names and shows both versions in each swatch", async () => {
  mockAdmin();
  await visit("/c/sunday-table/admin/appearance");
  const labels = Array.from(container.querySelectorAll(".theme-list label"));
  expect(labels.map((label) => label.textContent)).toEqual(["Grove", "Clay", "Ink", "Tide", "Plum", "Berry", "Ochre", "Amber", "Olive", "Slate"]);
  expect(labels.map((label) => label.querySelector("input")?.getAttribute("name"))).toEqual(Array.from(labels, () => "theme"));
  expect(labels).toHaveLength(10);
  for (const label of labels) {
    const theme = label.getAttribute("data-theme");
    expect(label.querySelectorAll('.theme-swatch[aria-hidden="true"]')).toHaveLength(1);
    expect(label.querySelector('[data-mode="light"]')?.getAttribute("data-theme")).toBe(theme);
    expect(label.querySelector('[data-mode="dark"]')?.getAttribute("data-theme")).toBe(theme);
  }
});

it("lists the Admin sections as linked rows with the community as the eyebrow", async () => {
  mockAdmin();
  await visit("/c/sunday-table/admin");
  const links = Array.from(container.querySelectorAll('nav[aria-label="Admin sections"] a'));
  expect(links.map((link) => link.getAttribute("href")?.split("/").pop())).toEqual(["community-details", "community-pages", "help-questions", "appearance", "features", "navigation", "privacy-and-access", "members-and-invitations", "profile-fields", "reports", "activity-log"]);
  for (const link of links) {
    const title = document.getElementById(link.getAttribute("aria-labelledby") ?? "");
    const description = document.getElementById(link.getAttribute("aria-describedby") ?? "");
    expect(title?.textContent).toBeTruthy();
    expect(description?.textContent).toBeTruthy();
    expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  }
  expect(links.map((link) => link.querySelector(".icon-tile")?.getAttribute("data-icon"))).toEqual(["info", "scroll", "help", "palette", "dashboard", "compass", "shield", "users", "list", "flag", "clock"]);
  expect(links.every((link) => link.firstElementChild?.classList.contains("icon-tile") && link.lastElementChild?.classList.contains("chevron"))).toBe(true);
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  expect(container.querySelector("h1")?.textContent).toBe("Admin");
});

it("gives Admin pages a breadcrumb link with a decorative chevron", async () => {
  mockAdmin();
  await visit("/c/sunday-table/admin/privacy-and-access");
  const back = container.querySelector('nav[aria-label="Breadcrumb"] a');
  expect(back?.textContent).toBe("Admin");
  expect(back?.parentElement?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  const headings = Array.from(container.querySelectorAll(".section-heading"));
  expect(headings.map((heading) => heading.querySelector("h2")?.textContent)).toEqual(["Notification Detail", "Daily Check-ins", "Joining the Community",
    "Community Visibility", "Chat History", "Direct Messages and Photos", "Profile Fields"]);
  expect(headings.some((heading) => heading.querySelector("svg"))).toBe(false);
  expect(container.textContent).toContain("Text, Link, and Choice fields, such as Volunteer interests, are Community Visible: a member\u2019s details appear on their profile for Community Members only after they confirm, and they can save a draft first or leave the field blank.");
});

it("points to Features for direct messages and photos, and no longer holds their forms", async () => {
  mockAdmin();
  await visit("/c/sunday-table/admin/privacy-and-access");
  const panel = Array.from(container.querySelectorAll("section")).find((section) => section.querySelector("h2")?.textContent === "Direct Messages and Photos");
  expect(panel?.querySelector("p")?.textContent).toBe("Choose whether members can send direct messages and photos under Features.");
  expect(panel?.querySelector("a")?.textContent).toBe("Features");
  expect(panel?.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/admin/features");
  const formPanels = Array.from(container.querySelectorAll("form"), (form) => (form.querySelector("h2") ?? form.closest("section")?.querySelector("h2"))?.textContent);
  expect(formPanels).toEqual(["Daily Check-ins", "Chat History"]);
  expect(container.querySelector("input[name=directMessages], input[name=chatPhotos], input[name=directMessagePhotos]")).toBeNull();
});

it("redirects the old Automatic Posts address to Features", async () => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === "/api/communities/" + first.id + "/features") return Response.json({ features: [{ id: "chat", mode: "on" }] });
    throw new Error("Unexpected API path " + url);
  });
  const app = await visit("/c/sunday-table/admin/automatic-posts");
  expect(app.state.location.pathname).toBe("/c/sunday-table/admin/features");
  expect(container.querySelector("h1")?.textContent).toBe("Features");
});

const historyRadio = (name: string) => Array.from(container.querySelectorAll('input[type="radio"][name="chatHistory"]'))
  .find((input): input is HTMLInputElement => input instanceof HTMLInputElement && input.parentElement?.textContent?.trim() === name);

const afterJoin = "Only messages sent after they join";

const chooseHistory = (name: string) => interact(() => historyRadio(name)?.click());

it("shows the Chat history rule as a labelled radio group with its effect on current members", async () => {
  mockAdmin();
  await visit("/c/sunday-table/admin/privacy-and-access");
  const group = element('form[aria-labelledby="chat-history-heading"] fieldset', HTMLFieldSetElement);
  expect(group.querySelector("legend")?.textContent).toBe("Chat history for new members");
  expect(Array.from(group.querySelectorAll("label"), (label) => label.textContent?.trim())).toEqual(["All messages", afterJoin]);
  expect(historyRadio("All messages")?.checked).toBe(true);
  expect(historyRadio(afterJoin)?.checked).toBe(false);
  expect(container.textContent).toContain("Changing this applies to people who join from now on. Current members keep the history they can already read.");
  expect(button("Save changes")?.disabled).toBe(true);
});

it("saves the Chat history rule, confirms with the shared toast, and shows the saved value", async () => {
  const writes: unknown[] = [];
  const state = { value: "all", patch: (body: unknown) => {
    writes.push(body);
    state.value = "after-join";
    return Response.json({ chatHistory: state.value });
  } };
  mockAdmin(state);
  await visit("/c/sunday-table/admin/privacy-and-access");
  await chooseHistory(afterJoin);
  expect(button("Save changes")?.disabled).toBe(false);
  await interact(() => button("Save changes")?.click());
  expect(writes).toEqual([{ chatHistory: "after-join", expectedChatHistory: "all" }]);
  expect(element(".toast", HTMLElement).textContent).toBe("Chat history setting saved.");
  expect(historyRadio(afterJoin)?.checked).toBe(true);
  expect(button("Save changes")?.disabled).toBe(true);
});

it("keeps the Chat history selection and offers a reload when the setting changed first", async () => {
  mockAdmin({ value: "all", patch: () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 }) });
  await visit("/c/sunday-table/admin/privacy-and-access");
  await chooseHistory(afterJoin);
  await interact(() => button("Save changes")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("These settings changed while you were editing.");
  expect(historyRadio(afterJoin)?.checked).toBe(true);
  expect(button("Save changes")?.disabled).toBe(true);
  await interact(() => button("Discard draft and reload")?.click());
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(historyRadio("All messages")?.checked).toBe(true);
});

it("keeps the Chat history selection and shows an inline error when saving fails", async () => {
  mockAdmin({ value: "all", patch: () => Response.json({ code: "BOOM" }, { status: 500 }) });
  await visit("/c/sunday-table/admin/privacy-and-access");
  await chooseHistory(afterJoin);
  await interact(() => button("Save changes")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/couldn.t complete your request/i);
  expect(historyRadio(afterJoin)?.checked).toBe(true);
  expect(button("Save changes")?.disabled).toBe(false);
  expect(container.querySelector(".toast")?.textContent ?? "").toBe("");
});

it("shows member access as a switch with avatar rows, status chips, and an in-row confirmation", async () => {
  const base = "/api/communities/" + first.id;
  const active = { membershipId: second.id, displayName: "Neighbor", role: "member", status: "active", accessVersion: 0 };
  let rows = [active];
  vi.stubGlobal("fetch", (url: string, options?: RequestInit) => {
    if (url === "/api/session") return Response.json({ id: "north", email: "north@example.test" });
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "/invitations") return Response.json([]);
    if (url === base + "/members/access") return Response.json({ members: rows.map((row) => ({ ...row, ...noStatus, lastActiveOn: "2026-12-14" })) });
    if (url === base + "/members/" + active.membershipId + "/access" && options?.method === "PATCH") {
      rows = [{ ...active, status: "suspended", accessVersion: 1 }];
      return Response.json(rows[0]);
    }
    if (url === "/api/me/communities") return Response.json([]);
    throw new Error("Unexpected API path " + url);
  });
  const app = await visit("/c/sunday-table/admin/members-and-invitations");
  const access = element('section[aria-labelledby="member-access-heading"]', HTMLElement);
  const group = access.querySelector('div.segmented[aria-label="Member access views"]');
  expect(group?.querySelector('[aria-pressed="true"]')?.textContent).toBe("Active");
  const row = element(".member-row", HTMLElement);
  expect(row.querySelectorAll('.avatar[aria-hidden="true"]')).toHaveLength(1);
  expect(row.querySelector('.chip[data-tone="success"]')?.textContent).toBe("Active");
  expect(element(".member-access-facts time", HTMLTimeElement).dateTime).toBe("2026-12-14");
  const manage = row.querySelector<HTMLButtonElement>('button[aria-label="Manage Neighbor"]');
  expect(manage?.textContent).toBe("Manage");
  await interact(() => manage?.click());
  await interact(() => button("Suspend access")?.click());
  const inset = element(".confirm-inset", HTMLElement);
  expect(document.activeElement).toBe(inset.querySelector("h3"));
  expect(inset.querySelector("button.button--danger")?.textContent).toBe("Confirm suspension");
  expect(inset.querySelector("button.button--quiet")?.textContent).toBe("Cancel");
  await interact(() => button("Cancel")?.click());
  expect(button("Confirm suspension")).toBeUndefined();
  expect(document.activeElement).toBe(manage);
  await interact(() => button("Suspend access")?.click());
  await interact(() => button("Confirm suspension")?.click());
  expect(container.querySelector(".toast")?.textContent).toContain("Neighbor’s access suspended.");
  expect(document.activeElement).toBe(document.getElementById("member-access-heading"));
  await interact(() => { void app.navigate({ to: "/communities" }); });
  expect(container.querySelector(".toast")?.textContent).toBe("");
});

it("shows each member’s setup, usual times, and notifications, and a setup request as soon as it is sent", async () => {
  const base = "/api/communities/" + first.id;
  const member = { ...noStatus, membershipId: second.id, displayName: "Neighbor", role: "member", status: "active", accessVersion: 0 };
  let rows = [
    { ...member, setupStatus: "complete", usualTimesSet: true, notificationsStatus: "reachable" },
    { ...member, membershipId: crypto.randomUUID(), displayName: "Away", status: "suspended", notificationsStatus: "not-reachable" },
  ];
  let failRead = false;
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", (url: string, options?: RequestInit) => {
    if (url === "/api/session") return Response.json({ id: "north", email: "north@example.test" });
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "/invitations") return Response.json([]);
    if (url === base + "/members/access") return failRead ? new Response(null, { status: 503 }) : Response.json({ members: rows });
    if (url === base + "/members/" + member.membershipId + "/reminders" && options?.method === "POST") {
      sent.push(JSON.parse(typeof options.body === "string" ? options.body : "null"));
      return new Response(null, { status: 204 });
    }
    throw new Error("Unexpected API path " + url);
  });
  const facts = () => Array.from(container.querySelectorAll(".member-access-facts > div"),
    (fact) => [fact.querySelector("dt")?.textContent, fact.querySelector("dd")?.textContent]);
  await visit("/c/sunday-table/admin/members-and-invitations");
  const ready = [["Last active", "No activity recorded"], ["Setup", "Complete"], ["Usual times", "Set"], ["Notifications", "Reachable"]];
  expect(facts()).toEqual(ready);

  await interact(() => button("Manage")?.click());
  failRead = true;
  await interact(() => button("Ask to repeat setup")?.click());
  expect(facts()).toEqual(ready);
  expect(container.querySelector('.member-access [role="alert"]')?.textContent ?? "").toBe("");
  failRead = false;
  rows = rows.map((row) => ({ ...row, ...(row.status === "active" ? { setupStatus: "reprompted" } : {}) }));
  await interact(() => button("Ask to repeat setup")?.click());
  expect(sent).toEqual(Array(2).fill({ kind: "setup", expectedAccessVersion: 0 }));
  expect(facts()[1]).toEqual(["Setup", "Asked to repeat"]);
  expect(button("Close")).toBeDefined();
  expect(container.querySelector(".toast")?.textContent).toBe("Reminder requested.");

  await interact(() => button("Suspended")?.click());
  expect(facts()).toEqual([["Last active", "No activity recorded"], ["Setup", "Not complete"], ["Usual times", "Not set"], ["Notifications", "Not reachable"]]);
  rows = rows.map((row) => ({ ...row, notificationsStatus: "unknown" }));
  remountRoot();
  await visit("/c/sunday-table/admin/members-and-invitations");
  expect(facts()[3]).toEqual(["Notifications", "Unknown"]);
});

function mockFeatures(mode: "on" | "off", locked?: "release" | "plan") {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === "/api/communities/" + first.id + "/features") return Response.json({ features: [{ id: "members-directory", mode, ...(locked ? { locked } : {}) }] });
    throw new Error("Unexpected API path " + url);
  });
}

it("opens the Features page from the owner’s routes with a breadcrumb to Admin", async () => {
  mockFeatures("off");
  await visit("/c/sunday-table/admin/features");
  expect(container.querySelector("h1")?.textContent).toBe("Features");
  expect(container.querySelector('nav[aria-label="Breadcrumb"] a')?.textContent).toBe("Admin");
  const row = container.querySelector("a[href='/c/sunday-table/admin/features/members-directory']");
  expect(row?.textContent).toContain("Members Directory");
  expect(row?.textContent).toContain("Off");
});

it("opens a feature page with links to Admin and Features", async () => {
  mockFeatures("off");
  await visit("/c/sunday-table/admin/features/members-directory");
  expect(container.querySelector("h1")?.textContent).toBe("Members Directory");
  expect(Array.from(container.querySelectorAll('nav[aria-label="Breadcrumb"] a'), (link) => link.textContent)).toEqual(["Admin", "Features"]);
  expect(container.querySelector<HTMLInputElement>("input[value=off]")?.checked).toBe(true);
});

it("shows a locked feature as locked on the list and on its own page, with no form", async () => {
  mockFeatures("on", "plan");
  await visit("/c/sunday-table/admin/features");
  expect(container.querySelector("a[href='/c/sunday-table/admin/features/members-directory']")).toBeNull();
  expect(container.textContent).toContain("Locked");
  expect(container.textContent).toContain("Not included in your plan");
  remountRoot();
  mockFeatures("on", "release");
  await visit("/c/sunday-table/admin/features/members-directory");
  expect(container.querySelector("h1")?.textContent).toBe("Members Directory");
  expect(container.textContent).toContain("Members Directory is locked.");
  expect(container.textContent).toContain("Coming soon");
  expect(container.querySelector("form")).toBeNull();
  expect(container.querySelector('nav[aria-label="Breadcrumb"] a:last-child[href$="/features"]')?.textContent).toBe("Features");
});

it("shows the unavailable page for a feature that does not exist", async () => {
  mockFeatures("on");
  await visit("/c/sunday-table/admin/features/retired");
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
});
