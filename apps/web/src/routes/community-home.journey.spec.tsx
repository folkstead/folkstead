import { expect, it, vi } from "vitest";
import type { MeetupChangeNotice } from "@folkstead/contracts/meetup";
import { container, root, visit, interact, element, button, first, second, rescheduled, mockApi, updatesSection, prioritiesPath, priorities } from "../journey-harness";

const cancelled: MeetupChangeNotice = {
  meetupId: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Seed swap", version: 3, needsReply: false,
  change: { kind: "cancelled" }, currentTime: null,
};

it("redirects a saved Welcome link to Home and keeps orientation visible while priorities load", async () => {
  const priorities = Promise.withResolvers<Response>();
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return priorities.promise;
  });
  const app = await visit("/c/sunday-table/welcome");
  expect(app.state.location.pathname).toBe("/c/sunday-table/home");
  expect(container.querySelector("h1")?.textContent).toBe("Home");
  expect(container.textContent).toContain(first.membership.displayName);
  expect(container.textContent).toContain(first.guidelines);
  expect(container.textContent).toContain("Loading meetups");
  expect(container.querySelector(".intro .eyebrow")?.textContent).toBe(first.name);
  expect(container.querySelector('.community-home-actions a[href="/c/sunday-table/meetups"]')?.textContent).toBe("View all meetups");
  await interact(() => priorities.resolve(Response.json({ nextConfirmed: null, needsReply: [], changeNotices: [] })));
  expect(container.querySelector('a[href="/c/sunday-table/meetups/new"]')?.textContent).toBe("Propose a meetup");
});

it("aborts pending priorities when switching communities and retries in the active community", async () => {
  const delayed = Promise.withResolvers<Response>();
  const next = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" };
  let firstRequest: RequestInit | undefined;
  let groveAttempts = 0;
  mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + second.slug) return Response.json(second);
    if (path === "/api/communities/" + first.id + "/meetups/priorities") {
      firstRequest = options;
      return delayed.promise;
    }
    return ++groveAttempts === 1
      ? new Response(null, { status: 403 })
      : Response.json({ nextConfirmed: next, needsReply: [], changeNotices: [] });
  });
  const app = await visit("/c/sunday-table/home");
  expect(firstRequest?.cache).toBe("no-store");
  await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: second.slug } }); });
  expect(firstRequest?.signal?.aborted).toBe(true);
  expect(container.textContent).toContain(second.membership.displayName);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load meetup priorities");
  await interact(() => button("Try again")?.click());
  expect(container.querySelector('a[href="/c/morning-grove/meetups/' + next.id + '"]')).not.toBeNull();
  await interact(() => delayed.resolve(Response.json({ nextConfirmed: { ...next, title: "Private table meetup" }, needsReply: [], changeNotices: [{ ...rescheduled, title: "Private table change" }] })));
  expect(container.textContent).toContain(next.title);
  expect(container.textContent).not.toMatch(/Private table meetup|Private table change|North at the table/);
});

it("hides the previous Home when the tab becomes hidden and verifies the foreground viewer", async () => {
  const newSession = Promise.withResolvers<Response>();
  let visibility: DocumentVisibilityState = "visible";
  let accountChanged = false;
  let sessionReads = 0;
  const next = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "North’s plans", startAt: "2030-01-01T10:00:00Z" };
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/chat/unread")) return Response.json({ announcements: 0, community: 0 });
    if (url === "/api/session") {
      sessionReads++;
      return accountChanged ? newSession.promise : Response.json({ email: "north@example.test" });
    }
    if (url === "/api/communities/" + first.slug) {
      return Response.json(accountChanged ? { ...first, membership: { displayName: "South at the table", role: "member" } } : first);
    }
    return Response.json({ nextConfirmed: accountChanged ? null : next, needsReply: [], changeNotices: [] });
  }));
  await visit("/c/sunday-table/home");
  expect(container.textContent).toContain(next.title);
  await interact(() => {
    visibility = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(container.textContent).not.toContain(next.title);
  expect(container.textContent).not.toContain(first.membership.displayName);
  accountChanged = true;
  await interact(() => {
    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  expect(sessionReads).toBe(2);
  expect(container.textContent).not.toContain(first.membership.displayName);
  await interact(() => newSession.resolve(Response.json({ email: "south@example.test" })));
  expect(container.textContent).toContain("South at the table");
  expect(container.textContent).not.toContain(next.title);
  expect(container.textContent).not.toContain("Invite someone");
});

it("rechecks community access when a Home priorities request is denied", async () => {
  const priorities = Promise.withResolvers<Response>();
  let allowed = true;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return allowed ? Response.json(first) : new Response(null, { status: 404 });
    return priorities.promise;
  });
  await visit("/c/sunday-table/home");
  expect(container.textContent).toContain(first.membership.displayName);
  allowed = false;
  await interact(() => priorities.resolve(new Response(null, { status: 404 })));
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(container.textContent).not.toContain(first.membership.displayName);
  expect(container.querySelector('nav[aria-label="Community"]')).toBeNull();
});

const unreadSection = 'section[aria-labelledby="community-home-unread"]';

const emptyPriorities = { nextConfirmed: null, needsReply: [], changeNotices: [] };

const unreadPath = (community: { id: string }) => "/api/communities/" + community.id + "/chat/unread";

const homeApi = (path: string) => {
  if (path === "/api/communities/" + first.slug) return Response.json(first);
  if (path === "/api/communities/" + second.slug) return Response.json(second);
  return Response.json(emptyPriorities);
};

it("shows separate unread counts that link to each feed", async () => {
  const requests: Array<{ path: string; options: RequestInit | undefined }> = [];
  mockApi(homeApi, (path, options) => {
    requests.push({ path, options });
    return Response.json({ announcements: 2, community: 120 });
  });
  await visit("/c/sunday-table/home");
  const section = element(unreadSection, HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Announcements & Chat");
  expect(section.querySelector("h3, h4")).toBeNull();
  const announcements = element(unreadSection + ' a[href="/c/sunday-table/chat/announcements"]', HTMLAnchorElement);
  expect(announcements.textContent).toContain("Announcements");
  expect(announcements.textContent).toContain("2 unread announcements");
  expect(announcements.querySelector(".unread-count")?.textContent).toBe("2");
  const chat = element(unreadSection + ' a[href="/c/sunday-table/chat"]', HTMLAnchorElement);
  expect(chat.textContent).toContain("Community Chat");
  expect(chat.textContent).toContain("99+ unread messages");
  expect(chat.querySelector(".unread-count")?.textContent).toBe("99+");
  for (const [link, name, status] of [[announcements, "Announcements", "2 unread announcements"], [chat, "Community Chat", "99+ unread messages"]] as const) {
    expect(document.getElementById(link.getAttribute("aria-labelledby") ?? "")?.textContent).toBe(name);
    expect(document.getElementById(link.getAttribute("aria-describedby") ?? "")?.textContent).toBe(status);
  }
  // The Chat navigation badge reads the same summary, so Home and the navigation each ask once.
  expect(requests.map((request) => request.path)).toEqual([unreadPath(first), unreadPath(first)]);
  expect(requests[0]?.options?.cache).toBe("no-store");
});

it("says each feed is caught up and uses singular wording", async () => {
  mockApi(homeApi, () => Response.json({ announcements: 1, community: 0 }));
  await visit("/c/sunday-table/home");
  const announcements = element(unreadSection + ' a[href="/c/sunday-table/chat/announcements"]', HTMLAnchorElement);
  expect(announcements.textContent).toContain("1 unread announcement");
  expect(announcements.textContent).not.toContain("announcements");
  const chat = element(unreadSection + ' a[href="/c/sunday-table/chat"]', HTMLAnchorElement);
  expect(chat.textContent).toContain("You’re caught up.");
  expect(chat.querySelector(".unread-count")).toBeNull();
});

it("retries a failed unread summary beside working Meetup content", async () => {
  const next = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" };
  const retry = Promise.withResolvers<Response>();
  let summaryReads = 0;
  const fetcher = mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return Response.json({ nextConfirmed: next, needsReply: [], changeNotices: [] });
  }, () => {
    summaryReads++;
    // The navigation badge reads the summary first; both it and Home fail, then the retry waits.
    return summaryReads <= 2 ? new Response(null, { status: 500 }) : retry.promise;
  });
  await visit("/c/sunday-table/home");
  const section = element(unreadSection, HTMLElement);
  expect(section.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load unread activity");
  expect(container.querySelector('a[href="/c/sunday-table/meetups/' + next.id + '"]')).not.toBeNull();
  expect(section.querySelectorAll("a")).toHaveLength(2);
  const prioritiesReads = () => fetcher.mock.calls.filter(([path]) => path.endsWith("/meetups/priorities")).length;
  const before = prioritiesReads();
  const tryAgain = Array.from(section.querySelectorAll("button")).find((candidate) => candidate.textContent === "Try again");
  await interact(() => tryAgain?.click());
  expect(tryAgain?.disabled).toBe(true);
  expect(tryAgain?.getAttribute("aria-busy")).toBe("true");
  expect(container.querySelector('a[href="/c/sunday-table/meetups/' + next.id + '"]')).not.toBeNull();
  expect(prioritiesReads()).toBe(before);
  await interact(() => retry.resolve(Response.json({ announcements: 0, community: 3 })));
  expect(section.textContent).toContain("3 unread messages");
  expect(section.querySelector('[role="alert"]')).toBeNull();
});

it("ignores an unread response from the previous community", async () => {
  const delayed = Promise.withResolvers<Response>();
  let firstRequest: RequestInit | undefined;
  mockApi(homeApi, (path, options) => {
    if (path === unreadPath(first)) {
      firstRequest = options;
      return delayed.promise;
    }
    return Response.json({ announcements: 0, community: 1 });
  });
  const app = await visit("/c/sunday-table/home");
  await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: second.slug } }); });
  expect(firstRequest?.signal?.aborted).toBe(true);
  await interact(() => delayed.resolve(Response.json({ announcements: 5, community: 5 })));
  expect(container.textContent).toContain("1 unread message");
  expect(container.textContent).not.toContain("5 unread");
});

it("rechecks community access when the unread summary is denied", async () => {
  let allowed = true;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return allowed ? Response.json(first) : new Response(null, { status: 404 });
    return Response.json(emptyPriorities);
  }, () => {
    allowed = false;
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/home");
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(container.querySelector('nav[aria-label="Community"]')).toBeNull();
});

const dismissPath = (notice: MeetupChangeNotice) => "/api/communities/" + first.id + "/meetups/" + notice.meetupId + "/change-notice/dismiss";

const updateButton = (notice: MeetupChangeNotice) =>
  element('button[aria-label="Dismiss change for ' + notice.title + '"]', HTMLButtonElement);

it("shows updates to the member's meetups on Home", async () => {
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(priorities([rescheduled, cancelled])));
  await visit("/c/sunday-table/home");
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Updates to Your Meetups");
  const [updated, removed] = Array.from(section.querySelectorAll("article"));
  const href = "/c/sunday-table/meetups/" + rescheduled.meetupId;
  expect(updated?.getAttribute("data-tone")).toBe("info");
  expect(updated?.textContent).toContain("Schedule updated");
  expect(updated?.querySelector("h3 a")?.getAttribute("href")).toBe(href);
  const rows = Array.from(updated?.querySelectorAll("dl > div") ?? []);
  expect(rows.map((row) => row.querySelector("dt")?.textContent)).toEqual(["Previously", "Now"]);
  expect(rows.map((row) => row.querySelector("time")?.getAttribute("dateTime"))).toEqual(["2030-06-15T17:00:00.000Z", "2030-06-16T17:00:00.000Z"]);
  expect(rows[0]?.textContent).toContain("60 minutes");
  expect(rows[1]?.textContent).toContain("90 minutes");
  expect(updated?.textContent).not.toContain("America/Los_Angeles");
  expect(updated?.textContent).not.toMatch(/GMT|UTC/);
  expect(updated?.textContent).toContain("Changed location and arrival note.");
  expect(Array.from(updated?.querySelectorAll("a") ?? []).find((link) => link.textContent?.startsWith("RSVP again"))?.getAttribute("href")).toBe(href);
  expect(removed?.getAttribute("data-tone")).toBe("danger");
  expect(removed?.textContent).toContain("Cancelled");
  expect(removed?.querySelector("h3 a")?.getAttribute("href")).toBe("/c/sunday-table/meetups/" + cancelled.meetupId);
  expect(removed?.querySelector("dl")).toBeNull();
  expect(removed?.textContent).not.toContain("RSVP again");
  const next = element("#community-home-next", HTMLElement).closest("section");
  const replies = element("#community-home-replies", HTMLElement);
  expect((next?.compareDocumentPosition(section) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(section.compareDocumentPosition(replies) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("shows no updates section without updates, while loading, or after a failed load", async () => {
  const pending = Promise.withResolvers<Response>();
  let mode: "empty" | "pending" | "error" = "pending";
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (mode === "pending") return pending.promise;
    return mode === "error" ? new Response(null, { status: 500 }) : Response.json(priorities([]));
  });
  await visit("/c/sunday-table/home");
  expect(container.querySelector(updatesSection)).toBeNull();
  await interact(() => pending.resolve(Response.json(priorities([]))));
  expect(container.querySelector(updatesSection)).toBeNull();
  mode = "error";
  await interact(() => root.render(null));
  await visit("/c/sunday-table/home");
  expect(container.querySelector(updatesSection)).toBeNull();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load meetup priorities");
});

it("dismisses an update on Home through the shared request and re-reads the summary", async () => {
  const dismissal = Promise.withResolvers<Response>();
  const reread = Promise.withResolvers<Response>();
  const newer: MeetupChangeNotice = { ...rescheduled, version: 4 };
  const next = { id: "ab7d7d28-85cb-4c3d-b4ef-f0f41a5c8d79", title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" };
  let reads = 0;
  let dismissals: RequestInit | undefined;
  const fetcher = mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === dismissPath(rescheduled)) {
      dismissals = options;
      return dismissal.promise;
    }
    if (path === prioritiesPath) return ++reads === 1 ? Response.json({ ...priorities([rescheduled, cancelled]), nextConfirmed: next }) : reread.promise;
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/home");
  const dismiss = updateButton(rescheduled);
  dismiss.focus();
  await interact(() => dismiss.click());
  expect(dismissals?.method).toBe("PUT");
  expect(dismissals?.body).toBe(JSON.stringify({ version: 2 }));
  expect(dismiss.disabled).toBe(true);
  expect(dismiss.getAttribute("aria-busy")).toBe("true");
  await interact(() => dismissal.resolve(new Response(null, { status: 204 })));
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelectorAll("article")).toHaveLength(1);
  expect(section.textContent).not.toContain("Recipe exchange");
  expect(container.textContent).toContain("Meetup change dismissed.");
  expect(document.activeElement).toBe(section.querySelector("h2"));
  expect(fetcher.mock.calls.filter(([path]) => path === prioritiesPath)).toHaveLength(2);
  expect(container.textContent).toContain(next.title);
  expect(container.textContent).not.toContain("Loading meetups");
  await interact(() => reread.resolve(Response.json({ ...priorities([cancelled, newer]), nextConfirmed: next })));
  expect(element(updatesSection, HTMLElement).querySelectorAll("article")).toHaveLength(2);
  expect(container.textContent).toContain("Recipe exchange");
});

it("returns focus to Next Meetup when the last update is dismissed", async () => {
  let reads = 0;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === dismissPath(cancelled)) return new Response(null, { status: 204 });
    return Response.json(priorities(++reads === 1 ? [cancelled] : []));
  });
  await visit("/c/sunday-table/home");
  updateButton(cancelled).focus();
  await interact(() => updateButton(cancelled).click());
  expect(container.querySelector(updatesSection)).toBeNull();
  expect(document.activeElement).toBe(element("#community-home-next", HTMLElement));
});

it("keeps the update and offers a retry when dismissal fails", async () => {
  let dismissals = 0;
  const fetcher = mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === dismissPath(cancelled)) return ++dismissals === 1 ? new Response(null, { status: 500 }) : new Response(null, { status: 204 });
    return Response.json(priorities([cancelled]));
  });
  await visit("/c/sunday-table/home");
  await interact(() => updateButton(cancelled).click());
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelector('[role="alert"]')?.textContent).toBe("We couldn’t dismiss this meetup change. Try again.");
  expect(section.querySelectorAll("article")).toHaveLength(1);
  expect(fetcher.mock.calls.filter(([path]) => path === prioritiesPath)).toHaveLength(1);
  await interact(() => updateButton(cancelled).click());
  expect(dismissals).toBe(2);
});

it("shows three updates and links to the rest in Meetups", async () => {
  const many = ["1", "2", "3", "4", "5"].map((digit): MeetupChangeNotice => ({
    ...cancelled, meetupId: "00000000-0000-4000-8000-00000000000" + digit, title: "Meetup " + digit,
  }));
  let notices = many;
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(priorities(notices)));
  await visit("/c/sunday-table/home");
  expect(element(updatesSection, HTMLElement).querySelectorAll("article")).toHaveLength(3);
  const more = Array.from(container.querySelectorAll(updatesSection + " a")).find((link) => link.textContent === "View all 5 updates in Meetups");
  expect(more?.getAttribute("href")).toBe("/c/sunday-table/meetups");
  notices = many.slice(0, 3);
  await interact(() => root.render(null));
  await visit("/c/sunday-table/home");
  expect(container.textContent).not.toContain("updates in Meetups");
});

it("rechecks community access when a dismissal is denied", async () => {
  let allowed = true;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return allowed ? Response.json(first) : new Response(null, { status: 404 });
    if (path === dismissPath(cancelled)) {
      allowed = false;
      return new Response(null, { status: 404 });
    }
    return Response.json(priorities([cancelled]));
  });
  await visit("/c/sunday-table/home");
  await interact(() => updateButton(cancelled).click());
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
});

it("keeps Home content, focus, and a retry when a background re-read fails after a dismissal", async () => {
  let reads = 0;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === dismissPath(rescheduled)) return new Response(null, { status: 204 });
    if (path !== prioritiesPath) return new Response(null, { status: 404 });
    reads++;
    if (reads === 2) return new Response(null, { status: 500 });
    return Response.json(priorities([rescheduled, cancelled]));
  });
  await visit("/c/sunday-table/home");
  updateButton(rescheduled).focus();
  await interact(() => updateButton(rescheduled).click());
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelectorAll("article")).toHaveLength(1);
  expect(document.activeElement).toBe(section.querySelector("h2"));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn’t refresh your meetups");
  expect(container.textContent).not.toContain("couldn’t load meetup priorities");
  await interact(() => button("Try again")?.click());
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(reads).toBe(3);
});
