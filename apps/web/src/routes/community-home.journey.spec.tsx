import { expect, it, vi } from "vitest";
import type { MeetupChangeNotice, MeetupDetail, MeetupReplyPriority } from "@folkstead/contracts/meetup";
import type { CommunityActivityItem } from "#communities/contracts";
import { container, root, visit, interact, element, button, first, second, rescheduled, mockApi, updatesSection, homePath, home, priorities, noUnread } from "../journey-harness";

const cancelled: MeetupChangeNotice = {
  meetupId: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Seed swap", version: 3, needsReply: false,
  change: { kind: "cancelled" }, currentTime: null,
};

const emptyPriorities = priorities([]);

it.each([[4, "Good evening"], [5, "Good morning"], [12, "Good afternoon"], [17, "Good evening"]] as const)(
  "greets the community display name at %i local time", async (hour, salutation) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 19, hour));
    try {
      mockApi(homeApi());
      await visit("/c/sunday-table/home");
      expect(container.querySelector(".home-greeting")?.textContent).toBe(`${salutation}, ${first.membership.displayName}`);
      expect(container.querySelector(".home-summary")?.textContent).toBe("You’re all caught up.");
    } finally {
      vi.useRealTimers();
    }
  },
);

it("redirects a saved Welcome link to Home and keeps orientation visible while Home loads", async () => {
  const pending = Promise.withResolvers<Response>();
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return pending.promise;
  });
  const app = await visit("/c/sunday-table/welcome");
  expect(app.state.location.pathname).toBe("/c/sunday-table/home");
  expect(container.querySelector("h1")?.textContent).toBe("Home");
  expect(container.textContent).toContain(first.membership.displayName);
  expect(container.textContent).not.toContain(first.guidelines);
  expect(container.textContent).toContain("Loading meetups");
  expect(container.querySelector(".intro .eyebrow")?.textContent).toBe(first.name);
  expect(container.querySelector('.community-home-next a[href="/c/sunday-table/meetups"]')?.textContent).toBe("All meetups");
  await interact(() => pending.resolve(Response.json(home())));
  expect(container.querySelector('a[href="/c/sunday-table/meetups/new"]')?.textContent).toBe("Propose a meetup");
});

it("keeps the Next Meetup heading while loading and links to the event", async () => {
  const pending = Promise.withResolvers<Response>();
  const next = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" };
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : pending.promise);
  await visit("/c/sunday-table/home");
  const panel = element('section[aria-labelledby="community-home-next"]', HTMLElement);
  const heading = element("h2#community-home-next", HTMLHeadingElement);
  expect(heading.textContent).toBe("Next Meetup");
  expect(panel.querySelectorAll("h2, h3")).toHaveLength(1);
  await interact(() => pending.resolve(Response.json(home({ ...emptyPriorities, nextConfirmed: next }))));
  expect(panel.querySelector("h2")).toBe(heading);
  expect(panel.querySelector("h3")?.textContent).toBe(next.title);
  expect(panel.querySelector("time")?.dateTime).toBe(next.startAt);
});

it("keeps a series reply card and focus when the saved date takes a new id", async () => {
  const seriesId = "f41f5d46-4c57-45ea-8ef7-541977805d67";
  const startAt = "2040-01-01T10:00:00.000Z";
  const entry: MeetupReplyPriority = {
    id: `series:${seriesId}:1:${Date.parse(startAt)}:60`, title: "First series date", startAt, durationMinutes: 60,
    mode: "in-person", location: "Garden gate", organizerDisplayName: "Olive",
    proposalRevision: 1, ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  };
  const detail: MeetupDetail = {
    id: "117f19d5-4a2a-4e01-bb76-0aa9f1610f9d", title: entry.title, startAt, durationMinutes: 60,
    mode: "in-person", location: "Garden gate", organizerDisplayName: "Olive", seriesId,
    description: "", meetingUrl: "", arrivalNote: "", status: "proposed", planningZone: "UTC",
    version: 1, proposalRevision: 1, counts: { yes: 1, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
    ownRsvp: { answer: "yes", participationMode: "in-person", declineReason: null, version: 1 },
    ownAttendanceShown: true, canEdit: false, canReschedule: false, canConfirm: false, canCancel: false,
    canRsvp: true, canJoin: false, feedback: null,
  };
  const secondEntry = { ...entry, id: "4c610044-cdc7-4a37-b06c-6ec1a521b632", title: "Second invitation" };
  const meetupPath = `/api/communities/${first.id}/meetups/`;
  let saved = false;
  mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === meetupPath + encodeURIComponent(entry.id) + "/rsvp" && options?.method === "PUT") {
      saved = true;
      return Response.json({ id: detail.id });
    }
    if (path === meetupPath + detail.id) return Response.json(detail);
    return Response.json(home({ ...emptyPriorities, needsReply: saved ? [secondEntry] : [entry, secondEntry] }));
  });
  await visit("/c/sunday-table/home");
  const title = element(".home-meetup-lead h3 a", HTMLAnchorElement);
  button("Yes")?.focus();
  await interact(() => button("Yes")?.click());
  expect(saved).toBe(true);
  expect(element(".home-meetup-lead h3 a", HTMLAnchorElement)).toBe(title);
  expect(title.getAttribute("href")).toBe("/c/sunday-table/meetups/" + detail.id);
  expect(container.textContent).toContain("You’re going");
  expect(document.activeElement?.textContent).toBe("You’re going");
});

it("aborts the pending Home request when switching communities and retries in the active community", async () => {
  const delayed = Promise.withResolvers<Response>();
  const next = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" };
  let firstRequest: RequestInit | undefined;
  let groveAttempts = 0;
  mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + second.slug) return Response.json(second);
    if (path === homePath) {
      firstRequest = options;
      return delayed.promise;
    }
    return ++groveAttempts === 1
      ? new Response(null, { status: 403 })
      : Response.json(home({ nextConfirmed: next, needsReply: [], changeNotices: [] }));
  });
  const app = await visit("/c/sunday-table/home");
  expect(firstRequest?.cache).toBe("no-store");
  await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: second.slug } }); });
  expect(firstRequest?.signal?.aborted).toBe(true);
  expect(container.textContent).toContain(second.membership.displayName);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load meetup priorities");
  await interact(() => button("Try again")?.click());
  expect(container.querySelector('a[href="/c/morning-grove/meetups/' + next.id + '"]')).not.toBeNull();
  await interact(() => delayed.resolve(Response.json(home({ nextConfirmed: { ...next, title: "Private table meetup" }, needsReply: [], changeNotices: [{ ...rescheduled, title: "Private table change" }] }))));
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
    if (url.endsWith("/chat/unread")) return Response.json(noUnread);
    if (url === "/api/session") {
      sessionReads++;
      return accountChanged ? newSession.promise : Response.json({ id: "north", email: null });
    }
    if (url === "/api/communities/" + first.slug) {
      return Response.json(accountChanged ? { ...first, membership: { displayName: "South at the table", role: "member" } } : first);
    }
    return Response.json(home({ nextConfirmed: accountChanged ? null : next, needsReply: [], changeNotices: [] }));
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
  await interact(() => newSession.resolve(Response.json({ id: "south", email: null })));
  expect(container.textContent).toContain("South at the table");
  expect(container.textContent).not.toContain(next.title);
  expect(container.textContent).not.toContain("Invite someone");
});

it("rechecks community access when the Home request is denied", async () => {
  const pending = Promise.withResolvers<Response>();
  let allowed = true;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return allowed ? Response.json(first) : new Response(null, { status: 404 });
    return pending.promise;
  });
  await visit("/c/sunday-table/home");
  expect(container.textContent).toContain(first.membership.displayName);
  allowed = false;
  await interact(() => pending.resolve(new Response(null, { status: 404 })));
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(container.textContent).not.toContain(first.membership.displayName);
  expect(container.querySelector('nav[aria-label="Community"]')).toBeNull();
});

const unreadSection = 'section[aria-labelledby="community-home-unread"]';

const unreadPath = (community: { id: string }) => "/api/communities/" + community.id + "/chat/unread";

/** Home's answer when the community has this many unread: the counts arrive with the one request. */
const homeApi = (chat: unknown = noUnread) => (path: string) => {
  if (path === "/api/communities/" + first.slug) return Response.json(first);
  if (path === "/api/communities/" + second.slug) return Response.json(second);
  return Response.json(home(emptyPriorities, chat));
};

it("shows separate unread counts that link to each feed", async () => {
  const requests: Array<{ path: string; options: RequestInit | undefined }> = [];
  const fetcher = mockApi((path, options) => {
    if (path === homePath) requests.push({ path, options });
    return homeApi({ announcements: 2, community: 120 })(path);
  }, (path, options) => {
    requests.push({ path, options });
    return Response.json({ announcements: 2, community: 120 });
  });
  await visit("/c/sunday-table/home");
  const section = element(unreadSection, HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Unread");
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
  // Home's one request carries the counts, and the Chat navigation badge reads its own summary: each asks once.
  expect(requests.map((request) => request.path).sort()).toEqual([homePath, unreadPath(first)].sort());
  expect(requests.find((request) => request.path === homePath)?.options?.cache).toBe("no-store");
  expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/meetups/priorities"))).toHaveLength(0);
});

it("omits a feed when it is caught up and uses singular wording", async () => {
  mockApi(homeApi({ announcements: 1, community: 0 }), () => Response.json({ announcements: 1, community: 0 }));
  await visit("/c/sunday-table/home");
  const announcements = element(unreadSection + ' a[href="/c/sunday-table/chat/announcements"]', HTMLAnchorElement);
  expect(announcements.textContent).toContain("1 unread announcement");
  expect(announcements.textContent).not.toContain("announcements");
  expect(container.querySelector(unreadSection + ' a[href="/c/sunday-table/chat"]')).toBeNull();
});

it("shows unread only after Home has a positive count", async () => {
  const pending = Promise.withResolvers<Response>();
  mockApi((path) => path === homePath ? pending.promise : homeApi()(path));
  await visit("/c/sunday-table/home");
  expect(container.querySelector(unreadSection)).toBeNull();
  await interact(() => pending.resolve(Response.json(home(emptyPriorities, { announcements: 0, community: 3 }))));
  expect(element(unreadSection, HTMLElement).textContent).toContain("3 unread messages");
});

it("retries one failed Home request for every card, from either card's Try again", async () => {
  const next = { id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" };
  const retry = Promise.withResolvers<Response>();
  let homeReads = 0;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path !== homePath) return new Response(null, { status: 404 });
    // The first read fails; the retry waits.
    return ++homeReads === 1 ? new Response(null, { status: 500 }) : retry.promise;
  });
  await visit("/c/sunday-table/home");
  const section = element(unreadSection, HTMLElement);
  expect(section.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load unread activity");
  expect(container.querySelector('#community-home-next')?.closest("section")?.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load meetup priorities");
  expect(section.querySelectorAll("a")).toHaveLength(0);
  const tryAgain = Array.from(section.querySelectorAll("button")).find((candidate) => candidate.textContent === "Try again");
  await interact(() => tryAgain?.click());
  expect(tryAgain?.disabled).toBe(true);
  expect(tryAgain?.getAttribute("aria-busy")).toBe("true");
  expect(homeReads).toBe(2);
  await interact(() => retry.resolve(Response.json(home({ nextConfirmed: next, needsReply: [], changeNotices: [] }, { announcements: 0, community: 3 }))));
  expect(section.textContent).toContain("3 unread messages");
  expect(section.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelector('a[href="/c/sunday-table/meetups/' + next.id + '"]')).not.toBeNull();
  expect(homeReads).toBe(2);
});

it("treats an area's missing or unreadable entry as that area's error beside the others", async () => {
  const entries = { areas: [{ id: "meetups", data: { nextConfirmed: null, needsReply: "nope", changeNotices: [] } }], recentActivity: [] };
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(entries));
  await visit("/c/sunday-table/home");
  // Chat has no entry, and Meetups' entry does not parse: both show their error, with Home's retry.
  expect(element(unreadSection, HTMLElement).querySelector('[role="alert"]')?.textContent).toContain("couldn’t load unread activity");
  expect(element("#community-home-next", HTMLElement).closest("section")?.querySelector('[role="alert"]')?.textContent).toContain("couldn’t load meetup priorities");
});

it("ignores a Home response from the previous community", async () => {
  const delayed = Promise.withResolvers<Response>();
  let firstRequest: RequestInit | undefined;
  mockApi((path, options) => {
    if (path === homePath) {
      firstRequest = options;
      return delayed.promise;
    }
    return homeApi({ announcements: 0, community: 1 })(path);
  });
  const app = await visit("/c/sunday-table/home");
  await interact(() => { void app.navigate({ to: "/c/$slug/home", params: { slug: second.slug } }); });
  expect(firstRequest?.signal?.aborted).toBe(true);
  await interact(() => delayed.resolve(Response.json(home(emptyPriorities, { announcements: 5, community: 5 }))));
  expect(container.textContent).toContain("1 unread message");
  expect(container.textContent).not.toContain("5 unread");
});

const dismissPath = (notice: MeetupChangeNotice) => "/api/communities/" + first.id + "/meetups/" + notice.meetupId + "/change-notice/dismiss";

const updateButton = (notice: MeetupChangeNotice) =>
  element('button[aria-label="Dismiss change for ' + notice.title + '"]', HTMLButtonElement);

it("shows updates to the member's meetups on Home", async () => {
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(home(priorities([rescheduled, cancelled]))));
  await visit("/c/sunday-table/home");
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Changes to Your Meetups");
  expect(section.querySelector(".section-heading-count .sr-only")?.textContent).toBe("2 changes");
  const [updated, removed] = Array.from(section.querySelectorAll("article"));
  const href = "/c/sunday-table/meetups/" + rescheduled.meetupId;
  expect(updated?.getAttribute("data-tone")).toBe("info");
  expect(updated?.textContent).toContain("New time");
  expect(updated?.querySelector("h3 a")?.getAttribute("href")).toBe(href);
  const rows = Array.from(updated?.querySelectorAll("dl > div") ?? []);
  expect(rows.map((row) => row.querySelector("dt")?.textContent)).toEqual(["Previously", "Now"]);
  expect(rows.map((row) => row.querySelector("time")?.getAttribute("dateTime"))).toEqual(["2030-06-15T17:00:00.000Z", "2030-06-16T17:00:00.000Z"]);
  expect(rows[0]?.textContent).toContain("60 minutes");
  expect(rows[1]?.textContent).toContain("90 minutes");
  expect(updated?.textContent).not.toContain("America/Los_Angeles");
  expect(updated?.textContent).not.toMatch(/GMT|UTC/);
  expect(updated?.textContent).toContain("Changed location and arrival note.");
  expect(Array.from(updated?.querySelectorAll("a") ?? []).find((link) => link.textContent?.startsWith("Reply again"))?.getAttribute("href")).toBe(href);
  expect(removed?.getAttribute("data-tone")).toBe("danger");
  expect(removed?.textContent).toContain("Cancelled");
  expect(removed?.querySelector("h3 a")?.getAttribute("href")).toBe("/c/sunday-table/meetups/" + cancelled.meetupId);
  expect(removed?.querySelector("dl")).toBeNull();
  expect(removed?.textContent).not.toContain("Reply again");
  const next = element("#community-home-next", HTMLElement).closest("section");
  expect((next?.compareDocumentPosition(section) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("tells a member whose Yes carried over that it still stands", async () => {
  if (rescheduled.change.kind !== "updated") throw new Error("Expected an updated notice");
  const carried: MeetupChangeNotice = { ...rescheduled, needsReply: false, change: { ...rescheduled.change, replyCarried: true } };
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(home(priorities([carried]))));
  await visit("/c/sunday-table/home");
  const section = element(updatesSection, HTMLElement);
  expect(section.textContent).toContain("Your Yes still stands.");
  expect(section.querySelector(".section-heading-count .sr-only")?.textContent).toBe("1 change");
  expect(section.textContent).not.toContain("No new RSVP is needed.");
  expect(section.textContent).not.toContain("Reply again");
});

it("shows no updates section without updates, while loading, or after a failed load", async () => {
  const pending = Promise.withResolvers<Response>();
  let mode: "empty" | "pending" | "error" = "pending";
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (mode === "pending") return pending.promise;
    return mode === "error" ? new Response(null, { status: 500 }) : Response.json(home(priorities([])));
  });
  await visit("/c/sunday-table/home");
  expect(container.querySelector(updatesSection)).toBeNull();
  await interact(() => pending.resolve(Response.json(home(priorities([])))));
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
    if (path === homePath) return ++reads === 1 ? Response.json(home({ ...priorities([rescheduled, cancelled]), nextConfirmed: next })) : reread.promise;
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
  expect(fetcher.mock.calls.filter(([path]) => path === homePath)).toHaveLength(2);
  expect(container.textContent).toContain(next.title);
  expect(container.textContent).not.toContain("Loading meetups");
  await interact(() => reread.resolve(Response.json(home({ ...priorities([cancelled, newer]), nextConfirmed: next }))));
  expect(element(updatesSection, HTMLElement).querySelectorAll("article")).toHaveLength(2);
  expect(container.textContent).toContain("Recipe exchange");
});

it("returns focus to Next Meetup when the last update is dismissed", async () => {
  let reads = 0;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === dismissPath(cancelled)) return new Response(null, { status: 204 });
    return Response.json(home(priorities(++reads === 1 ? [cancelled] : [])));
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
    return Response.json(home(priorities([cancelled])));
  });
  await visit("/c/sunday-table/home");
  await interact(() => updateButton(cancelled).click());
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelector('[role="alert"]')?.textContent).toBe("We couldn’t dismiss this meetup change. Try again.");
  expect(section.querySelectorAll("article")).toHaveLength(1);
  expect(fetcher.mock.calls.filter(([path]) => path === homePath)).toHaveLength(1);
  await interact(() => updateButton(cancelled).click());
  expect(dismissals).toBe(2);
});

it("shows three changes and expands the rest in place", async () => {
  const many = ["1", "2", "3", "4", "5"].map((digit): MeetupChangeNotice => ({
    ...cancelled, meetupId: "00000000-0000-4000-8000-00000000000" + digit, title: "Meetup " + digit,
  }));
  let notices = many;
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(home(priorities(notices))));
  await visit("/c/sunday-table/home");
  expect(element(updatesSection, HTMLElement).querySelectorAll("article")).toHaveLength(3);
  await interact(() => button("See all 5 changes")?.click());
  expect(element(updatesSection, HTMLElement).querySelectorAll("article")).toHaveLength(5);
  expect(document.activeElement?.textContent).toBe("Meetup 4");
  notices = many.slice(0, 3);
  await interact(() => root.render(null));
  await visit("/c/sunday-table/home");
  expect(container.textContent).not.toContain("See all");
});

it("rechecks community access when a dismissal is denied", async () => {
  let allowed = true;
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return allowed ? Response.json(first) : new Response(null, { status: 404 });
    if (path === dismissPath(cancelled)) {
      allowed = false;
      return new Response(null, { status: 404 });
    }
    return Response.json(home(priorities([cancelled])));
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
    if (path !== homePath) return new Response(null, { status: 404 });
    reads++;
    if (reads === 2) return new Response(null, { status: 500 });
    return Response.json(home(priorities([rescheduled, cancelled])));
  });
  await visit("/c/sunday-table/home");
  updateButton(rescheduled).focus();
  await interact(() => updateButton(rescheduled).click());
  const section = element(updatesSection, HTMLElement);
  expect(section.querySelectorAll("article")).toHaveLength(1);
  expect(document.activeElement).toBe(section.querySelector("h2"));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn’t refresh this page");
  expect(container.textContent).not.toContain("couldn’t load meetup priorities");
  await interact(() => button("Try again")?.click());
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(reads).toBe(3);
});

it("reads tomorrow's meetup in near time, counts down the next few days, and keeps full dates in a change notice", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 9, 0));
  try {
    const local = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
    const moved: MeetupChangeNotice = {
      ...rescheduled, currentTime: { startAt: local(20, 19), planningZone: "UTC" },
      change: { kind: "updated", fields: ["start"], previousTime: { startAt: local(21, 19), planningZone: "UTC" } },
    };
    const priority = (id: string, title: string, startAt: string) => ({ id, title, startAt });
    mockApi((path) => Response.json(path === "/api/communities/" + first.slug ? first : home({
      ...emptyPriorities,
      nextConfirmed: priority("80e00c4e-ecd4-4cca-9348-debd9889221a", "Grove coffee", local(20, 19)),
      needsReply: [priority("80e00c4e-ecd4-4cca-9348-debd9889221b", "Rehearsal", local(22, 7)), priority("80e00c4e-ecd4-4cca-9348-debd9889221c", "Fitting", local(28, 11))],
      changeNotices: [moved],
    })));
    await visit("/c/sunday-table/home");
    const times = (selector: string) => Array.from(element(selector, HTMLElement).querySelectorAll("time"), (time) => time.textContent?.replace(/\u202f/g, " "));
    expect(element(".home-summary", HTMLElement).textContent).toBe("2 meetups are waiting for your reply. The next one is tomorrow.");
    expect(times('section[aria-labelledby="community-home-next"]')).toEqual(["Tomorrow, 7:00 PM"]);
    expect(times(".home-meetup-lead")).toEqual(["Tuesday, 7:00 AM"]);
    expect(element(".home-meetup-lead .summary-phrases", HTMLElement).textContent).toContain(" · in 3 days");
    expect(times(updatesSection)).toEqual(["Mon, Dec 21, 2026, 7:00 PM", "Sun, Dec 20, 2026, 7:00 PM"]);
  } finally {
    vi.useRealTimers();
  }
});

const activitySection = 'section[aria-labelledby="community-home-activity"]';
const activityId = "9d2f3c52-6f0e-4b7a-9a51-0b6d0f4f6a11";
const recentActivity: CommunityActivityItem[] = [
  { kind: "quick-invite", key: "1", createdAt: "2026-01-08T10:00:00.000Z", inviteId: activityId, title: "Coffee?", organizerName: "Sam", startAt: "2040-01-08T12:00:00.000Z" },
  { kind: "attendance", key: "2", createdAt: "2026-01-07T10:00:00.000Z", meetupId: activityId, title: "Potluck", memberName: "Sam", otherCount: 2, startAt: "2040-01-09T12:00:00.000Z" },
  { kind: "attendance", key: "3", createdAt: "2026-01-06T10:00:00.000Z", meetupId: activityId, title: "Last walk", memberName: "Ana", otherCount: 0, startAt: "2026-01-06T12:00:00.000Z" },
  { kind: "announcement", key: "4", createdAt: "2026-01-05T10:00:00.000Z", messageId: activityId, authorName: "Sam", excerpt: "Seed swap on Friday" },
  { kind: "announcement", key: "5", createdAt: "2026-01-04T10:00:00.000Z", messageId: activityId, authorName: "Ana", excerpt: null },
  { kind: "celebration", key: "6", createdAt: "2026-01-03T10:00:00.000Z", messageId: activityId, memberName: "Sam", milestone: { unit: "year", count: 1 }, fieldName: "Garden start" },
  { kind: "member-joined", key: "7", createdAt: "2026-01-02T10:00:00.000Z", memberId: activityId, memberName: "Sam" },
  { kind: "meetup", key: "8", createdAt: "2026-01-01T10:00:00.000Z", meetupId: activityId, title: "Potluck" },
  { kind: "activity-idea", key: "9", createdAt: "2026-01-01T09:00:00.000Z", ideaId: activityId, title: "Sketching", authorName: "Sam" },
];

it("collapses only adjacent activity of the same kind on the same local day and focuses a newly shown item", async () => {
  const local = (day: number, hour: number) => new Date(2026, 0, day, hour).toISOString();
  const meetup = (key: string, day: number, hour: number): CommunityActivityItem =>
    ({ kind: "meetup", key, meetupId: activityId, createdAt: local(day, hour), title: "Meetup " + key });
  const items = [
    meetup("A", 6, 16), meetup("B", 6, 15),
    { kind: "announcement", key: "announcement", messageId: activityId, createdAt: local(6, 14), authorName: "Sam", excerpt: null } as const,
    meetup("C", 6, 13), meetup("D", 5, 12),
  ];
  mockApi((path) => Response.json(path === "/api/communities/" + first.slug ? first : home(emptyPriorities, noUnread, items)));
  await visit("/c/sunday-table/home");
  const section = element(activitySection, HTMLElement);
  expect(Array.from(section.querySelectorAll(".item-title"), (node) => node.textContent))
    .toEqual(["2 new meetups", "Sam posted an announcement", "Meetup C", "Meetup D"]);
  await interact(() => button("See all")?.click());
  expect(section.querySelectorAll("li")).toHaveLength(5);
  expect(document.activeElement?.textContent).toContain("Meetup B");
});

it("links each recent activity row to its source, below the member's own priorities", async () => {
  mockApi((path) => Response.json(path === "/api/communities/" + first.slug ? first : home(priorities([rescheduled]), noUnread, recentActivity)));
  await visit("/c/sunday-table/home");
  expect(element(activitySection, HTMLElement).querySelectorAll("li")).toHaveLength(4);
  await interact(() => button("See all")?.click());
  expect(document.activeElement?.textContent).toContain("Ana posted an announcement");
  const rows = Array.from(element(activitySection, HTMLElement).querySelectorAll("li > a"));
  expect(rows.map((row) => [row.getAttribute("href"), row.querySelector(".item-title")?.textContent, row.querySelector(".hint")?.textContent])).toEqual([
    [`/c/sunday-table/meetups/quick-invites/${activityId}`, "Coffee?", "Sam asked who’s free"],
    [`/c/sunday-table/meetups/${activityId}`, "Potluck", "Sam and 2 others are going"],
    [`/c/sunday-table/meetups/${activityId}`, "Last walk", "Ana said yes"],
    [`/c/sunday-table/chat/announcements?message=${activityId}`, "Sam posted an announcement", "Seed swap on Friday"],
    [`/c/sunday-table/chat/announcements?message=${activityId}`, "Ana posted an announcement", undefined],
    [`/c/sunday-table/chat?message=${activityId}`, "Congratulations, Sam!", "1 year since their Garden start"],
    [`/c/sunday-table/members/${activityId}`, "Sam joined", undefined],
    [`/c/sunday-table/meetups/${activityId}`, "Potluck", undefined],
    [`/c/sunday-table/meetups/ideas/${activityId}`, "Sketching", "Suggested by Sam"],
  ]);
  // An invite and replies show when the plan starts; everything else shows when it was posted.
  expect(rows.slice(0, 4).map((row) => row.querySelector("time")?.dateTime)).toEqual([
    "2040-01-08T12:00:00.000Z", "2040-01-09T12:00:00.000Z", "2026-01-06T12:00:00.000Z", "2026-01-05T10:00:00.000Z",
  ]);
  const headings = Array.from(container.querySelectorAll("h2"), (heading) => heading.textContent);
  for (const heading of ["Next Meetup", "Changes to Your Meetups"]) {
    expect(headings).toContain(heading);
    expect(headings.indexOf("Recent Activity")).toBeGreaterThan(headings.indexOf(heading));
  }
});

it("omits Recent Activity in a quiet community", async () => {
  mockApi((path) => Response.json(path === "/api/communities/" + first.slug ? first : home()));
  await visit("/c/sunday-table/home");
  expect(container.querySelector(activitySection)).toBeNull();
});

it("has no Recent Activity where neither Meetups nor Chat is on", async () => {
  mockApi((path) => Response.json(path === "/api/communities/" + first.slug ? { ...first, features: [] } : { areas: [], recentActivity: [] }));
  await visit("/c/sunday-table/home");
  expect(container.querySelector("h1")?.textContent).toBe("Home");
  expect(container.querySelector(activitySection)).toBeNull();
});
