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
  theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos"], membership: { displayName: "North", role: "member" },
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

/** An upload that answers from the stubbed `fetch`, as every other request does. */
class UploadRequest {
  upload: { onprogress?: () => void } = {};
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  onloadend?: () => void;
  status = 0;
  responseText = "";
  private address = { method: "GET", url: "" };
  private readonly headers = new Headers();
  open(method: string, url: string) { this.address = { method, url }; }
  setRequestHeader(name: string, value: string) { this.headers.set(name, value); }
  getAllResponseHeaders() { return ""; }
  abort() { this.onabort?.(); }
  send(body: File) {
    void fetch(this.address.url, { method: this.address.method, headers: this.headers, body }).then(async (response) => {
      this.responseText = await response.text();
      this.status = response.status;
      this.onload?.();
    }, () => this.onerror?.()).finally(() => this.onloadend?.());
  }
}

type Call = { method: string; path: string; body: unknown; headers: Headers; signal: AbortSignal | null | undefined };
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
    "GET /api/session": { id: "north", email: "north@example.test" },
    "GET /api/communities/sunday-table": community,
    "GET /api/communities/morning-grove": grove,
    ["GET " + base + "?limit=50"]: { items: [], nextCursor: null },
    ["GET " + base + "/summary"]: { unread: 0 },
    "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/unread": { announcements: 0, community: 0 },
  };
  const table = new Map<string, Reply>(Object.entries({ ...defaults, ...routes }));
  const fetcher = vi.fn((input: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const call: Call = { method, path: input, body, headers: new Headers(init?.headers), signal: init?.signal };
    calls.push(call);
    const entry = table.get(method + " " + input) ?? table.get(method + " " + input.split("?")[0]);
    if (entry === undefined) return Promise.resolve(new Response(null, { status: 404 }));
    return Promise.resolve(isResponder(entry) ? entry(call) : Response.json(entry));
  });
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("XMLHttpRequest", UploadRequest);
  return { calls, table };
}

const settle = () => act(async () => { await (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(20) : new Promise((resolve) => setTimeout(resolve, 20))); });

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

const peer = (id: string, displayName: string) => ({ membershipId: id, displayName, photoVersion: null, owner: false, badges: [] });
const directory = { viewerMembershipId: viewerId, members: [peer(viewerId, "North"), peer(riverId, "River"), peer(sageId, "Sage")] };

function conversationRoutes(header: Record<string, unknown>, items: unknown[], extra: Routes = {}): Routes {
  return {
    ["GET " + conversationBase]: header,
    ["GET " + conversationBase + "/messages"]: page(items),
    ["GET " + conversationBase + "/read"]: { sequence: items.length },
    ["GET " + conversationBase + "/changes"]: { changes: [], nextCursor: 1, capturedCursor: 1, hasMore: false, feedHead: items.length, resetRequired: false },
    ["GET " + base + "?limit=50"]: { items: [header], nextCursor: null },
    ...extra,
  };
}

describe("the Chat rail and conversation list", () => {
  const listed = [
    conversation({ unreadCount: 3 }),
    conversation({ id: otherConversationId, otherMember: { membershipId: sageId, displayName: null }, muted: true, unreadCount: 2, canSend: false, sendBlockedReason: "unavailable" }),
  ];

  it("lists conversations in the rail with unread counts, a muted indicator, and former members", async () => {
    mockApi({ ["GET " + base + "?limit=50"]: { items: listed, nextCursor: null }, ["GET " + base + "/summary"]: { unread: 3 },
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
    mockApi({ ["GET " + base + "?limit=50"]: { items: listed, nextCursor: null }, ["GET " + base + "/summary"]: { unread: 3 } });
    await visit("/c/sunday-table/chat/messages");
    expect(container.querySelector(".chat-header h2")?.textContent).toBe("Direct Messages");
    expect(container.querySelector(".chat-dm-choose h3")?.textContent).toBe("Choose a conversation or start a new one.");
    expect([...container.querySelectorAll(".chat-dm-list a")].map((link) => link.getAttribute("href"))).toEqual([
      "/c/sunday-table/chat/messages/" + conversationId, "/c/sunday-table/chat/messages/" + otherConversationId,
    ]);
    expect(rail()?.querySelector(".chat-messages-tab")?.getAttribute("aria-current")).toBe("page");
    expect(container.querySelector(".chat-search-link")).toBeNull();
  });

  it("shows the last line of each conversation, when, and whether it is unread or muted", async () => {
    const at = new Date(Date.now() - 5 * 60_000).toISOString();
    const last = [
      { kind: "text", isOwn: false, text: "Can you bring the spare drum?" }, { kind: "text", isOwn: true, text: "Thanks, see you there." },
      { kind: "photo", isOwn: true }, { kind: "poll", isOwn: false }, { kind: "photo-unavailable", isOwn: false }, { kind: "removed", isOwn: true }, undefined,
    ];
    mockApi({ ["GET " + base + "?limit=50"]: { nextCursor: null, items: last.map((lastMessage, index) => conversation({
      id: conversationId.slice(0, -1) + String(index), lastActivityAt: at, unreadCount: index === 0 ? 1 : 0, muted: index === 1, ...(lastMessage ? { lastMessage } : {}),
    })) } });
    await visit("/c/sunday-table/chat/messages");
    const rows = [...container.querySelectorAll(".chat-dm-list a")];
    expect(rows.map((row) => row.querySelector(".chat-dm-last")?.firstChild?.textContent)).toEqual([
      "Can you bring the spare drum?", "You: Thanks, see you there.", "You: Photo", "Poll", "This photo is no longer available.", "Message removed", "No messages yet",
    ]);
    expect(rows[0]?.textContent).toMatch(/^RRiver\. Can you bring the spare drum\?\. [45] min ago1, 1 unread message$/);
    expect(rows[1]?.querySelector(".chat-dm-status")?.textContent).toBe(", muted");
    expect(rows[0]?.querySelector("time")?.getAttribute("datetime")).toBe(at);
    // The rail beside an open conversation stays names only.
    expect(rail()?.textContent).not.toContain("spare drum");
  });

  it("explains an unloadable list and offers a retry", async () => {
    let attempts = 0;
    mockApi({ ["GET " + base + "?limit=50"]: () => ++attempts === 1 ? new Response(null, { status: 500 }) : Response.json({ items: listed, nextCursor: null }) });
    await visit("/c/sunday-table/chat/messages");
    expect(container.querySelector(".chat-dm-list [role=alert]")?.textContent).toBe("We couldn’t load your direct messages.");
    await interact(() => container.querySelector<HTMLButtonElement>(".chat-dm-list button")?.click());
    expect(alerts()).toEqual([]);
    expect(container.querySelectorAll(".chat-dm-list a")).toHaveLength(2);
  });

  it("offers the retry in the rail beside Community Chat, and the way to it on phones", async () => {
    let attempts = 0;
    mockApi({ ["GET " + base + "?limit=50"]: () => ++attempts === 1 ? new Response(null, { status: 500 }) : Response.json({ items: listed, nextCursor: null }),
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/messages": page([]),
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/pins": { items: [], nextCursor: null, changeCursor: 0 } });
    await visit("/c/sunday-table/chat");
    // Phones hide the group and show the tab, which opens the page with the retry.
    expect(rail()?.querySelector(".chat-messages-tab")?.getAttribute("href")).toBe("/c/sunday-table/chat/messages");
    expect(rail()?.querySelector(".chat-dm-group [role=alert]")?.textContent).toBe("We couldn’t load your direct messages.");
    expect(rail()?.textContent).not.toContain("No conversations yet.");
    await interact(() => requiredButton("Try again").click());
    expect(alerts()).toEqual([]);
    expect(rail()?.querySelectorAll(".chat-dm-group a")).toHaveLength(2);
  });

  describe("while a request for the list hangs", () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    const deadline = 30_000;
    const pass = (time: number) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
    const rows = () => container.querySelectorAll(".chat-dm-list a").length;
    /** Opens the list while the first `count` requests for it, or for its unread total, get no answer. */
    async function openHanging(count: number, part: "?limit=50" | "/summary" = "?limit=50") {
      const hanging = { count };
      const { calls } = mockApi({ ["GET " + base + part]: ({ signal }: Call) => {
        if (hanging.count === 0) return Response.json(part === "/summary" ? { unread: 3 } : { items: listed, nextCursor: null });
        hanging.count--;
        return new Promise((_resolve, reject) => { signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))); });
      }, ...(part === "/summary" ? { ["GET " + base + "?limit=50"]: { items: listed, nextCursor: null } } : { ["GET " + base + "/summary"]: { unread: 3 } }) });
      await visit("/c/sunday-table/chat/messages");
      return { hanging, asked: () => calls.filter((call) => call.path === base + part).length };
    }

    it.each([{ place: "the page, as phones show it", within: ".chat-dm-list" }, { place: "the rail, as wide screens show it", within: ".chat-dm-group" }])("offers the retry in $place, and shows that it is trying again", async ({ within }) => {
      await openHanging(2);
      const retry = () => container.querySelector<HTMLButtonElement>(within + " button");
      const error = () => container.querySelector(within + " [role=alert]")?.textContent;
      expect(container.querySelector(".chat-dm-list")?.getAttribute("aria-busy")).toBe("true");
      await pass(deadline);
      expect(error()).toBe("We couldn’t load your direct messages.");
      expect(retry()?.textContent).toBe("Try again");
      retry()?.focus();
      await interact(() => retry()?.click());
      expect(retry()?.getAttribute("aria-busy")).toBe("true");
      await pass(deadline);
      expect(error()).toBe("We couldn’t load your direct messages.");
      expect(retry()?.getAttribute("aria-busy")).toBeNull();
      expect(document.activeElement).toBe(retry());
      await interact(() => retry()?.click());
      expect(alerts()).toEqual([]);
      expect(rows()).toBe(2);
      expect(rail()?.querySelector(".chat-messages-tab")?.getAttribute("aria-label")).toBe("Direct Messages, 3 unread");
    });

    it("asks at once when the member presses it during a try that hangs, and only once", async () => {
      const { hanging, asked } = await openHanging(2);
      await interact(() => window.dispatchEvent(new Event("focus")));
      await pass(deadline);
      // The focus asked for this second try.
      expect(asked()).toBe(2);
      expect(alerts()).toContain("We couldn’t load your direct messages.");
      hanging.count = 1;
      await interact(() => requiredButton("Try again").click());
      await interact(() => requiredButton("Try again").click());
      expect(asked()).toBe(3);
      await interact(() => window.dispatchEvent(new Event("online")));
      expect(asked()).toBe(4);
      expect(alerts()).toEqual([]);
      expect(rows()).toBe(2);
    });

    it("keeps the list and the navigation badge until the unread total answers again", async () => {
      const { hanging } = await openHanging(0, "/summary");
      const badge = () => container.querySelector("nav[aria-label='Community'] .unread-count")?.textContent;
      expect([rows(), badge()]).toEqual([2, "3"]);
      hanging.count = 1;
      await interact(() => streams.find((stream) => stream.url === base + "/events")?.dispatchEvent(new MessageEvent("wakeup", { data: "{}" })));
      await pass(deadline);
      expect([rows(), badge(), alerts()]).toEqual([2, "3", []]);
    });
  });
});

describe("the other member's photo", () => {
  const version = "0123456789abcdef";
  const photo = "/api/communities/" + communityId + "/members/" + riverId + "/photo?v=" + version;
  const withPhoto = (photoVersion: string | null | undefined) => conversation({
    otherMember: { membershipId: riverId, displayName: "River", ...(photoVersion === undefined ? {} : { photoVersion }) },
    lastMessage: { kind: "text", isOwn: false, text: "Hello from River" },
  });
  const sources = (selector: string) => [...container.querySelectorAll(selector)].map((avatar) => avatar.querySelector("img")?.getAttribute("src") ?? avatar.textContent);

  it("shows on the conversation row and once beside their group of messages, and never beside the viewer's own", async () => {
    mockApi({
      ["GET " + base + "?limit=50"]: { items: [withPhoto(version)], nextCursor: null },
      ["GET " + conversationBase]: withPhoto(version),
      ["GET " + conversationBase + "/messages"]: page([message(), message({ body: "And again" }), message({ body: "Mine", isOwn: true })]),
    });
    await visit("/c/sunday-table/chat/messages");
    expect(sources(".chat-dm-row .avatar")).toEqual([expect.stringContaining(photo)]);
    act(() => root.unmount());
    root = createRoot(container);
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(sources(".chat-message-avatar .avatar")).toEqual([expect.stringContaining(photo)]);
  });

  it.each([null, undefined])("shows initials when the version is %s", async (photoVersion) => {
    mockApi({
      ["GET " + base + "?limit=50"]: { items: [withPhoto(photoVersion)], nextCursor: null },
      ["GET " + conversationBase]: withPhoto(photoVersion),
      ["GET " + conversationBase + "/messages"]: page([message()]),
    });
    await visit("/c/sunday-table/chat/messages");
    expect(sources(".chat-dm-row .avatar")).toEqual(["R"]);
    act(() => root.unmount());
    root = createRoot(container);
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(sources(".chat-message-avatar .avatar")).toEqual(["R"]);
  });

  const changedVersion = "fedcba9876543210";
  const gone = { otherMember: { membershipId: riverId, displayName: null, photoVersion: null }, canSend: false, sendBlockedReason: "unavailable" };
  it.each([
    { change: "adds a photo", from: null, to: withPhoto(version), before: ["R"], after: [photo, photo] },
    { change: "leaves", from: version, to: conversation(gone), before: [photo], after: ["FM", "FM"] },
    { change: "changes their photo", from: version, to: withPhoto(changedVersion), before: [photo], after: [photo.replace(version, changedVersion), photo.replace(version, changedVersion)] },
  ])("redraws loaded and arriving messages from the latest header when the other member $change", async ({ from, to, before, after }) => {
    let header = withPhoto(from);
    let live = false;
    const loaded = message();
    const arrival = message({ body: "Live from River", createdAt: "2026-12-11T11:00:00.000Z" });
    mockApi(conversationRoutes(header, [loaded], {
      ["GET " + conversationBase]: () => Response.json(header),
      ["GET " + conversationBase + "/changes"]: () => Response.json({
        changes: live ? [{ cursor: 2, kind: "created", message: arrival }] : [], nextCursor: live ? 2 : 1, capturedCursor: live ? 2 : 1, hasMore: false, feedHead: 2, resetRequired: false,
      }),
    }));
    const shown = () => sources(".chat-message-avatar .avatar").map((source) => source?.slice(Math.max(source.indexOf("/api/"), 0)));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(shown()).toEqual(before);
    header = to;
    live = true;
    await interact(() => streams.find((stream) => stream.url === base + "/events")?.dispatchEvent(new MessageEvent("wakeup", { data: JSON.stringify({ head: 2, conversationId }) })));
    expect(text()).toContain("Live from River");
    expect(shown()).toEqual(after);
    const names = [...container.querySelectorAll(".chat-message-meta")].map((meta) => meta.textContent);
    expect(names.every((name) => name?.startsWith(to.otherMember.displayName ?? "Former member"))).toBe(true);
  });

  it.each(["00112233445566aa", null])("shows only the current community's photo or initials after switching communities (%s there)", async (groveVersion) => {
    const groveBase = "/api/communities/" + grove.id + "/direct-messages";
    const groveRiverId = "b7e0c1a4-3f52-4d8e-9a61-5c2b7d4e8f90";
    const there = conversation({ id: otherConversationId, otherMember: { membershipId: groveRiverId, displayName: "River", photoVersion: groveVersion } });
    const expected = groveVersion ? "/api/communities/" + grove.id + "/members/" + groveRiverId + "/photo?v=" + groveVersion : "R";
    mockApi(conversationRoutes(withPhoto(version), [message()], {
      ["GET " + groveBase + "?limit=50"]: { items: [there], nextCursor: null },
      ["GET " + groveBase + "/summary"]: { unread: 0 },
      ["GET " + groveBase + "/" + otherConversationId]: there,
      ["GET " + groveBase + "/" + otherConversationId + "/messages"]: page([message({ conversationId: otherConversationId })]),
    }));
    const app = await visit("/c/sunday-table/chat/messages");
    const go = (to: string) => interact(() => { void app.navigate({ to }); });
    const shown = (selector: string) => sources(selector).map((source) => source?.slice(Math.max(source.indexOf("/api/"), 0)));
    expect(shown(".chat-dm-row .avatar")).toEqual([photo]);
    await go("/c/sunday-table/chat/messages/" + conversationId);
    expect(shown(".chat-message-avatar .avatar")).toEqual([photo]);
    await go("/c/morning-grove/chat/messages");
    expect(shown(".chat-dm-row .avatar")).toEqual([expected]);
    await go("/c/morning-grove/chat/messages/" + otherConversationId);
    expect(shown(".chat-message-avatar .avatar")).toEqual([expected]);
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

  it("offers Message on another member's profile and opens the conversation", async () => {
    const profile = { displayName: "River", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [], layout: { sections: [] } };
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

  it("hides Message on your own profile", async () => {
    const profile = { displayName: "River", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [], layout: { sections: [] } };
    mockApi({
      ["GET /api/communities/" + communityId + "/members/" + riverId + "/profile"]: { ...profile, isViewer: true },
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
    await interact(() => requiredButton("Chat actions").click());
    expect([...container.querySelectorAll(".chat-composer-menu > *")].map((entry) => entry.textContent)).toEqual(["Create a poll"]);
    const articles = [...container.querySelectorAll("article")];
    const theirsLabels = await sheetActions(articles[0]);
    expect(theirsLabels).not.toContain("Remove");
    expect(theirsLabels).toContain("Report");
    expect(theirsLabels).not.toContain("Pin for everyone");
    const mineLabels = await sheetActions(articles[1]);
    expect(mineLabels).toContain("Remove");
    expect(mineLabels).not.toContain("Report");
    expect(mineLabels).not.toContain("Pin for everyone");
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
    expect(calls.find((call) => call.method === "POST" && call.path.endsWith("/reports"))?.body).toEqual({ expectedMessageVersion: 1, expectedAudience: "owners" });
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
      expect(container.querySelector(".chat-dm-notice")?.textContent).toBe("Read only" + cannotSendNotice);
      expect(text()).not.toMatch(/block/i);
      expect(button("Unblock")).toBeUndefined();
      copies.push(container.querySelector(".chat-dm-notice")?.textContent ?? "");
      act(() => root.unmount());
      root = createRoot(container);
    }
    expect(copies[0]).toBe(copies[1]);
    expect(copies[0]).toBe("Read onlyYou can’t send messages in this conversation.");
  });

  it("tells the member they blocked the other member and offers Unblock", async () => {
    const blocked = conversation({ canSend: false, sendBlockedReason: "unavailable", blockedByMe: true });
    const { calls } = mockApi(conversationRoutes(blocked, [theirs()], { ["DELETE " + conversationBase + "/block"]: conversation() }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    expect(container.querySelector(".chat-dm-notice p:not(.notice-status)")?.textContent).toBe("You blocked River.");
    expect(container.querySelector("textarea")).toBeNull();
    await interact(() => requiredButton("Unblock").click());
    expect(calls.some((call) => call.method === "DELETE" && call.path === conversationBase + "/block")).toBe(true);
    expect(container.querySelector("textarea")).not.toBeNull();
    expect(container.querySelector(".chat-dm-notice")).toBeNull();
  });

  it("confirms before blocking, then blocks and shows the blocked notice", async () => {
    const { calls } = mockApi(conversationRoutes(conversation(), [theirs()], {
      ["PUT " + conversationBase + "/block"]: conversation({ canSend: false, sendBlockedReason: "unavailable", blockedByMe: true }),
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    const actions = requiredButton("More actions");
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
    expect(container.querySelector(".chat-dm-notice p:not(.notice-status)")?.textContent).toBe("You blocked River.");
    expect(container.querySelector(".chat-dm-confirm")).toBeNull();
  });

  describe("on a phone", () => {
    beforeEach(() => {
      vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 620px)", addEventListener: () => undefined, removeEventListener: () => undefined }));
    });
    const bar = () => container.querySelector("header.topbar");

    it("puts the way back, the name and the actions in the bar, and returns focus after Cancel", async () => {
      const { calls } = mockApi(conversationRoutes(conversation(), [theirs()], { ["PUT " + conversationBase + "/mute"]: conversation({ muted: true }) }));
      await visit("/c/sunday-table/chat/messages/" + conversationId);
      expect(container.querySelector("main h1")?.textContent).toBe("River");
      expect(container.querySelector("main h2")).toBeNull();
      expect(bar()?.querySelector(".topbar-back")?.getAttribute("href")).toBe("/c/sunday-table/chat/messages");
      expect(bar()?.querySelector(".topbar-back")?.getAttribute("aria-label")).toBe("Back to Messages");
      // jsdom lays nothing out, so every title counts as under the bar, as this hidden one does in a browser.
      expect(bar()?.querySelector(".topbar-title")?.textContent).toBe("River");
      const actions = requiredButton("More actions");
      expect(bar()?.contains(actions)).toBe(true);
      await interact(() => actions.click());
      await interact(() => requiredButton("Block").click());
      expect(document.activeElement).toBe(container.querySelector(".chat-dm-confirm"));
      await interact(() => requiredButton("Cancel").click());
      expect(document.activeElement).toBe(requiredButton("More actions"));
      await interact(() => requiredButton("More actions").click());
      await interact(() => requiredButton("Mute").click());
      expect(calls.some((call) => call.method === "PUT" && call.path === conversationBase + "/mute")).toBe(true);
      expect(container.querySelector(".toast")?.textContent).toBe("Conversation muted.");
    });

    it("names New Message in the bar and starts there", async () => {
      mockApi({ ["GET /api/communities/" + communityId + "/members/choices"]: directory });
      await visit("/c/sunday-table/chat/messages/new");
      expect(bar()?.querySelector(".topbar-back")?.getAttribute("aria-label")).toBe("Back to Messages");
      expect(container.querySelector("main h1")?.textContent).toBe("New Message");
      expect(document.activeElement).toBe(container.querySelector("main h1"));
      expect(container.querySelector("main h2")).toBeNull();
    });
  });

  it("mutes and unmutes privately with a transient confirmation", async () => {
    const { calls } = mockApi(conversationRoutes(conversation(), [theirs()], {
      ["PUT " + conversationBase + "/mute"]: conversation({ muted: true }),
      ["DELETE " + conversationBase + "/mute"]: conversation(),
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => requiredButton("More actions").click());
    await interact(() => requiredButton("Mute").click());
    expect(calls.some((call) => call.method === "PUT" && call.path === conversationBase + "/mute")).toBe(true);
    expect(container.querySelector(".toast")?.textContent).toBe("Conversation muted.");
    await interact(() => requiredButton("More actions").click());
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
    expect(container.querySelector(".chat-dm-notice")?.textContent).toBe("Read only" + cannotSendNotice);
    expect(text()).not.toContain("Failed to send");
    expect(chatDraft(communityId + ":" + viewerId + ":direct:" + conversationId)).toBe("Are you there?");
    header = conversation();
    await interact(() => streams.find((stream) => stream.url === base + "/events")?.dispatchEvent(new MessageEvent("wakeup", { data: JSON.stringify({ head: 2, conversationId }) })));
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
    await interact(() => streams.find((stream) => stream.url === base + "/events")?.dispatchEvent(new MessageEvent("wakeup", { data: JSON.stringify({ head: 2, conversationId }) })));
    expect(text()).toContain("Live from River");
  });

  describe("falling far behind", () => {
    const bodies = () => [...container.querySelectorAll(".chat-messages > article .chat-bubble")].map((bubble) => bubble.textContent);
    const through = (count: number) => Array.from({ length: count }, (_, index) => `Note ${index + 1}`);

    /** Opens a conversation of three messages, then lets `count` more arrive with no wakeup. Pages hold ten. */
    async function openBehind(count: number) {
      const rows: Array<ReturnType<typeof message>> = [];
      const add = (isOwn: boolean) => {
        const sequence = rows.length + 1;
        const row = message({ sequence, body: `Note ${sequence}`, isOwn });
        rows.push(row);
        return row;
      };
      const arrive = (more: number) => { for (let index = 0; index < more; index++) add(false); };
      const failures: string[] = [];
      /** How many of the next `/changes` requests get no answer. */
      const hanging = { count: 0 };
      arrive(3);
      mockApi(conversationRoutes(conversation(), [], {
        ["GET " + conversationBase + "/messages"]: () => Response.json(page(rows.slice(-10), {
          hasOlder: rows.length > 10, changeCursor: rows.length, feedHead: rows.length, readSequence: rows.length,
        })),
        ["POST " + conversationBase + "/messages"]: () => Response.json(add(true)),
        ["GET " + conversationBase + "/changes"]: ({ path, signal }) => {
          if (hanging.count > 0) {
            hanging.count--;
            return new Promise((_resolve, reject) => { signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))); });
          }
          const failing = failures.findIndex((part) => path.includes(part));
          if (failing >= 0) {
            failures.splice(failing, 1);
            return new Response(null, { status: 500 });
          }
          const query = new URL(path, "https://folkstead.test").searchParams;
          const after = Number(query.get("after"));
          const captured = Number(query.get("through") ?? rows.length);
          const next = Math.min(captured, after + 10);
          return Response.json({
            changes: rows.slice(after, next).map((row, index) => ({ cursor: after + index + 1, kind: "created", message: row })),
            nextCursor: next, capturedCursor: captured, hasMore: next < captured, feedHead: rows.length, resetRequired: false,
          });
        },
      }));
      const app = await visit("/c/sunday-table/chat/messages/" + conversationId);
      expect(bodies()).toEqual(through(3));
      arrive(count);
      return {
        failures, hanging, arrive, refresh: () => interact(() => { void app.invalidate(); }),
        wake: () => interact(() => streams.find((stream) => stream.url === base + "/events")?.dispatchEvent(new MessageEvent("wakeup", { data: JSON.stringify({ head: rows.length, conversationId }) }))),
      };
    }

    it("brings every message when the conversation refreshes, and leaves the draft alone", async () => {
      const { refresh } = await openBehind(37);
      await interact(() => write("textarea[name=message]", "On my way"));
      await refresh();
      expect(bodies()).toEqual(through(40));
      expect(container.querySelector("[data-testid=chat-jump]")).toBeNull();
      expect(container.querySelector<HTMLTextAreaElement>("textarea[name=message]")?.value).toBe("On my way");
    });

    it("offers a retry that brings the rest when catch-up fails part way", async () => {
      const { failures, refresh } = await openBehind(37);
      failures.push("through=40");
      await refresh();
      expect(bodies()).toEqual(through(13));
      await interact(() => requiredButton("Retry catch-up").click());
      expect(bodies()).toEqual(through(40));
    });

    describe("while a catch-up request hangs", () => {
      afterEach(() => { vi.useRealTimers(); });

      it("brings the messages by itself when more arrive meanwhile, and leaves the draft alone", async () => {
        const { hanging, arrive, wake } = await openBehind(1);
        await interact(() => write("textarea[name=message]", "On my way"));
        vi.useFakeTimers();
        hanging.count = 1;
        await wake();
        arrive(1);
        await wake();
        expect(bodies()).toEqual(through(3));
        await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
        expect(bodies()).toEqual(through(5));
        expect(container.querySelector<HTMLTextAreaElement>("textarea[name=message]")?.value).toBe("On my way");
        expect(text()).not.toContain("We couldn’t catch up");
      });

      it("offers the retry when nothing else asked meanwhile", async () => {
        const { hanging, wake } = await openBehind(1);
        vi.useFakeTimers();
        hanging.count = 1;
        await wake();
        await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
        expect(bodies()).toEqual(through(3));
        await interact(() => requiredButton("Retry catch-up").click());
        expect(bodies()).toEqual(through(4));
      });
    });

    it("brings the messages written before the member's own", async () => {
      await openBehind(5);
      await interact(() => write("textarea[name=message]", "Note 9"));
      await interact(() => requiredButton("Send").click());
      expect(bodies()).toEqual(through(9));
    });
  });

  describe("while a message hangs", () => {
    const wait = 15_000;
    const slow = "This is taking longer than usual.";
    afterEach(() => { vi.useRealTimers(); });
    const pass = (time: number) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
    const pending = () => container.querySelector(".chat-outbound");
    const bodies = () => [...container.querySelectorAll(".chat-messages > article:not(.chat-outbound) .chat-bubble")].map((bubble) => bubble.textContent);

    /** Sends "On my way" and leaves it without an answer. `taken`: the server keeps it anyway. `answers` come to the next tries. */
    async function sendAndWait({ taken, answers = [] }: { taken: boolean; answers?: Array<() => Response> }) {
      const other = conversation({ id: otherConversationId, otherMember: { membershipId: sageId, displayName: "Sage" } });
      const first = theirs();
      const rows: unknown[] = [first];
      const kept = new Map<string, unknown>();
      let tries = 0;
      const { calls } = mockApi(conversationRoutes(conversation(), [first], {
        ["GET " + base + "?limit=50"]: { items: [conversation(), other], nextCursor: null },
        ["GET " + base + "/" + otherConversationId]: other,
        ["GET " + base + "/" + otherConversationId + "/messages"]: page([]),
        ["GET " + conversationBase + "/messages"]: () => Response.json(page(rows)),
        ["POST " + conversationBase + "/messages"]: ({ headers, body, signal }) => {
          const key = headers.get("idempotency-key") ?? "";
          const take = () => {
            const row = kept.get(key) ?? message({ body: body instanceof Object && "body" in body ? body.body : null, isOwn: true, createdAt: new Date().toISOString() });
            if (!kept.has(key)) rows.push(row);
            kept.set(key, row);
            return Response.json(row);
          };
          if (tries++ > 0) return answers.shift()?.() ?? take();
          if (taken) take();
          return new Promise((_resolve, reject) => { signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))); });
        },
      }));
      const app = await visit("/c/sunday-table/chat/messages/" + conversationId);
      vi.useFakeTimers();
      await interact(() => write("textarea[name=message]", "On my way"));
      await interact(() => requiredButton("Send").click());
      await interact(() => write("textarea[name=message]", "Bringing soup"));
      return { app, rows, posts: () => calls.filter((call) => call.method === "POST" && call.path === conversationBase + "/messages") };
    }

    it.each([true, false])("offers Retry, which posts it once (the server had it: %s)", async (taken) => {
      const { rows, posts } = await sendAndWait({ taken });
      expect(pending()?.textContent).not.toContain(slow);
      await pass(wait);
      expect(pending()?.textContent).toContain(slow);
      await interact(() => requiredButton("Retry").click());
      const [first, second] = posts();
      expect(first?.signal?.aborted).toBe(true);
      expect(second?.headers.get("idempotency-key")).toBe(first?.headers.get("idempotency-key"));
      expect(second?.body).toEqual(first?.body);
      expect(pending()).toBeNull();
      expect(bodies()).toEqual(["Hello from River", "On my way"]);
      await interact(() => requiredButton("Send").click());
      expect(bodies()).toEqual(["Hello from River", "On my way", "Bringing soup"]);
      expect(rows).toHaveLength(3);
    });

    it("says on Discard that the message may still appear", async () => {
      await sendAndWait({ taken: true });
      await pass(wait);
      await interact(() => requiredButton("Discard").click());
      expect(pending()).toBeNull();
      expect(container.querySelector(".toast")?.textContent).toBe("Discarded, but the message may still appear.");
      expect(requiredButton("Send").disabled).toBe(false);
    });

    it("returns the words to the composer when a retry finds the conversation closed", async () => {
      await sendAndWait({ taken: false, answers: [() => Response.json({ code: "DIRECT_CONVERSATION_UNAVAILABLE" }, { status: 409 })] });
      await pass(wait);
      await interact(() => requiredButton("Retry").click());
      expect(pending()).toBeNull();
      expect(container.querySelector<HTMLTextAreaElement>("textarea[name=message]")?.value).toBe("On my way\nBringing soup");
    });

    it("stays in its own conversation, and waits there for the member", async () => {
      const { app, posts } = await sendAndWait({ taken: false });
      const open = (id: string) => interact(() => { void app.navigate({ to: "/c/sunday-table/chat/messages/" + id }); });
      await open(otherConversationId);
      await pass(wait);
      expect(text()).not.toContain("On my way");
      expect(text()).not.toContain(slow);
      expect(container.querySelector<HTMLTextAreaElement>("textarea[name=message]")?.value).toBe("");
      await open(conversationId);
      expect(pending()?.textContent).toContain(slow);
      await interact(() => requiredButton("Retry").click());
      expect(posts()).toHaveLength(2);
      expect(bodies()).toEqual(["Hello from River", "On my way"]);
      expect(container.querySelector<HTMLTextAreaElement>("textarea[name=message]")?.value).toBe("Bringing soup");
    });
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
    expect([...container.querySelectorAll(".chat-composer-menu > *")].map((entry) => entry.textContent)).toEqual(["Add a photo", "Create a poll"]);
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

  describe("while one hangs", () => {
    afterEach(() => { vi.useRealTimers(); });

    it.each([
      { held: "photos", taken: false, wait: 30_000 },
      { held: "photos", taken: true, wait: 30_000 },
      { held: "messages", taken: false, wait: 15_000 },
      { held: "messages", taken: true, wait: 15_000 },
    ])("posts it once after Retry when the request to $held hangs (the server had it: $taken)", async ({ held, taken, wait }) => {
      const uploads = new Map<string, object>();
      const sent = new Map<string, object>();
      let hung = false;
      /** Keeps one result per key, as the server does. The first request to `held` gets no answer. */
      const keep = (kind: string, kept: Map<string, object>, create: (body: unknown) => object): Responder => ({ headers, body, signal }) => {
        const key = headers.get("idempotency-key") ?? "";
        const take = () => {
          const result = kept.get(key) ?? create(body);
          kept.set(key, result);
          return Response.json(result);
        };
        if (kind !== held || hung) return take();
        hung = true;
        if (taken) take();
        return new Promise((_resolve, reject) => { signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))); });
      };
      const { calls } = mockApi(withPhotos([], {
        ["POST " + conversationBase + "/photos"]: keep("photos", uploads, () => ({ id: photoId, width: 400, height: 300 })),
        ["POST " + conversationBase + "/messages"]: keep("messages", sent, (body) => message({
          isOwn: true, createdAt: new Date().toISOString(), ...(body instanceof Object && "photoId" in body ? { body: "Look", photo: { width: 400, height: 300 } } : { body: "And this" }),
        })),
      }));
      const posts = (kind: string) => calls.filter((call) => call.method === "POST" && call.path === conversationBase + "/" + kind);
      await visit("/c/sunday-table/chat/messages/" + conversationId);
      vi.useFakeTimers();
      await choose(new File([new Uint8Array(8)], "IMG_0001.jpg", { type: "image/jpeg" }));
      await interact(() => write("textarea[name=message]", "Look"));
      await interact(() => requiredButton("Send").click());
      await interact(() => write("textarea[name=message]", "And this"));
      await act(async () => { await vi.advanceTimersByTimeAsync(wait); });
      expect(container.querySelector(".chat-outbound")?.textContent).toContain("This is taking longer than usual.");
      await interact(() => requiredButton("Retry").click());
      await settle();
      expect(container.querySelector(".chat-outbound")).toBeNull();
      expect(posts("photos")).toHaveLength(held === "photos" ? 2 : 1);
      expect(posts("messages")).toHaveLength(held === "messages" ? 2 : 1);
      expect(uploads.size).toBe(1);
      expect(sent.size).toBe(1);
      expect(posts("messages").at(-1)?.body).toEqual({ body: "Look", photoId });
      expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
      await interact(() => requiredButton("Send").click());
      await settle();
      expect(container.querySelector(".chat-outbound")).toBeNull();
      expect([...container.querySelectorAll(".chat-message .message-text")].map((words) => words.textContent)).toEqual(["Look", "And this"]);
      expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
      expect(sent.size).toBe(2);
    });
  });

  it("offers no photo action when the server says the viewer may not add a photo here", async () => {
    mockApi(conversationRoutes(conversation(), []));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => requiredButton("Chat actions").click());
    expect(button("Add a photo")).toBeUndefined();
    expect(container.querySelector("input[type=file]")).toBeNull();
  });

  it("keeps the draft and the photo when photos were just turned off and the upload is refused", async () => {
    mockApi(withPhotos([], { ["POST " + conversationBase + "/photos"]: () => Response.json({ code: "CHAT_PHOTO_NOT_FOUND" }, { status: 404 }) }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => requiredButton("Chat actions").click());
    await interact(() => requiredButton("Add a photo").click());
    await choose(new File([new Uint8Array(8)], "IMG_0001.jpg", { type: "image/jpeg" }));
    await interact(() => write("textarea", "Look"));
    await interact(() => requiredButton("Send").click());
    expect(alerts()).toContain("We couldn’t send this photo. Add it again.");
    expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Look");
    expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
  });

  it("keeps a message with a photo to retry when the send is refused with a 404 that is not about photos", async () => {
    mockApi(withPhotos([], {
      ["POST " + conversationBase + "/photos"]: () => Response.json({ id: photoId, width: 400, height: 300 }, { status: 201 }),
      ["POST " + conversationBase + "/messages"]: () => Response.json({ code: "COMMUNITY_NOT_FOUND" }, { status: 404 }),
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => requiredButton("Chat actions").click());
    await interact(() => requiredButton("Add a photo").click());
    await choose(new File([new Uint8Array(8)], "IMG_0001.jpg", { type: "image/jpeg" }));
    await interact(() => write("textarea", "Look"));
    await interact(() => requiredButton("Send").click());
    expect(container.querySelector(".chat-outbound")?.textContent).toContain("Failed to send");
    expect(container.querySelector(".chat-outbound")?.textContent).toContain("Look");
    expect(button("Retry")).toBeDefined();
    expect(text()).not.toContain("Photos are turned off");
  });

  it.each([
    ["upload", 0, { ["POST " + conversationBase + "/photos"]: () => Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 404 }) }],
    ["send", 1, {
      ["POST " + conversationBase + "/photos"]: () => Response.json({ id: photoId, width: 400, height: 300 }, { status: 201 }),
      ["POST " + conversationBase + "/messages"]: () => Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 404 }),
    }],
  ] as const)("returns the text and photo to the composer and stops offering Add a photo when photos are turned off before the %s", async (_step, sends, routes) => {
    const { calls } = mockApi(withPhotos([], routes));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => requiredButton("Chat actions").click());
    await interact(() => requiredButton("Add a photo").click());
    await choose(new File([new Uint8Array(8)], "IMG_0001.jpg", { type: "image/jpeg" }));
    await interact(() => write("textarea", "Look"));
    await interact(() => requiredButton("Send").click());
    expect(alerts()).toContain("Photos are turned off in direct messages.");
    expect(text()).not.toContain("Failed to send");
    expect(container.querySelector(".chat-outbound")).toBeNull();
    expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Look");
    expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
    expect(calls.filter((call) => call.path === conversationBase + "/messages" && call.method === "POST").length).toBe(sends);
    await interact(() => requiredButton("Remove photo").click());
    await interact(() => requiredButton("Chat actions").click());
    expect(button("Add a photo")).toBeUndefined();
    expect(container.querySelector("input[type=file]")).toBeNull();
  });

  it("shows a photo that Photos off hides as a plain line, and the text alone when there is text", async () => {
    mockApi(withPhotos([message({ body: null, photoHidden: true }), message({ body: "Look at this", photoHidden: true })]));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    const rows = [...container.querySelectorAll(".chat-message")];
    expect(rows[0]?.querySelector(".chat-gone")?.textContent).toBe("This photo is no longer available.");
    expect(rows[0]?.querySelector("button.chat-photo")).toBeNull();
    expect(rows[1]?.querySelector(".chat-gone")).toBeNull();
    expect(rows[1]?.textContent).toContain("Look at this");
  });

  it("returns the caption and the photo to the composer when the send is refused with DIRECT_CONVERSATION_UNAVAILABLE", async () => {
    const code = "DIRECT_CONVERSATION_UNAVAILABLE";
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
    // The community frame keeps only the Chat sound stream and the community's own.
    const communityBase = base.replace("/direct-messages", "");
    expect(streams.map((stream) => stream.url)).toEqual([communityBase + "/chat-arrivals", communityBase + "/events"]);
  });
});

describe("with Direct Messages off", () => {
  const underDirect = ["direct-messages", "direct-message-photos"];
  const off = { ...community, features: community.features.filter((id) => !underDirect.includes(id)) };
  const directRequests = (calls: Call[]) => calls.filter((call) => call.path.includes("/direct-messages")).map((call) => call.path);
  const chatRoutes = {
    "GET /api/communities/sunday-table": off,
    "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/messages": page([]),
    "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/pins": { items: [], nextCursor: null, changeCursor: 0 },
  };

  it("shows no Direct Messages in the rail or New message, and asks for nothing about them", async () => {
    const { calls } = mockApi(chatRoutes);
    await visit("/c/sunday-table/chat");
    expect(railLinks().map((link) => link.textContent)).toEqual(["Community Chat", "Announcements"]);
    expect(container.querySelector(".chat-dm-group, .chat-messages-tab, a[aria-label='New message']")).toBeNull();
    expect(directRequests(calls)).toEqual([]);
    expect(streams.map((stream) => stream.url).filter((url) => url.includes("/direct-messages"))).toEqual([]);
  });

  it.each(["/c/sunday-table/chat/messages", "/c/sunday-table/chat/messages/new", "/c/sunday-table/chat/messages/" + conversationId])(
    "answers %s as unavailable before any request", async (path) => {
      const { calls } = mockApi({ "GET /api/communities/sunday-table": off });
      await visit(path);
      expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
      expect(directRequests(calls)).toEqual([]);
      expect(calls.some((call) => call.path.endsWith("/members/choices"))).toBe(false);
    },
  );

  it("counts only the shared feeds on the Chat tab and never reads the direct summary", async () => {
    const { calls } = mockApi({
      "GET /api/communities/sunday-table": off,
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/unread": { announcements: 1, community: 1 },
      ["GET " + base + "/summary"]: { unread: 3 },
    });
    await visit("/c/sunday-table/home");
    expect(container.querySelector("nav[aria-label='Community'] a[href='/c/sunday-table/chat'] .unread-count")?.textContent).toBe("2");
    expect(directRequests(calls)).toEqual([]);
  });

  it("does not load or show Message on a member's profile", async () => {
    const profile = { displayName: "River", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [], layout: { sections: [] } };
    const { calls } = mockApi({ "GET /api/communities/sunday-table": off, ["GET /api/communities/" + communityId + "/members/" + riverId + "/profile"]: profile });
    await visit("/c/sunday-table/members/" + riverId);
    expect(container.querySelector("h1")?.textContent).toContain("River");
    expect(button("Message")).toBeUndefined();
    expect(directRequests(calls)).toEqual([]);
  });

  it("keeps a message to retry when a send is refused with 404 because the owner just turned the feature off", async () => {
    const header = conversation();
    let gone = false;
    mockApi(conversationRoutes(header, [message()], {
      ["GET " + conversationBase]: () => gone ? Response.json({ code: "NOT_FOUND" }, { status: 404 }) : Response.json(header),
      ["POST " + conversationBase + "/messages"]: () => { gone = true; return Response.json({ code: "NOT_FOUND" }, { status: 404 }); },
    }));
    await visit("/c/sunday-table/chat/messages/" + conversationId);
    await interact(() => write("textarea", "Hello"));
    await interact(() => requiredButton("Send").click());
    expect(container.querySelector(".chat-outbound")?.textContent).toContain("Failed to send");
  });

  it("answers the Message action's open with the generic refusal when the feature was just turned off", async () => {
    const profile = { displayName: "River", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [], layout: { sections: [] } };
    mockApi({
      ["GET /api/communities/" + communityId + "/members/" + riverId + "/profile"]: profile,
      ["POST " + base]: () => Response.json({ code: "NOT_FOUND" }, { status: 404 }),
    });
    await visit("/c/sunday-table/members/" + riverId);
    await interact(() => requiredButton("Message").click());
    expect(alerts()).toEqual(["We couldn’t open that conversation. Try again."]);
  });
});

describe("with Announcements off", () => {
  const off = { ...community, features: community.features.filter((id) => id !== "announcements") };

  it("leaves Announcements out of the rail and answers its page as unavailable before any request", async () => {
    const { calls } = mockApi({
      "GET /api/communities/sunday-table": off,
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/messages": page([]),
      "GET /api/communities/635e6d96-edfa-417a-976d-5e7df718e19f/chat/community/pins": { items: [], nextCursor: null, changeCursor: 0 },
    });
    await visit("/c/sunday-table/chat");
    expect(railLinks().map((link) => link.textContent)).toContain("Community Chat");
    expect(railLinks().map((link) => link.textContent)).not.toContain("Announcements");
    act(() => root.unmount());
    root = createRoot(container);
    await visit("/c/sunday-table/chat/announcements");
    expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
    expect(calls.some((call) => call.path.includes("/chat/announcements"))).toBe(false);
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
