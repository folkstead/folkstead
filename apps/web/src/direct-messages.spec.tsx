import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cannotSendNotice } from "#chat/web";
import { chatDraft, clearChatDrafts } from "#messaging/web";
import { router } from "./router";

vi.mock("better-auth/client", () => ({ createAuthClient: () => ({ signUp: { email: vi.fn() }, sendVerificationEmail: vi.fn(), signOut: vi.fn() }) }));
vi.mock("virtual:folkstead-changelog", () => ({ default: [] }));

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
const streams: FakeStream[] = [];

class FakeStream extends EventTarget {
  constructor(readonly url: string) {
    super();
    streams.push(this);
  }
  close() {}
}

beforeEach(() => {
  clearChatDrafts();
  streams.length = 0;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", FakeStream);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const communityId = "635e6d96-edfa-417a-976d-5e7df718e19f";
const community = {
  id: communityId, slug: "sunday-table", name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone.",
  theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory"], membership: { displayName: "North", role: "member" },
};
const grove = { ...community, id: "f2bc488f-2120-4b20-b00d-cf188761c507", slug: "morning-grove", name: "Morning Grove" };
const viewerId = "c622cd3a-0ef1-46fa-afae-10ca8f16b79a";
const riverId = "405a1877-a1bd-4c1d-8fe4-08e00a97219f";
const sageId = "7c1d2e30-5a64-4b79-8c83-1d2e3f405162";
const conversationId = "11ebc2cf-0cff-417b-94c8-394d56cae67e";
const otherConversationId = "0922a235-86a7-4b9f-8b69-bbd81dc6b17d";
const base = "/api/communities/" + communityId + "/direct-messages";
const conversationBase = base + "/" + conversationId;

function conversation(overrides: Record<string, unknown> = {}) {
  return {
    id: conversationId, otherMember: { membershipId: riverId, displayName: "River" }, lastActivityAt: "2026-12-11T10:00:00.000Z",
    unreadCount: 0, muted: false, blockedByMe: false, canSend: true, sendBlockedReason: null, ...overrides,
  };
}

let nextMessage = 1;
function message(overrides: Record<string, unknown> = {}) {
  const sequence = nextMessage++;
  return {
    id: "00000000-0000-4000-8000-" + String(sequence).padStart(12, "0"), conversationId, sequence, version: 1, body: "Hello from River",
    createdAt: "2026-12-11T10:00:00.000Z", updatedAt: "2026-12-11T10:00:00.000Z", isOwn: false, edited: false, removed: false,
    quote: null, reactionRevision: 0, reactions: [], ...overrides,
  };
}

function page(items: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    items, hasOlder: false, hasNewer: false, changeCursor: 1, feedHead: items.length, viewerMembershipId: viewerId,
    readSequence: items.length, firstUnreadSequence: null, unreadCount: 0, ...overrides,
  };
}

type Call = { method: string; path: string; body: unknown; headers: Headers };
type Responder = (call: Call) => Response | Promise<Response>;
type Reply = Responder | object;
type Routes = Record<string, Reply>;

function isResponder(reply: Reply): reply is Responder {
  return typeof reply === "function";
}

/** Answers `METHOD path` from a table; a value is returned as JSON and a function decides the response. */
function mockApi(routes: Routes) {
  const calls: Call[] = [];
  const defaults: Routes = {
    "GET /api/session": { email: "north@example.test" },
    "GET /api/communities/sunday-table": community,
    "GET /api/communities/morning-grove": grove,
    ["GET " + base + "?limit=50"]: { items: [], nextCursor: null, enabled: true },
    ["GET " + base + "/summary"]: { unread: 0 },
    "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/unread": { announcements: 0, community: 0 },
  };
  const table = new Map<string, Reply>(Object.entries({ ...defaults, ...routes }));
  const fetcher = vi.fn((input: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const call: Call = { method, path: input, body, headers: new Headers(init?.headers) };
    calls.push(call);
    const entry = table.get(method + " " + input) ?? table.get(method + " " + input.split("?")[0]);
    if (entry === undefined) return Promise.resolve(new Response(null, { status: 404 }));
    return Promise.resolve(isResponder(entry) ? entry(call) : Response.json(entry));
  });
  vi.stubGlobal("fetch", fetcher);
  return { calls, table };
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

async function visit(path: string) {
  const app = createRouter({ ...router.options, history: createMemoryHistory({ initialEntries: [path] }) });
  await act(() => Promise.resolve(root.render(<RouterProvider router={app} />)));
  await settle();
  return app;
}

async function interact(action: () => void) {
  await act(() => { action(); return Promise.resolve(); });
  await settle();
}

function button(name: string) {
  return [...container.querySelectorAll("button")].find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name);
}

function requiredButton(name: string) {
  const found = button(name);
  if (!found) throw new Error("Missing button: " + name);
  return found;
}

/** Opens a message's action sheet from its toolbar button and returns the sheet. */
async function openSheet(article: Element | undefined) {
  await interact(() => article?.querySelector<HTMLButtonElement>(".chat-message-toolbar button[aria-label='Message actions']")?.click());
  const sheet = article?.querySelector("dialog[open]");
  if (!sheet) throw new Error("Missing action sheet");
  return sheet;
}

const sheetLabels = (sheet: Element) => [...sheet.querySelectorAll("button")].map((item) => item.getAttribute("aria-label") ?? item.textContent);

function sheetButton(sheet: Element, name: string) {
  const found = [...sheet.querySelectorAll("button")].find((item) => (item.getAttribute("aria-label") ?? item.textContent) === name);
  if (!found) throw new Error("Missing sheet button: " + name);
  return found;
}

async function sheetActions(article: Element | undefined) {
  const sheet = await openSheet(article);
  const labels = sheetLabels(sheet);
  await interact(() => sheetButton(sheet, "Close").click());
  return labels;
}

function write(selector: string, value: string) {
  const input = container.querySelector(selector);
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) throw new Error("Missing field: " + selector);
  const prototype = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const text = () => container.textContent ?? "";
const rail = () => container.querySelector("nav[aria-label='Chat feeds']");
const railLinks = () => [...(rail()?.querySelectorAll("a") ?? [])];
const alerts = () => [...container.querySelectorAll("[role=alert]")].map((alert) => alert.textContent);

const peer = (id: string, displayName: string) => ({ membershipId: id, displayName, photoVersion: null, owner: false, availableToCall: false });
const directory = { viewerMembershipId: viewerId, members: [peer(viewerId, "North"), peer(riverId, "River"), peer(sageId, "Sage")] };

function conversationRoutes(header: Record<string, unknown>, items: unknown[], extra: Routes = {}): Routes {
  return {
    ["GET " + conversationBase]: header,
    ["GET " + conversationBase + "/messages"]: page(items),
    ["GET " + conversationBase + "/read"]: { sequence: items.length },
    ["GET " + conversationBase + "/changes"]: { changes: [], nextCursor: 1, capturedCursor: 1, hasMore: false, feedHead: items.length, resetRequired: false },
    ["GET " + base + "?limit=50"]: { items: [header], nextCursor: null, enabled: true },
    ...extra,
  };
}

describe("the Chat rail and conversation list", () => {
  const listed = [
    conversation({ unreadCount: 3 }),
    conversation({ id: otherConversationId, otherMember: { membershipId: sageId, displayName: null }, muted: true, unreadCount: 2, canSend: false, sendBlockedReason: "unavailable" }),
  ];

  it("lists conversations in the rail with unread counts, a muted indicator, and former members", async () => {
    mockApi({ ["GET " + base + "?limit=50"]: { items: listed, nextCursor: null, enabled: true }, ["GET " + base + "/summary"]: { unread: 3 },
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/messages": page([]),
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/pins": { items: [], nextCursor: null, changeCursor: 0 } });
    await visit("/c/sunday-table/chat");
    expect(railLinks().map((link) => link.getAttribute("aria-label") ?? link.textContent)).toEqual([
      "Community Chat", "Announcements", "Direct Messages, 3 unread", "River3, 3 unread messages", "Former member, muted2, 2 unread messages",
    ]);
    expect(rail()?.querySelector(".chat-dm-group > p")?.textContent).toBe("Direct Messages");
    const [river, former] = [...container.querySelectorAll(".chat-dm-group a")];
    expect(river?.getAttribute("href")).toBe("/c/sunday-table/chat/messages/" + conversationId);
    expect(river?.querySelector(".unread-count")?.textContent).toBe("3");
    expect(former?.querySelector(".chat-dm-muted")?.getAttribute("aria-hidden")).toBe("true");
    expect(former?.querySelector(".sr-only")?.textContent).toBe(", muted");
    expect(container.querySelector("a[aria-label='New message']")?.getAttribute("href")).toBe("/c/sunday-table/chat/messages/new");
    expect(streams.map((stream) => stream.url)).toContain(base + "/events");
  });

  it("shows the list page with an empty-state panel and no feed controls", async () => {
    mockApi({ ["GET " + base + "?limit=50"]: { items: listed, nextCursor: null, enabled: true }, ["GET " + base + "/summary"]: { unread: 3 } });
    await visit("/c/sunday-table/chat/messages");
    expect(container.querySelector(".chat-header h2")?.textContent).toBe("Direct Messages");
    expect(container.querySelector(".chat-dm-choose h3")?.textContent).toBe("Choose a conversation or start a new one.");
    expect([...container.querySelectorAll(".chat-dm-list a")].map((link) => link.getAttribute("href"))).toEqual([
      "/c/sunday-table/chat/messages/" + conversationId, "/c/sunday-table/chat/messages/" + otherConversationId,
    ]);
    expect(rail()?.querySelector(".chat-messages-tab")?.getAttribute("aria-current")).toBe("page");
    expect(container.querySelector(".chat-search-link")).toBeNull();
  });

  it("keeps conversations readable and drops New message when direct messages are off", async () => {
    mockApi({ ["GET " + base + "?limit=50"]: { items: listed, nextCursor: null, enabled: false } });
    await visit("/c/sunday-table/chat/messages");
    expect(container.querySelector("a[aria-label='New message']")).toBeNull();
    expect(container.querySelectorAll(".chat-dm-list a")).toHaveLength(2);
    expect(text()).toContain("Direct messages are turned off in Sunday Table.");
  });

  it("explains an unloadable list and offers a retry", async () => {
    let attempts = 0;
    mockApi({ ["GET " + base + "?limit=50"]: () => ++attempts === 1 ? new Response(null, { status: 500 }) : Response.json({ items: listed, nextCursor: null, enabled: true }) });
    await visit("/c/sunday-table/chat/messages");
    expect(alerts()).toEqual(["We couldn’t load your direct messages."]);
    await interact(() => requiredButton("Try again").click());
    expect(alerts()).toEqual([]);
    expect(container.querySelectorAll(".chat-dm-list a")).toHaveLength(2);
  });
});

describe("starting a conversation", () => {
  it("filters members as you type, excludes the viewer, and opens the conversation they pick", async () => {
    const { calls } = mockApi({
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/members/choices": directory,
      ["POST " + base]: conversation(),
      ...conversationRoutes(conversation(), [message()]),
    });
    const app = await visit("/c/sunday-table/chat/messages/new");
    const names = () => [...container.querySelectorAll(".chat-dm-picker .chat-dm-pick .chat-dm-name")].map((name) => name.textContent);
    expect(container.querySelector(".chat-header h2")?.textContent).toBe("New Message");
    expect(names()).toEqual(["River", "Sage"]);
    const filter = container.querySelector<HTMLInputElement>(".chat-dm-picker input");
    expect(filter?.labels?.[0]?.textContent).toBe("Find a member");
    await interact(() => write(".chat-dm-picker input", "sag"));
    expect(names()).toEqual(["Sage"]);
    await interact(() => write(".chat-dm-picker input", "zzz"));
    expect(container.querySelector(".chat-dm-picker [role=status]")?.textContent).toBe("No members match “zzz”.");
    await interact(() => write(".chat-dm-picker input", "riv"));
    await interact(() => container.querySelector<HTMLButtonElement>(".chat-dm-pick")?.click());
    const open = calls.find((call) => call.method === "POST" && call.path === base);
    expect(open?.body).toEqual({ memberId: riverId });
    expect(open?.headers.get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(app.state.location.pathname).toBe("/c/sunday-table/chat/messages/" + conversationId);
    expect(container.querySelector(".chat-header h2")?.textContent).toBe("River");
  });

  it("marks the chosen row busy while the request is pending, and blocks a second choice", async () => {
    const pending = Promise.withResolvers<Response>();
    const { calls } = mockApi({
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/members/choices": directory,
      ["POST " + base]: () => pending.promise,
    });
    await visit("/c/sunday-table/chat/messages/new");
    const [river, sage] = [...container.querySelectorAll<HTMLButtonElement>(".chat-dm-pick")];
    await interact(() => river?.click());
    const opening = river?.querySelector(".chat-dm-pending [role=status]");
    expect(opening?.textContent).toBe("Opening conversation");
    expect(opening?.querySelector(".sr-only")?.textContent).toBe("Opening conversation");
    expect(sage?.querySelector(".chat-dm-pending")?.childElementCount).toBe(0);
    expect(container.querySelector(".chat-dm-picker")?.getAttribute("aria-busy")).toBe("true");
    await interact(() => sage?.click());
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    await act(() => { pending.resolve(Response.json({ code: "BOOM" }, { status: 500 })); return Promise.resolve(); });
  });

  it("says when the daily limit is reached and keeps the picker", async () => {
    mockApi({
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/members/choices": directory,
      ["POST " + base]: () => Response.json({ code: "DIRECT_CONVERSATION_RATE_LIMITED" }, { status: 429 }),
    });
    const app = await visit("/c/sunday-table/chat/messages/new");
    await interact(() => container.querySelector<HTMLButtonElement>(".chat-dm-pick")?.click());
    expect(alerts()).toEqual(["You’ve started the most new conversations allowed for today. Try again tomorrow."]);
    expect(app.state.location.pathname).toBe("/c/sunday-table/chat/messages/new");
    expect(container.querySelectorAll(".chat-dm-pick")).toHaveLength(2);
  });

  it("refreshes the members when the chosen member is gone", async () => {
    let directoryReads = 0;
    mockApi({
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/members/choices": () => {
        directoryReads++;
        return Response.json(directoryReads === 1 ? directory : { ...directory, members: [peer(viewerId, "North"), peer(sageId, "Sage")] });
      },
      ["POST " + base]: () => Response.json({ code: "MEMBER_NOT_FOUND" }, { status: 404 }),
    });
    await visit("/c/sunday-table/chat/messages/new");
    await interact(() => container.querySelector<HTMLButtonElement>(".chat-dm-pick")?.click());
    expect(alerts()).toEqual(["That member is no longer available."]);
    expect(directoryReads).toBe(2);
    expect([...container.querySelectorAll(".chat-dm-pick .chat-dm-name")].map((name) => name.textContent)).toEqual(["Sage"]);
  });

  it("explains that direct messages are off instead of offering the picker", async () => {
    mockApi({
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/members/choices": directory,
      ["GET " + base + "?limit=50"]: { items: [], nextCursor: null, enabled: false },
    });
    await visit("/c/sunday-table/chat/messages/new");
    expect(text()).toContain("Direct messages are turned off in Sunday Table.");
    expect(container.querySelector(".chat-dm-pick")).toBeNull();
  });

  it("offers Message on another member's profile and opens the conversation", async () => {
    const profile = { displayName: "River", photoVersion: null, isViewer: false, owner: false, availableToCall: false, fields: [], layout: { sections: [] } };
    const { calls } = mockApi({
      ["GET /api/communities/" + communityId + "/members/" + riverId + "/profile"]: profile,
      ["POST " + base]: conversation(),
      ...conversationRoutes(conversation(), []),
    });
    const app = await visit("/c/sunday-table/members/" + riverId);
    await interact(() => requiredButton("Message").click());
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({ memberId: riverId });
    expect(app.state.location.pathname).toBe("/c/sunday-table/chat/messages/" + conversationId);
  });

  it("hides Message on your own profile and when direct messages are off", async () => {
    const profile = { displayName: "River", photoVersion: null, isViewer: false, owner: false, availableToCall: false, fields: [], layout: { sections: [] } };
    mockApi({
      ["GET /api/communities/" + communityId + "/members/" + riverId + "/profile"]: { ...profile, isViewer: true },
    });
    await visit("/c/sunday-table/members/" + riverId);
    expect(button("Message")).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(container);
    mockApi({
      ["GET /api/communities/" + communityId + "/members/" + riverId + "/profile"]: profile,
      ["GET " + base + "?limit=50"]: { items: [], nextCursor: null, enabled: false },
    });
    await visit("/c/sunday-table/members/" + riverId);
    expect(button("Message")).toBeUndefined();
  });
});

describe("a conversation", () => {
  const theirs = () => message({ body: "Hello from River" });
  const mine = () => message({ body: "Hi River", isOwn: true });

  it("sends, quotes, edits, removes, and reacts through the conversation's own endpoints", async () => {
    const received = theirs();
    const sent = mine();
    const reply = message({ body: "Replying", isOwn: true, quote: { messageId: received.id, version: 1, body: "Hello from River", edited: false, unavailable: false } });
    const { calls } = mockApi(conversationRoutes(conversation(), [received, sent], {
      ["POST " + conversationBase + "/messages"]: (call: Call) => Response.json(call.body && typeof call.body === "object" && "quoteMessageId" in call.body ? reply : message({ body: "Plain", isOwn: true })),
      ["PATCH " + conversationBase + "/messages/" + sent.id]: { ...sent, body: "Edited hi", version: 2, edited: true },
      ["PUT " + conversationBase + "/messages/" + received.id + "/reactions"]: { ...received, reactionRevision: 1, reactions: [{ emoji: "like", count: 1, isOwn: true }] },
      ["DELETE " + conversationBase + "/messages/" + sent.id]: { ...sent, body: null, version: 3, removed: true },
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(container.querySelector("textarea")?.getAttribute("placeholder")).toBe("Message River");
    await interact(() => write("textarea", "Plain"));
    await interact(() => requiredButton("Send").click());
    const post = calls.find((call) => call.method === "POST" && call.path === conversationBase + "/messages");
    expect(post?.body).toEqual({ body: "Plain" });
    expect(post?.headers.get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(text()).toContain("Plain");

    const row = (body: string) => [...container.querySelectorAll("article")].find((article) => article.querySelector(".message-text")?.textContent === body);
    const replySheet = await openSheet(row("Hello from River"));
    await interact(() => sheetButton(replySheet, "Reply").click());
    expect(text()).toContain("Replying to River: Hello from River");
    await interact(() => write("textarea", "Replying"));
    await interact(() => requiredButton("Send").click());
    expect(calls.filter((call) => call.method === "POST" && call.path === conversationBase + "/messages")[1]?.body).toEqual({ body: "Replying", quoteMessageId: received.id });
    expect(container.querySelector(".chat-quote a")?.getAttribute("href")).toBe("/c/sunday-table/chat/messages/" + conversationId + "?message=" + received.id);

    const reactionSheet = await openSheet(row("Hello from River"));
    await interact(() => sheetButton(reactionSheet, "Like").click());
    const react = calls.find((call) => call.method === "PUT" && call.path.endsWith("/reactions"));
    expect(react?.path).toBe(conversationBase + "/messages/" + received.id + "/reactions");
    expect(react?.body).toMatchObject({ emoji: "like", active: true });

    const sixSheet = await openSheet(row("Hello from River"));
    expect([...sixSheet.querySelectorAll(".chat-reaction-option")].map((item) => item.getAttribute("aria-label")))
      .toEqual(["Like", "Love", "Laugh", "Celebrate", "Surprised", "Folded hands"]);
    await interact(() => sheetButton(sixSheet, "Folded hands").click());
    expect(calls.filter((call) => call.method === "PUT" && call.path.endsWith("/reactions"))[1]?.body).toMatchObject({ emoji: "folded-hands", active: true });

    const editSheet = await openSheet(row("Hi River"));
    await interact(() => sheetButton(editSheet, "Edit").click());
    await interact(() => write("textarea[maxlength='2000'][required]", "Edited hi"));
    await interact(() => requiredButton("Save changes").click());
    const edit = calls.find((call) => call.method === "PATCH");
    expect(edit?.path).toBe(conversationBase + "/messages/" + sent.id);
    expect(edit?.body).toMatchObject({ body: "Edited hi", expectedVersion: 1 });

    const removeSheet = await openSheet(row("Edited hi"));
    await interact(() => sheetButton(removeSheet, "Remove").click());
    await interact(() => requiredButton("Remove message").click());
    const removal = calls.find((call) => call.method === "DELETE");
    expect(removal?.path).toBe(conversationBase + "/messages/" + sent.id);
    expect(removal?.body).not.toHaveProperty("reason");
    expect(text()).toContain("Message removed");
  });

  it("offers no pins, search, sharing, or owner removal, even to an owner", async () => {
    const owner = { ...community, membership: { displayName: "North", role: "owner" } };
    mockApi({ "GET /api/communities/sunday-table": owner, ...conversationRoutes(conversation(), [theirs(), mine()]) });
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(text()).not.toMatch(/Pinned Messages|Pin message|Share a Meetup|Share a Discussion/);
    expect(container.querySelector("a[aria-label='Search Messages']")).toBeNull();
    expect(button("Chat actions")).toBeUndefined();
    const articles = [...container.querySelectorAll("article")];
    const theirsLabels = await sheetActions(articles[0]);
    expect(theirsLabels).not.toContain("Remove");
    expect(theirsLabels).toContain("Report");
    expect(theirsLabels).not.toContain("Pin message");
    const mineLabels = await sheetActions(articles[1]);
    expect(mineLabels).toContain("Remove");
    expect(mineLabels).not.toContain("Report");
    expect(mineLabels).not.toContain("Pin message");
  });

  it("reports a message through the conversation's endpoints and says only that message is shared", async () => {
    const received = theirs();
    const { calls } = mockApi(conversationRoutes(conversation(), [received], {
      ["GET " + conversationBase + "/messages/" + received.id + "/report-preview"]: { audience: "owners", messageVersion: 1, hasOpenReport: false, evidenceDays: 30, backupDays: 30 },
      ["POST " + conversationBase + "/messages/" + received.id + "/reports"]: { id: "8f1ac8a4-91c3-4fb8-a3c4-3f1a8d6c1a10", feed: "direct", messageId: received.id, status: "open", submittedAt: "2026-12-11T10:00:00.000Z", expiresAt: "2027-01-10T10:00:00.000Z" },
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await openSheet(container.querySelector("article") ?? undefined);
    await interact(() => sheetButton(container.querySelector("dialog[open]") ?? document.body, "Report").click());
    expect(calls.some((call) => call.path === conversationBase + "/messages/" + received.id + "/report-preview")).toBe(true);
    expect(text()).toContain("Only this message is shared, not the rest of the conversation.");
    await interact(() => requiredButton("Send report").click());
    expect(calls.find((call) => call.method === "POST" && call.path.endsWith("/reports"))?.body).toEqual({ expectedMessageVersion: 1 });
    expect(container.querySelector("form[aria-label='Report message']")).toBeNull();
  });

  it("reports a photo-only message as a Photo, not a shared Meetup", async () => {
    const received = message({ body: null, photo: { width: 400, height: 300 } });
    mockApi(conversationRoutes(conversation(), [received], {
      ["GET " + conversationBase + "/messages/" + received.id + "/report-preview"]: { audience: "owners", messageVersion: 1, hasOpenReport: false, evidenceDays: 30, backupDays: 30 },
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => container.querySelector<HTMLButtonElement>("article .chat-message-toolbar button[aria-label='Message actions']")?.click());
    await interact(() => sheetButton(container.querySelector("dialog[open]") ?? document.body, "Report").click());
    const form = container.querySelector("form[aria-label='Report message']");
    expect(form?.textContent).toContain("Photo");
    expect(form?.textContent).not.toContain("Shared a Meetup");
  });

  it("shows the same cannot-send notice whether the other member left or blocked the viewer", async () => {
    const copies: string[] = [];
    for (const header of [
      conversation({ otherMember: { membershipId: riverId, displayName: null }, canSend: false, sendBlockedReason: "unavailable" }),
      conversation({ canSend: false, sendBlockedReason: "unavailable", blockedByMe: false }),
    ]) {
      mockApi(conversationRoutes(header, [theirs(), mine()]));
      await visit("/c/sunday-table/chat/messages/" + conversationId);
      expect(container.querySelector("textarea")).toBeNull();
      expect(text()).toContain("Hi River");
      expect(container.querySelector(".chat-dm-notice")?.textContent).toBe(cannotSendNotice);
      expect(text()).not.toMatch(/block/i);
      expect(button("Unblock")).toBeUndefined();
      copies.push(container.querySelector(".chat-dm-notice")?.textContent ?? "");
      act(() => root.unmount());
      root = createRoot(container);
    }
    expect(copies[0]).toBe(copies[1]);
    expect(copies[0]).toBe("You can’t send messages in this conversation.");
  });

  it("tells the member they blocked the other member and offers Unblock", async () => {
    const blocked = conversation({ canSend: false, sendBlockedReason: "unavailable", blockedByMe: true });
    const { calls } = mockApi(conversationRoutes(blocked, [theirs()], { ["DELETE " + conversationBase + "/block"]: conversation() }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(container.querySelector(".chat-dm-notice p")?.textContent).toBe("You blocked River.");
    expect(container.querySelector("textarea")).toBeNull();
    await interact(() => requiredButton("Unblock").click());
    expect(calls.some((call) => call.method === "DELETE" && call.path === conversationBase + "/block")).toBe(true);
    expect(container.querySelector("textarea")).not.toBeNull();
    expect(container.querySelector(".chat-dm-notice")).toBeNull();
  });

  it("says direct messages are off, keeps history readable, and still lets the member remove their own message", async () => {
    const off = conversation({ canSend: false, sendBlockedReason: "disabled" });
    mockApi(conversationRoutes(off, [theirs(), mine()], { ["GET " + base + "?limit=50"]: { items: [off], nextCursor: null, enabled: false } }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(container.querySelector(".chat-dm-notice")?.textContent).toBe("Direct messages are turned off in Sunday Table.");
    expect(container.querySelector("textarea")).toBeNull();
    expect(text()).toContain("Hello from River");
    const articles = [...container.querySelectorAll("article")];
    const labels = [await sheetActions(articles[0]), await sheetActions(articles[1])];
    expect(labels[0]).toContain("Report");
    expect(labels[1]).toContain("Remove");
    expect(labels.flat()).not.toContain("Reply");
    expect(labels.flat()).not.toContain("Edit");
    expect(labels.flat()).not.toContain("Like");
    expect(container.querySelector("button[aria-label='Add reaction']")).toBeNull();
  });

  it("confirms before blocking, then blocks and shows the blocked notice", async () => {
    const { calls } = mockApi(conversationRoutes(conversation(), [theirs()], {
      ["PUT " + conversationBase + "/block"]: conversation({ canSend: false, sendBlockedReason: "unavailable", blockedByMe: true }),
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    const actions = requiredButton("Conversation actions");
    await interact(() => actions.click());
    expect(actions.getAttribute("aria-expanded")).toBe("true");
    await interact(() => requiredButton("Block").click());
    const confirm = container.querySelector(".chat-dm-confirm");
    expect(confirm?.getAttribute("role")).toBe("group");
    expect(confirm?.querySelector("p")?.textContent).toBe(
      "Block River? Neither of you will be able to send messages here. River won’t be told. Their posts in Community Chat and Announcements stay visible.");
    expect(document.activeElement).toBe(confirm);
    expect(calls.some((call) => call.method === "PUT")).toBe(false);
    await interact(() => requiredButton("Cancel").click());
    expect(container.querySelector(".chat-dm-confirm")).toBeNull();
    expect(document.activeElement).toBe(actions);
    await interact(() => actions.click());
    await interact(() => requiredButton("Block").click());
    await interact(() => container.querySelector<HTMLButtonElement>(".chat-dm-confirm .button--danger")?.click());
    expect(calls.some((call) => call.method === "PUT" && call.path === conversationBase + "/block")).toBe(true);
    expect(container.querySelector(".chat-dm-notice p")?.textContent).toBe("You blocked River.");
    expect(container.querySelector(".chat-dm-confirm")).toBeNull();
  });

  it("mutes and unmutes privately with a transient confirmation", async () => {
    const { calls } = mockApi(conversationRoutes(conversation(), [theirs()], {
      ["PUT " + conversationBase + "/mute"]: conversation({ muted: true }),
      ["DELETE " + conversationBase + "/mute"]: conversation(),
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => requiredButton("Conversation actions").click());
    await interact(() => requiredButton("Mute").click());
    expect(calls.some((call) => call.method === "PUT" && call.path === conversationBase + "/mute")).toBe(true);
    expect(container.querySelector(".toast")?.textContent).toBe("Conversation muted.");
    await interact(() => requiredButton("Conversation actions").click());
    expect(button("Unmute")).toBeDefined();
    await interact(() => requiredButton("Unmute").click());
    expect(calls.some((call) => call.method === "DELETE" && call.path === conversationBase + "/mute")).toBe(true);
    expect(container.querySelector(".toast")?.textContent).toBe("Conversation unmuted.");
  });

  it("keeps the draft, refreshes the header, and shows the notice when a send is refused", async () => {
    let header = conversation();
    mockApi(conversationRoutes(conversation(), [theirs()], {
      ["GET " + conversationBase]: () => Response.json(header),
      ["POST " + conversationBase + "/messages"]: () => {
        header = conversation({ canSend: false, sendBlockedReason: "unavailable" });
        return Response.json({ code: "DIRECT_CONVERSATION_UNAVAILABLE" }, { status: 409 });
      },
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => write("textarea", "Are you there?"));
    await interact(() => requiredButton("Send").click());
    expect(container.querySelector(".chat-dm-notice")?.textContent).toBe(cannotSendNotice);
    expect(text()).not.toContain("Failed to send");
    expect(chatDraft(communityId + ":" + viewerId + ":direct:" + conversationId)).toBe("Are you there?");
    header = conversation();
    await interact(() => streams[0]?.dispatchEvent(new MessageEvent("wakeup", { data: JSON.stringify({ head: 2, conversationId }) })));
    expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Are you there?");
  });

  it("gives the standard unavailable page for a conversation the viewer cannot open", async () => {
    mockApi({ ["GET " + conversationBase]: () => Response.json({ code: "DIRECT_CONVERSATION_NOT_FOUND" }, { status: 404 }),
      ["GET " + conversationBase + "/messages"]: () => Response.json({ code: "DIRECT_CONVERSATION_NOT_FOUND" }, { status: 404 }) });
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
    act(() => root.unmount());
    root = createRoot(container);
    const { calls } = mockApi({});
    await visit("/c/sunday-table/chat/messages/not-an-id");
    expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
    expect(calls.some((call) => call.path.includes("not-an-id"))).toBe(false);
  });

  it("opens a permalink in context with a way back to the live conversation", async () => {
    const target = theirs();
    const { calls } = mockApi(conversationRoutes(conversation(), [target]));
    await visit("/c/sunday-table/chat/messages/" + conversationId + "?message=" + target.id);
    expect(calls.some((call) => call.path === conversationBase + "/messages?around=" + target.id)).toBe(true);
    expect(container.querySelector("[data-testid=chat-context] a")?.getAttribute("href")).toBe("/c/sunday-table/chat/messages/" + conversationId);
    expect(container.querySelector("textarea")).toBeNull();
  });

  it("applies a live reply that arrives on the member's direct-message stream", async () => {
    const received = theirs();
    const arrival = message({ body: "Live from River" });
    let live = false;
    mockApi(conversationRoutes(conversation(), [received], {
      ["GET " + conversationBase + "/changes"]: () => Response.json({
        changes: live ? [{ cursor: 2, kind: "created", message: arrival }] : [], nextCursor: live ? 2 : 1, capturedCursor: live ? 2 : 1, hasMore: false, feedHead: 2, resetRequired: false,
      }),
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    live = true;
    await interact(() => streams[0]?.dispatchEvent(new MessageEvent("wakeup", { data: JSON.stringify({ head: 2, conversationId }) })));
    expect(text()).toContain("Live from River");
  });

  it("keeps each conversation's draft apart and clears it when the community changes", async () => {
    mockApi({
      ...conversationRoutes(conversation(), [theirs()]),
      ["GET /api/communities/" + grove.id + "/chat/community/messages"]: page([]),
      ["GET /api/communities/" + grove.id + "/chat/community/pins"]: { items: [], nextCursor: null, changeCursor: 0 },
    });
    const app = await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => write("textarea", "Not sent yet"));
    const key = communityId + ":" + viewerId + ":direct:" + conversationId;
    expect(chatDraft(key)).toBe("Not sent yet");
    expect(chatDraft(communityId + ":" + viewerId + ":community")).toBe("");
    await interact(() => { void app.navigate({ to: "/c/$slug/chat", params: { slug: "morning-grove" } }); });
    expect(chatDraft(key)).toBe("");
  });
});

describe("photos in a conversation", () => {
  const photoId = "5f0f6d0e-2c5f-4a7c-9e4e-0a1b2c3d4e5f";
  const withPhotos = (items: unknown[], extra: Routes = {}) => ({
    ...conversationRoutes(conversation(), items, extra),
    ["GET " + conversationBase + "/messages"]: page(items, { photosEnabled: true }),
  });
  const choose = (file: File) => {
    const input = container.querySelector<HTMLInputElement>("input[type=file]");
    if (!input) throw new Error("Missing file input");
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    return interact(() => input.dispatchEvent(new Event("change", { bubbles: true })));
  };

  it("offers only Add a photo, uploads it to the conversation, and sends the message with its photo", async () => {
    const sent = message({ body: "Look", isOwn: true, photo: { width: 400, height: 300 } });
    const { calls } = mockApi(withPhotos([], {
      ["POST " + conversationBase + "/photos"]: () => Response.json({ id: photoId, width: 400, height: 300 }, { status: 201 }),
      ["POST " + conversationBase + "/messages"]: sent,
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => requiredButton("Chat actions").click());
    expect([...container.querySelectorAll(".chat-composer-menu > *")].map((entry) => entry.textContent)).toEqual(["Add a photo"]);
    await interact(() => requiredButton("Add a photo").click());
    await choose(new File([new Uint8Array(8)], "IMG_0001.jpg", { type: "image/jpeg" }));
    expect(container.querySelector(".chat-photo-draft")?.textContent).toContain("Remove photo");
    await interact(() => write("textarea", "Look"));
    await interact(() => requiredButton("Send").click());
    const upload = calls.find((call) => call.path === conversationBase + "/photos");
    expect(upload?.method).toBe("POST");
    expect(upload?.headers.get("content-type")).toBe("image/jpeg");
    expect(upload?.headers.get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls.find((call) => call.path === conversationBase + "/messages" && call.method === "POST")?.body).toEqual({ body: "Look", photoId });
    expect(container.querySelector("button.chat-photo img")?.getAttribute("src")).toBe(conversationBase + "/messages/" + sent.id + "/photo");
  });

  it("offers no photo action when the server says the viewer may not add a photo here", async () => {
    mockApi(conversationRoutes(conversation(), []));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(button("Chat actions")).toBeUndefined();
    expect(container.querySelector("input[type=file]")).toBeNull();
  });

  it("explains that photos are off when the owner turned them off after the page loaded", async () => {
    mockApi(withPhotos([], { ["POST " + conversationBase + "/photos"]: () => Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 403 }) }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => requiredButton("Chat actions").click());
    await interact(() => requiredButton("Add a photo").click());
    await choose(new File([new Uint8Array(8)], "IMG_0001.jpg", { type: "image/jpeg" }));
    await interact(() => write("textarea", "Look"));
    await interact(() => requiredButton("Send").click());
    expect(alerts()).toContain("Photos are turned off in direct messages.");
    expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Look");
    expect(button("Chat actions")).toBeUndefined();
  });

  it.each(["DIRECT_CONVERSATION_UNAVAILABLE", "DIRECT_MESSAGES_DISABLED"])("returns the caption and the photo to the composer when the send is refused with %s", async (code) => {
    mockApi(withPhotos([], {
      ["POST " + conversationBase + "/photos"]: () => Response.json({ id: photoId, width: 400, height: 300 }, { status: 201 }),
      ["POST " + conversationBase + "/messages"]: () => Response.json({ code }, { status: 403 }),
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => requiredButton("Chat actions").click());
    await interact(() => requiredButton("Add a photo").click());
    await choose(new File([new Uint8Array(8)], "IMG_0001.jpg", { type: "image/jpeg" }));
    await interact(() => write("textarea", "Look"));
    await interact(() => requiredButton("Send").click());
    expect(container.querySelector(".chat-outbound")).toBeNull();
    expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Look");
    expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
    expect(button("Remove photo")).toBeDefined();
  });

  it("shows a received photo, opens it full size with Save, and quotes it as Photo", async () => {
    const received = message({ body: null, photo: { width: 400, height: 300 } });
    mockApi(withPhotos([received]));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    const photo = container.querySelector<HTMLButtonElement>("button.chat-photo");
    expect(photo?.getAttribute("aria-label")).toBe("Photo from River. Open full size");
    expect(photo?.querySelector("img")?.getAttribute("src")).toBe(conversationBase + "/messages/" + received.id + "/photo");
    await interact(() => photo?.click());
    const viewer = container.querySelector("dialog.chat-photo-viewer");
    expect(viewer?.querySelector("a[download]")?.getAttribute("href")).toBe(conversationBase + "/messages/" + received.id + "/photo");
    await interact(() => [...(viewer?.querySelectorAll("button") ?? [])].find((item) => item.textContent === "Close")?.click());
    expect(container.querySelector("dialog.chat-photo-viewer")).toBeNull();
    const sheet = await openSheet(container.querySelector("article") ?? undefined);
    await interact(() => sheetButton(sheet, "Reply").click());
    expect(text()).toContain("Replying to River: Photo");
  });
});

describe("unread on the Chat navigation item", () => {
  it("adds unread direct messages to the shared-feed unread count", async () => {
    mockApi({
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/unread": { announcements: 1, community: 1 },
      ["GET " + base + "/summary"]: { unread: 3 },
    });
    await visit("/c/sunday-table/home");
    const chat = container.querySelector<HTMLAnchorElement>("nav[aria-label='Community'] a[href='/c/sunday-table/chat']");
    expect(chat?.querySelector(".unread-count")?.textContent).toBe("5");
    expect(chat?.querySelector(".unread-count")?.getAttribute("aria-hidden")).toBe("true");
    expect(document.getElementById(chat?.getAttribute("aria-describedby") ?? "")?.textContent).toBe("5 unread in Chat");
    expect(chat?.textContent).toBe("Chat5");
    expect(container.querySelector("nav[aria-label='Community mobile'] a[href='/c/sunday-table/chat'] .unread-count")?.textContent).toBe("5");
  });

  it("shows no badge at zero and recounts when a wakeup reports a new direct message", async () => {
    let unread = 0;
    mockApi({
      ["GET " + base + "/summary"]: () => Response.json({ unread }),
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/messages": page([]),
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/pins": { items: [], nextCursor: null, changeCursor: 0 },
    });
    await visit("/c/sunday-table/chat");
    expect(container.querySelector("nav[aria-label='Community'] .unread-count")).toBeNull();
    unread = 2;
    await interact(() => streams.find((stream) => stream.url === base + "/events")?.dispatchEvent(new MessageEvent("wakeup", { data: JSON.stringify({ head: 1, conversationId }) })));
    expect(container.querySelector("nav[aria-label='Community'] .unread-count")?.textContent).toBe("2");
    expect(container.querySelector(".chat-messages-tab .unread-count")?.textContent).toBe("2");
  });

  it("opens no direct-message stream away from Chat", async () => {
    mockApi({});
    await visit("/c/sunday-table/home");
    // The community frame keeps only the Chat sound stream.
    expect(streams.map((stream) => stream.url)).toEqual([base.replace("/direct-messages", "") + "/chat-arrivals"]);
  });
});

describe("the Direct Messages setting", () => {
  const settings = "/api/communities/" + communityId + "/settings/direct-messages";
  const owner = { ...community, membership: { displayName: "North", role: "owner" } };
  const privacy = {
    "GET /api/communities/sunday-table": owner,
    ["GET /api/communities/" + communityId + "/settings/chat-history"]: { chatHistory: "all" },
    ["GET /api/communities/" + communityId + "/settings/chat-photos"]: { chatPhotos: "on" },
    ["GET /api/communities/" + communityId + "/settings/direct-message-photos"]: { directMessagePhotos: "on" },
    ["GET /api/communities/" + communityId + "/settings/discussion-photos"]: { discussionPhotos: "on" },
  };

  it("shows a labelled On and Off choice with what it means, and saves it with a toast", async () => {
    const { calls } = mockApi({ ...privacy, ["GET " + settings]: { directMessages: "on" }, ["PATCH " + settings]: { directMessages: "off" } });
    await visit("/c/sunday-table/admin/privacy-and-access");
    const group = [...container.querySelectorAll("fieldset")].find((item) => item.querySelector("legend")?.textContent === "Direct messages");
    expect([...(group?.querySelectorAll("label") ?? [])].map((label) => label.textContent?.trim())).toEqual(["On", "Off"]);
    expect(group?.querySelector<HTMLInputElement>("input[value=on]")?.checked).toBe(true);
    expect(container.querySelector("form[aria-labelledby=direct-messages-heading] .hint")?.textContent).toBe(
      "When off, members can’t start conversations or send direct messages. Existing conversations stay readable. You can’t see who messages whom.");
    await interact(() => group?.querySelector<HTMLInputElement>("input[value=off]")?.click());
    await interact(() => container.querySelector("form[aria-labelledby=direct-messages-heading] button[type=submit]")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ directMessages: "off", expectedDirectMessages: "on" });
    expect(container.querySelector(".toast")?.textContent).toBe("Direct messages setting saved.");
  });

  it("keeps the choice and offers a reload when the setting changed first", async () => {
    mockApi({ ...privacy, ["GET " + settings]: { directMessages: "on" }, ["PATCH " + settings]: () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 }) });
    await visit("/c/sunday-table/admin/privacy-and-access");
    await interact(() => container.querySelector<HTMLInputElement>("input[name=directMessages][value=off]")?.click());
    await interact(() => container.querySelector("form[aria-labelledby=direct-messages-heading] button[type=submit]")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(alerts().join()).toContain("These settings changed while you were editing.");
    expect(container.querySelector<HTMLInputElement>("input[name=directMessages][value=off]")?.checked).toBe(true);
    expect(button("Discard draft and reload")).toBeDefined();
  });
});

describe("the Photos in Community Chat setting", () => {
  const settings = "/api/communities/" + communityId + "/settings/chat-photos";
  const owner = { ...community, membership: { displayName: "North", role: "owner" } };
  const privacy = {
    "GET /api/communities/sunday-table": owner,
    ["GET /api/communities/" + communityId + "/settings/chat-history"]: { chatHistory: "all" },
    ["GET /api/communities/" + communityId + "/settings/direct-messages"]: { directMessages: "on" },
    ["GET /api/communities/" + communityId + "/settings/direct-message-photos"]: { directMessagePhotos: "on" },
    ["GET /api/communities/" + communityId + "/settings/discussion-photos"]: { discussionPhotos: "on" },
  };

  it("shows a labelled On and Off choice, and saves it with the version it started from", async () => {
    const { calls } = mockApi({ ...privacy, ["GET " + settings]: { chatPhotos: "on" }, ["PATCH " + settings]: { chatPhotos: "off" } });
    await visit("/c/sunday-table/admin/privacy-and-access");
    const group = [...container.querySelectorAll("fieldset")].find((item) => item.querySelector("legend")?.textContent === "Photos in Community Chat");
    expect([...(group?.querySelectorAll("label") ?? [])].map((label) => label.textContent?.trim())).toEqual(["On", "Off"]);
    expect(group?.querySelector<HTMLInputElement>("input[value=on]")?.checked).toBe(true);
    expect(container.querySelector("form[aria-labelledby=chat-photos-heading] .hint")?.textContent).toContain("Photos already in Community Chat stay visible");
    await interact(() => group?.querySelector<HTMLInputElement>("input[value=off]")?.click());
    await interact(() => container.querySelector("form[aria-labelledby=chat-photos-heading] button[type=submit]")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ chatPhotos: "off", expectedChatPhotos: "on" });
    expect(container.querySelector(".toast")?.textContent).toBe("Photos setting saved.");
  });
});

describe.each([
  {
    title: "Photos in Direct Messages", route: "direct-message-photos", field: "directMessagePhotos", heading: "direct-message-photos-heading",
    hint: "When off, members can’t send new photos in direct messages. Photos already sent stay visible, and removing a message removes its photo.",
  },
  {
    title: "Photos in Discussions", route: "discussion-photos", field: "discussionPhotos", heading: "discussion-photos-heading",
    hint: "When off, members can’t add new photos to Discussions. Photos already posted stay visible.",
  },
])("the $title setting", ({ title, route, field, heading, hint }) => {
  const settings = "/api/communities/" + communityId + "/settings/" + route;
  const owner = { ...community, membership: { displayName: "North", role: "owner" } };
  const privacy = {
    "GET /api/communities/sunday-table": owner,
    ["GET /api/communities/" + communityId + "/settings/chat-history"]: { chatHistory: "all" },
    ["GET /api/communities/" + communityId + "/settings/direct-messages"]: { directMessages: "on" },
    ["GET /api/communities/" + communityId + "/settings/chat-photos"]: { chatPhotos: "on" },
    ["GET /api/communities/" + communityId + "/settings/direct-message-photos"]: { directMessagePhotos: "on" },
    ["GET /api/communities/" + communityId + "/settings/discussion-photos"]: { discussionPhotos: "on" },
  };

  it("shows a labelled On and Off choice, and saves it with the version it started from", async () => {
    const { calls } = mockApi({ ...privacy, ["GET " + settings]: { [field]: "on" }, ["PATCH " + settings]: { [field]: "off" } });
    await visit("/c/sunday-table/admin/privacy-and-access");
    const group = [...container.querySelectorAll("fieldset")].find((item) => item.querySelector("legend")?.textContent === title);
    expect([...(group?.querySelectorAll("label") ?? [])].map((label) => label.textContent?.trim())).toEqual(["On", "Off"]);
    expect(group?.querySelector<HTMLInputElement>("input[value=on]")?.checked).toBe(true);
    expect(container.querySelector("form[aria-labelledby=" + heading + "] .hint")?.textContent).toBe(hint);
    await interact(() => group?.querySelector<HTMLInputElement>("input[value=off]")?.click());
    await interact(() => container.querySelector("form[aria-labelledby=" + heading + "] button[type=submit]")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ [field]: "off", ["expected" + field.charAt(0).toUpperCase() + field.slice(1)]: "on" });
    expect(container.querySelector(".toast")?.textContent).toBe("Photos setting saved.");
  });

  it("shows the switch Off when the community turned photos off there", async () => {
    mockApi({ ...privacy, ["GET " + settings]: { [field]: "off" } });
    await visit("/c/sunday-table/admin/privacy-and-access");
    const group = [...container.querySelectorAll("fieldset")].find((item) => item.querySelector("legend")?.textContent === title);
    expect(group?.querySelector<HTMLInputElement>("input[value=off]")?.checked).toBe(true);
  });
});

describe("sign-in return destinations", () => {
  const destination = () => new URL(container.querySelector('a[href^="/sign-up"]')?.getAttribute("href") ?? "", location.origin).searchParams.get("next");
  const uuid = "0922a235-86a7-4b9f-8b69-bbd81dc6b17d";

  it("returns to the conversation list, picker, and a conversation, and only to well-formed ones", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))));
    const accepted = [
      "/c/sunday-table/chat/messages", "/c/sunday-table/chat/messages/new", "/c/sunday-table/chat/messages/" + conversationId,
      "/c/sunday-table/chat/messages/" + conversationId + "?message=" + uuid,
    ];
    for (const path of accepted) {
      act(() => root.unmount());
      root = createRoot(container);
      await visit(path);
      expect(destination()).toBe(path);
    }
    for (const rejected of [
      "/c/sunday-table/chat/messages/not-an-id", "/c/sunday-table/chat/messages/new?message=" + uuid,
    ]) {
      act(() => root.unmount());
      root = createRoot(container);
      await visit(rejected);
      expect(destination()).toBeNull();
    }
    // A malformed message link is dropped, and the conversation itself is kept.
    act(() => root.unmount());
    root = createRoot(container);
    await visit("/c/sunday-table/chat/messages/" + conversationId + "?message=nope");
    expect(destination()).toBe("/c/sunday-table/chat/messages/" + conversationId);
  });
});
