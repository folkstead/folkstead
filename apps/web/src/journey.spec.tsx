import { act } from "react";
import { expect, it, vi } from "vitest";
import { signOutRequest, changelogImport, container, root, visit, interact, element, write, button, first, second, rescheduled, mockApi, updatesSection, homePath, home, priorities, sharedTopic, mockStaff, remountRoot, listItem } from "./journey-harness";

it("shows the status page as a page header with one way forward", async () => {
  mockApi(() => new Response(null, { status: 404 }));
  await visit("/not-a-page");
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(container.querySelector("main .masthead .intro p")?.textContent).toBe("It may have been removed, or you may not have access to it.");
  expect(container.querySelector("main .panel")).toBeNull();
  expect(Array.from(container.querySelectorAll("main a")).filter((link) => link.textContent === "Back to Your Communities")).toHaveLength(1);
});

it("names each page in the browser title", async () => {
  mockApi(() => Response.json([first]));
  await visit("/communities");
  expect(document.title).toBe("Your Communities \u00b7 Folkstead");
});

it("opens the account menu with the email and account actions, and closes it with Escape", async () => {
  mockApi(() => Response.json([first]));
  await visit("/communities");
  const trigger = element('button[aria-label="Account menu"]', HTMLButtonElement);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector("#account-menu")).toBeNull();
  await interact(() => trigger.click());
  const menu = element("#account-menu", HTMLElement);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.getAttribute("aria-controls")).toBe("account-menu");
  expect(menu.querySelector(".account-identity")?.textContent).toBe("Signed in asnorth@example.test");
  expect(Array.from(menu.querySelectorAll("a"), (link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Your Communities", "/communities"],
    ["Your Details", "/account/details"],
    ["Usual Times", "/account/usual-times"],
    ["Notifications", "/account/notifications"],
    ["Sign-in Methods", "/account/sign-in"],
    ["Help", "/help"],
    ["Terms of Service", "/terms"],
    ["Privacy Policy", "/privacy"],
    ["How to Delete Your Account", "/account-deletion"],
    ["Local Test Inbox", "/dev/inbox"],
  ]);
  // Development builds put the debug links between the account links and Sign out.
  expect(menu.querySelectorAll("hr")).toHaveLength(2);
  expect(Array.from(menu.querySelectorAll("button")).map((entry) => entry.textContent)).toEqual(["Light", "Dark", "Sign out", `Folkstead v${import.meta.env.VITE_FOLKSTEAD_APP_VERSION}`]);
  expect(menu.querySelector("button.account-version")?.getAttribute("aria-label")).toBe(`Open changelog, version ${import.meta.env.VITE_FOLKSTEAD_APP_VERSION}`);
  const signOutButton = element("#account-menu > button", HTMLButtonElement);
  signOutButton.focus();
  await interact(() => {
    signOutButton.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(container.querySelector("#account-menu")).toBeNull();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger);
});

it("names the current community in the header switcher on community routes only", async () => {
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(home()));
  const app = await visit("/c/sunday-table/home");
  expect(container.querySelector(".header-brand .community-switcher-name")?.textContent).toBe("Sunday Table");
  const brand = element(".header-brand a.brand", HTMLAnchorElement);
  expect(brand.getAttribute("href")).toBe("/communities");
  expect(brand.textContent).toBe("folkstead");
  expect(brand.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(brand.contains(container.querySelector(".community-switcher"))).toBe(false);
  await interact(() => { void app.navigate({ to: "/communities" }); });
  expect(container.querySelector(".community-switcher-name")?.textContent).toBe("Communities");
  expect(container.querySelector(".community-switcher[data-current-community]")).toBeNull();
});

it("opens the changelog from the account menu's version, retrying when it fails to load, and returns focus to the account button", async () => {
  mockApi(() => Response.json([first]));
  changelogImport.fail = true;
  await visit("/communities");
  expect(container.querySelector('header [aria-label^="Open changelog"]')).toBeNull();
  const trigger = element('button[aria-label="Account menu"]', HTMLButtonElement);
  await interact(() => trigger.click());
  const version = element("#account-menu button.account-version", HTMLButtonElement);
  expect(version.getAttribute("aria-haspopup")).toBe("dialog");
  await interact(() => version.click());
  const dialog = document.querySelector("dialog:has(#account-changelog-title)");
  if (!(dialog instanceof HTMLDialogElement)) throw new Error("Missing the account changelog dialog");
  expect(dialog.open).toBe(true);
  expect(container.querySelector("#account-menu")).toBeNull();
  expect(dialog.getAttribute("aria-labelledby")).toBe("account-changelog-title");
  expect(dialog.querySelector("#account-changelog-title")?.textContent).toBe("Changelog");
  expect(dialog.contains(document.activeElement)).toBe(true);
  expect(dialog.querySelector('section[aria-label="Release history"]')?.getAttribute("tabindex")).toBe("0");
  await vi.waitFor(() => expect(dialog.querySelector('[role="alert"]')?.textContent).toBe("We couldn\u2019t load the changelog."));
  changelogImport.fail = false;
  await interact(() => Array.from(dialog.querySelectorAll("button")).find((entry) => entry.textContent === "Try again")?.click());
  await vi.waitFor(() => expect(dialog.querySelectorAll("article")).toHaveLength(2));
  const [pull, root] = Array.from(dialog.querySelectorAll("article"));
  expect(pull?.querySelector("h3")?.textContent).toBe("v0.1.0");
  const pullLink = pull?.querySelector("a");
  expect(pullLink?.textContent).toBe("PR #7 (opens in a new tab)");
  expect(pullLink?.getAttribute("href")).toBe("https://github.com/folkstead/folkstead/pull/7");
  expect(pullLink?.getAttribute("target")).toBe("_blank");
  expect(pullLink?.getAttribute("rel")).toBe("noopener noreferrer");
  expect(pull?.querySelector("time")?.getAttribute("datetime")).toBe("2025-02-03");
  expect(pull?.querySelector("time")?.textContent).toBe("Feb 3, 2025");
  expect(Array.from(pull?.querySelectorAll("li") ?? []).map((item) => item.textContent)).toEqual(["feat: first", "fix: second"]);
  expect(root?.querySelector("h3")?.textContent).toBe("v0.0.0");
  const commit = root?.querySelector("a");
  expect(commit?.textContent).toBe("Commit ad6d013 (opens in a new tab)");
  expect(commit?.getAttribute("href")).toBe("https://github.com/folkstead/folkstead/commit/ad6d0133ef63235e1efee10df3711623ef905676");
  expect(Array.from(root?.querySelectorAll("li") ?? []).map((item) => item.textContent)).toEqual(["Initial commit"]);

  const close = dialog.querySelector('button[aria-label="Close changelog"]');
  if (!(close instanceof HTMLButtonElement)) throw new Error("Missing close button");
  await interact(() => close.click());
  expect(dialog.open).toBe(false);
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  changelogImport.fail = true;
});

it("closes the community switcher when a link is chosen and moves focus to the new page title", async () => {
  mockApi(() => Response.json([first]));
  await visit("/communities");
  const trigger = element("button.community-switcher-trigger", HTMLButtonElement);
  await interact(() => trigger.click());
  const dashboard = element('#community-switcher-menu a[href="/communities/dashboard"]', HTMLAnchorElement);
  dashboard.focus();
  await interact(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    dashboard.click();
  });
  expect(container.querySelector("#community-switcher-menu")).toBeNull();
  expect(container.querySelector("h1")?.textContent).toBe("Your Week");
  expect(document.activeElement).toBe(container.querySelector("h1"));
  await interact(() => trigger.click());
  await interact(() => element('#community-switcher-menu a[href="/communities/dashboard"]', HTMLAnchorElement).click());
  expect(container.querySelector("#community-switcher-menu")).toBeNull();
});

it("closes the account menu on an outside press and when focus leaves it", async () => {
  mockApi(() => Response.json([first]));
  await visit("/communities");
  const trigger = element('button[aria-label="Account menu"]', HTMLButtonElement);
  await interact(() => trigger.click());
  await interact(() => {
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  expect(container.querySelector("#account-menu")).toBeNull();
  await interact(() => trigger.click());
  const signOutButton = element("#account-menu > button", HTMLButtonElement);
  signOutButton.focus();
  await interact(() => signOutButton.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body })));
  expect(container.querySelector("#account-menu")).toBeNull();
});

it("keeps the Sign out label while pending and reports a failure inside the open menu", async () => {
  mockApi(() => Response.json([first]));
  const pending = Promise.withResolvers<{ error: { code: string } | null }>();
  signOutRequest.mockReturnValueOnce(pending.promise);
  await visit("/communities");
  await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
  const signOutButton = element("#account-menu > button", HTMLButtonElement);
  await interact(() => signOutButton.click());
  expect(signOutButton.textContent).toBe("Sign out");
  expect(signOutButton.disabled).toBe(true);
  await interact(() => pending.resolve({ error: { code: "FAILED" } }));
  expect(signOutRequest).toHaveBeenCalledTimes(1);
  expect(signOutButton.disabled).toBe(false);
  expect(container.querySelector("#account-menu")?.querySelector('[role="alert"]')?.textContent).toBe("We couldn't sign you out. Please try again.");
});

it("shows the change comparison on Home and the reply needed on one Upcoming row", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === homePath) return Response.json(home(priorities([rescheduled])));
    if (path.startsWith("/api/communities/" + first.id + "/meetups")) {
      const item = listItem(rescheduled.meetupId, rescheduled.title, { startAt: "2030-06-16T17:00:00.000Z" });
      return Response.json({ items: [item], nextCursor: null, nextConfirmed: null, needsReply: [], changeNotices: [rescheduled] });
    }
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/home");
  const onHome = element(updatesSection + " article", HTMLElement);
  expect(onHome.textContent).toContain("New\u00a0time");
  expect(onHome.textContent).toContain("Reply again");
  expect(onHome.querySelector("dl")?.textContent).toContain("Previously");
  await interact(() => root.render(null));
  await visit("/c/sunday-table/meetups");
  const rows = container.querySelectorAll(".agenda-rows a");
  expect(rows).toHaveLength(1);
  expect(rows[0]?.textContent).toContain("New\u00a0time");
  expect(rows[0]?.textContent).toContain("Reply again");
  expect(rows[0]?.querySelector("time")?.dateTime).toBe("2030-06-16T17:00:00.000Z");
});

it.each([
  { path: "/c/private-community/welcome", allowedCommunity: false },
  { path: "/c/private-community/home", allowedCommunity: false },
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

it("clears conversation drafts and shows the matching display name after community switching", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + second.slug) return Response.json(second);
    return Response.json({ items: [], nextCursor: null, photosEnabled: false });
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

it("revalidates replies and invitations while preserving each open draft", async () => {
  const threadId = "6769c75d-9da3-4f0f-a15c-75913abe7fd2";
  const base = "/api/communities/" + first.id;
  const topic = { id: threadId, title: "Current topic", body: "Example body", authorDisplayName: "North", mentions: [], mentionsYou: false, photo: null, createdAt: "2026-12-12T00:00:00Z", canSetOutcome: false, outcome: null, photosEnabled: false };
  const reply = { id: "b5916d35-6b75-42d8-8ce1-4093199c12d9", body: "A reply from someone else", authorDisplayName: "Guest", mentions: [], mentionsYou: false, photo: null, createdAt: topic.createdAt };
  let updated = false;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "/threads/" + threadId) return Response.json(topic);
    if (url === base + "/invitations") return Response.json(updated ? [{
      id: "084d0338-a711-41ba-8092-ee86143fcd61", email: "new@example.test",
      status: "pending", deliveryStatus: "sent", expiresAt: topic.createdAt,
    }] : []);
    return Response.json({ items: updated ? [reply] : [], nextCursor: null });
  });
  const app = await visit("/c/sunday-table/conversations/" + threadId);
  await interact(() => write("[name=body]", "My reply draft"));
  updated = true;
  await interact(() => { void app.invalidate(); });
  expect(container.textContent).toContain(reply.body);
  expect(element("[name=body]", HTMLTextAreaElement).value).toBe("My reply draft");
  updated = false;
  await interact(() => { void app.navigate({ to: "/c/$slug/invitations", params: { slug: first.slug } }); });
  await interact(() => write("[name=email]", "my-draft@example.test"));
  updated = true;
  await interact(() => { void app.invalidate(); });
  expect(container.textContent).toContain("new@example.test");
  expect(element("[name=email]", HTMLInputElement).value).toBe("my-draft@example.test");
});

it("shares a discussion from its page into the Community Chat composer", async () => {
  const base = "/api/communities/" + first.id + "/threads/" + sharedTopic.id;
  vi.stubGlobal("EventSource", class { close() {} addEventListener() {} });
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base) return Response.json(sharedTopic);
    if (url === base + "/replies") return Response.json({ items: [], nextCursor: null });
    if (url.includes("/chat/community/messages")) return Response.json({
      items: [], hasOlder: false, hasNewer: false, changeCursor: 0, feedHead: 0, viewerMembershipId: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a",
      readSequence: 0, firstUnreadSequence: null, unreadCount: 0,
    });
    if (url.endsWith("/pins")) return Response.json({ items: [], nextCursor: null, changeCursor: 0 });
    return Response.json({ changes: [], nextCursor: 0, capturedCursor: 0, hasMore: false, feedHead: 0, resetRequired: false });
  });
  const app = await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  const share = button("Share in Community Chat");
  expect(share?.type).toBe("button");
  share?.focus();
  await interact(() => share?.click());
  expect(app.state.location.pathname).toBe("/c/sunday-table/chat");
  const card = element(".chat-composer .chat-card", HTMLElement);
  expect(card.querySelector(".chat-card-kind")?.textContent).toBe("Discussion");
  expect(card.querySelector("a")?.textContent).toBe(sharedTopic.title);
  expect(document.activeElement).toBe(element("textarea[name=message]", HTMLTextAreaElement));
});

it("adds Usual Times to the account menu, and Staff Reports for staff only", async () => {
  mockStaff(true, () => Response.json([first]));
  await visit("/communities");
  await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
  await act(() => Promise.resolve());
  expect(Array.from(element("#account-menu", HTMLElement).querySelectorAll("a"), (link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Your Communities", "/communities"],
    ["Your Details", "/account/details"],
    ["Usual Times", "/account/usual-times"],
    ["Notifications", "/account/notifications"],
    ["Sign-in Methods", "/account/sign-in"],
    ["Help", "/help"],
    ["Terms of Service", "/terms"],
    ["Privacy Policy", "/privacy"],
    ["How to Delete Your Account", "/account-deletion"],
    ["Staff Reports", "/staff/reports"],
    ["Staff Communities", "/staff/communities"],
    ["Local Test Inbox", "/dev/inbox"],
  ]);
  remountRoot();
  mockStaff(false, () => Response.json([first]));
  await visit("/communities");
  await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
  await act(() => Promise.resolve());
  expect(Array.from(element("#account-menu", HTMLElement).querySelectorAll("a"), (link) => link.textContent)).toEqual([
    "Your Communities", "Your Details", "Usual Times", "Notifications", "Sign-in Methods", "Help", "Terms of Service", "Privacy Policy", "How to Delete Your Account", "Local Test Inbox",
  ]);
});
