import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupDetail, SharedMeetup } from "@folkstead/contracts/meetup";
import { NoticeContext } from "#platform/web";
import { ChatPageView } from "./chat";
import { ChatMessageMeetup } from "./chat-meetup-card";
import { groupsWithPrevious, mergeMessages } from "./thread-messages";
import { ChatCommunityScope, clearChatDrafts, stageChatMeetup, stageChatThread } from "#messaging/web";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f",
  slug: "sunday-table",
  name: "Sunday Table",
  purpose: "Share food.",
  guidelines: "Make room for everyone.",
  theme: "clay",
  timeZone: "UTC", hasLogo: false, features: ["members-directory", "discussions", "meetups", "chat", "announcements", "direct-messages"],
  membership: { displayName: "North", role: "owner" },
};

const firstMessage: ChatMessage = {
    id: "f2bc488f-2120-4b20-b00d-cf188761c507",
    feed: "community",
    sequence: 4,
    version: 1,
    body: "Welcome to the table",
    createdAt: "2026-12-10T18:00:00.000Z",
    updatedAt: "2026-12-10T18:00:00.000Z",
    author: { id: "405a1877-a1bd-4c1d-8fe4-08e00a97219f", displayName: "River" },
    isOwn: false,
    edited: false,
    removed: false,
    quote: null,
    meetup: null,
    thread: null,
    reactions: [],
    reactionRevision: 0,
    pinned: false,
    pinRevision: 0,
    mentions: [],
    mentionsYou: false,
};

const meetup: SharedMeetup = {
  id: "11ebc2cf-0cff-417b-94c8-394d56cae67e", title: "Garden Meetup", mode: "in-person",
  status: "proposed", startAt: "2040-01-15T20:00:00.000Z", durationMinutes: 60,
  planningZone: "America/New_York", version: 1,
};
const meetupCard = { available: true as const, ...meetup };

const initial: ChatPage = {
  items: [firstMessage],
  hasOlder: true,
  hasNewer: false,
  changeCursor: 7,
  feedHead: 4,
  readSequence: 3,
  firstUnreadSequence: 4,
  unreadCount: 1,
  viewerMembershipId: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a",
};

it("keeps the newer pin state when an older message projection arrives", () => {
  const pinned = { ...firstMessage, pinned: true, pinRevision: 2 };
  const delayed = { ...firstMessage, body: "Edited welcome", version: 2, pinned: false, pinRevision: 1 };
  expect(mergeMessages([pinned], [delayed])[0]).toMatchObject({
    body: "Edited welcome", version: 2, pinned: true, pinRevision: 2,
  });
});

it("clears visible pins when the selected feed stream closes after access is revoked", async () => {
  const stream = new EventTarget();
  vi.stubGlobal("EventSource", class {
    close() {}
    addEventListener(...args: Parameters<EventTarget["addEventListener"]>) { stream.addEventListener(...args); }
  });
  let pinReads = 0;
  vi.stubGlobal("fetch", vi.fn((input: string) => {
    if (input.endsWith("/pins")) {
      pinReads++;
      return Promise.resolve(pinReads !== 2
        ? Response.json({ items: [{ ...firstMessage, pinned: true, pinRevision: 1 }], nextCursor: null, changeCursor: 1 })
        : Response.json({ code: "NOT_FOUND" }, { status: 404 }));
    }
    return Promise.resolve(Response.json({ changes: [], nextCursor: 7, capturedCursor: 7, hasMore: false, feedHead: 4, resetRequired: false }));
  }));
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" initial={initial} contextMessageId={undefined} />)));
  expect(container.querySelector(".chat-pin-preview")?.textContent).toBe(firstMessage.body);
  await act(() => { stream.dispatchEvent(new Event("error")); return new Promise((resolve) => setTimeout(resolve, 550)); });
  expect(pinReads).toBe(2);
  expect(container.querySelector(".chat-pin-preview")).toBeNull();
  await act(() => { button("Retry pinned messages").click(); return Promise.resolve(); });
  expect(pinReads).toBe(3);
  expect(container.querySelector(".chat-pin-preview")?.textContent).toBe(firstMessage.body);
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  clearChatDrafts();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", class { close() {} addEventListener() {} });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function write(value: string) {
  const input = container.querySelector("textarea[name=message]");
  if (!(input instanceof HTMLTextAreaElement)) throw new Error("Missing message field");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function button(name: string) {
  const match = [...container.querySelectorAll("button")].find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name);
  if (!match) throw new Error("Missing button: " + name);
  return match;
}

function interact(action: () => void) {
  return act(() => { action(); return Promise.resolve(); });
}

function captureWakeups() {
  const stream = new EventTarget();
  vi.stubGlobal("EventSource", class {
    close() {}
    addEventListener(...args: Parameters<EventTarget["addEventListener"]>) { stream.addEventListener(...args); }
  });
  return () => { stream.dispatchEvent(new Event("wakeup")); };
}

function withPins(handler: (input: string, init?: RequestInit) => Promise<Response>) {
  return (input: string, init?: RequestInit) => input.endsWith("/pins")
    ? Promise.resolve(Response.json({ items: [], nextCursor: null, changeCursor: 0 }))
    : handler(input, init);
}

it("keeps the composer stable and preserves a newer draft while an earlier send finishes", async () => {
  const outgoing = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", withPins(vi.fn(() => outgoing.promise)));
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" initial={initial} contextMessageId={undefined} />)));
  expect(container.querySelector("h1")?.textContent).toBe("Chat");
  expect(container.textContent).not.toContain("Posting as");
  expect(container.querySelector(".chat-unread-divider")?.getAttribute("aria-label")).toBe("New messages");
  await interact(() => write("First message"));
  await interact(() => button("Send").click());
  const sendingStatus = container.querySelector('[data-testid="chat-status"] [role=status]');
  expect(sendingStatus?.textContent).toBe("Sending message");
  expect(container.querySelector('[data-testid="chat-status"]')?.textContent).not.toContain("First message");
  await interact(() => write("Newer draft"));
  expect(container.querySelector("textarea")?.value).toBe("Newer draft");
  expect(container.querySelector("textarea")?.disabled).toBe(false);
  await interact(() => outgoing.resolve(Response.json({ ...firstMessage, id: "a60f3249-b8c5-4c0b-a239-b1c87352fd29", body: "First message", isOwn: true })));
  expect(container.querySelector("textarea")?.value).toBe("Newer draft");
  expect(container.textContent).toContain("First message");
});

it("retries the original Meetup share while preserving a later draft and attachment", async () => {
  const first = Promise.withResolvers<Response>();
  const requests: Array<RequestInit | undefined> = [];
  vi.stubGlobal("fetch", withPins(vi.fn((_input: string | URL | Request, init?: RequestInit) => {
    requests.push(init);
    return requests.length === 1 ? first.promise : Promise.resolve(Response.json({
      ...firstMessage, body: null, meetup: meetupCard, isOwn: true,
    }));
  })));
  const render = (key: string) => act(() => Promise.resolve(root.render(
    <ChatPageView key={key} community={community} feed="community" initial={initial} contextMessageId={undefined} />,
  )));
  stageChatMeetup(community.id, meetup);
  await render("first");
  await interact(() => button("Send").click());
  await interact(() => write("New draft"));
  const later = { ...meetup, id: "0922a235-86a7-4b9f-8b69-bbd81dc6b17d", title: "Later Meetup" };
  stageChatMeetup(community.id, later);
  await render("second");
  await interact(() => first.reject(new TypeError("Lost response")));
  await interact(() => button("Retry").click());
  expect(requests[0]?.body).toBe(JSON.stringify({ body: "", meetupId: meetup.id }));
  expect({ ...requests[1], signal: undefined }).toEqual({ ...requests[0], signal: undefined });
  expect(container.querySelector(".chat-composer a")?.textContent).toBe(later.title);
  expect(container.querySelector("textarea")?.value).toBe("New draft");
});

it("renders accessible actions, safe tombstones, and an isolated permalink context", async () => {
  const removed: ChatPage = {
    ...initial,
    items: [{ ...firstMessage, body: null, removed: true, quote: { messageId: firstMessage.id, version: 2, body: null, edited: false, unavailable: true } }],
  };
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({ sequence: 4 })))));
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" initial={removed} contextMessageId={firstMessage.id} />)));
  expect(container.textContent).toContain("Message removed");
  expect(container.textContent).toContain("Original message unavailable");
  expect(container.querySelector("button[aria-label='Message actions']")).toBeNull();
  expect(container.querySelector(".chat-message-toolbar")).toBeNull();
  expect(container.querySelector("article")?.classList.contains("chat-message-actionable")).toBe(false);
  expect(container.textContent).toContain("Return to chat");
  expect(container.querySelector('[data-testid="chat-context"]')).not.toBeNull();
});

it("keeps the snapshot change cursor while loading older history", async () => {
  const fetcher = vi.fn((input: string | URL | Request) => {
    void input;
    return Promise.resolve(Response.json({
    ...initial,
    items: [{ ...firstMessage, id: "81fe190d-e535-4559-b24c-caa0d6a9cad3", sequence: 2, body: "Earlier" }],
    hasOlder: false,
    changeCursor: 99,
    }));
  });
  vi.stubGlobal("fetch", withPins(fetcher));
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" initial={initial} contextMessageId={undefined} />)));
  await interact(() => button("Load earlier messages").click());
  expect(container.textContent).toContain("Earlier");
  expect(container.querySelector('[data-change-cursor="7"]')).not.toBeNull();
  expect(fetcher.mock.calls[0]?.[0]).toContain("beforeSequence=4");
});

it("applies missed removals to retained history when a newer loader snapshot omits it", async () => {
  const wakeup = captureWakeups();
  const earlier = { ...firstMessage, sequence: 2, id: "81fe190d-e535-4559-b24c-caa0d6a9cad3", body: null, meetup: meetupCard };
  const removed = { ...earlier, version: 2, meetup: null, thread: null, removed: true };
  vi.stubGlobal("fetch", withPins(vi.fn((input: string) => {
    if (input.includes("beforeSequence=4")) {
      return Promise.resolve(Response.json({ ...initial, items: [earlier], hasOlder: false }));
    }
    const after = Number(new URL(input, "http://localhost").searchParams.get("after"));
    const changes = after < 8 ? [{ cursor: 8, kind: "removed", message: removed }] : [];
    return Promise.resolve(Response.json({
      changes, nextCursor: 8, capturedCursor: 8, hasMore: false, feedHead: 4, resetRequired: false,
    }));
  })));
  const render = (page: ChatPage) => act(() => Promise.resolve(root.render(
    <ChatPageView community={community} feed="community" initial={page} contextMessageId={undefined} />,
  )));
  await render(initial);
  await interact(() => button("Load earlier messages").click());
  expect(container.textContent).toContain(meetup.title);
  await render({ ...initial, changeCursor: 8 });
  await interact(wakeup);
  expect(container.textContent).not.toContain(meetup.title);
  expect(container.textContent).toContain("Message removed");
  expect(container.textContent).toContain(firstMessage.body);
});

it("does not revive an older quote when equal message versions arrive out of order", () => {
  const reply: ChatMessage = {
    ...firstMessage,
    id: "bb44daaa-0bab-4b02-a238-0b1ebaccdd33",
    sequence: 5,
    quote: { messageId: firstMessage.id, version: 3, body: null, edited: false, unavailable: true },
  };
  const stale = { ...reply, quote: { messageId: firstMessage.id, version: 1, body: "Old quoted text", edited: false, unavailable: false } };
  expect(mergeMessages([reply], [stale])[0]?.quote).toEqual(reply.quote);
});

it("keeps Meetup and reaction versions independent of the text version and honors a tombstone", () => {
  const chosen: ChatMessage = { ...firstMessage, version: 2, body: "Latest text", meetup: meetupCard,
    reactionRevision: 2, reactions: [{ emoji: "love", count: 1, isOwn: true }] };
  const laterCard: ChatMessage = { ...firstMessage, meetup: { ...meetupCard, status: "cancelled", version: 2 } };
  const merged = mergeMessages([chosen], [laterCard]);
  expect(merged[0]).toMatchObject({ body: chosen.body, reactions: chosen.reactions, meetup: laterCard.meetup });
  const removed = { ...chosen, version: 3, body: null, meetup: null, thread: null, reactions: [], removed: true };
  expect(mergeMessages([removed], [laterCard, chosen])[0]).toMatchObject({ removed: true, body: null, meetup: null, thread: null, reactions: [] });
});

it("lets the newer copy of a message decide whether its Meetup card is available", () => {
  const off: ChatMessage = { ...firstMessage, version: 2, meetup: { available: false } };
  const older: ChatMessage = { ...firstMessage, version: 1, meetup: meetupCard };
  expect(mergeMessages([older], [off])[0]?.meetup).toEqual({ available: false });
  expect(mergeMessages([off], [older])[0]?.meetup).toEqual({ available: false });
  const back: ChatMessage = { ...firstMessage, version: 3, meetup: { ...meetupCard, version: 1 } };
  expect(mergeMessages([off], [back])[0]?.meetup).toEqual(back.meetup);
});

it("keeps a newer personal reply when a message with the same Meetup revision arrives out of order", () => {
  const viewerReply = { ownAnswer: "yes" as const, replyVersion: 1, proposalRevision: 1, canRsvp: true, viewerIsOrganizer: false, going: 1 };
  const answered = { ...firstMessage, meetup: { ...meetupCard, viewerReply } };
  const older = { ...firstMessage, meetup: { ...meetupCard, viewerReply: { ...viewerReply, ownAnswer: null, replyVersion: 0, going: 0 } } };
  expect(mergeMessages([answered], [older])[0]?.meetup).toEqual(answered.meetup);
  expect(mergeMessages([older], [answered])[0]?.meetup).toEqual(answered.meetup);
});

it("lets an announcement reader retry the same reaction request", async () => {
  const guest: Community = { ...community, membership: { displayName: "Guest", role: "member" } };
  const announcement: ChatMessage = { ...firstMessage, feed: "announcements" };
  const requests: Array<RequestInit | undefined> = [];
  vi.stubGlobal("fetch", withPins(vi.fn((_input: string | URL | Request, init?: RequestInit) => {
    requests.push(init);
    return requests.length === 1 ? Promise.reject(new TypeError("Lost response")) : Promise.resolve(Response.json({
      ...announcement, reactionRevision: 1, reactions: [{ emoji: "like", count: 1, isOwn: true }],
    }));
  })));
  await act(() => Promise.resolve(root.render(<ChatPageView community={guest} feed="announcements"
    initial={{ ...initial, items: [announcement] }} contextMessageId={undefined} />)));
  await interact(() => button("Add reaction").click());
  const like = () => container.querySelector<HTMLButtonElement>('button[aria-label="Like"]');
  expect(like()?.getAttribute("aria-pressed")).toBe("false");
  await interact(() => like()?.click());
  await interact(() => button("Retry reaction").click());
  expect(requests[1]?.body).toEqual(requests[0]?.body);
  expect(container.querySelector('button[aria-label="Like, 1 reaction"]')?.getAttribute("aria-pressed")).toBe("true");
});

it.each([false, true])("preserves focus when a live reaction removal precedes the write response (focus moved: %s)", async (focusMoved) => {
  const wakeup = captureWakeups();
  const reacted: ChatMessage = { ...firstMessage, reactionRevision: 1, reactions: [{ emoji: "love", count: 1, isOwn: true }] };
  const removed = { ...reacted, reactionRevision: 2, reactions: [] };
  const write = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", withPins(vi.fn((input: string) => {
    if (input.endsWith("/reactions")) return write.promise;
    return Promise.resolve(Response.json({
      changes: [{ cursor: 8, kind: "reaction-updated", message: removed }],
      nextCursor: 8, capturedCursor: 8, hasMore: false, feedHead: 4, resetRequired: false,
    }));
  })));
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community"
    initial={{ ...initial, items: [reacted] }} contextMessageId={undefined} />)));
  const chip = container.querySelector<HTMLButtonElement>('button[aria-label="Love, 1 reaction"]');
  const summary = container.querySelector(".chat-message-more");
  const composer = container.querySelector("textarea");
  if (!chip || !summary || !composer) throw new Error("Missing reaction chip, actions, or composer");
  await interact(() => { chip.focus(); chip.click(); });
  expect(document.activeElement).toBe(chip);
  await interact(wakeup);
  expect([chip, summary]).toContain(document.activeElement);
  if (focusMoved) await interact(() => composer.focus());
  await interact(() => write.resolve(Response.json(removed)));
  expect(container.querySelector('button[aria-label="Love, 1 reaction"]')).toBeNull();
  expect(document.activeElement).toBe(focusMoved ? composer : summary);
});

it("keeps an off-window source removal when an older reply page arrives later", () => {
  const sources = new Map<string, ChatMessage>();
  const removed = { ...firstMessage, version: 3, body: null, removed: true };
  mergeMessages([], [removed], sources);
  const staleReply: ChatMessage = {
    ...firstMessage,
    id: "bb44daaa-0bab-4b02-a238-0b1ebaccdd33",
    sequence: 5,
    quote: { messageId: firstMessage.id, version: 1, body: "Old quoted text", edited: false, unavailable: false },
  };
  expect(mergeMessages([], [staleReply], sources)[0]?.quote).toMatchObject({ version: 3, body: null, unavailable: true });
});

it("requires an announcement owner to reply or edit", async () => {
  const member = { ...community, membership: { displayName: "Guest", role: "member" as const } };
  const quoted = { ...firstMessage, feed: "announcements" as const, quote: { messageId: firstMessage.id, version: 1, body: firstMessage.body, edited: false, unavailable: false } };
  const page = { ...initial, items: [quoted] };
  await act(() => Promise.resolve(root.render(<ChatPageView community={member} feed="announcements" initial={page} contextMessageId={undefined} />)));
  expect(container.querySelector("textarea[name=message]")).toBeNull();
  expect([...container.querySelectorAll("button")].some((item) => item.textContent === "Reply" || item.getAttribute("aria-label") === "Reply")).toBe(false);
  expect(container.querySelector("blockquote a")?.getAttribute("href")).toContain("message=" + firstMessage.id);
});

it("keeps a stale edit draft until the member reviews the fresh version", async () => {
  const own = { ...firstMessage, isOwn: true };
  const requests: string[] = [];
  vi.stubGlobal("fetch", withPins(vi.fn((_input: string | URL | Request, init?: RequestInit) => {
    requests.push(typeof init?.body === "string" ? init.body : "");
    if (requests.length === 1) return Promise.resolve(Response.json({ code: "CHAT_VERSION_CONFLICT" }, { status: 409 }));
    return Promise.resolve(Response.json({ ...own, version: 3, body: "My draft", edited: true }));
  })));
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" initial={{ ...initial, items: [own] }} contextMessageId={undefined} />)));
  await interact(() => button("Edit").click());
  const editor = container.querySelector(".chat-inline-form textarea");
  if (!(editor instanceof HTMLTextAreaElement)) throw new Error("Missing editor");
  await interact(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(editor, "My draft");
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const editForm = container.querySelector(".chat-inline-form");
  if (!(editForm instanceof HTMLFormElement)) throw new Error("Missing edit form");
  await interact(() => editForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(editor.value).toBe("My draft");
  expect(button("Save changes").disabled).toBe(true);
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" initial={{ ...initial, items: [{ ...own, version: 2, body: "Changed elsewhere" }] }} contextMessageId={undefined} />)));
  await interact(() => button("Review latest message").click());
  await interact(() => editForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(requests[0]).toContain('"expectedVersion":1');
  expect(requests[1]).toContain('"expectedVersion":2');
  expect(requests[0]?.match(/"operationKey":"([^"]+)"/)?.[1]).not.toBe(requests[1]?.match(/"operationKey":"([^"]+)"/)?.[1]);
});

it("unblocks a remounted feed when its pending send settles", async () => {
  const outgoing = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", withPins(vi.fn(() => outgoing.promise)));
  await act(() => Promise.resolve(root.render(<ChatPageView key="community" community={community} feed="community" initial={initial} contextMessageId={undefined} />)));
  await interact(() => write("First message"));
  await interact(() => button("Send").click());
  await interact(() => write("Later draft"));
  await act(() => Promise.resolve(root.render(<ChatPageView key="announcements" community={community} feed="announcements" initial={{ ...initial, items: [] }} contextMessageId={undefined} />)));
  await act(() => Promise.resolve(root.render(<ChatPageView key="community" community={community} feed="community" initial={initial} contextMessageId={undefined} />)));
  expect(button("Send").disabled).toBe(true);
  await interact(() => outgoing.resolve(Response.json({ ...firstMessage, id: "a60f3249-b8c5-4c0b-a239-b1c87352fd29", body: "First message", isOwn: true })));
  expect(container.querySelector("textarea")?.value).toBe("Later draft");
  expect(button("Send").disabled).toBe(false);
});

describe("a message that hangs while sending", () => {
  const wait = 15_000;
  const slow = "This is taking longer than usual.";
  const unsure = "This may not have been sent.";
  const discardedNotice = "Discarded, but the message may still appear.";
  beforeEach(() => { vi.useFakeTimers(); });

  const pass = (time: number) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
  const pending = () => container.querySelector(".chat-outbound");
  /** The messages in the timeline, without the one that waits. */
  const shown = () => [...container.querySelectorAll(".chat-messages > article:not(.chat-outbound) .chat-bubble")].map((bubble) => bubble.textContent);
  const draft = () => container.querySelector<HTMLTextAreaElement>("textarea[name=message]")?.value;
  const spoken = () => [...container.querySelectorAll("[role=status], [role=alert]")].map((region) => region.textContent).filter(Boolean);
  const press = async (name: string) => { await interact(() => button(name).click()); await pass(0); };
  const send = async (body: string) => { await interact(() => write(body)); await press("Send"); };

  /** A feed that keeps each message once per idempotency key, as the server does, and can leave a send without an answer. */
  function startServer(feed: "community" | "announcements" = "community") {
    const wakeup = captureWakeups();
    const rows: ChatMessage[] = [];
    const keys = new Map<string, ChatMessage>();
    const posts: Array<{ key: string; body: unknown; signal: AbortSignal | null | undefined }> = [];
    const plans: Array<{ taken: boolean; answer: Promise<Response | undefined> }> = [];
    const notices: string[] = [];
    const server = { reset: false };
    const post = (body: string, extra: Partial<ChatMessage> = {}) => {
      const sequence = initial.feedHead + rows.length + 1;
      const row: ChatMessage = { ...firstMessage, feed, id: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`, sequence, body, createdAt: new Date().toISOString(), ...extra };
      rows.push(row);
      return row;
    };
    const page = (): ChatPage => ({ ...initial, items: [{ ...firstMessage, feed }, ...rows], hasOlder: false, changeCursor: 7 + rows.length,
      feedHead: 4 + rows.length, readSequence: 4 + rows.length, firstUnreadSequence: null });
    async function create(init: RequestInit) {
      const key = new Headers(init.headers).get("idempotency-key") ?? "";
      const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
      const text = body instanceof Object && "body" in body && typeof body.body === "string" ? body.body : "";
      const quoted = body instanceof Object && "quoteMessageId" in body && typeof body.quoteMessageId === "string" ? body.quoteMessageId : undefined;
      posts.push({ key, body, signal: init.signal });
      const take = () => {
        const row = keys.get(key) ?? post(text, { isOwn: true, quote: quoted ? { messageId: quoted, version: 1, body: firstMessage.body, edited: false, unavailable: false } : null });
        keys.set(key, row);
        return Response.json(row);
      };
      const plan = plans.shift();
      if (!plan) return take();
      if (plan.taken) take();
      const answer = await Promise.race([plan.answer, new Promise<never>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      })]);
      return answer ?? take();
    }
    vi.stubGlobal("fetch", withPins(vi.fn((input: string, init?: RequestInit) => {
      if (init?.method === "POST" && input.endsWith("/messages")) return create(init);
      const url = new URL(input, "https://folkstead.test");
      if (url.pathname.endsWith("/read")) return Promise.resolve(Response.json({ sequence: 4 + rows.length }));
      if (url.pathname.endsWith("/messages")) return Promise.resolve(Response.json(page()));
      const after = Number(url.searchParams.get("after"));
      const reset = server.reset && after < 7 + rows.length;
      return Promise.resolve(Response.json({ changes: reset ? [] : rows.slice(after - 7).map((message, index) => ({ cursor: after + index + 1, kind: "created", message })),
        nextCursor: 7 + rows.length, capturedCursor: 7 + rows.length, hasMore: false, feedHead: 4 + rows.length, resetRequired: reset }));
    })));
    const show = async (opened: ChatPage = page(), key = "first") => {
      await act(() => Promise.resolve(root.render(<NoticeContext.Provider value={(text) => { notices.push(text); }}>
        <ChatPageView key={key} community={community} feed={feed} initial={opened} contextMessageId={undefined} />
      </NoticeContext.Provider>)));
      await pass(0);
    };
    return {
      server, rows, posts, notices, post, page, show,
      wake: async () => { await interact(wakeup); await pass(0); },
      leave: async () => { await interact(() => root.render(null)); },
      /** The next send gets no answer until told. `taken`: the server already has the message. */
      hang: (taken: "taken" | "not taken") => {
        const { promise, resolve, reject } = Promise.withResolvers<Response | undefined>();
        plans.push({ taken: taken === "taken", answer: promise });
        return {
          answer: async (response?: Response) => { await interact(() => resolve(response)); await pass(0); },
          lose: async () => { await interact(() => reject(new TypeError("Failed to fetch"))); await pass(0); },
        };
      },
    };
  }

  describe.each(["community", "announcements"] as const)("in %s", (feed) => {
    const inOrder = (...later: string[]) => feed === "announcements" ? [...later].reverse().concat("Welcome to the table") : ["Welcome to the table", ...later];

    it.each(["taken", "not taken"] as const)("offers Retry, which posts it once when the server had %s it", async (taken) => {
      const feedServer = startServer(feed);
      await feedServer.show();
      feedServer.hang(taken);
      await send("On my way");
      await interact(() => write("Bringing soup"));
      await pass(wait - 1);
      expect(pending()?.textContent).not.toContain(slow);
      expect(pending()?.getAttribute("aria-busy")).toBe("true");
      await pass(1);
      expect(pending()?.textContent).toContain("On my way");
      expect(pending()?.textContent).toContain(slow);
      expect(container.textContent).not.toContain("Failed to send");
      expect(pending()?.getAttribute("aria-busy")).toBe("false");
      expect(feedServer.posts[0]?.signal?.aborted).toBe(false);
      await press("Retry");
      expect(feedServer.posts[0]?.signal?.aborted).toBe(true);
      expect(feedServer.posts).toHaveLength(2);
      expect(feedServer.posts[1]?.key).toBe(feedServer.posts[0]?.key);
      expect(feedServer.posts[1]?.body).toEqual(feedServer.posts[0]?.body);
      expect(pending()).toBeNull();
      expect(shown()).toEqual(inOrder("On my way"));
      expect(draft()).toBe("Bringing soup");
      await press("Send");
      await feedServer.wake();
      expect(shown()).toEqual(inOrder("On my way", "Bringing soup"));
      expect(feedServer.rows.map((row) => row.body)).toEqual(["On my way", "Bringing soup"]);
      expect(feedServer.notices).toEqual([]);
    });

    it("counts the original answer when it comes after the offer", async () => {
      const feedServer = startServer(feed);
      await feedServer.show();
      const held = feedServer.hang("not taken");
      await send("On my way");
      await interact(() => write("Bringing soup"));
      await pass(wait);
      await held.answer();
      expect(pending()).toBeNull();
      expect(shown()).toEqual(inOrder("On my way"));
      expect(draft()).toBe("Bringing soup");
      expect(button("Send").disabled).toBe(false);
      expect(feedServer.posts).toHaveLength(1);
    });

    it("stops waiting on Discard, says the message may still appear, and shows it once if it does", async () => {
      const feedServer = startServer(feed);
      await feedServer.show();
      feedServer.hang("taken");
      await send("On my way");
      await interact(() => write("Bringing soup"));
      await pass(wait);
      await press("Discard");
      expect(pending()).toBeNull();
      expect(feedServer.posts[0]?.signal?.aborted).toBe(true);
      expect(feedServer.notices).toEqual([discardedNotice]);
      expect(shown()).toEqual(inOrder());
      expect(draft()).toBe("Bringing soup");
      await press("Send");
      await feedServer.wake();
      expect(shown()).toEqual(inOrder("On my way", "Bringing soup"));
      expect(feedServer.posts).toHaveLength(2);
    });

    it("settles when the message arrives live while its own request still hangs", async () => {
      const feedServer = startServer(feed);
      await feedServer.show();
      const held = feedServer.hang("taken");
      await send("On my way");
      await feedServer.wake();
      expect(pending()).toBeNull();
      expect(shown()).toEqual(inOrder("On my way"));
      await send("Bringing soup");
      await pass(2 * wait);
      expect(shown()).toEqual(inOrder("On my way", "Bringing soup"));
      expect(container.textContent).not.toContain(slow);
      await held.answer();
      expect(shown()).toEqual(inOrder("On my way", "Bringing soup"));
      expect(pending()).toBeNull();
    });
  });

  it("tells a screen reader once, and only then", async () => {
    const feed = startServer();
    await feed.show();
    feed.hang("not taken");
    await send("On my way");
    expect(spoken()).toEqual(["Sending message"]);
    const region = container.querySelector("[data-testid=chat-status] [role=status]");
    await pass(wait);
    expect(spoken()).toEqual(["Sending is taking longer than usual. You can retry or discard the message."]);
    // The same region speaks, so nothing depends on a new one being noticed.
    expect(container.querySelector("[data-testid=chat-status] [role=status]")).toBe(region);
    await pass(10 * wait);
    expect(spoken()).toHaveLength(1);
  });

  it("never cancels or sends again by itself, however long it takes", async () => {
    const feed = startServer();
    await feed.show();
    const held = feed.hang("not taken");
    await send("On my way");
    await pass(60 * wait);
    await interact(() => window.dispatchEvent(new Event("focus")));
    await interact(() => window.dispatchEvent(new Event("online")));
    await feed.wake();
    expect(feed.posts).toHaveLength(1);
    expect(feed.posts[0]?.signal?.aborted).toBe(false);
    await held.answer();
    expect(shown()).toEqual(["Welcome to the table", "On my way"]);
  });

  it("offers the choice again when the retry hangs too, and still posts it once", async () => {
    const feed = startServer();
    await feed.show();
    feed.hang("taken");
    feed.hang("taken");
    await send("On my way");
    await pass(wait);
    await press("Retry");
    expect(pending()?.textContent).not.toContain(slow);
    expect(pending()?.getAttribute("aria-busy")).toBe("true");
    await pass(wait - 1);
    expect(pending()?.textContent).not.toContain(slow);
    await pass(1);
    expect(pending()?.textContent).toContain(slow);
    await press("Retry");
    expect(new Set(feed.posts.map(({ key }) => key)).size).toBe(1);
    expect(feed.posts.map(({ signal }) => signal?.aborted)).toEqual([true, true, false]);
    expect(shown()).toEqual(["Welcome to the table", "On my way"]);
    expect(feed.rows).toHaveLength(1);
  });

  it.each([
    ["the connection drops", (held: ReturnType<ReturnType<typeof startServer>["hang"]>) => held.lose()],
    ["the server fails", (held: ReturnType<ReturnType<typeof startServer>["hang"]>) => held.answer(new Response(null, { status: 500 }))],
  ])("does not claim it failed when a retry ends because %s, since the first may have arrived", async (_why, end) => {
    const feed = startServer();
    await feed.show();
    feed.hang("taken");
    const second = feed.hang("not taken");
    await send("On my way");
    await pass(wait);
    await press("Retry");
    await end(second);
    expect(container.querySelector(".chat-outbound [role=alert]")?.textContent).toBe(unsure);
    expect(container.textContent).not.toContain("Failed to send");
    await press("Discard");
    expect(feed.notices).toEqual([discardedNotice]);
    await feed.wake();
    expect(shown()).toEqual(["Welcome to the table", "On my way"]);
  });

  it("settles when the message arrives live after such a retry", async () => {
    const feed = startServer();
    await feed.show();
    feed.hang("taken");
    const second = feed.hang("not taken");
    await send("On my way");
    await pass(wait);
    await press("Retry");
    await second.lose();
    await feed.wake();
    expect(pending()).toBeNull();
    expect(shown()).toEqual(["Welcome to the table", "On my way"]);
  });

  describe.each([["at once", 0], ["after the offer", wait]])("a failure %s", (_when, waited) => {
    it.each<[string, (held: ReturnType<ReturnType<typeof startServer>["hang"]>) => Promise<void>]>([
      ["the connection drops", (held) => held.lose()],
      ["the server fails", (held) => held.answer(new Response(null, { status: 500 }))],
      ["its answer cannot be read", (held) => held.answer(new Response("<html></html>"))],
    ])("does not claim the message was not sent when %s", async (_why, end) => {
      const feed = startServer();
      await feed.show();
      for (const choice of ["Discard", "nothing"]) {
        const held = feed.hang("taken");
        await send("On my way");
        await pass(waited);
        await end(held);
        expect(container.querySelector(".chat-outbound [role=alert]")?.textContent).toBe(unsure);
        expect(container.textContent).not.toContain("Failed to send");
        if (choice === "Discard") {
          await press("Discard");
          expect(feed.notices).toEqual([discardedNotice]);
        }
        await feed.wake();
        expect(pending()).toBeNull();
      }
      expect(shown()).toEqual(["Welcome to the table", "On my way", "On my way"]);
      expect(feed.posts).toHaveLength(2);
    });

    it("says it failed when the server refused it, with nothing said on Discard", async () => {
      const feed = startServer();
      await feed.show();
      const held = feed.hang("not taken");
      await send("On my way");
      await pass(waited);
      await held.answer(new Response(null, { status: 403 }));
      expect(container.querySelector(".chat-outbound [role=alert]")?.textContent).toBe("Failed to send");
      await press("Discard");
      expect(pending()).toBeNull();
      expect(feed.notices).toEqual([]);
    });
  });

  it("keeps the doubt when a retry is refused, since the first may have arrived", async () => {
    const feed = startServer();
    await feed.show();
    const first = feed.hang("taken");
    const second = feed.hang("not taken");
    await send("On my way");
    await first.lose();
    await press("Retry");
    await second.answer(new Response(null, { status: 403 }));
    expect(container.querySelector(".chat-outbound [role=alert]")?.textContent).toBe(unsure);
  });

  it("stops the second of two sends of the same words when the first, discarded one arrives", async () => {
    const feed = startServer();
    await feed.show();
    feed.hang("taken");
    await send("On my way");
    await pass(wait);
    await press("Discard");
    const second = feed.hang("not taken");
    await send("On my way");
    await feed.wake();
    expect(pending()).toBeNull();
    expect(feed.posts[1]?.signal?.aborted).toBe(true);
    await second.answer();
    await feed.wake();
    expect(feed.rows).toHaveLength(1);
    expect(shown()).toEqual(["Welcome to the table", "On my way"]);
  });

  it("stops waiting once a send has failed", async () => {
    const feed = startServer();
    await feed.show();
    const held = feed.hang("not taken");
    await send("On my way");
    await held.lose();
    // Its own timer is gone too.
    await pass(2 * wait);
    expect(pending()?.textContent).not.toContain(slow);
  });

  it("reports a failure that comes after the offer", async () => {
    const feed = startServer();
    await feed.show();
    const held = feed.hang("not taken");
    await send("On my way");
    await pass(wait);
    await held.answer(new Response(null, { status: 500 }));
    expect(pending()?.textContent).toContain(unsure);
    expect(pending()?.textContent).not.toContain(slow);
    await press("Retry");
    expect(shown()).toEqual(["Welcome to the table", "On my way"]);
  });

  it("keeps the reply with the message", async () => {
    const feed = startServer();
    await feed.show();
    feed.hang("taken");
    await interact(() => button("Reply").click());
    await send("Count me in");
    await pass(wait);
    await press("Retry");
    expect(feed.posts[1]?.body).toEqual({ body: "Count me in", quoteMessageId: firstMessage.id });
    expect(feed.rows).toHaveLength(1);
    expect(container.querySelectorAll(".chat-quote")).toHaveLength(1);
  });

  it("knows a reply that arrives live from the same words without one", async () => {
    const feed = startServer();
    await feed.show();
    feed.hang("not taken");
    await interact(() => button("Reply").click());
    await send("Count me in");
    feed.post("Count me in", { isOwn: true });
    await feed.wake();
    expect(pending()?.textContent).toContain("Count me in");
  });

  it.each<[string, Partial<ChatMessage>]>([
    ["another member's", { isOwn: false }],
    ["the member's own from another device before this one,", { isOwn: true, createdAt: "2026-12-10T18:00:00.000Z" }],
    ["a poll with the", { isOwn: true, poll: { options: ["Yes", "No"], selectedOptionIndex: null, totals: null, closed: false, canClose: true, revision: 0 } }],
  ])("does not take %s same words for the message that hangs", async (_whose, extra) => {
    const feed = startServer();
    await feed.show();
    feed.hang("not taken");
    await send("On my way");
    feed.post("On my way", extra);
    await feed.wake();
    expect(pending()?.textContent).toContain("On my way");
    await pass(wait);
    await press("Retry");
    expect(pending()).toBeNull();
    expect(feed.rows).toHaveLength(2);
  });

  it("does not take the same words sent just before for the message that hangs", async () => {
    const feed = startServer();
    await feed.show();
    await send("Ha");
    feed.hang("not taken");
    await send("Ha");
    await feed.wake();
    expect(pending()?.textContent).toContain("Ha");
    await pass(wait);
    await press("Retry");
    expect(shown()).toEqual(["Welcome to the table", "Ha", "Ha"]);
  });

  it("shows a message that arrives live while newer ones are not loaded", async () => {
    const feed = startServer();
    for (let count = 1; count <= 3; count++) feed.post("Earlier " + count);
    await feed.show({ ...feed.page(), items: feed.page().items.slice(0, 2), hasNewer: true });
    feed.hang("taken");
    await send("On my way");
    await feed.wake();
    expect(pending()).toBeNull();
    expect(shown()).toEqual(["Welcome to the table", "Earlier 1", "On my way"]);
  });

  describe("after leaving the conversation", () => {
    it.each(["taken", "not taken"] as const)("offers the choice on return and retries once (%s)", async (taken) => {
      const feed = startServer();
      await feed.show();
      const opened = feed.page();
      feed.hang(taken);
      await send("On my way");
      await interact(() => write("Bringing soup"));
      await feed.leave();
      await pass(wait);
      await feed.show(opened, "second");
      expect(pending()?.textContent).toContain(slow);
      expect(draft()).toBe("Bringing soup");
      await press("Retry");
      expect(feed.posts[0]?.signal?.aborted).toBe(true);
      expect(feed.posts[1]?.key).toBe(feed.posts[0]?.key);
      expect(shown()).toEqual(["Welcome to the table", "On my way"]);
      expect(feed.rows).toHaveLength(1);
      await press("Send");
      expect(shown()).toEqual(["Welcome to the table", "On my way", "Bringing soup"]);
    });

    it("offers it in the new view when the wait ends there, and shows the original answer there", async () => {
      const feed = startServer();
      await feed.show();
      const held = feed.hang("not taken");
      await send("On my way");
      await feed.leave();
      await feed.show(undefined, "second");
      expect(pending()?.textContent).not.toContain(slow);
      await pass(wait);
      expect(pending()?.textContent).toContain(slow);
      await held.answer();
      expect(pending()).toBeNull();
      expect(shown()).toEqual(["Welcome to the table", "On my way"]);
    });

    it("settles at once when the page it returns to already has the message", async () => {
      const feed = startServer();
      await feed.show();
      feed.hang("taken");
      await send("On my way");
      await feed.leave();
      await pass(wait);
      await feed.show(undefined, "second");
      expect(pending()).toBeNull();
      expect(shown()).toEqual(["Welcome to the table", "On my way"]);
      expect(button("Send")).toBeDefined();
    });
  });

  it.each([
    ["changing community", false, () => root.render(<ChatCommunityScope communityId="1b0f5a52-5c0e-4c0c-8f0a-6a3f3f1c7a10">{null}</ChatCommunityScope>)],
    ["signing out", true, () => clearChatDrafts()],
  ])("leaves nothing of it after %s", async (_change, stops, reset) => {
    const feed = startServer();
    await feed.show();
    const held = feed.hang("not taken");
    await send("On my way");
    await feed.leave();
    await interact(reset);
    // A message already sent still goes to the community it was for. Nothing goes on once signed out.
    expect(feed.posts[0]?.signal?.aborted).toBe(stops);
    await pass(wait);
    await feed.show(undefined, "second");
    expect(pending()).toBeNull();
    // The next message there is its own, and the old answer does not touch it.
    const next = feed.hang("not taken");
    await send("Hello again");
    await held.lose();
    expect(pending()?.textContent).toContain("Hello again");
    expect(pending()?.getAttribute("aria-busy")).toBe("true");
    await next.answer();
    expect(pending()).toBeNull();
    expect(feed.notices).toEqual([]);
  });

  it.each(["visibilitychange", "focus"])("offers it on return to a page whose timers stood still (%s)", async (type) => {
    const feed = startServer();
    await feed.show();
    feed.hang("not taken");
    await send("On my way");
    await interact(() => (type === "focus" ? window : document).dispatchEvent(new Event(type)));
    expect(pending()?.textContent).not.toContain(slow);
    vi.setSystemTime(Date.now() + 10 * wait);
    await interact(() => (type === "focus" ? window : document).dispatchEvent(new Event(type)));
    expect(pending()?.textContent).toContain(slow);
    expect(feed.posts).toHaveLength(1);
  });

  it("offers it when the conversation opens again after its timers stood still", async () => {
    const feed = startServer();
    await feed.show();
    const opened = feed.page();
    feed.hang("taken");
    await send("On my way");
    await feed.leave();
    vi.setSystemTime(Date.now() + 10 * wait);
    await feed.show(opened, "second");
    expect(pending()?.textContent).toContain(slow);
  });

  it.each(["taken", "not taken"] as const)("survives a reload of the messages after a reset (%s)", async (taken) => {
    const feed = startServer();
    await feed.show();
    feed.hang(taken);
    await send("On my way");
    await pass(wait);
    feed.post("Meanwhile");
    feed.server.reset = true;
    await feed.wake();
    if (taken === "not taken") {
      expect(pending()?.textContent).toContain(slow);
      expect(shown()).toEqual(["Welcome to the table", "Meanwhile"]);
      await press("Retry");
    }
    expect(pending()).toBeNull();
    expect(shown().toSorted()).toEqual(["Meanwhile", "On my way", "Welcome to the table"]);
    expect(feed.rows).toHaveLength(2);
  });

  it.each(["Retry", "Discard"])("keeps the keyboard in the conversation after %s", async (name) => {
    const feed = startServer();
    await feed.show();
    feed.hang("not taken");
    feed.hang("not taken");
    await send("On my way");
    await pass(wait);
    await interact(() => button(name).focus());
    await press(name);
    expect(document.activeElement).toBe(container.querySelector(".chat-timeline"));
  });

  it("ignores a second press that comes before the first has drawn", async () => {
    const feed = startServer();
    await feed.show();
    feed.hang("not taken");
    feed.hang("not taken");
    await send("On my way");
    await pass(wait);
    const [retry, discard] = [button("Retry"), button("Discard")];
    await interact(() => { retry.click(); retry.click(); discard.click(); });
    expect(feed.posts).toHaveLength(2);
    expect(pending()?.textContent).toContain("On my way");
    expect(feed.notices).toEqual([]);
  });
});

function pressEnter(init: KeyboardEventInit = {}) {
  const input = container.querySelector("textarea[name=message]");
  if (!(input instanceof HTMLTextAreaElement)) throw new Error("Missing message field");
  const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init });
  input.dispatchEvent(event);
  return event;
}

function chatSendRequests(fetchMock: { mock: { calls: unknown[][] } }) {
  return fetchMock.mock.calls.filter((call): call is [string, RequestInit] => typeof call[0] === "string" && !call[0].endsWith("/pins") && call[1] instanceof Object && "method" in call[1] && call[1].method === "POST");
}

function stubTouch(matches: boolean) {
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: matches && query === "(hover: none), (pointer: coarse)", media: query })));
}

describe("keyboard sending", () => {
  const sendMock = () => vi.fn(() => Promise.resolve(Response.json({ ...firstMessage, id: "a60f3249-b8c5-4c0b-a239-b1c87352fd29", body: "Hello there", isOwn: true })));

  it("sends a typed draft on Enter and keeps the newline out of the draft", async () => {
    const fetchMock = sendMock();
    vi.stubGlobal("fetch", withPins(fetchMock));
    await renderChat();
    await interact(() => write("Hello there"));
    let event: KeyboardEvent | undefined;
    await interact(() => { event = pressEnter(); });
    expect(event?.defaultPrevented).toBe(true);
    const requests = chatSendRequests(fetchMock);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.[1].body).toEqual(expect.stringContaining("Hello there"));
    expect(container.textContent).toContain("Hello there");
  });

  it("lets Shift+Enter add a line break without sending", async () => {
    const fetchMock = sendMock();
    vi.stubGlobal("fetch", withPins(fetchMock));
    await renderChat();
    await interact(() => write("Hello there"));
    let event: KeyboardEvent | undefined;
    await interact(() => { event = pressEnter({ shiftKey: true }); });
    expect(event?.defaultPrevented).toBe(false);
    expect(chatSendRequests(fetchMock)).toHaveLength(0);
  });

  it("does not send on Enter with an empty draft or with a modifier or during IME composition", async () => {
    const fetchMock = sendMock();
    vi.stubGlobal("fetch", withPins(fetchMock));
    await renderChat();
    await interact(() => { pressEnter(); });
    await interact(() => write("Hello there"));
    await interact(() => { pressEnter({ ctrlKey: true }); });
    await interact(() => { pressEnter({ metaKey: true }); });
    await interact(() => { pressEnter({ keyCode: 229 }); });
    expect(chatSendRequests(fetchMock)).toHaveLength(0);
  });

  it("does not send on Enter on a touch keyboard and describes how to send", async () => {
    stubTouch(true);
    const fetchMock = sendMock();
    vi.stubGlobal("fetch", withPins(fetchMock));
    await renderChat();
    await interact(() => write("Hello there"));
    let event: KeyboardEvent | undefined;
    await interact(() => { event = pressEnter(); });
    expect(event?.defaultPrevented).toBe(false);
    expect(chatSendRequests(fetchMock)).toHaveLength(0);
    const hint = container.querySelector("#" + CSS.escape(container.querySelector("textarea")?.getAttribute("aria-describedby") ?? "none"));
    expect(hint?.textContent).toBe("Enter adds a line break. Use the Send button to send.");
  });

  it("describes Enter and Shift+Enter on a desktop keyboard", async () => {
    stubTouch(false);
    vi.stubGlobal("fetch", withPins(sendMock()));
    await renderChat();
    const hint = container.querySelector("#" + CSS.escape(container.querySelector("textarea")?.getAttribute("aria-describedby") ?? "none"));
    expect(hint?.textContent).toBe("Enter sends. Shift+Enter adds a line break.");
  });
});

const topic = { id: "9a7c6f44-0b3e-4f6c-9d0f-5c2a1e7b3d10", title: "Planning the garden day" };
const otherTopic = { id: "0d9f4e10-72f1-4a53-b4c5-3a8f6a0b2e11", title: "Seed swap" };
const sharedTopic = { available: true as const, ...topic };

const sharedMessage: ChatMessage = {
  ...firstMessage, id: "7c1d2e30-5a64-4b79-8c83-1d2e3f405162", sequence: 5, body: null, thread: sharedTopic,
};

function renderChat(items: ChatMessage[] = [], overrides: Partial<ChatPage> = {}, role: "owner" | "member" = "owner") {
  return act(() => Promise.resolve(root.render(
    <ChatPageView community={{ ...community, membership: { displayName: "North", role } }} feed="community"
      initial={{ ...initial, items, hasOlder: false, firstUnreadSequence: null, ...overrides }} contextMessageId={undefined} />,
  )));
}

function composerButton(name: string) {
  const match = [...container.querySelectorAll(".chat-composer button")].find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim() ?? "").startsWith(name));
  if (!(match instanceof HTMLButtonElement)) throw new Error("Missing composer button: " + name);
  return match;
}

const composerStatus = () => container.querySelector(".chat-composer [role=status].sr-only")?.textContent;

it("names the composer field for assistive technology and names the member in its placeholder", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  await renderChat();
  const field = container.querySelector("textarea[name=message]");
  expect(field?.getAttribute("placeholder")).toBe("Message as North");
  expect(field?.getAttribute("aria-label")).toBe("Message");
  expect(container.querySelector(".chat-composer")?.textContent).not.toContain("Posting as");
});

it("offers one Search Messages icon link outside the two-feed rail, with the community named above the feeds", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  await renderChat();
  const links = [...container.querySelectorAll("a")].filter((link) => link.textContent === "Search Messages" || link.getAttribute("aria-label") === "Search Messages");
  expect(links).toHaveLength(1);
  const [search] = links;
  expect(search?.getAttribute("aria-label")).toBe("Search Messages");
  expect(search?.getAttribute("title")).toBe("Search Messages");
  expect(search?.getAttribute("href")).toBe("/c/sunday-table/chat/search");
  expect(search?.textContent).toBe("");
  expect(search?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  const rail = container.querySelector("nav[aria-label='Chat feeds']");
  expect([...(rail?.querySelectorAll("a") ?? [])].map((link) => link.textContent)).toEqual(["Community Chat", "Announcements"]);
  expect(rail?.querySelector(".chat-community-name")?.textContent).toBe("Sunday Table");
  expect(container.querySelector("h1")?.textContent).toBe("Chat");
});

it("renders no pinned strip while loading or when a feed has no pins, and keeps Retry reachable on error", async () => {
  const pins = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", vi.fn(() => pins.promise));
  await renderChat();
  expect(container.querySelector(".chat-pins")).toBeNull();
  await act(() => { pins.resolve(Response.json({ items: [], nextCursor: null, changeCursor: 0 })); return Promise.resolve(); });
  expect(container.querySelector(".chat-pins")).toBeNull();
  act(() => root.unmount());
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ code: "BOOM" }, { status: 500 }))));
  await renderChat();
  expect(container.querySelector(".chat-pins")).not.toBeNull();
  expect(button("Retry pinned messages")).toBeDefined();
});

it("shows pins as a one-line strip with an icon, the summary text, and the newest preview", async () => {
  vi.stubGlobal("fetch", vi.fn((input: string) => input.endsWith("/pins")
    ? Promise.resolve(Response.json({ items: [{ ...firstMessage, pinned: true, pinRevision: 1 }], nextCursor: null, changeCursor: 1 }))
    : Promise.resolve(Response.json({}))));
  await renderChat();
  const summary = container.querySelector(".chat-pins > summary");
  expect(summary?.textContent).toBe("Pinned Messages");
  expect(summary?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(container.querySelector(".chat-pin-preview")?.textContent).toBe(firstMessage.body);
});

it("attaches a staged discussion to the composer, focuses the message field, and announces it", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  stageChatThread(community.id, topic);
  await renderChat();
  const card = container.querySelector(".chat-composer .chat-card");
  expect(card?.querySelector(".chat-card-kind")?.textContent).toBe("Discussion");
  const link = card?.querySelector("a");
  expect(link?.textContent).toBe(topic.title);
  expect(link?.getAttribute("href")).toBe("/c/sunday-table/conversations/" + topic.id);
  const field = container.querySelector("textarea[name=message]");
  expect(document.activeElement).toBe(field);
  expect(field?.getAttribute("aria-label")).toBe("Message (optional)");
  expect(field?.getAttribute("aria-describedby")?.split(" ")).toContain(card?.id);
  expect(composerStatus()).toBe("Discussion attached: " + topic.title + ".");
});

it("removes an attachment before sending and returns focus to the message field", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  stageChatThread(community.id, topic);
  await renderChat();
  await interact(() => button("Remove attachment").click());
  expect(container.querySelector(".chat-composer .chat-card")).toBeNull();
  expect(button("Send").disabled).toBe(true);
  expect(document.activeElement).toBe(container.querySelector("textarea[name=message]"));
  expect(composerStatus()).toBe("Attachment removed.");
});

it("posts a caption-less discussion share with an idempotency key", async () => {
  const requests: Array<RequestInit | undefined> = [];
  vi.stubGlobal("fetch", withPins(vi.fn((_input: string, init?: RequestInit) => {
    requests.push(init);
    return Promise.resolve(Response.json({ ...sharedMessage, isOwn: true }));
  })));
  stageChatThread(community.id, topic);
  await renderChat();
  await interact(() => button("Send").click());
  expect(requests[0]?.body).toBe(JSON.stringify({ body: "", threadId: topic.id }));
  expect(new Headers(requests[0]?.headers).get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
  expect(container.querySelector(".chat-message .chat-card a")?.textContent).toBe(topic.title);
});

it("retries the original discussion share while a later draft and discussion stay in the composer", async () => {
  const first = Promise.withResolvers<Response>();
  const requests: Array<RequestInit | undefined> = [];
  vi.stubGlobal("fetch", withPins(vi.fn((_input: string, init?: RequestInit) => {
    requests.push(init);
    return requests.length === 1 ? first.promise : Promise.resolve(Response.json({ ...sharedMessage, isOwn: true }));
  })));
  const render = (key: string) => act(() => Promise.resolve(root.render(
    <ChatPageView key={key} community={community} feed="community" initial={initial} contextMessageId={undefined} />,
  )));
  stageChatThread(community.id, topic);
  await render("first");
  await interact(() => button("Send").click());
  await interact(() => write("New draft"));
  stageChatThread(community.id, otherTopic);
  await render("second");
  await interact(() => first.reject(new TypeError("Lost response")));
  expect(container.querySelector("[role=alert]")?.textContent).toBe("This may not have been sent.");
  await interact(() => button("Retry").click());
  expect(requests[0]?.body).toBe(JSON.stringify({ body: "", threadId: topic.id }));
  expect({ ...requests[1], signal: undefined }).toEqual({ ...requests[0], signal: undefined });
  expect(container.querySelector(".chat-composer a")?.textContent).toBe(otherTopic.title);
  expect(container.querySelector("textarea")?.value).toBe("New draft");
});

it("asks which attachment to keep, leaves the caption alone, and holds Send until the member chooses", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  stageChatMeetup(community.id, meetup);
  await renderChat();
  await interact(() => write("My caption"));
  stageChatThread(community.id, topic);
  await act(() => Promise.resolve(root.render(
    <ChatPageView key="again" community={community} feed="community" initial={initial} contextMessageId={undefined} />,
  )));
  const group = container.querySelector<HTMLElement>('.chat-composer [role="group"]');
  expect(group?.textContent).toContain("A message can have one attachment. Choose which to keep.");
  expect(group?.getAttribute("aria-labelledby")).toBe(group?.querySelector("p")?.id);
  expect(document.activeElement).toBe(group);
  expect(composerButton("Keep Meetup").textContent).toContain(meetup.title);
  expect(composerButton("Keep discussion").textContent).toContain(topic.title);
  expect(composerButton("Send").disabled).toBe(true);
  expect(container.querySelector("textarea")?.value).toBe("My caption");
  await interact(() => composerButton("Keep discussion").click());
  expect(container.querySelector('.chat-composer [role="group"]')).toBeNull();
  expect(container.querySelector(".chat-composer .chat-card-kind")?.textContent).toBe("Discussion");
  expect(container.querySelector("textarea")?.value).toBe("My caption");
  expect(document.activeElement).toBe(container.querySelector("textarea"));
  expect(composerButton("Send").disabled).toBe(false);
  expect(composerStatus()).toBe("Discussion attached: " + topic.title + ".");
});

it("keeps the attached Meetup when the member chooses it, and the choice survives a remount", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  stageChatMeetup(community.id, meetup);
  await renderChat();
  stageChatThread(community.id, topic);
  await act(() => Promise.resolve(root.render(
    <ChatPageView key="again" community={community} feed="community" initial={initial} contextMessageId={undefined} />,
  )));
  expect(container.querySelector('.chat-composer [role="group"]')).not.toBeNull();
  await act(() => Promise.resolve(root.render(
    <ChatPageView key="third" community={community} feed="community" initial={initial} contextMessageId={undefined} />,
  )));
  expect(container.querySelector('.chat-composer [role="group"]')).not.toBeNull();
  await interact(() => composerButton("Keep Meetup").click());
  expect(container.querySelector(".chat-composer .chat-card-kind")?.textContent).toBe("Meetup");
  expect(composerStatus()).toBe("Meetup attached: " + meetup.title + ".");
});

it("asks which Meetup to keep when a different Meetup arrives", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  stageChatMeetup(community.id, meetup);
  await renderChat();
  stageChatMeetup(community.id, { ...meetup, id: "0922a235-86a7-4b9f-8b69-bbd81dc6b17d", title: "Later Meetup" });
  await act(() => Promise.resolve(root.render(
    <ChatPageView key="again" community={community} feed="community" initial={initial} contextMessageId={undefined} />,
  )));
  expect(composerButton("Send").disabled).toBe(true);
  expect([...container.querySelectorAll(".chat-composer .chat-choice")].map((item) => item.textContent)).toEqual([
    "Keep Meetup " + meetup.title, "Keep Meetup Later Meetup",
  ]);
});

it("does not ask when the same discussion arrives twice", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  stageChatThread(community.id, topic);
  await renderChat();
  stageChatThread(community.id, topic);
  await act(() => Promise.resolve(root.render(
    <ChatPageView key="again" community={community} feed="community" initial={initial} contextMessageId={undefined} />,
  )));
  expect(container.querySelector('.chat-composer [role="group"]')).toBeNull();
  expect(container.querySelectorAll(".chat-composer .chat-card")).toHaveLength(1);
  expect(document.activeElement).toBe(container.querySelector("textarea"));
});

it("renders shared discussions in the feed, a plain no-longer-available line, and no card on a removed message", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  const unavailable: ChatMessage = { ...sharedMessage, id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a", sequence: 6, thread: { available: false } };
  const removed: ChatMessage = { ...sharedMessage, id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", sequence: 7, body: null, thread: null, removed: true };
  await renderChat([sharedMessage, unavailable, removed]);
  const rows = [...container.querySelectorAll(".chat-message")];
  const link = rows[0]?.querySelector(".chat-card a");
  expect(rows[0]?.querySelector(".chat-card-kind")?.textContent).toBe("Discussion");
  expect(link?.getAttribute("href")).toBe("/c/sunday-table/conversations/" + topic.id);
  expect(rows[1]?.querySelector(".chat-gone")?.textContent).toBe("This discussion is no longer available.");
  expect(rows[1]?.querySelector(".chat-card-kind, a")).toBeNull();
  expect(rows[1]?.textContent).not.toContain("Discussion" + "This");
  expect(rows[1]?.textContent).not.toContain(topic.id);
  expect(rows[2]?.textContent).toContain("Message removed");
  expect(rows[2]?.querySelector(".chat-card")).toBeNull();
});

it("renders a formatted message and summarizes it as plain text in pins and the reply line", async () => {
  const formatted: ChatMessage = { ...firstMessage, body: "**Bold** with [a link](https://example.com/secret) and <b>tags</b>", pinned: true, pinRevision: 1 };
  vi.stubGlobal("fetch", vi.fn((input: string) => input.endsWith("/pins")
    ? Promise.resolve(Response.json({ items: [formatted], nextCursor: null, changeCursor: 1 }))
    : Promise.resolve(Response.json({}))));
  await act(() => Promise.resolve(root.render(
    <ChatPageView community={community} feed="community" initial={{ ...initial, items: [formatted], hasOlder: false }} contextMessageId={undefined} />,
  )));
  const body = container.querySelector("article .message-text");
  expect(body?.querySelector("strong")?.textContent).toBe("Bold");
  expect(body?.querySelector("a")?.getAttribute("href")).toBe("https://example.com/secret");
  expect(body?.querySelector("b")).toBeNull();
  expect(body?.textContent).toBe("Bold with a link and <b>tags</b>");
  expect(container.querySelector(".chat-pin-preview")?.textContent).toBe("Bold with a link and <b>tags</b>");
  expect(container.querySelector(".chat-pin .reading-text")?.textContent).toBe("Bold with a link and <b>tags</b>");
  await interact(() => button("Reply").click());
  expect(container.querySelector(".chat-replying")?.textContent).toContain("Replying to River: Bold with a link and <b>tags</b>");
});

it("quotes and pins a caption-less discussion share with its own fallback text", async () => {
  vi.stubGlobal("fetch", vi.fn((input: string) => input.endsWith("/pins")
    ? Promise.resolve(Response.json({ items: [{ ...sharedMessage, pinned: true, pinRevision: 1 }], nextCursor: null, changeCursor: 1 }))
    : Promise.resolve(Response.json({}))));
  await act(() => Promise.resolve(root.render(
    <ChatPageView community={community} feed="community" initial={{ ...initial, items: [sharedMessage], hasOlder: false }} contextMessageId={undefined} />,
  )));
  expect(container.querySelector(".chat-pin-preview")?.textContent).toBe("Shared a discussion");
  expect(container.querySelector(".chat-pin .reading-text")?.textContent).toBe("Shared a discussion");
  await interact(() => button("Reply").click());
  expect(container.querySelector(".chat-replying")?.textContent).toContain("Shared a discussion");
});

it("keeps the discussion with the newer text version and drops it on a tombstone", () => {
  const edited: ChatMessage = { ...sharedMessage, version: 2, body: "Look at this" };
  const stale: ChatMessage = { ...sharedMessage, thread: { available: false } };
  expect(mergeMessages([edited], [stale])[0]?.thread).toEqual(sharedTopic);
  const quoted: ChatMessage = { ...firstMessage, id: "bb44daaa-0bab-4b02-a238-0b1ebaccdd33", sequence: 6,
    quote: { messageId: sharedMessage.id, version: 1, body: null, edited: false, unavailable: false } };
  expect(mergeMessages([quoted], [{ ...sharedMessage, version: 2, body: null }]).find(({ id }) => id === quoted.id)?.quote?.body).toBe("Shared a discussion");
  const removed = { ...sharedMessage, version: 3, removed: true, thread: null };
  expect(mergeMessages([removed], [edited])[0]?.thread).toBeNull();
});

it("leaves a staged discussion for the community feed, not announcements or a permalink", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  stageChatThread(community.id, topic);
  await act(() => Promise.resolve(root.render(
    <ChatPageView community={community} feed="announcements" initial={{ ...initial, items: [] }} contextMessageId={undefined} />,
  )));
  expect(container.querySelector(".chat-card")).toBeNull();
  await act(() => Promise.resolve(root.render(
    <ChatPageView key="context" community={community} feed="community" initial={{ ...initial, items: [firstMessage] }} contextMessageId={firstMessage.id} />,
  )));
  expect(container.querySelector(".chat-card")).toBeNull();
  await act(() => Promise.resolve(root.render(
    <ChatPageView key="community" community={community} feed="community" initial={{ ...initial, items: [] }} contextMessageId={undefined} />,
  )));
  expect(container.querySelector(".chat-composer .chat-card a")?.textContent).toBe(topic.title);
});

const sameAuthor = (message: ChatMessage, overrides: Partial<ChatMessage>): ChatMessage => ({ ...message, ...overrides });

it("groups a message with the previous one only within five minutes from the same author", () => {
  const later = (seconds: number) => new Date(Date.parse(firstMessage.createdAt) + seconds * 1000).toISOString();
  const next = sameAuthor(firstMessage, { id: "bb44daaa-0bab-4b02-a238-0b1ebaccdd33", sequence: 5, createdAt: later(120) });
  expect(groupsWithPrevious(firstMessage, next, null)).toBe(true);
  expect(groupsWithPrevious(undefined, next, null)).toBe(false);
  expect(groupsWithPrevious(firstMessage, { ...next, createdAt: later(360) }, null)).toBe(false);
  expect(groupsWithPrevious(firstMessage, { ...next, author: { id: "d0d0d0d0-0000-4000-8000-000000000000", displayName: "Sky" } }, null)).toBe(false);
  expect(groupsWithPrevious(firstMessage, { ...next, removed: true }, null)).toBe(false);
  expect(groupsWithPrevious({ ...firstMessage, removed: true }, next, null)).toBe(false);
  expect(groupsWithPrevious(firstMessage, next, next.sequence)).toBe(false);
});

it("marks a grouped row and keeps the author available to assistive technology", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  const next = sameAuthor(firstMessage, { id: "bb44daaa-0bab-4b02-a238-0b1ebaccdd33", sequence: 5, body: "Second", createdAt: "2026-12-10T18:02:00.000Z" });
  await renderChat([firstMessage, next]);
  const [head, grouped] = [...container.querySelectorAll(".chat-message")];
  expect(head?.hasAttribute("data-grouped")).toBe(false);
  expect(head?.querySelector(".author")?.textContent).toBe("River");
  expect(grouped?.hasAttribute("data-grouped")).toBe(true);
  expect(grouped?.querySelector(".sr-only")?.textContent).toMatch(/^River, \d/);
  expect(grouped?.querySelector(".author")).toBeNull();
});

it("shows earlier-message loading inside the feed and keeps the status region mounted and empty when idle", async () => {
  const pending = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", withPins(vi.fn(() => pending.promise)));
  await renderChat([firstMessage], { hasOlder: true });
  const status = container.querySelector('[data-testid="chat-status"]');
  expect(status?.getAttribute("aria-live")).toBe("polite");
  expect(status?.childNodes).toHaveLength(0);
  const load = button("Load earlier messages");
  expect(load.closest('[role="feed"]')).not.toBeNull();
  await interact(() => load.click());
  expect(button("Load earlier messages").disabled).toBe(true);
  expect(container.querySelector('[data-testid="chat-status"]')).toBe(status);
  expect(status?.querySelector("[role=status]")?.textContent).toBe("Loading earlier messages");
  expect(status?.querySelector(".spinner svg")?.getAttribute("aria-hidden")).toBe("true");
});

it("offers exactly one primary action in the Chat view", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  await renderChat([firstMessage], { hasNewer: true, hasOlder: true });
  expect([...container.querySelectorAll(".button--primary")].map((item) => item.getAttribute("aria-label"))).toEqual(["Send"]);
});

it("clears a pending choice when the attachment already in the draft is shared again", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  stageChatMeetup(community.id, meetup);
  await renderChat();
  stageChatThread(community.id, topic);
  await act(() => Promise.resolve(root.render(
    <ChatPageView key="choice" community={community} feed="community" initial={initial} contextMessageId={undefined} />,
  )));
  expect(composerButton("Send").disabled).toBe(true);
  stageChatMeetup(community.id, meetup);
  await act(() => Promise.resolve(root.render(
    <ChatPageView key="same" community={community} feed="community" initial={initial} contextMessageId={undefined} />,
  )));
  expect(container.querySelector('.chat-composer [role="group"]')).toBeNull();
  expect(container.querySelector(".chat-composer .chat-card-kind")?.textContent).toBe("Meetup");
  expect(composerButton("Send").disabled).toBe(false);
});

it("opens a Chat actions menu with share links and closes it with Escape", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  await renderChat();
  expect(container.querySelector(".chat-composer-menu")).toBeNull();
  const actions = button("Chat actions");
  expect(actions.getAttribute("aria-expanded")).toBe("false");
  await interact(() => actions.click());
  expect(actions.getAttribute("aria-expanded")).toBe("true");
  const links = [...container.querySelectorAll<HTMLAnchorElement>(".chat-composer-menu a")];
  expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Share a Meetup", "/c/sunday-table/meetups"],
    ["Share a Discussion", "/c/sunday-table/conversations"],
  ]);
  expect(document.activeElement).toBe(links[0]);
  await interact(() => { links[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(container.querySelector(".chat-composer-menu")).toBeNull();
  expect(document.activeElement).toBe(actions);
});

it("leaves Share a Discussion out of Chat actions while Discussions is off, and keeps Share a Meetup", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  await act(() => Promise.resolve(root.render(
    <ChatPageView community={{ ...community, features: ["members-directory", "meetups"] }} feed="community" initial={{ ...initial, items: [] }} contextMessageId={undefined} />,
  )));
  await interact(() => button("Chat actions").click());
  expect([...container.querySelectorAll(".chat-composer-menu a")].map((link) => link.textContent)).toEqual(["Share a Meetup"]);
});

it("shows a plain no-longer-available line for a Meetup that is off, and the card when it is on", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  const gone: ChatMessage = { ...sharedMessage, id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a", sequence: 6, thread: null, meetup: { available: false } };
  const live: ChatMessage = { ...sharedMessage, id: "6e5d4c3b-2a1f-4e0d-9c8b-7a6f5e4d3c2b", sequence: 7, thread: null, meetup: meetupCard };
  await renderChat([gone, live]);
  const rows = [...container.querySelectorAll(".chat-message")];
  expect(rows[0]?.querySelector(".chat-gone")?.textContent).toBe("This meetup is no longer available.");
  expect(rows[0]?.querySelector(".chat-card-kind")?.textContent).toBe("Meetup");
  expect(rows[0]?.querySelector(".chat-card a")).toBeNull();
  expect(rows[1]?.querySelector(".chat-gone")).toBeNull();
  expect(rows[1]?.querySelector(".chat-card a")?.getAttribute("href")).toBe("/c/sunday-table/meetups/" + meetup.id);
});

describe("replying in a shared Meetup card", () => {
  const no = { answer: "no", version: 1, declineReason: "time", participationMode: null } as const;
  const yes = { answer: "yes", version: 1, declineReason: null, participationMode: "online" } as const;
  const projection = (answer: "yes" | "no") => ({
    ...meetupCard, mode: "hybrid" as const,
    viewerReply: { ownAnswer: answer, replyVersion: 1, proposalRevision: 1, canRsvp: true, viewerIsOrganizer: false, going: 1 },
  });
  const detail = (ownRsvp: MeetupDetail["ownRsvp"], canRsvp = true): MeetupDetail => ({
    ...meetup, mode: "hybrid", organizerDisplayName: "River", description: "", location: "Garden", meetingUrl: "https://meet.example.test/room", arrivalNote: "",
    proposalRevision: 1, ownRsvp, ownAttendanceShown: true, counts: { yes: 1, maybe: 0, no: 0 }, attendees: [], declineReasons: null,
    awaitingReplyCount: null, canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp, canJoin: false, feedback: null,
  });

  async function openChange() {
    await vi.waitFor(() => expect(button("Change")).toBeDefined());
    await interact(() => { button("Change").focus(); button("Change").click(); });
  }

  it.each(["no", null] as const)("closes the slot and focuses the link when Change reads a closed Meetup with answer %s", async (answer) => {
    let caughtUp = 0;
    vi.stubGlobal("fetch", withPins(vi.fn((path: string) => {
      if (path.endsWith(`/meetups/${meetup.id}`)) return Promise.resolve(Response.json(detail({ ...no, answer, declineReason: answer ? "time" : null }, false)));
      if (path.includes("/changes?")) caughtUp++;
      return Promise.resolve(Response.json({ changes: [], nextCursor: 7, capturedCursor: 7, hasMore: false, feedHead: 4, resetRequired: false }));
    })));
    await renderChat([{ ...firstMessage, meetup: projection("no") }]);
    await openChange();
    await vi.waitFor(() => expect(caughtUp).toBeGreaterThan(0));
    expect(container.querySelector(".chat-meetup-reply")).toBeNull();
    expect(container.querySelector(".chat-meetup-closed")?.textContent ?? null).toBe(answer ? "Can’t go" : null);
    expect(document.activeElement).toBe(container.querySelector(".chat-meetup-facts a"));
  });

  it.each([no, yes])("keeps private input for $answer when only the Meetup version changes", async (reply) => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json(detail(reply)))));
    const render = (version: number) => interact(() => root.render(
      <ChatMessageMeetup meetup={{ ...projection(reply.answer), version }} community={community} navigate={undefined} onRefresh={() => undefined} />,
    ));
    await render(1);
    await openChange();
    expect(container.querySelector("dialog[open]")).not.toBeNull();
    await render(2);
    if (reply.answer === "no") expect(button("The time doesn’t work").getAttribute("aria-pressed")).toBe("true");
    else {
      await interact(() => button("Yes").click());
      expect(container.querySelector<HTMLInputElement>('dialog[open] input[value="online"]')?.checked).toBe(true);
    }
  });
});

it("leaves Share a Meetup out of Chat actions while Meetups is off, and keeps Share a Discussion", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  await act(() => Promise.resolve(root.render(
    <ChatPageView community={{ ...community, features: ["members-directory", "discussions"] }} feed="community" initial={{ ...initial, items: [] }} contextMessageId={undefined} />,
  )));
  await interact(() => button("Chat actions").click());
  expect([...container.querySelectorAll(".chat-composer-menu a")].map((link) => link.textContent)).toEqual(["Share a Discussion"]);
});

it("offers a poll without shared content actions to an Announcement author", async () => {
  vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({})))));
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="announcements" initial={{ ...initial, items: [] }} contextMessageId={undefined} />)));
  expect(container.querySelector("textarea[name=message]")).not.toBeNull();
  await interact(() => button("Chat actions").click());
  expect([...container.querySelectorAll(".chat-composer-menu > *")].map((entry) => entry.textContent)).toEqual(["Create a poll"]);
  expect(button("Send")).toBeDefined();
});

const reportBase = "/api/communities/" + community.id + "/chat/community/messages/" + firstMessage.id;
const reportPreview = { audience: "owners", messageVersion: 1, hasOpenReport: false, evidenceDays: 30, backupDays: 30 };
const reportReceipt = {
  id: "8f1ac8a4-91c3-4fb8-a3c4-3f1a8d6c1a10", feed: "community", messageId: firstMessage.id, status: "open",
  submittedAt: "2026-12-11T10:00:00.000Z", expiresAt: "2027-01-10T10:00:00.000Z",
};

type ReportCall = { url: string; init: RequestInit | undefined };
type ReportReply = () => Response | Promise<Response>;

/** Answers each report request from a queue, so a test can script a sequence of replies per endpoint. */
function reportApi(replies: { preview?: ReportReply[]; submit?: ReportReply[]; around?: ReportReply[] }) {
  const calls: ReportCall[] = [];
  const queues = {
    preview: [...(replies.preview ?? [() => Response.json(reportPreview)])],
    submit: [...(replies.submit ?? [])],
    around: [...(replies.around ?? [])],
  };
  vi.stubGlobal("fetch", withPins(vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const key = url.endsWith("/report-preview") ? "preview" : url.endsWith("/reports") ? "submit" : url.includes("/messages?around=") ? "around" : undefined;
    const queue = key ? queues[key] : undefined;
    const reply = queue && (queue.length > 1 ? queue.shift() : queue[0]);
    return Promise.resolve(reply ? reply() : Response.json({}));
  })));
  return calls;
}

async function renderReporting(notices: string[] = [], page: ChatPage = initial) {
  await act(() => Promise.resolve(root.render(<NoticeContext.Provider value={(text) => { notices.push(text); }}>
    <ChatPageView community={community} feed="community" initial={page} contextMessageId={undefined} /></NoticeContext.Provider>)));
}

const headerOf = (call: ReportCall | undefined, name: string) => new Headers(call?.init?.headers).get(name);
const reportForm = () => container.querySelector("form[aria-label='Report message']");
const reportButtons = () => [...reportForm()?.querySelectorAll("button") ?? []].map((item) => item.textContent);
const settle = () => act(async () => { await (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(10) : new Promise((resolve) => setTimeout(resolve, 10))); });
function writeReason(value: string) {
  const input = reportForm()?.querySelector("textarea");
  if (!(input instanceof HTMLTextAreaElement)) throw new Error("Missing reason field");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
async function openReport() {
  await interact(() => button("Message actions").click());
  await interact(() => button("Report").click());
  await settle();
}

it("offers Report only on another member's message that is not removed", async () => {
  const own = { ...firstMessage, id: "a60f3249-b8c5-4c0b-a239-b1c87352fd29", sequence: 5, isOwn: true };
  const removed = { ...firstMessage, id: "0922a235-86a7-4b9f-8b69-bbd81dc6b17d", sequence: 6, body: null, removed: true };
  const former = { ...firstMessage, id: "11ebc2cf-0cff-417b-94c8-394d56cae67e", sequence: 7, author: null };
  reportApi({});
  await renderReporting([], { ...initial, items: [firstMessage, own, removed, former] });
  const reportable = async (id: string) => {
    const opener = container.querySelector(`#message-${id} .chat-message-toolbar button[aria-label='Message actions']`);
    if (!(opener instanceof HTMLButtonElement)) return undefined;
    await interact(() => opener.click());
    const offered = [...container.querySelectorAll("dialog button")].some((item) => item.textContent === "Report");
    await interact(() => button("Close").click());
    return offered;
  };
  expect(await reportable(firstMessage.id)).toBe(true);
  expect(await reportable(own.id)).toBe(false);
  expect(await reportable(removed.id)).toBeUndefined();
  expect(await reportable(former.id)).toBe(false);
});

it("tells the member who receives the report, what is shared, and how long it is kept", async () => {
  const calls = reportApi({});
  await renderReporting();
  expect(calls.some((call) => call.url.endsWith("/report-preview"))).toBe(false);
  await openReport();
  expect(calls.find((call) => call.url.endsWith("/report-preview"))?.url).toBe(reportBase + "/report-preview");
  const form = reportForm();
  expect(form?.textContent).toContain("This report goes to the owners of Sunday Table.");
  expect(form?.querySelector("blockquote")?.textContent).toBe("Welcome to the table");
  expect(form?.textContent).toContain("Your name in this community: North");
  expect(form?.textContent).toContain("Your reason, if you add one");
  expect(form?.textContent).toContain("Owners can read the reported text for 30 days. Backups can keep it for up to 30 more days.");
  expect(form?.textContent).toContain("The author isn’t told, and the message isn’t removed.");
  expect(form?.querySelector("label")?.textContent).toBe("Reason (optional)");
  expect(form?.querySelector("textarea")?.maxLength).toBe(500);
  expect(reportButtons()).toEqual(["Send report", "Cancel"]);
  expect(form?.getAttribute("aria-busy")).toBe("false");
});

it("names Folkstead staff as the audience when the author is the only owner", async () => {
  reportApi({ preview: [() => Response.json({ ...reportPreview, audience: "staff" })] });
  await renderReporting();
  await openReport();
  const text = reportForm()?.textContent;
  expect(text).toContain("This report goes to Folkstead staff, because the message is from this community’s only owner. Staff see this report only, not the rest of the community.");
  expect(text).toContain("Staff can read the reported text for 30 days. Backups can keep it for up to 30 more days.");
});

it("offers only Close when nobody can review the report or it was already sent", async () => {
  reportApi({ preview: [() => Response.json({ ...reportPreview, audience: "unavailable" })] });
  await renderReporting();
  await openReport();
  expect(reportForm()?.textContent).toContain("Nobody is available to review a report about this message right now.");
  expect(reportButtons()).toEqual(["Close"]);
  expect(reportForm()?.querySelector("textarea")).toBeNull();
  await interact(() => button("Close").click());
  expect(reportForm()).toBeNull();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Message actions");

  reportApi({ preview: [() => Response.json({ ...reportPreview, hasOpenReport: true })] });
  await openReport();
  expect(reportForm()?.textContent).toContain("You already reported this message.");
  expect(reportButtons()).toEqual(["Close"]);
  expect(reportForm()?.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/chat/reports/mine");
});

it("sends the reported version and reason with one idempotency key, then confirms and returns focus", async () => {
  const notices: string[] = [];
  const calls = reportApi({ submit: [() => Response.json(reportReceipt, { status: 201 })] });
  await renderReporting(notices);
  await openReport();
  await interact(() => writeReason("  Spreading rumors  "));
  await interact(() => button("Send report").click());
  await settle();
  const submit = calls.find((call) => call.url.endsWith("/reports"));
  expect(submit?.url).toBe(reportBase + "/reports");
  expect(submit?.init?.method).toBe("POST");
  expect(submit?.init?.body).toBe(JSON.stringify({ expectedMessageVersion: 1, expectedAudience: "owners", reason: "Spreading rumors" }));
  expect(headerOf(submit, "idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
  expect(notices).toEqual(["Report sent."]);
  expect(reportForm()).toBeNull();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Message actions");
});

it("omits an empty reason", async () => {
  const calls = reportApi({ submit: [() => Response.json(reportReceipt, { status: 201 })] });
  await renderReporting();
  await openReport();
  await interact(() => button("Send report").click());
  await settle();
  expect(calls.find((call) => call.url.endsWith("/reports"))?.init?.body).toBe(JSON.stringify({ expectedMessageVersion: 1, expectedAudience: "owners" }));
});

it("keeps the reason, reloads the message, and asks for a new review when the message changed", async () => {
  const changed = { ...firstMessage, version: 2, body: "Welcome, everyone", edited: true };
  const calls = reportApi({
    preview: [() => Response.json(reportPreview), () => Response.json({ ...reportPreview, messageVersion: 2 })],
    submit: [() => Response.json({ code: "CHAT_VERSION_CONFLICT" }, { status: 409 }), () => Response.json(reportReceipt, { status: 201 })],
    around: [() => Response.json({ ...initial, items: [changed] })],
  });
  await renderReporting();
  await openReport();
  await interact(() => writeReason("Please look"));
  await interact(() => button("Send report").click());
  await settle();
  await settle();
  expect(reportForm()?.querySelector("[role=alert]")?.textContent).toBe("This message changed. Review it, then send your report again.");
  expect(reportForm()?.querySelector("textarea")?.value).toBe("Please look");
  expect(reportForm()?.querySelector("blockquote")?.textContent).toBe("Welcome, everyone");
  expect(calls.filter((call) => call.url.endsWith("/report-preview"))).toHaveLength(2);
  await interact(() => button("Send report").click());
  await settle();
  const submits = calls.filter((call) => call.url.endsWith("/reports"));
  expect(submits[1]?.init?.body).toBe(JSON.stringify({ expectedMessageVersion: 2, expectedAudience: "owners", reason: "Please look" }));
  expect(headerOf(submits[1], "idempotency-key")).not.toBe(headerOf(submits[0], "idempotency-key"));
  expect(reportForm()).toBeNull();
});

it("explains that nobody can review the report when the audience disappears before sending", async () => {
  reportApi({ submit: [() => Response.json({ code: "CHAT_REPORT_NO_REVIEWER" }, { status: 409 })] });
  await renderReporting();
  await openReport();
  await interact(() => button("Send report").click());
  await settle();
  expect(reportForm()?.textContent).toContain("Nobody is available to review a report about this message right now.");
  expect(reportButtons()).toEqual(["Close"]);
});

it("says when the daily report limit is reached and keeps the reason", async () => {
  reportApi({ submit: [() => Response.json({ code: "CHAT_REPORT_RATE_LIMITED" }, { status: 429 })] });
  await renderReporting();
  await openReport();
  await interact(() => writeReason("Because"));
  await interact(() => button("Send report").click());
  await settle();
  expect(reportForm()?.querySelector("[role=alert]")?.textContent).toBe("You’ve sent the most reports allowed for today. Try again tomorrow.");
  expect(reportForm()?.querySelector("textarea")?.value).toBe("Because");
});

it("keeps the reason after a lost response and retries with the same key", async () => {
  const calls = reportApi({ submit: [() => { throw new TypeError("Lost response"); }, () => Response.json(reportReceipt, { status: 201 })] });
  await renderReporting();
  await openReport();
  await interact(() => writeReason("Because"));
  await interact(() => button("Send report").click());
  await settle();
  expect(reportForm()?.querySelector("[role=alert]")?.textContent).toBe("We couldn’t send your report. Your reason is still here; send it again.");
  expect(reportForm()?.querySelector("textarea")?.value).toBe("Because");
  await interact(() => button("Send report").click());
  await settle();
  const submits = calls.filter((call) => call.url.endsWith("/reports"));
  expect(submits).toHaveLength(2);
  expect(headerOf(submits[1], "idempotency-key")).toBe(headerOf(submits[0], "idempotency-key"));
  expect(submits[1]?.init?.body).toBe(submits[0]?.init?.body);
  expect(reportForm()).toBeNull();
});

it("holds the Send report button busy and blocks a second submission while sending", async () => {
  const sending = Promise.withResolvers<Response>();
  const calls = reportApi({ submit: [() => sending.promise] });
  await renderReporting();
  await openReport();
  await interact(() => button("Send report").click());
  expect(reportForm()?.getAttribute("aria-busy")).toBe("true");
  expect(button("Send report").disabled).toBe(true);
  expect(button("Send report").getAttribute("aria-busy")).toBe("true");
  expect(button("Send report").textContent).toBe("Send report");
  await interact(() => button("Send report").click());
  expect(calls.filter((call) => call.url.endsWith("/reports"))).toHaveLength(1);
  await interact(() => sending.resolve(Response.json(reportReceipt, { status: 201 })));
  await settle();
  expect(reportForm()).toBeNull();
});

describe("message bubbles and actions", () => {
  const mine: ChatMessage = { ...firstMessage, id: "a60f3249-b8c5-4c0b-a239-b1c87352fd29", sequence: 5, body: "Bringing soup", isOwn: true };
  let notices: string[] = [];
  beforeEach(() => { notices = []; });
  const render = (items: ChatMessage[], options: { as?: Community; feed?: "community" | "announcements" } = {}) => act(() => Promise.resolve(root.render(
    <NoticeContext.Provider value={(notice) => notices.push(notice)}>
      <ChatPageView community={options.as ?? community} feed={options.feed ?? "community"} initial={{ ...initial, items, firstUnreadSequence: null }} contextMessageId={undefined} />
    </NoticeContext.Provider>,
  )));
  const bubble = (message: ChatMessage) => {
    const found = container.querySelector<HTMLElement>("#message-" + message.id);
    if (!found) throw new Error("Missing message");
    return found;
  };
  const pointer = (target: Element, type: string, init: PointerEventInit = {}) => interact(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "touch", isPrimary: true, ...init }));
  });
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); return Promise.resolve(); });
  const sheet = () => container.querySelector("dialog.sheet[open]");
  const sheetButton = (name: string) => {
    const found = [...sheet()?.querySelectorAll("button") ?? []].find((item) => (item.getAttribute("aria-label") ?? item.textContent) === name);
    if (!found) throw new Error("Missing sheet button: " + name);
    return found;
  };
  const sheetButtons = () => [...sheet()?.querySelectorAll("button") ?? []].map((item) => item.getAttribute("aria-label") ?? item.textContent);
  const openSheet = (message: ChatMessage) => interact(() => {
    const opener = bubble(message).querySelector<HTMLButtonElement>(".chat-message-toolbar button[aria-label='Message actions']");
    opener?.focus();
    opener?.click();
  });

  it("aligns the viewer's own messages and the pending message to the end", async () => {
    vi.stubGlobal("fetch", withPins(vi.fn(() => new Promise<Response>(() => undefined))));
    await render([firstMessage, mine]);
    expect(bubble(firstMessage).classList.contains("own-message")).toBe(false);
    expect(bubble(mine).classList.contains("own-message")).toBe(true);
    await interact(() => write("On my way"));
    await interact(() => button("Send").click());
    expect(container.querySelector(".chat-outbound")?.classList.contains("own-message")).toBe(true);
  });

  it("shows the sender and time above another member's bubble, and the time under the viewer's own", async () => {
    await render([firstMessage, mine]);
    const parts = (message: ChatMessage) => [...bubble(message).children].map((child) => child.className);
    expect(parts(firstMessage)).toEqual(["chat-message-meta", "chat-message-body"]);
    expect(bubble(firstMessage).querySelector(".chat-message-meta")?.textContent).toMatch(/^River\d/);
    expect(parts(mine)).toEqual(["sr-only", "chat-message-body", "chat-message-meta"]);
    expect(bubble(mine).querySelector(".chat-message-meta")?.children[0]?.tagName).toBe("TIME");
  });

  it("opens the action sheet on a touch tap and returns focus to the message", async () => {
    vi.useFakeTimers();
    await render([firstMessage]);
    const message = bubble(firstMessage);
    const target = message.querySelector(".message-text");
    if (!target) throw new Error("Missing message text");
    await pointer(target, "pointerdown");
    expect(sheet()).toBeNull();
    await pointer(target, "pointerup");
    expect(sheet()?.querySelector("h2")?.textContent).toBe("Message Actions");
    await interact(() => button("Close").click());
    expect(document.activeElement).toBe(message);
    await advance(500);
    expect(sheet()).toBeNull();
  });

  it.each(["move", "cancel", "scroll", "second finger", "mouse", "selection"])("ignores a bubble release after %s", async (reason) => {
    vi.useFakeTimers();
    await render([firstMessage]);
    const target = bubble(firstMessage).querySelector(".message-text");
    if (!target) throw new Error("Missing message text");
    const input = reason === "mouse" ? { pointerType: "mouse" } : {};
    await pointer(target, "pointerdown", input);
    if (reason === "move") await pointer(target, "pointermove", { clientX: 15 });
    if (reason === "cancel") await pointer(target, "pointercancel");
    if (reason === "scroll") target.closest(".chat-timeline")?.dispatchEvent(new Event("scroll"));
    if (reason === "second finger") await pointer(document.body, "pointerdown", { pointerId: 2, isPrimary: false });
    if (reason === "selection") window.getSelection()?.selectAllChildren(target);
    try {
      await pointer(target, "pointerup", input);
      await advance(500);
      expect(sheet()).toBeNull();
    } finally {
      if (reason === "selection") window.getSelection()?.removeAllRanges();
    }
  });

  it("opens the action sheet after holding a touch for 500 ms", async () => {
    vi.useFakeTimers();
    await render([firstMessage]);
    const target = bubble(firstMessage);
    await pointer(target, "pointerdown");
    await advance(499);
    expect(sheet()).toBeNull();
    await advance(1);
    expect(sheet()?.querySelector("h2")?.textContent).toBe("Message Actions");
    expect(target.dataset["selected"]).toBe("true");
    await interact(() => button("Close").click());
    expect(target.dataset["selected"]).toBeUndefined();
    // The touch button is invisible after a hold, so focus goes to the message itself.
    expect(document.activeElement).toBe(target);
  });

  it.each([
    ["a mouse press", () => ({ pointerType: "mouse" }), "pointerdown"],
    ["a second finger", () => ({ isPrimary: false, pointerId: 2 }), "pointerdown"],
  ])("does not start a hold from %s", async (_name, init, type) => {
    vi.useFakeTimers();
    await render([firstMessage]);
    await pointer(bubble(firstMessage), type, init());
    await advance(600);
    expect(sheet()).toBeNull();
  });

  it.each(["pointerup", "pointercancel"])("cancels the hold on %s", async (type) => {
    vi.useFakeTimers();
    await render([firstMessage]);
    await pointer(bubble(firstMessage), "pointerdown");
    await advance(300);
    await pointer(bubble(firstMessage), type);
    await advance(600);
    expect(sheet()).toBeNull();
  });

  it("cancels the hold when the finger moves more than 10 px, but not for a smaller wobble", async () => {
    vi.useFakeTimers();
    await render([firstMessage]);
    await pointer(bubble(firstMessage), "pointerdown", { clientX: 10, clientY: 10 });
    await pointer(bubble(firstMessage), "pointermove", { clientX: 15, clientY: 15 });
    await advance(500);
    expect(sheet()).not.toBeNull();
    await interact(() => button("Close").click());
    await pointer(bubble(firstMessage), "pointerdown", { clientX: 10, clientY: 10 });
    await pointer(bubble(firstMessage), "pointermove", { clientX: 10, clientY: 25 });
    await advance(600);
    expect(sheet()).toBeNull();
  });

  it("cancels the hold when the timeline scrolls or the press starts on a button or link", async () => {
    vi.useFakeTimers();
    const quoted = { ...firstMessage, quote: { messageId: mine.id, version: 1, body: "Bringing soup", edited: false, unavailable: false } };
    await render([quoted]);
    await pointer(bubble(quoted), "pointerdown");
    await interact(() => { container.querySelector(".chat-timeline")?.dispatchEvent(new Event("scroll")); });
    await advance(600);
    expect(sheet()).toBeNull();
    const link = bubble(quoted).querySelector("a");
    if (!link) throw new Error("Missing quote link");
    await pointer(link, "pointerdown");
    await advance(600);
    expect(sheet()).toBeNull();
  });

  it("prevents the context menu while a hold is pending or the sheet is open", async () => {
    vi.useFakeTimers();
    await render([firstMessage]);
    const menu = () => {
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      bubble(firstMessage).dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(menu()).toBe(false);
    await pointer(bubble(firstMessage), "pointerdown");
    expect(menu()).toBe(true);
    await advance(500);
    expect(menu()).toBe(true);
  });

  it("lists only the actions the viewer may take", async () => {
    await render([firstMessage, mine]);
    await openSheet(firstMessage);
    expect(sheetButtons()).toEqual(["Close", "Like", "Love", "Laugh", "Celebrate", "Surprised", "Folded hands", "Reply", "Copy text", "Copy link", "Pin for everyone", "Report", "Remove"]);
    await interact(() => button("Close").click());
    await openSheet(mine);
    expect(sheetButtons()).toEqual(["Close", "Like", "Love", "Laugh", "Celebrate", "Surprised", "Folded hands", "Reply", "Edit", "Copy text", "Copy link", "Pin for everyone", "Remove"]);
    const member: Community = { ...community, membership: { displayName: "Guest", role: "member" } };
    await interact(() => button("Close").click());
    await render([{ ...firstMessage, feed: "announcements" }, { ...mine, feed: "announcements" }], { as: member, feed: "announcements" });
    await openSheet(firstMessage);
    expect(sheetButtons()).toEqual(["Close", "Like", "Love", "Laugh", "Celebrate", "Surprised", "Folded hands", "Copy text", "Copy link", "Report"]);
    await interact(() => button("Close").click());
    await openSheet(mine);
    expect(sheetButtons()).toEqual(["Close", "Like", "Love", "Laugh", "Celebrate", "Surprised", "Folded hands", "Copy text", "Copy link", "Remove"]);
  });

  it("offers Unpin for a pinned message and keeps the other actions out of the toolbar for a reader", async () => {
    const member: Community = { ...community, membership: { displayName: "Guest", role: "member" } };
    await render([{ ...firstMessage, feed: "announcements", pinned: true }], { as: member, feed: "announcements" });
    const toolbar = [...bubble(firstMessage).querySelectorAll(".chat-message-toolbar button")].map((item) => item.getAttribute("aria-label"));
    expect(toolbar).toEqual(["Add reaction", "Message actions"]);
    const owner = [...container.querySelectorAll(".chat-message-toolbar button")].every((item) => item.getAttribute("title") === item.getAttribute("aria-label"));
    expect(owner).toBe(true);
    await render([{ ...firstMessage, pinned: true }]);
    await openSheet(firstMessage);
    expect(sheetButtons()).toContain("Unpin for everyone");
  });

  it("closes on Escape and the close button and returns focus to the opener", async () => {
    await render([firstMessage]);
    await openSheet(firstMessage);
    const opener = bubble(firstMessage).querySelector(".chat-message-toolbar button[aria-label='Message actions']");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close");
    await interact(() => { sheet()?.dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(opener);
    await openSheet(firstMessage);
    await interact(() => button("Close").click());
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes on a backdrop press and click, but not on a release click that began elsewhere", async () => {
    await render([firstMessage]);
    await openSheet(firstMessage);
    const dialog = sheet();
    if (!dialog) throw new Error("Missing sheet");
    const click = (init: MouseEventInit) => interact(() => { dialog.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init })); });
    await click({ clientX: -5, clientY: -5 });
    expect(sheet()).not.toBeNull();
    await pointer(dialog, "pointerdown", { clientX: -5, clientY: -5 });
    await click({ clientX: -5, clientY: -5 });
    expect(sheet()).toBeNull();
  });

  it("puts a quoted reply after the author line and before the body, and first when grouped", async () => {
    const quote = { messageId: firstMessage.id, version: 1, body: "Welcome to the table", edited: false, unavailable: false };
    const reply: ChatMessage = { ...firstMessage, id: "b3a0f1c2-7d4e-4f55-8a11-2c9d3e4f5a66", sequence: 6, body: "Thanks!", createdAt: "2026-12-10T19:00:00.000Z", quote };
    const follow: ChatMessage = { ...reply, id: "c4b1a2d3-8e5f-4066-9b22-3dae4f506b77", sequence: 7, body: "Second thought", createdAt: "2026-12-10T19:01:00.000Z" };
    await render([reply, follow]);
    const order = (message: ChatMessage) => [...bubble(message).querySelectorAll(".chat-message-meta, :scope > .sr-only, .chat-quote, .message-text")]
      .map((part) => part.className.replace("hint ", ""));
    expect(order(reply)).toEqual(["chat-message-meta", "chat-quote", "message-text"]);
    const grouped = { ...follow, quote };
    await render([reply, grouped]);
    expect(bubble(grouped).hasAttribute("data-grouped")).toBe(true);
    expect(order(grouped)).toEqual(["sr-only", "chat-quote", "message-text"]);
  });

  it("returns focus to the opener after a keyboard-opened sheet closes", async () => {
    await render([firstMessage]);
    await openSheet(firstMessage);
    const opener = bubble(firstMessage).querySelector(".chat-message-toolbar button[aria-label='Message actions']");
    await interact(() => button("Close").click());
    expect(document.activeElement).toBe(opener);
  });

  it("focuses the composer when replying from the sheet or the toolbar", async () => {
    await render([firstMessage]);
    const field = container.querySelector("textarea[name=message]");
    await openSheet(firstMessage);
    await interact(() => sheetButton("Reply").click());
    expect(document.activeElement).toBe(field);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await interact(() => bubble(firstMessage).querySelector<HTMLButtonElement>(".chat-message-toolbar button[aria-label='Reply']")?.click());
    expect(document.activeElement).toBe(field);
  });

  it("opens the sheet from the Message actions button with the keyboard path and reply closes it", async () => {
    await render([firstMessage]);
    await interact(() => bubble(firstMessage).querySelector<HTMLButtonElement>(".chat-message-more")?.click());
    expect(sheet()).not.toBeNull();
    await interact(() => sheetButton("Reply").click());
    expect(sheet()).toBeNull();
    expect(container.textContent).toContain("Replying to River: Welcome to the table");
  });

  it("copies the link, closes the sheet, and reports the result", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await render([firstMessage]);
    await openSheet(firstMessage);
    await interact(() => button("Copy link").click());
    await settle();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("message=" + firstMessage.id));
    expect(sheet()).toBeNull();
    expect(notices).toEqual(["Link copied."]);
  });

  it("copies a message's text as it was written, and offers it only where there is some", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const written = { ...firstMessage, body: "**Bring** soup\n\nand bread" };
    const photo = { ...mine, body: null, photo: { width: 40, height: 20 } };
    await render([written, photo]);
    await openSheet(written);
    expect(sheet()?.querySelector(".chat-sheet-message .author")?.textContent).toBe("River");
    expect(sheet()?.querySelector(".chat-sheet-message blockquote")?.textContent).toBe("Bring soup and bread");
    await interact(() => button("Copy text").click());
    await settle();
    expect(writeText).toHaveBeenCalledWith(written.body);
    expect(sheet()).toBeNull();
    expect(notices).toEqual(["Text copied."]);
    await openSheet(photo);
    expect(sheet()?.querySelector("blockquote")?.textContent).toBe("Photo");
    expect(sheetButtons()).not.toContain("Copy text");
    expect(sheetButtons()).toContain("Copy link");
  });

  it("says a hidden photo is unavailable in its excerpt", async () => {
    const hidden = { ...mine, body: null, photo: null, photoHidden: true as const };
    await render([hidden]);
    await openSheet(hidden);
    expect(sheet()?.querySelector("blockquote")?.textContent).toBe("This photo is no longer available.");
  });

  it("keeps the sheet open and says so when the link cannot be copied", async () => {
    vi.stubGlobal("navigator", {});
    await render([firstMessage]);
    await openSheet(firstMessage);
    await interact(() => button("Copy link").click());
    await settle();
    expect(sheet()?.querySelector("[role=alert]")?.textContent).toBe("We couldn’t copy the link. Please try again.");
  });

  it("reacts from the sheet and closes it", async () => {
    const requests: RequestInit[] = [];
    vi.stubGlobal("fetch", withPins(vi.fn((_input: string, init?: RequestInit) => {
      requests.push(init ?? {});
      return Promise.resolve(Response.json({ ...firstMessage, reactionRevision: 1, reactions: [{ emoji: "love", count: 1, isOwn: true }] }));
    })));
    await render([firstMessage]);
    await openSheet(firstMessage);
    expect(button("Love").getAttribute("aria-pressed")).toBe("false");
    await interact(() => button("Love").click());
    await settle();
    expect(sheet()).toBeNull();
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.body).toContain('"emoji":"love"');
    expect(container.querySelector('button[aria-label="Love, 1 reaction"]')?.getAttribute("aria-pressed")).toBe("true");
  });

  it("offers six reactions in order, sends Folded hands, and shows each kind as a named pill", async () => {
    const requests: RequestInit[] = [];
    vi.stubGlobal("fetch", withPins(vi.fn((_input: string, init?: RequestInit) => {
      requests.push(init ?? {});
      return Promise.resolve(Response.json({ ...firstMessage, reactionRevision: 1, reactions: [{ emoji: "folded-hands", count: 1, isOwn: true }] }));
    })));
    const names = ["Like", "Love", "Laugh", "Celebrate", "Surprised", "Folded hands"];
    await render([firstMessage]);
    await interact(() => button("Add reaction").click());
    expect([...container.querySelectorAll(".chat-reaction-picker .chat-reaction-option")].map((item) => item.getAttribute("aria-label"))).toEqual(names);
    await interact(() => container.querySelector<HTMLButtonElement>(".chat-reaction-picker .chat-reaction-option[aria-label='Folded hands']")?.click());
    await settle();
    expect(requests[0]?.body).toContain('"emoji":"folded-hands"');
    expect(requests[0]?.body).toContain('"active":true');
    await openSheet(firstMessage);
    expect([...sheet()?.querySelectorAll(".chat-reaction-option") ?? []].map((item) => item.getAttribute("aria-label"))).toEqual(names);
    expect(container.querySelector('button[aria-label="Folded hands, 1 reaction"]')?.getAttribute("aria-pressed")).toBe("true");
  });

  it("renders laugh, surprised, and folded hands reactions as pills in order", async () => {
    await render([{ ...firstMessage, reactionRevision: 3, reactions: [
      { emoji: "folded-hands", count: 1, isOwn: false }, { emoji: "laugh", count: 2, isOwn: true }, { emoji: "surprised", count: 1, isOwn: false },
    ] }]);
    expect([...bubble(firstMessage).querySelectorAll(".chat-reaction")].map((item) => item.getAttribute("aria-label")))
      .toEqual(["Laugh, 2 reactions", "Surprised, 1 reaction", "Folded hands, 1 reaction"]);
  });

  it("pins from the sheet with one operation key and surfaces a failure", async () => {
    const requests: RequestInit[] = [];
    vi.stubGlobal("fetch", withPins(vi.fn((_input: string, init?: RequestInit) => {
      requests.push(init ?? {});
      return requests.length === 1 ? Promise.reject(new TypeError("Lost response")) : Promise.resolve(Response.json({ ...firstMessage, pinned: true, pinRevision: 1 }));
    })));
    await render([firstMessage]);
    await openSheet(firstMessage);
    await interact(() => button("Pin for everyone").click());
    await settle();
    expect(sheet()).toBeNull();
    expect(bubble(firstMessage).querySelector("[role=alert]")?.textContent).toBe("We couldn’t update the pin. Try again.");
    await openSheet(firstMessage);
    await interact(() => button("Pin for everyone").click());
    await settle();
    expect(requests[1]?.body).toBe(requests[0]?.body);
  });

  it("confirms removing your own message in an alert dialog that shows the excerpt", async () => {
    const requests: RequestInit[] = [];
    vi.stubGlobal("fetch", withPins(vi.fn((_input: string, init?: RequestInit) => {
      requests.push(init ?? {});
      return Promise.resolve(Response.json({ ...mine, version: 2, body: null, removed: true }));
    })));
    await render([firstMessage, mine]);
    await interact(() => bubble(mine).querySelector<HTMLButtonElement>(".chat-message-toolbar button[aria-label='Remove']")?.click());
    const dialog = container.querySelector("dialog[open]");
    expect(dialog?.getAttribute("role")).toBe("alertdialog");
    expect(dialog?.querySelector("blockquote")?.textContent).toBe("Bringing soup");
    expect(dialog?.querySelector("input, textarea")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Cancel");
    await interact(() => button("Remove message").click());
    await settle();
    expect(container.querySelector("dialog")).toBeNull();
    expect(requests[0]?.method).toBe("DELETE");
    expect(bubble(mine).textContent).toContain("Message removed");
    expect(bubble(mine).querySelector(".chat-message-toolbar")).toBeNull();
  });

  it("requires an owner's reason to remove another member's message", async () => {
    const requests: RequestInit[] = [];
    vi.stubGlobal("fetch", withPins(vi.fn((_input: string, init?: RequestInit) => {
      requests.push(init ?? {});
      return Promise.resolve(Response.json({ ...firstMessage, version: 2, body: null, removed: true }));
    })));
    await render([firstMessage]);
    await openSheet(firstMessage);
    await interact(() => sheetButton("Remove").click());
    const dialog = container.querySelector("dialog[open]");
    expect(dialog?.getAttribute("role")).toBeNull();
    expect(dialog?.querySelector("label")?.textContent).toBe("Reason");
    expect(button("Remove message").disabled).toBe(true);
    const reason = dialog?.querySelector("input");
    if (!(reason instanceof HTMLInputElement)) throw new Error("Missing reason");
    await interact(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(reason, "Off topic");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await interact(() => button("Remove message").click());
    await settle();
    expect(requests[0]?.body).toContain('"reason":"Off topic"');
    expect(bubble(firstMessage).textContent).toContain("Message removed");
  });

  it("edits inline from the sheet and returns focus to the opener afterwards", async () => {
    vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({ ...mine, version: 2, body: "Bringing bread", edited: true })))));
    await render([mine]);
    await openSheet(mine);
    await interact(() => sheetButton("Edit").click());
    expect(sheet()).toBeNull();
    const editor = bubble(mine).querySelector("textarea");
    expect(editor?.labels?.[0]?.textContent).toBe("Edit message");
    expect(document.activeElement).toBe(editor);
    expect(bubble(mine).querySelector(".chat-message-toolbar")?.hasAttribute("hidden")).toBe(true);
    await interact(() => button("Cancel").click());
    expect(bubble(mine).querySelector("textarea")).toBeNull();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Message actions");
  });

  it("does not show a gesture hint on touch devices", async () => {
    stubTouch(true);
    await render([firstMessage]);
    expect(container.textContent).not.toContain("Press and hold a message for actions.");
  });
});

describe("dividers", () => {
  const at = (daysAgo: number, hours: number, minutes = 0) => {
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    date.setHours(hours, minutes, 0, 0);
    return date.toISOString();
  };
  const message = (sequence: number, createdAt: string, overrides: Partial<ChatMessage> = {}): ChatMessage => ({
    ...firstMessage, id: `00000000-0000-4000-8000-00000000000${sequence}`, sequence, createdAt, updatedAt: createdAt, ...overrides,
  });
  const separators = () => [...container.querySelectorAll("[role=separator]")].map((item) => item.getAttribute("aria-label"));

  it("labels each local day Today, Yesterday, or with the date", async () => {
    const oldest = new Date(2018, 11, 9, 12).toISOString();
    const items = [message(1, oldest), message(2, at(1, 9)), message(3, at(1, 10)), message(4, at(0, 8))];
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community"
      initial={{ ...initial, items, firstUnreadSequence: null }} contextMessageId={undefined} />)));
    const labels = separators();
    expect(labels[0]).toBe("Sun, Dec 9, 2018");
    expect(labels.slice(1)).toEqual(["Yesterday", "Today"]);
    const first = container.querySelector("[role=separator]");
    expect(first?.textContent).toBe("Sun, Dec 9, 2018");
  });

  it("moves Today to Yesterday when the local day rolls over", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 23, 59));
    const items = [message(1, new Date(2026, 11, 10, 12).toISOString())];
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community"
      initial={{ ...initial, items, firstUnreadSequence: null }} contextMessageId={undefined} />)));
    expect(separators()).toEqual(["Today"]);
    await act(() => { vi.advanceTimersByTime(2 * 60_000); return Promise.resolve(); });
    expect(separators()).toEqual(["Yesterday"]);
  });

  it("marks the first unread message with a separator that reads New", async () => {
    const items = [message(3, at(0, 8)), message(4, at(0, 9))];
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community"
      initial={{ ...initial, items, firstUnreadSequence: 4 }} contextMessageId={undefined} />)));
    expect(separators()).toEqual(["Today", "New messages"]);
    expect(container.querySelector(".chat-unread-divider")?.textContent).toBe("New");
  });

  it("breaks grouping at a divider, even within the grouping window", () => {
    const before = message(1, new Date(2026, 11, 9, 23, 59).toISOString());
    const after = message(2, new Date(2026, 11, 10, 0, 1).toISOString());
    const same = message(3, new Date(2026, 11, 10, 0, 3).toISOString());
    expect(groupsWithPrevious(before, after, null)).toBe(false);
    expect(groupsWithPrevious(after, same, null)).toBe(true);
  });
});

describe("activity notices", () => {
  const notice = (sequence: number, kind: NonNullable<ChatMessage["notice"]>, overrides: Partial<ChatMessage> = {}): ChatMessage => ({
    ...firstMessage, id: `00000000-0000-4000-8000-00000000010${sequence}`, sequence, body: null, notice: kind,
    createdAt: "2026-12-10T18:0" + sequence + ":00.000Z", updatedAt: "2026-12-10T18:0" + sequence + ":00.000Z", ...overrides,
  });
  const dana: ChatMessage["author"] = { id: "6b0b8f66-2c2e-4a9e-8d3e-7a1e5c0d9f21", displayName: "Dana" };
  const joined = notice(5, { kind: "member-joined" }, { author: dana });
  const attending = notice(6, { kind: "meetup-attendance", meetup: { id: "5b1f5c4e-3b53-4a4e-9d9c-0f2b1c3d4e5f", title: "Seed swap" }, attendanceShared: true }, { author: dana });
  const anonymous = notice(7, { kind: "meetup-attendance", meetup: { id: "5b1f5c4e-3b53-4a4e-9d9c-0f2b1c3d4e5f", title: "Seed swap" }, attendanceShared: false }, { author: null });
  const noticeRows = () => [...container.querySelectorAll(".chat-join-notice")];

  beforeEach(() => { vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({}))))); });

  it("renders a joined notice as a pill with no bubble controls", async () => {
    await renderChat([joined]);
    const [pill] = noticeRows();
    expect(pill?.textContent).toBe("Dana joined the community.");
    expect(container.querySelector("article.chat-message")).toBeNull();
    expect(container.querySelector("[data-sequence]")).toBeNull();
    expect(container.querySelector(".chat-message-toolbar, .chat-message-more")).toBeNull();
    expect(container.textContent).not.toContain("No messages yet");
  });

  it("renders an attendance notice with a meetup link, and A member when the author is hidden", async () => {
    await renderChat([attending, anonymous]);
    const [named, hidden] = noticeRows();
    expect(named?.textContent).toBe("Dana is attending Seed swap!");
    expect(named?.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/meetups/5b1f5c4e-3b53-4a4e-9d9c-0f2b1c3d4e5f");
    expect(hidden?.textContent).toBe("A member is attending Seed swap!");
    expect(hidden?.querySelector("a")?.textContent).toBe("Seed swap");
  });

  it("breaks grouping so the next message shows its author", async () => {
    const before = { ...firstMessage, sequence: 4, createdAt: "2026-12-10T18:00:00.000Z" };
    const after = { ...firstMessage, id: "9d3a0a53-6f42-4a64-93a3-0c1f6a1f6a11", sequence: 8, body: "After the notice", createdAt: "2026-12-10T18:02:00.000Z" };
    expect(groupsWithPrevious(before, { ...joined, createdAt: "2026-12-10T18:01:00.000Z" }, null)).toBe(false);
    expect(groupsWithPrevious({ ...joined, createdAt: "2026-12-10T18:01:00.000Z" }, after, null)).toBe(false);
    await renderChat([before, joined, after]);
    const articles = [...container.querySelectorAll("article.chat-message")];
    expect(articles).toHaveLength(2);
    expect(articles[1]?.hasAttribute("data-grouped")).toBe(false);
    expect(articles[1]?.textContent).toContain(after.author?.displayName ?? "");
  });

  it("does not count notices as unread", async () => {
    await renderChat([firstMessage, joined, attending], { hasNewer: true });
    expect(container.querySelector("[data-testid=chat-jump]")?.getAttribute("aria-description")).toBe("1 new message");
  });

  it("drops a removed notice entirely, with no tombstone", async () => {
    await renderChat([joined, { ...attending, removed: true, notice: attending.notice }]);
    expect(noticeRows()).toHaveLength(1);
    expect(container.textContent).not.toContain("Message removed");
    expect(container.textContent).not.toContain("is attending");
  });

  it("removes a live notice when its removal arrives in the change feed", async () => {
    const wakeup = captureWakeups();
    const removed = { ...attending, version: 2, removed: true };
    vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({
      changes: [{ cursor: 8, kind: "removed", message: removed }], nextCursor: 8, capturedCursor: 8, hasMore: false, feedHead: 6, resetRequired: false,
    })))));
    await renderChat([joined, attending], { changeCursor: 7 });
    expect(noticeRows()).toHaveLength(2);
    await interact(wakeup);
    expect(noticeRows().map((row) => row.textContent)).toEqual(["Dana joined the community."]);
  });

  it("re-renders the meetup title when an updated notice arrives", async () => {
    const wakeup = captureWakeups();
    const renamed = { ...attending, version: 2, notice: { kind: "meetup-attendance" as const, meetup: { id: "5b1f5c4e-3b53-4a4e-9d9c-0f2b1c3d4e5f", title: "Seed and plant swap" }, attendanceShared: true } };
    vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({
      changes: [{ cursor: 8, kind: "meetup-updated", message: renamed }], nextCursor: 8, capturedCursor: 8, hasMore: false, feedHead: 6, resetRequired: false,
    })))));
    await renderChat([attending], { changeCursor: 7 });
    await interact(wakeup);
    expect(noticeRows()[0]?.textContent).toBe("Dana is attending Seed and plant swap!");
  });

  it("renders nothing for a notice outside the community feed", async () => {
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="announcements"
      initial={{ ...initial, items: [joined], firstUnreadSequence: null }} contextMessageId={undefined} />)));
    expect(noticeRows()).toHaveLength(0);
    expect(container.querySelector("article.chat-message")).toBeNull();
  });
});

describe("celebration cards", () => {
  const dana: NonNullable<ChatMessage["author"]> = { id: "6b0b8f66-2c2e-4a9e-8d3e-7a1e5c0d9f21", displayName: "Dana" };
  const celebration = (sequence: number, overrides: Partial<ChatMessage> = {}, milestone: { unit: "week" | "month" | "year"; count: number } = { unit: "year", count: 1 }): ChatMessage => ({
    ...firstMessage, id: `00000000-0000-4000-8000-00000000020${sequence}`, sequence, body: null, author: dana,
    notice: { kind: "celebration", milestone, fieldName: "Sober Date" },
    createdAt: "2026-12-10T18:0" + sequence + ":00.000Z", updatedAt: "2026-12-10T18:0" + sequence + ":00.000Z", ...overrides,
  });
  const cards = () => [...container.querySelectorAll(".chat-celebration")].map((body) => body.closest("article"));
  const card = () => cards()[0] ?? null;
  const toolbar = () => [...(card()?.querySelectorAll(".chat-message-toolbar button") ?? [])].map((item) => item.getAttribute("aria-label"));

  beforeEach(() => { vi.stubGlobal("fetch", withPins(vi.fn(() => Promise.resolve(Response.json({}))))); });

  it("reads as a Chat card with the kind label, the milestone, and no date", async () => {
    await renderChat([celebration(5)]);
    expect(card()?.querySelector(".chat-message-meta")?.textContent).toContain("Celebration");
    expect(card()?.querySelector(".chat-message-avatar svg")).not.toBeNull();
    const body = card()?.querySelector(".chat-celebration");
    expect(body?.querySelector(".chat-card-kind")?.textContent).toBe("Celebration");
    expect(body?.textContent).toContain("Congratulations, Dana!");
    expect(body?.textContent).toContain("1 year since their Sober Date");
    expect(body?.textContent).not.toMatch(/\d{4}/);
    expect(container.querySelector(".chat-join-notice")).toBeNull();
    expect(container.textContent).not.toContain("No messages yet");
  });

  it("shows the celebrated member's photo beside the congratulations when they have one", async () => {
    await renderChat([celebration(5, { author: { ...dana, photoVersion: "0123456789abcdef" } })]);
    expect(card()?.querySelector(".chat-celebration-member .avatar img")?.getAttribute("src")).toBe(
      "/api/communities/" + community.id + "/members/" + dana.id + "/photo?v=0123456789abcdef");
    expect(card()?.querySelector(".chat-celebration-member span.font-semibold")?.textContent).toBe("Congratulations, Dana!");
  });

  it("names a member who has left as Former member, and pluralizes the milestone", async () => {
    await renderChat([celebration(5, { author: null }, { unit: "week", count: 3 })]);
    expect(card()?.textContent).toContain("Congratulations, Former member!");
    expect(card()?.textContent).toContain("3 weeks since their Sober Date");
  });

  it("offers reacting and replying, but never editing, removing, pinning, or reporting, even to its own member", async () => {
    await renderChat([celebration(5), celebration(6, { isOwn: true })]);
    expect(cards()).toHaveLength(2);
    for (const row of cards()) {
      expect([...(row?.querySelectorAll(".chat-message-toolbar button") ?? [])].map((item) => item.getAttribute("aria-label")))
        .toEqual(["Add reaction", "Reply", "Message actions"]);
    }
    await interact(() => card()?.querySelector<HTMLButtonElement>(".chat-message-toolbar button[aria-label='Message actions']")?.click());
    const tiles = [...container.querySelectorAll(".sheet-rows button")].map((item) => item.textContent);
    expect(tiles).toEqual(["Reply", "Copy link"]);
  });

  it("is never grouped with its neighbours, and does not group the next message", async () => {
    const before = { ...firstMessage, author: dana, sequence: 4, createdAt: "2026-12-10T18:00:00.000Z" };
    const after = { ...firstMessage, id: "9d3a0a53-6f42-4a64-93a3-0c1f6a1f6a11", author: dana, sequence: 6, body: "Thanks", createdAt: "2026-12-10T18:02:00.000Z" };
    await renderChat([before, celebration(5, { createdAt: "2026-12-10T18:01:00.000Z" }), after]);
    expect([...container.querySelectorAll("article.chat-message")].map((row) => row.hasAttribute("data-grouped"))).toEqual([false, false, false]);
  });

  it("shows reactions on the card", async () => {
    await renderChat([celebration(5, { reactions: [{ emoji: "love", count: 2, isOwn: false }] })]);
    expect(card()?.querySelector(".chat-reactions")?.textContent).toContain("2");
  });

  it("is not counted as unread", async () => {
    await renderChat([firstMessage, celebration(5)], { hasNewer: true });
    expect(container.querySelector("[data-testid=chat-jump]")?.getAttribute("aria-description")).toBe("1 new message");
  });

  it("previews a reply to it as Celebrating, with the member and the milestone", async () => {
    await renderChat([celebration(5)]);
    await interact(() => card()?.querySelector<HTMLButtonElement>("button[aria-label='Reply']")?.click());
    expect(container.querySelector(".chat-replying")?.textContent).toContain("Replying to Dana: Celebrating Dana: 1 year");
    expect(toolbar()).toEqual(["Add reaction", "Reply", "Message actions"]);
  });

  it("renders nothing for a celebration outside the community feed", async () => {
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="announcements"
      initial={{ ...initial, items: [celebration(5)], firstUnreadSequence: null }} contextMessageId={undefined} />)));
    expect(card()).toBeNull();
  });
});

describe("following the latest message", () => {
  const second: ChatMessage = { ...firstMessage, id: "7d9d9cb4-6a37-42ab-b2ba-5d7ae8e6bd0e", sequence: 5, body: "A second hello", createdAt: "2026-12-10T18:01:00.000Z" };
  const state = { top: 0, extra: 0 };
  const scrollTo = vi.fn();
  const originals = new Map<string, PropertyDescriptor | undefined>();

  function defineLayout(name: string, descriptor: PropertyDescriptor) {
    originals.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, ...descriptor });
  }
  const timelineOnly = (node: HTMLElement) => node.classList.contains("chat-timeline");
  // Each message is 300 px tall in a 400 px viewport, with 300 px of padding, so one message already scrolls.
  const scrollHeight = (node: HTMLElement) => timelineOnly(node) ? node.querySelectorAll("article").length * 300 + 300 + state.extra : 0;

  beforeEach(() => {
    state.top = 0;
    state.extra = 0;
    scrollTo.mockReset();
    defineLayout("scrollHeight", { get(this: HTMLElement) { return scrollHeight(this); } });
    defineLayout("clientHeight", { get(this: HTMLElement) { return timelineOnly(this) ? 400 : 0; } });
    defineLayout("scrollTop", {
      get(this: HTMLElement) { return timelineOnly(this) ? state.top : 0; },
      set(this: HTMLElement, value: number) { if (timelineOnly(this)) state.top = Math.max(0, Math.min(value, scrollHeight(this) - 400)); },
    });
    defineLayout("scrollTo", { value: scrollTo });
  });

  afterEach(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, name);
    }
    originals.clear();
  });

  async function startFollowing() {
    const wakeup = captureWakeups();
    let arrived = 0;
    const arrival = () => {
      const message = arrived === 0 ? second : { ...second, id: `c60f3249-b8c5-4c0b-a239-b1c87352fd2${arrived}`, sequence: second.sequence + arrived };
      const cursor = 8 + arrived++;
      return { changes: [{ cursor, kind: "created", message }], nextCursor: cursor, capturedCursor: cursor, hasMore: false, feedHead: message.sequence, resetRequired: false };
    };
    vi.stubGlobal("fetch", withPins(vi.fn((input: string) => Promise.resolve(Response.json(input.includes("/messages?")
      ? { ...initial, items: [], hasOlder: false, hasNewer: false }
      : arrival())))));
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community"
      initial={{ ...initial, items: [firstMessage], firstUnreadSequence: null }} contextMessageId={undefined} />)));
    return async () => { await interact(wakeup); await settle(); };
  }
  const timeline = () => {
    const found = container.querySelector<HTMLElement>(".chat-timeline");
    if (!found) throw new Error("Missing timeline");
    return found;
  };
  const jump = () => container.querySelector("[data-testid=chat-jump]");

  it("starts at the bottom and follows a single new message with a smooth scroll", async () => {
    const arrive = await startFollowing();
    expect(state.top).toBe(200);
    expect(jump()).toBeNull();
    await arrive();
    expect(scrollTo).toHaveBeenCalledWith({ top: 500, behavior: "smooth" });
    expect(container.textContent).toContain("A second hello");
    expect(jump()).toBeNull();
  });

  it("moves instantly under reduced motion", async () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)", media: query })));
    const arrive = await startFollowing();
    await arrive();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(state.top).toBe(500);
  });

  it("stops following when the reader scrolls up, shows Jump to bottom with the unread count, and resumes on click", async () => {
    const arrive = await startFollowing();
    await interact(() => { state.top = 0; timeline().dispatchEvent(new Event("scroll")); });
    const button = jump();
    expect(button?.textContent).toBe("1");
    expect(button?.getAttribute("aria-label")).toBe("Jump to bottom");
    expect(button?.getAttribute("aria-description")).toBe("1 new message");
    expect(button?.querySelector("[aria-hidden=true].unread-count")?.textContent).toBe("1");
    await arrive();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(state.top).toBe(0);
    expect(jump()?.getAttribute("aria-description")).toBe("2 new messages");
    // Every later arrival is added and counted too, not only the first one after the reader scrolled up.
    await arrive();
    expect(jump()?.getAttribute("aria-description")).toBe("3 new messages");
    expect(state.top).toBe(0);
    await act(async () => { jump()?.dispatchEvent(new MouseEvent("click", { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(state.top).toBe(800);
    expect(jump()).toBeNull();
    expect(document.activeElement).toBe(timeline());
  });

  it("keeps following after earlier messages load when the timeline still does not overflow", async () => {
    state.extra = -500;
    const older: ChatMessage = { ...firstMessage, id: "0f1e2d3c-4b5a-4968-8a77-665544332211", sequence: 3, body: "Earlier hello", createdAt: "2026-12-10T17:00:00.000Z" };
    vi.stubGlobal("fetch", withPins(vi.fn((input: string) => Promise.resolve(input.includes("beforeSequence")
      ? Response.json({ ...initial, items: [older], hasOlder: false, hasNewer: false })
      : Response.json({})))));
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community"
      initial={{ ...initial, items: [firstMessage], hasOlder: true, firstUnreadSequence: null }} contextMessageId={undefined} />)));
    await interact(() => button("Load earlier messages").click());
    await settle();
    expect(container.textContent).toContain("Earlier hello");
    expect(jump()).toBeNull();
  });

  it("shows Jump to bottom after earlier messages load when the reader is no longer at the bottom", async () => {
    const older: ChatMessage = { ...firstMessage, id: "0f1e2d3c-4b5a-4968-8a77-665544332211", sequence: 3, body: "Earlier hello", createdAt: "2026-12-10T17:00:00.000Z" };
    vi.stubGlobal("fetch", withPins(vi.fn((input: string) => Promise.resolve(input.includes("beforeSequence")
      ? Response.json({ ...initial, items: [older], hasOlder: false, hasNewer: false })
      : Response.json({})))));
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community"
      initial={{ ...initial, items: [firstMessage], hasOlder: true, firstUnreadSequence: null }} contextMessageId={undefined} />)));
    await interact(() => { state.top = 0; timeline().dispatchEvent(new Event("scroll")); });
    await interact(() => button("Load earlier messages").click());
    await settle();
    expect(container.textContent).toContain("Earlier hello");
    expect(jump()).not.toBeNull();
  });

  it("interrupts a smooth scroll when the reader wheels up", async () => {
    const arrive = await startFollowing();
    await arrive();
    expect(scrollTo).toHaveBeenCalledWith({ top: 500, behavior: "smooth" });
    await interact(() => { timeline().dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -40 })); });
    expect(scrollTo).toHaveBeenLastCalledWith({ top: state.top, behavior: "instant" });
    expect(jump()).not.toBeNull();
  });

  it("jumps to the bottom with End and to the top with Home from the focused timeline", async () => {
    await startFollowing();
    await interact(() => { timeline().dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true })); });
    expect(state.top).toBe(0);
    expect(jump()).not.toBeNull();
    await act(async () => { timeline().dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true })); await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(state.top).toBe(200);
    expect(jump()).toBeNull();
  });

  it("loads the newer window before jumping when newer messages are not loaded", async () => {
    const fetcher = vi.fn((input: string) => {
      void input;
      return Promise.resolve(Response.json({ ...initial, items: [second], hasOlder: false, hasNewer: false }));
    });
    vi.stubGlobal("fetch", withPins(fetcher));
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community"
      initial={{ ...initial, items: [firstMessage], hasNewer: true, firstUnreadSequence: null }} contextMessageId={undefined} />)));
    expect(jump()).not.toBeNull();
    await act(async () => { jump()?.dispatchEvent(new MouseEvent("click", { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(fetcher.mock.calls.some(([url]) => String(url).includes("afterSequence=4"))).toBe(true);
    expect(container.textContent).toContain("A second hello");
    expect(jump()).toBeNull();
    expect(state.top).toBe(500);
  });

  it("keeps the bottom pinned while following when the content resizes, and leaves a reader who scrolled up alone", async () => {
    let resized: () => void = () => undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resized = callback; }
      observe() {}
      disconnect() {}
    });
    await startFollowing();
    expect(state.top).toBe(200);
    state.extra = 300;
    await interact(() => resized());
    expect(state.top).toBe(500);
    await interact(() => { state.top = 0; timeline().dispatchEvent(new Event("scroll")); });
    state.extra = 600;
    await interact(() => resized());
    expect(state.top).toBe(0);
    expect(jump()).not.toBeNull();
  });
});

describe("announcements", () => {
  const state = { top: 0 };
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const define = (name: string, descriptor: PropertyDescriptor) => {
    originals.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, ...descriptor });
  };
  const isTimeline = (node: HTMLElement) => node.classList.contains("chat-timeline");
  // Each post is 300 px tall in a 400 px viewport.
  let extra = 0;
  const heightOf = (node: HTMLElement) => isTimeline(node) ? Math.max(400, node.querySelectorAll("article").length * 300 + extra) : 0;

  beforeEach(() => {
    state.top = 0;
    extra = 0;
    define("scrollHeight", { get(this: HTMLElement) { return heightOf(this); } });
    define("clientHeight", { get(this: HTMLElement) { return isTimeline(this) ? 400 : 0; } });
    define("scrollTop", {
      get(this: HTMLElement) { return isTimeline(this) ? state.top : 0; },
      set(this: HTMLElement, value: number) { if (isTimeline(this)) state.top = Math.max(0, Math.min(value, heightOf(this) - 400)); },
    });
    define("getBoundingClientRect", { value(this: HTMLElement) {
      const post = this.closest("article");
      if (!post) return new DOMRect(0, 0, 300, 400);
      return new DOMRect(0, [...container.querySelectorAll("article")].indexOf(post) * 300 - state.top, 300, 300);
    } });
  });
  afterEach(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, name);
    }
    originals.clear();
  });

  const post = (sequence: number, extra: Partial<ChatMessage> = {}): ChatMessage => ({
    ...firstMessage, id: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`, feed: "announcements", sequence, body: `Notice ${sequence}`, ...extra,
  });
  const through = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => post(from + index));
  const member: Community = { ...community, membership: { displayName: "Guest", role: "member" } };
  const show = (page: Partial<ChatPage>, options: { as?: Community; message?: string } = {}) => act(() => Promise.resolve(root.render(
    <ChatPageView community={options.as ?? community} feed="announcements" contextMessageId={options.message}
      initial={{ ...initial, hasOlder: false, hasNewer: false, firstUnreadSequence: null, unreadCount: 0, ...page }} />,
  )));
  /** Every card and divider from the top, with a dot marked by an asterisk. */
  const board = () => [...container.querySelectorAll(".chat-messages > article, .chat-messages > [role=separator]")].map((item) =>
    item.tagName === "ARTICLE" ? (item.querySelector(".chat-bubble")?.textContent ?? "") + (item.querySelector(".chat-post-unread")?.textContent === "Unread" ? "*" : "") : "– " + (item.textContent ?? ""));
  const timeline = () => {
    const found = container.querySelector<HTMLElement>(".chat-timeline");
    if (!found) throw new Error("Missing timeline");
    return found;
  };
  const jump = () => container.querySelector<HTMLButtonElement>("[data-testid=chat-jump]");
  const scrollTo = (top: number) => interact(() => { state.top = top; timeline().dispatchEvent(new Event("scroll")); });
  const pageOf = (items: ChatMessage[], extra: Partial<ChatPage> = {}) => Response.json({ ...initial, items, hasOlder: false, hasNewer: false, ...extra });
  /** Answers the thread's reads, with `routes` first, and records what was asked. */
  function serve(routes: (url: string, init?: RequestInit) => Response | undefined) {
    const calls: string[] = [];
    vi.stubGlobal("fetch", withPins(vi.fn((url: string, init?: RequestInit) => {
      calls.push((init?.method ?? "GET") + " " + url);
      return Promise.resolve(routes(url, init) ?? Response.json({ changes: [], nextCursor: 7, capturedCursor: 7, hasMore: false, feedHead: 4, resetRequired: false }));
    })));
    return calls;
  }

  it("shows the newest first, dots what was unread on opening, and divides off the rest", async () => {
    await show({ items: [post(1), post(2), post(3, { isOwn: true }), post(4), post(5, { removed: true, body: null }), post(6)], readSequence: 2 });
    expect(board()).toEqual(["Notice 6*", "Message removed", "Notice 4*", "Notice 3", "– Earlier", "Notice 2", "Notice 1"]);
    const first = container.querySelector("article");
    expect(first?.classList.contains("chat-post")).toBe(true);
    expect(first?.querySelector(".chat-post-head")?.textContent).toContain("River");
    expect(first?.querySelector(".chat-post-head time")?.getAttribute("title")).toMatch(/2026/);
    expect(container.querySelector(".chat-day")).toBeNull();
  });

  it("has no Earlier line when everything is read, or when nothing read is loaded", async () => {
    await show({ items: through(1, 2), readSequence: 2 });
    expect(board()).toEqual(["Notice 2", "Notice 1"]);
    await act(() => Promise.resolve(root.render(null)));
    await show({ items: through(1, 2), readSequence: 0 });
    expect(board()).toEqual(["Notice 2*", "Notice 1*"]);
  });

  it("keeps the dots as the read position moves, and drops them on the next visit", async () => {
    let seen: ((entries: object[]) => void) | undefined;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: (entries: object[]) => void, options?: { root?: unknown }) { if (options?.root) seen = callback; }
      observe() {}
      disconnect() {}
    });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const puts: unknown[] = [];
    serve((url, init) => {
      if (!url.endsWith("/read") || init?.method !== "PUT") return undefined;
      puts.push(typeof init.body === "string" ? JSON.parse(init.body) : undefined);
      return Response.json({ sequence: 4 });
    });
    const items = through(1, 4);
    await show({ items, readSequence: 2 });
    const top = container.querySelector("article");
    await interact(() => seen?.([{ target: top, isIntersecting: true, boundingClientRect: { height: 300 }, intersectionRect: { height: 300 } }]));
    await settle();
    expect(puts).toEqual([{ sequence: 4 }]);
    expect(board()).toEqual(["Notice 4*", "Notice 3*", "– Earlier", "Notice 2", "Notice 1"]);
    // A refreshed page reports the new position. The dots hold.
    await show({ items, readSequence: 4 });
    expect(board()).toContain("Notice 4*");
    await act(() => Promise.resolve(root.render(null)));
    await show({ items, readSequence: 4 });
    expect(board()).toEqual(["Notice 4", "Notice 3", "Notice 2", "Notice 1"]);
  });

  it("loads older posts at the end without moving the reader, and dots them from the same position", async () => {
    const calls = serve((url) => url.includes("beforeSequence=6") ? pageOf(through(1, 5)) : undefined);
    await show({ items: through(6, 10), readSequence: 3, hasOlder: true, unreadCount: 7, firstUnreadSequence: 4 });
    expect(board()).toEqual(["Notice 10*", "Notice 9*", "Notice 8*", "Notice 7*", "Notice 6*"]);
    expect(timeline().querySelector(".chat-messages")?.lastElementChild?.textContent).toBe("Load earlier announcements");
    await scrollTo(1100);
    await interact(() => button("Load earlier announcements").click());
    await settle();
    expect(state.top).toBe(1100);
    expect(board().slice(5)).toEqual(["Notice 5*", "Notice 4*", "– Earlier", "Notice 3", "Notice 2", "Notice 1"]);
    expect(calls.filter((call) => call.startsWith("PUT"))).toEqual([]);
  });

  it("opens at the newest post with more unread than one page, and joins a new one above without moving the reader", async () => {
    const wakeup = captureWakeups();
    let head = 60;
    serve((url) => {
      if (!url.includes("/changes")) return undefined;
      head += 1;
      return Response.json({ changes: [{ cursor: head, kind: "created", message: post(head) }], nextCursor: head, capturedCursor: head, hasMore: false, feedHead: head, resetRequired: false });
    });
    await show({ items: through(11, 60), readSequence: 2, hasOlder: true, unreadCount: 58, firstUnreadSequence: 3 });
    expect(state.top).toBe(0);
    expect(board()[0]).toBe("Notice 60*");
    expect(jump()).toBeNull();
    await interact(wakeup);
    await settle();
    expect(board().slice(0, 2)).toEqual(["Notice 61*", "Notice 60*"]);
    expect(state.top).toBe(300);
    expect(jump()?.getAttribute("aria-label")).toBe("Jump to newest");
    await act(async () => { jump()?.click(); await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(state.top).toBe(0);
    expect(jump()).toBeNull();
    // Jumping up doesn't pin the top either.
    await interact(wakeup);
    await settle();
    expect(state.top).toBe(300);
  });

  it("opens a linked post among its neighbors, loads newer ones above it, and marks nothing read", async () => {
    const calls = serve((url) => url.includes("afterSequence=5") ? pageOf(through(6, 7), { hasNewer: true })
      : url.includes("afterSequence=7") ? pageOf(through(8, 8)) : undefined);
    await show({ items: through(3, 5), readSequence: 3, hasOlder: true, hasNewer: true }, { message: post(4).id });
    expect(board()).toEqual(["Notice 5*", "Notice 4*", "– Earlier", "Notice 3"]);
    expect(container.querySelector("[data-highlighted]")?.id).toBe("message-" + post(4).id);
    expect(timeline().querySelector(".chat-messages")?.firstElementChild?.textContent).toBe("Load newer announcements");
    await scrollTo(100);
    await interact(() => button("Load newer announcements").click());
    await settle();
    expect(board().slice(0, 3)).toEqual(["Notice 7*", "Notice 6*", "Notice 5*"]);
    expect(state.top).toBe(700);
    await act(async () => { jump()?.click(); await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(board()[0]).toBe("Notice 8*");
    expect(state.top).toBe(0);
    expect(calls.filter((call) => call.startsWith("PUT"))).toEqual([]);
  });

  describe("refreshing a linked post", () => {
    const controls = () => [...container.querySelectorAll(".chat-messages > button")].map((item) => item.textContent);
    const changesUpTo = (head: number) => Response.json({ changes: [{ cursor: head, kind: "created", message: post(head) }], nextCursor: head, capturedCursor: head, hasMore: false, feedHead: head, resetRequired: false });
    const press = async (name: string) => { await interact(() => button(name).click()); await settle(); };
    /** Answers the pages on both sides of the linked window, and hands out post 8 once it has arrived. */
    function serveThread(state: { arrived: boolean }, from: number, to: number) {
      return serve((url) => url.includes("afterSequence=" + to) ? pageOf(through(to + 1, 7))
        : url.includes("beforeSequence=" + from) ? pageOf(through(1, from - 1))
        : url.includes("/changes") && state.arrived ? changesUpTo(8) : undefined);
    }

    it.each([
      { place: "oldest end", from: 1, to: 3, linked: 2 },
      { place: "newest end", from: 5, to: 7, linked: 6 },
      { place: "middle", from: 3, to: 5, linked: 4 },
    ])("keeps both loaded ends closed for a link at the $place", async ({ from, to, linked }) => {
      const wakeup = captureWakeups();
      const arrival = { arrived: false };
      serveThread(arrival, from, to);
      const refresh = () => show({ items: through(from, to), readSequence: 8, hasOlder: from > 1, hasNewer: to < 7 }, { message: post(linked).id });
      await refresh();
      if (to < 7) await press("Load newer announcements");
      if (from > 1) await press("Load earlier announcements");
      expect(controls()).toEqual([]);
      await scrollTo(500);
      await refresh();
      await settle();
      expect(controls()).toEqual([]);
      expect(state.top).toBe(500);
      expect(container.querySelector("[data-highlighted]")?.id).toBe("message-" + post(linked).id);
      arrival.arrived = true;
      await interact(wakeup);
      await settle();
      expect(board()[0]).toBe("Notice 8");
      expect(state.top).toBe(800);
    });

    it("keeps an end that is not loaded yet", async () => {
      const calls = serveThread({ arrived: false }, 3, 5);
      const refresh = () => show({ items: through(3, 5), readSequence: 8, hasOlder: true, hasNewer: true }, { message: post(4).id });
      await refresh();
      await press("Load earlier announcements");
      await refresh();
      await settle();
      expect(controls()).toEqual(["Load newer announcements"]);
      await press("Load newer announcements");
      expect(calls.some((call) => call.includes("afterSequence=5"))).toBe(true);
      expect(board()[0]).toBe("Notice 7");
      expect(controls()).toEqual([]);
    });

    it("catches up on a missed post when the refreshed window stops short of the loaded end", async () => {
      serveThread({ arrived: true }, 3, 5);
      const linked = (changeCursor: number) => show({ items: through(3, 5), readSequence: 8, hasNewer: true, changeCursor }, { message: post(4).id });
      await linked(7);
      await press("Load newer announcements");
      await linked(8);
      await settle();
      expect(board()[0]).toBe("Notice 8");
      expect(controls()).toEqual([]);
    });

    it("offers newer posts when the refreshed window reaches past the loaded end", async () => {
      const calls = serve((url) => url.includes("afterSequence=9") ? pageOf(through(10, 10)) : undefined);
      const linked = (items: ChatMessage[], hasNewer: boolean) => show({ items, readSequence: 10, hasNewer }, { message: post(4).id });
      await linked(through(3, 7), false);
      await linked(through(3, 9), true);
      await settle();
      expect(board()[0]).toBe("Notice 9");
      await press("Load newer announcements");
      expect(calls.some((call) => call.includes("afterSequence=9"))).toBe(true);
      expect(board()[0]).toBe("Notice 10");
      expect(controls()).toEqual([]);
    });

    it("believes a page that stops short when it says nothing more exists", async () => {
      const chat = (sequence: number, extra: Partial<ChatMessage> = {}) => post(sequence, { feed: "community", ...extra });
      const attendance = (sequence: number) => chat(sequence, { notice: { kind: "meetup-attendance", meetup: { id: meetup.id, title: meetup.title }, attendanceShared: true } });
      const between = Array.from({ length: 48 }, (_, index) => chat(index + 3));
      const linked = (items: ChatMessage[], more: boolean, changeCursor: number) => act(() => Promise.resolve(root.render(
        <ChatPageView community={community} feed="community" contextMessageId={chat(26).id}
          initial={{ ...initial, items, hasOlder: more, hasNewer: more, changeCursor, readSequence: 51, firstUnreadSequence: null, unreadCount: 0 }} />)));
      await linked([attendance(2), ...between, attendance(51)], true, 7);
      await scrollTo(timeline().scrollHeight - 400);
      expect(controls()).toEqual(["Load earlier messages"]);
      expect(jump()).not.toBeNull();
      await linked(between, false, 8);
      await settle();
      expect(controls()).toEqual([]);
      expect(jump()).toBeNull();
    });

    it.each([
      { reach: "reaches the loaded end", to: 5 },
      { reach: "stops short of it", to: 4 },
    ])("keeps newer posts to load when a stale page that $reach says there are none", async ({ to }) => {
      const wakeup = captureWakeups();
      serve((url) => url.includes("afterSequence=5") ? pageOf(through(6, 8), { changeCursor: 8 }) : url.includes("/changes") ? changesUpTo(8) : undefined);
      const linked = (end: number, hasNewer: boolean) => show({ items: through(3, end), readSequence: 8, hasNewer, changeCursor: 7 }, { message: post(4).id });
      await linked(5, true);
      // Catch-up leaves post 8 out, since posts before it are not loaded.
      await interact(wakeup);
      await settle();
      expect(board()[0]).toBe("Notice 5");
      await linked(to, false);
      await settle();
      expect(controls()).toEqual(["Load newer announcements"]);
      await press("Load newer announcements");
      expect(board()[0]).toBe("Notice 8");
      expect(controls()).toEqual([]);
    });

    it("shows no jump button for newer messages after a Community Chat link has reached the newest one", async () => {
      const chat = (sequence: number) => post(sequence, { feed: "community" });
      serve((url) => url.includes("afterSequence=5") ? pageOf([chat(6), chat(7)]) : url.includes("beforeSequence=3") ? pageOf([chat(1), chat(2)]) : undefined);
      const linked = () => act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" contextMessageId={chat(4).id}
        initial={{ ...initial, items: [chat(3), chat(4), chat(5)], hasOlder: true, hasNewer: true, readSequence: 7, firstUnreadSequence: null, unreadCount: 0 }} />)));
      await linked();
      await act(async () => { jump()?.click(); await new Promise((resolve) => setTimeout(resolve, 50)); });
      await press("Load earlier messages");
      expect(controls()).toEqual([]);
      await scrollTo(timeline().scrollHeight - 400);
      expect(jump()).toBeNull();
      await linked();
      await settle();
      expect(controls()).toEqual([]);
      expect(jump()).toBeNull();
    });
  });

  it("reloads around what the reader sees after a reset", async () => {
    const wakeup = captureWakeups();
    const calls = serve((url) => url.includes("/changes") ? Response.json({ changes: [], nextCursor: 7, capturedCursor: 7, hasMore: false, feedHead: 9, resetRequired: true })
      : url.includes("around=") ? pageOf(through(2, 9)) : undefined);
    await show({ items: through(1, 6), readSequence: 6 });
    await scrollTo(650);
    await interact(wakeup);
    await settle();
    expect(calls.some((call) => call.endsWith("/messages?around=" + post(4).id))).toBe(true);
    expect(board()[0]).toBe("Notice 9*");
    expect(state.top).toBe(1550);
  });

  it("leaves a gap to load when a refreshed page starts past what is loaded", async () => {
    const calls = serve((url) => url.includes("afterSequence=3") ? pageOf(through(4, 12)) : undefined);
    await show({ items: through(1, 3), readSequence: 3 });
    await show({ items: through(10, 12), readSequence: 3, hasOlder: true });
    expect(board()).toEqual(["Notice 3", "Notice 2", "Notice 1"]);
    await interact(() => button("Load newer announcements").click());
    await settle();
    expect(calls.some((call) => call.includes("afterSequence=3"))).toBe(true);
    expect(board()[0]).toBe("Notice 12*");
  });

  it("stays at the newest post after a jump when something above or below changes size", async () => {
    let resized: () => void = () => undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resized = callback; }
      observe() {}
      disconnect() {}
    });
    serve((url, init) => url.endsWith("/messages") && init?.method === "POST" ? Response.json(post(7, { isOwn: true, body: "Gates open" })) : undefined);
    await show({ items: through(1, 6), readSequence: 6 });
    const grow = async () => { extra += 100; await interact(() => resized()); };
    await scrollTo(950);
    await act(async () => { jump()?.click(); await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(state.top).toBe(0);
    await interact(() => timeline().dispatchEvent(new Event("scroll")));
    await grow();
    expect(state.top).toBe(0);
    // The same after the member's own post.
    await scrollTo(950);
    await interact(() => write("Gates open"));
    await interact(() => button("Send").click());
    await settle();
    expect(state.top).toBe(0);
    await grow();
    expect(state.top).toBe(0);
  });

  describe("posting while newer posts are not loaded", () => {
    const own = post(13, { isOwn: true, body: "Gates open" });
    const all = ["Gates open", ...Array.from({ length: 12 }, (_, index) => `Notice ${12 - index}`)];
    const plain = () => board().filter((item) => !item.startsWith("–")).map((item) => item.replace("*", ""));
    /** Opens at 1 to 3, then a refresh finds 10 to 12 and leaves the gap. */
    async function openWithGap() {
      await show({ items: through(1, 3), readSequence: 3 });
      await show({ items: through(10, 12), readSequence: 3, hasOlder: true });
      expect(plain()).toEqual(["Notice 3", "Notice 2", "Notice 1"]);
    }
    const sendMessage = async () => {
      await interact(() => write("Gates open"));
      await interact(() => button("Send").click());
      await settle();
    };
    const sendPoll = async () => {
      await interact(() => button("Chat actions").click());
      await interact(() => button("Create a poll").click());
      const question = container.querySelector<HTMLTextAreaElement>("textarea[name=question]");
      if (question) question.value = "Which gate?";
      const fields = [...container.querySelectorAll<HTMLInputElement>(".chat-poll-editor-option input")];
      for (const [index, field] of fields.entries()) await interact(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, `Answer ${index}`);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await interact(() => button("Create poll").click());
      await settle();
    };

    it.each([["a message", sendMessage], ["a poll", sendPoll]] as const)("loads every post between the window and %s", async (_what, send) => {
      serve((url, init) => url.endsWith("/messages") && init?.method === "POST" ? Response.json(own)
        : url.includes("afterSequence=3") ? pageOf(through(4, 8), { hasNewer: true })
        : url.includes("afterSequence=8") ? pageOf([...through(9, 12), own]) : undefined);
      await openWithGap();
      await send();
      expect(plain()).toEqual(all);
      expect(container.textContent).not.toContain("Load newer announcements");
      expect(container.querySelector(".chat-outbound")).toBeNull();
      expect(state.top).toBe(0);
    });

    it("keeps the sent post and a way to load the rest when that fails", async () => {
      let down = true;
      serve((url, init) => url.endsWith("/messages") && init?.method === "POST" ? Response.json(own)
        : url.includes("afterSequence=3") ? down ? new Response(null, { status: 500 }) : pageOf([...through(4, 12), own]) : undefined);
      await openWithGap();
      await sendMessage();
      expect(plain()).toEqual(["Gates open", "Notice 3", "Notice 2", "Notice 1"]);
      expect(container.textContent).not.toContain("Failed to send");
      expect(container.querySelector("[data-testid=chat-status]")?.textContent).toContain("We couldn’t load newer messages. Try again.");
      // A refresh of the page in the meantime does not close the gap.
      await show({ items: [...through(10, 12), own], readSequence: 3, hasOlder: true });
      expect(plain()).not.toContain("Notice 12");
      down = false;
      await interact(() => button("Load newer announcements").click());
      await settle();
      expect(plain()).toEqual(all);
    });
  });

  it("takes the member to their own new post at the top", async () => {
    serve((url, init) => url.endsWith("/messages") && init?.method === "POST" ? Response.json(post(7, { isOwn: true, body: "Gates open at nine" })) : undefined);
    await show({ items: through(1, 6), readSequence: 6 });
    await scrollTo(900);
    await interact(() => write("Gates open at nine"));
    await interact(() => button("Send").click());
    await settle();
    expect(board()[0]).toBe("Gates open at nine");
    expect(state.top).toBe(0);
    expect(jump()).toBeNull();
  });

  it("tells members who cannot post who does, with or without posts", async () => {
    await show({ items: through(1, 2), readSequence: 2 }, { as: member });
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.querySelector(".chat-foot")?.textContent).toBe("Owners, and admins they choose, post here. Everyone can react.");
    await show({ items: through(1, 2), readSequence: 2 });
    expect(container.querySelector(".chat-foot")).toBeNull();
    await act(() => Promise.resolve(root.render(null)));
    await show({ items: [] }, { as: member });
    expect(container.querySelector(".empty")?.textContent).toBe("No announcements yetOwners, and admins they choose, post here. Everyone can react.");
    expect(container.querySelector(".chat-foot")).toBeNull();
  });
});

describe("a conversation that falls far behind", () => {
  const pageSize = 10;
  const at = (sequence: number, extra: Partial<ChatMessage> = {}): ChatMessage => ({
    ...firstMessage, id: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`, sequence, body: `Message ${sequence}`, ...extra,
  });
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => `Message ${from + index}`);
  let top = 0;
  let viewport = 400;
  let resized: () => void = () => undefined;

  /** Each message is 300 px tall in a 400 px viewport. A failed send adds a 50 px row to its own. */
  beforeEach(() => {
    top = 0;
    viewport = 400;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resized = callback; }
      observe() {}
      disconnect() {}
    });
    const isTimeline = (node: Element) => node.classList.contains("chat-timeline");
    const heightOf = (node: Element) => isTimeline(node) ? Math.max(viewport, node.querySelectorAll("article").length * 300 + node.querySelectorAll(".chat-outbound[aria-busy=false]").length * 50) : 0;
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) { return heightOf(this); });
    vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) { return isTimeline(this) ? viewport : 0; });
    vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) { return isTimeline(this) ? top : 0; });
    vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (this: Element, value: number) {
      if (isTimeline(this)) top = Math.max(0, Math.min(value, heightOf(this) - viewport));
    });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const article = this.closest("article");
      return article ? new DOMRect(0, [...container.querySelectorAll("article")].indexOf(article) * 300 - top, 300, 300) : new DOMRect(0, 0, 300, 400);
    });
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
  });

  /**
   * A thread that answers as the server does. Each answer is worked out when its request arrives, so one that is held
   * back until later can be older than what the reader has by then.
   */
  function startThread(feed: "community" | "announcements" = "community") {
    const wakeup = captureWakeups();
    const rows: ChatMessage[] = [];
    const calls: string[] = [];
    const signals: Array<{ input: string; signal: AbortSignal | null | undefined }> = [];
    const interruptions: Array<{ part: string; gate?: Promise<void>; answer?: Response; body?: boolean }> = [];
    const hidden = new Set<number>();
    const server = { readSequence: 0, reset: false };
    const listed = () => rows.filter((row) => !hidden.has(row.sequence));
    function page(query: URLSearchParams): ChatPage {
      const all = listed();
      const unread = all.find((row) => !row.isOwn && row.sequence > server.readSequence);
      const around = query.has("around") ? all.findIndex((row) => row.id === query.get("around")) : query.size === 0 && unread ? all.indexOf(unread) : -1;
      const after = query.get("afterSequence");
      const before = query.get("beforeSequence");
      const items = around >= 0 ? all.slice(Math.max(0, around - 4), Math.max(0, around - 4) + pageSize)
        : after !== null ? all.filter((row) => row.sequence > Number(after)).slice(0, pageSize)
        : all.filter((row) => before === null || row.sequence < Number(before)).slice(-pageSize);
      const first = items[0];
      const last = items.at(-1);
      return { ...initial, items, changeCursor: rows.length, feedHead: rows.length, readSequence: server.readSequence,
        firstUnreadSequence: unread?.sequence ?? null, unreadCount: 0, hasOlder: first !== undefined && all[0] !== first, hasNewer: last !== undefined && all.at(-1) !== last };
    }
    function changes(query: URLSearchParams) {
      const after = Number(query.get("after"));
      const captured = Number(query.get("through") ?? rows.length);
      const reset = server.reset && after < captured;
      const next = reset ? after : Math.min(captured, after + pageSize);
      return { changes: reset ? [] : rows.slice(after, next).filter((row) => !hidden.has(row.sequence)).map((message) => ({ cursor: message.sequence, kind: "created", message })),
        nextCursor: next, capturedCursor: captured, hasMore: !reset && next < captured, feedHead: rows.length, resetRequired: reset };
    }
    function answer(url: URL, init?: RequestInit) {
      if (init?.method === "POST") {
        const own = at(rows.length + 1, { feed, isOwn: true, body: "From me" });
        rows.push(own);
        return Response.json(own);
      }
      if (url.pathname.endsWith("/read")) {
        const saved: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        if (saved && typeof saved === "object" && "sequence" in saved) server.readSequence = Number(saved.sequence);
        return Response.json({ sequence: server.readSequence });
      }
      return Response.json(url.pathname.endsWith("/changes") ? changes(url.searchParams) : page(url.searchParams));
    }
    vi.stubGlobal("fetch", withPins(vi.fn(async (input: string, init?: RequestInit) => {
      calls.push((init?.method ?? "GET") + " " + input);
      signals.push({ input, signal: init?.signal });
      const index = interruptions.findIndex((item) => input.includes(item.part));
      const [interruption] = index < 0 ? [] : interruptions.splice(index, 1);
      if (interruption?.answer) return interruption.answer;
      const response = answer(new URL(input, "https://folkstead.test"), init);
      if (interruption?.body) return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{"));
          init?.signal?.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")));
        },
      }));
      if (interruption?.gate) await Promise.race([interruption.gate, new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      })]);
      return response;
    })));
    const arrive = (count: number) => { for (let index = 0; index < count; index++) rows.push(at(rows.length + 1, { feed })); };
    const show = async (opened: ChatPage, message?: string) => {
      await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed={feed} initial={opened} contextMessageId={message} />)));
      await settle();
    };
    return {
      server, hidden, calls, arrive, show, page,
      wake: async () => { await interact(wakeup); await settle(); },
      /** Renders the page the route would load now, as opening or refreshing the conversation does. */
      refresh: (message?: string) => show(page(new URLSearchParams(message ? { around: message } : feed === "announcements" ? { newest: "true" } : {})), message),
      /** Holds back the next answer whose address includes `part`, until the returned function is called. */
      hold: (part: string) => {
        const gate = Promise.withResolvers<void>();
        interruptions.push({ part, gate: gate.promise });
        return async () => { await act(() => { gate.resolve(); return Promise.resolve(); }); await settle(); };
      },
      /** The next answer whose address includes `part` starts, but its body never ends. */
      holdBody: (part: string) => { interruptions.push({ part, body: true }); },
      fail: (part: string) => { interruptions.push({ part, answer: new Response(null, { status: 500 }) }); },
      /** The signal of the latest request whose address includes `part`. */
      signalOf: (part: string) => signals.findLast(({ input }) => input.includes(part))?.signal,
      asked: (part: string) => calls.filter((call) => call.includes(part)).length,
    };
  }

  const timeline = () => {
    const found = container.querySelector<HTMLElement>(".chat-timeline");
    if (!found) throw new Error("Missing timeline");
    return found;
  };
  /** Every message on the page, oldest first in Chat and newest first in Announcements. */
  const listed = () => [...container.querySelectorAll(".chat-messages > article .chat-bubble")].map((bubble) => bubble.textContent);
  const jump = () => container.querySelector<HTMLButtonElement>("[data-testid=chat-jump]");
  const status = () => container.querySelector("[data-testid=chat-status]")?.textContent;
  const atBottom = () => timeline().scrollHeight - timeline().clientHeight - top;
  const scrollTo = (value: number) => interact(() => { top = value; timeline().dispatchEvent(new Event("scroll")); });
  const press = async (name: string) => { await interact(() => button(name).click()); await settle(); };
  const send = async () => { await interact(() => write("From me")); await press("Send"); };

  /** Opens with 1 to 3 loaded and read, then lets `count` more arrive with no wakeup, read on another device. */
  async function openBehind(count: number) {
    const thread = startThread();
    thread.arrive(3);
    thread.server.readSequence = 3;
    await thread.refresh();
    expect(listed()).toEqual(run(1, 3));
    thread.arrive(count);
    thread.server.readSequence = 3 + count;
    return thread;
  }

  it("brings every message to a reader at the bottom, who stays at the newest", async () => {
    const thread = await openBehind(37);
    await thread.refresh();
    expect(listed()).toEqual(run(1, 40));
    expect(atBottom()).toBe(0);
    expect(jump()).toBeNull();
  });

  it("brings every message below a reader who scrolled up, without moving them", async () => {
    const thread = await openBehind(37);
    await scrollTo(150);
    await thread.refresh();
    expect(listed()).toEqual(run(1, 40));
    expect(top).toBe(150);
    await press("Jump to bottom");
    expect(atBottom()).toBe(0);
    expect(jump()).toBeNull();
  });

  it("follows to the newest when the page opens at the first unread message and stops short", async () => {
    const thread = await openBehind(37);
    thread.server.readSequence = 3;
    await thread.refresh();
    expect(listed()).toEqual(run(1, 40));
    expect(atBottom()).toBe(0);
    expect(jump()).toBeNull();
  });

  it("shows no message ahead of the missing ones while catch-up is already running", async () => {
    const thread = await openBehind(17);
    const release = thread.hold("/changes");
    await thread.wake();
    thread.arrive(20);
    await thread.refresh();
    expect(listed()).toEqual(run(1, 3));
    await release();
    expect(listed()).toEqual(run(1, 40));
    expect(atBottom()).toBe(0);
  });

  it("offers a retry that brings the rest when catch-up fails part way", async () => {
    const thread = await openBehind(37);
    thread.fail("through=40");
    await thread.refresh();
    expect(listed()).toEqual(run(1, 13));
    expect(status()).toContain("We couldn’t catch up. Try again.");
    await press("Retry catch-up");
    expect(listed()).toEqual(run(1, 40));
    expect(status()).not.toContain("We couldn’t catch up");
  });

  it("brings the rest once the connection returns", async () => {
    const thread = await openBehind(37);
    thread.hold("through=40");
    await thread.refresh();
    expect(listed()).toEqual(run(1, 13));
    await interact(() => window.dispatchEvent(new Event("online")));
    await settle();
    expect(listed()).toEqual(run(1, 40));
  });

  it("keeps a sent message and the next draft, and brings the messages before it", async () => {
    const thread = await openBehind(17);
    const release = thread.hold("/changes");
    await send();
    expect(listed()).toEqual([...run(1, 3), "From me"]);
    await interact(() => write("Something else"));
    // A page of the newest messages reaches the sent one, but not the messages it is waiting for.
    await thread.refresh();
    expect(listed()).toEqual([...run(1, 3), "From me"]);
    await release();
    expect(listed()).toEqual([...run(1, 20), "From me"]);
    expect(atBottom()).toBe(0);
    expect(container.querySelector<HTMLTextAreaElement>("textarea[name=message]")?.value).toBe("Something else");
  });

  it("asks for nothing more after sending the very next message", async () => {
    const thread = await openBehind(0);
    await send();
    expect(listed()).toEqual([...run(1, 3), "From me"]);
    expect(thread.asked("/changes")).toBe(0);
  });

  it("brings the posts before an owner's own announcement when they were not known yet", async () => {
    const thread = startThread("announcements");
    thread.arrive(3);
    thread.server.readSequence = 3;
    await thread.refresh();
    thread.arrive(4);
    await send();
    expect(listed()).toEqual(["From me", ...run(1, 7).reverse()]);
    expect(top).toBe(0);
  });

  it("closes over messages the reader may not see, with nothing left to load", async () => {
    const thread = await openBehind(17);
    for (let sequence = 4; sequence <= 10; sequence++) thread.hidden.add(sequence);
    await scrollTo(150);
    await thread.refresh();
    expect(listed()).toEqual([...run(1, 3), ...run(11, 20)]);
    await press("Jump to bottom");
    expect(jump()).toBeNull();
    expect(thread.asked("afterSequence")).toBe(0);
  });

  it("leaves messages to load when a refreshed page starts past an end that was already short", async () => {
    const thread = startThread();
    thread.arrive(20);
    await thread.refresh();
    expect(listed()).toEqual(run(1, 10));
    thread.arrive(20);
    thread.server.readSequence = 40;
    await scrollTo(150);
    await thread.refresh();
    expect(listed()).toEqual(run(1, 10));
    expect(top).toBe(150);
    await press("Jump to bottom");
    expect(listed()).toEqual(run(1, 40));
    expect(jump()).toBeNull();
  });

  it.each([
    { end: "reaches the newest message", arrived: 10, first: 11 },
    { end: "stops short of it", arrived: 20, first: 11 },
  ])("does not lose a message that arrives while the page that $end is on its way", async ({ arrived, first }) => {
    const thread = startThread();
    thread.arrive(arrived + 5);
    await thread.refresh();
    expect(listed()).toEqual(run(1, 10));
    const release = thread.hold("afterSequence=" + (first - 1));
    await press("Jump to bottom");
    // Catch-up leaves this one out, since the messages before it are not loaded yet.
    thread.arrive(1);
    await thread.wake();
    expect(listed()).toEqual(run(1, 10));
    await release();
    expect(listed()).toEqual(run(1, arrived + 6));
    expect(atBottom()).toBe(0);
    expect(jump()).toBeNull();
  });

  it("asks again when an empty page is older than the changes, instead of leaving a button that loads nothing", async () => {
    const thread = startThread();
    thread.arrive(12);
    await thread.refresh();
    for (const sequence of [11, 12, 13]) thread.hidden.add(sequence);
    const release = thread.hold("afterSequence=10");
    await press("Jump to bottom");
    thread.arrive(1);
    await thread.wake();
    await release();
    expect(thread.asked("afterSequence=10")).toBe(2);
    expect(jump()).toBeNull();
    thread.arrive(1);
    await thread.wake();
    expect(listed()).toEqual([...run(1, 10), "Message 14"]);
  });

  it("stops asking a server that has gone back behind its own changes", async () => {
    const thread = startThread();
    thread.arrive(12);
    await thread.show({ ...thread.page(new URLSearchParams()), changeCursor: 20 });
    await press("Jump to bottom");
    expect(listed()).toEqual(run(1, 12));
    expect(thread.asked("afterSequence")).toBe(1);
  });

  describe("a page from before messages were taken away", () => {
    /** Takes messages away with one more change that shows nothing, which the reader catches up on. */
    async function takeAway(thread: ReturnType<typeof startThread>, from: number, to: number) {
      for (let sequence = from; sequence <= to; sequence++) thread.hidden.add(sequence);
      thread.arrive(1);
      thread.hidden.add(thread.page(new URLSearchParams()).feedHead);
      await thread.wake();
    }
    async function expectArrival(thread: ReturnType<typeof startThread>, before: string[]) {
      expect(jump()).toBeNull();
      thread.arrive(1);
      const { feedHead } = thread.page(new URLSearchParams());
      await thread.wake();
      expect(listed()).toEqual([...before, `Message ${feedHead}`]);
    }

    it("does not reopen the end it reaches", async () => {
      const thread = startThread();
      thread.arrive(12);
      await thread.refresh();
      const stale = thread.page(new URLSearchParams());
      await takeAway(thread, 11, 12);
      await press("Jump to bottom");
      await thread.show(stale);
      await expectArrival(thread, run(1, 10));
    });

    it("does not reopen an end it starts past", async () => {
      const thread = startThread();
      thread.arrive(3);
      await thread.refresh();
      thread.arrive(12);
      const stale = thread.page(new URLSearchParams({ newest: "true" }));
      await takeAway(thread, 4, 15);
      await thread.show(stale);
      await expectArrival(thread, run(1, 3));
    });

    it("does not reopen the beginning", async () => {
      const thread = startThread();
      thread.arrive(12);
      thread.server.readSequence = 12;
      await thread.refresh();
      const stale = thread.page(new URLSearchParams());
      await takeAway(thread, 1, 2);
      await press("Load earlier messages");
      await thread.show(stale);
      expect(container.textContent).not.toContain("Load earlier messages");
    });
  });

  describe("a message sent while newer ones are not loaded", () => {
    /** Opens at 1 to 10 of 15. Someone's 16 arrives with no wakeup, just before the member's own message. */
    async function openShort() {
      const thread = startThread();
      thread.arrive(15);
      await thread.refresh();
      expect(listed()).toEqual(run(1, 10));
      return { thread, sendAfterAnother: async () => { thread.arrive(1); await send(); } };
    }

    it("does not hide the one before it when a newer page closes the end", async () => {
      const { thread, sendAfterAnother } = await openShort();
      const release = thread.hold("afterSequence=10");
      await press("Jump to bottom");
      await sendAfterAnother();
      await release();
      expect(listed()).toEqual([...run(1, 16), "From me"]);
      expect(jump()).toBeNull();
    });

    it("does not hide the one before it when a refreshed page closes the end", async () => {
      const { thread, sendAfterAnother } = await openShort();
      thread.server.readSequence = 10;
      const refreshed = thread.page(new URLSearchParams());
      await sendAfterAnother();
      await thread.show(refreshed);
      expect(listed()).toEqual([...run(1, 16), "From me"]);
    });

    it("does not hide the one before it when a reset closes the end", async () => {
      const { thread, sendAfterAnother } = await openShort();
      thread.hidden.add(14).add(15);
      thread.arrive(1);
      thread.hidden.add(16);
      thread.server.reset = true;
      await scrollTo(2600);
      const release = thread.hold("around=");
      await thread.wake();
      await sendAfterAnother();
      thread.server.reset = false;
      await release();
      expect(listed()).toEqual([...run(5, 13), "Message 17", "From me"]);
    });

    it("comes into view, and then holds the reader's place", async () => {
      const { thread } = await openShort();
      await scrollTo(600);
      await send();
      expect(listed()).toEqual([...run(1, 10), "From me"]);
      expect(atBottom()).toBe(0);
      const place = top;
      thread.server.readSequence = 9;
      await thread.refresh();
      expect(listed()).toEqual([...run(1, 15), "From me"]);
      expect(top).toBe(place);
    });
  });

  describe("at the end of a window that stops short of the newest message", () => {
    /** Opens at 1 to 10 of 40, with the reader at message 10. */
    async function openAtShortEnd() {
      const thread = startThread();
      thread.arrive(40);
      await thread.refresh();
      expect(listed()).toEqual(run(1, 10));
      await scrollTo(2600);
      expect(atBottom()).toBe(0);
      thread.server.readSequence = 10;
      return thread;
    }

    it("keeps the reader in place when a refresh brings more", async () => {
      const thread = await openAtShortEnd();
      await thread.refresh();
      expect(listed()).toEqual(run(1, 16));
      expect(top).toBe(2600);
      expect(jump()).not.toBeNull();
    });

    it("keeps the reader in place when a refresh reaches the newest message", async () => {
      const thread = await openAtShortEnd();
      for (let sequence = 15; sequence <= 40; sequence++) thread.hidden.add(sequence);
      await thread.refresh();
      expect(listed()).toEqual(run(1, 14));
      expect(top).toBe(2600);
      expect(jump()).not.toBeNull();
    });

    it("keeps the reader in place after a reset", async () => {
      const thread = await openAtShortEnd();
      thread.arrive(1);
      thread.server.reset = true;
      await thread.wake();
      expect(listed()).toEqual(run(5, 14));
      // Message 9 is still the first one in view, 200 px in.
      expect(top).toBe(4 * 300 + 200);
      expect(jump()).not.toBeNull();
    });

    it("keeps the reader in place when the keyboard opens and closes", async () => {
      await openAtShortEnd();
      viewport = 200;
      await interact(() => resized());
      expect(top).toBe(2600);
      viewport = 400;
      await interact(() => resized());
      expect(top).toBe(2600);
    });

    describe.each([
      { sending: "waiting", interrupt: (thread: Awaited<ReturnType<typeof openAtShortEnd>>) => { thread.hold("/messages"); } },
      { sending: "failed", interrupt: (thread: Awaited<ReturnType<typeof openAtShortEnd>>) => { thread.fail("/messages"); } },
    ])("with a $sending send", ({ sending, interrupt }) => {
      /** Reports what is on the screen to the read position, as the browser does after each change. */
      let look: () => Promise<void> = () => Promise.resolve();
      beforeEach(() => {
        vi.spyOn(document, "hasFocus").mockReturnValue(true);
        vi.stubGlobal("IntersectionObserver", class {
          nodes: Element[] = [];
          constructor(callback: (entries: object[]) => void) {
            look = async () => {
              await interact(() => callback(this.nodes.map((target) => {
                const box = target.getBoundingClientRect();
                const height = Math.max(0, Math.min(box.bottom, viewport) - Math.max(box.top, 0));
                return { target, isIntersecting: height > 0, boundingClientRect: box, intersectionRect: new DOMRect(0, 0, 300, height) };
              })));
              await settle();
            };
          }
          observe(node: Element) { this.nodes.push(node); }
          disconnect() {}
        });
      });

      async function openAndSend() {
        const thread = await openAtShortEnd();
        interrupt(thread);
        await send();
        // The message they are sending comes into view, under message 10.
        expect(container.querySelector(".chat-outbound")?.getAttribute("aria-busy")).toBe(String(sending === "waiting"));
        expect(atBottom()).toBe(0);
        await look();
        expect(thread.server.readSequence).toBe(10);
        return { thread, place: top };
      }

      it("keeps the reader in place when a refresh brings more, and marks only what they see read", async () => {
        const { thread, place } = await openAndSend();
        await thread.refresh();
        expect(listed()).toEqual([...run(1, 16), "From me"]);
        expect(top).toBe(place);
        await look();
        expect(thread.server.readSequence).toBe(11);
      });

      it("keeps the reader in place after a reset, and marks only what they see read", async () => {
        const { thread, place } = await openAndSend();
        thread.arrive(1);
        thread.server.reset = true;
        await thread.wake();
        expect(listed()).toEqual([...run(6, 15), "From me"]);
        // The five messages above the new window are gone.
        expect(top).toBe(place - 5 * 300);
        await look();
        expect(thread.server.readSequence).toBe(11);
      });
    });

    it("still follows with a failed send when everything is loaded", async () => {
      const thread = startThread();
      thread.arrive(5);
      await thread.refresh();
      thread.fail("/messages");
      await send();
      thread.arrive(20);
      await thread.wake();
      expect(listed()).toEqual([...run(1, 25), "From me"]);
      expect(atBottom()).toBe(0);
    });

    it("jumps to the newest message and follows from there", async () => {
      const thread = await openAtShortEnd();
      await press("Jump to bottom");
      expect(listed()).toEqual(run(1, 40));
      expect(atBottom()).toBe(0);
      thread.arrive(2);
      await thread.wake();
      expect(listed()).toEqual(run(1, 42));
      expect(atBottom()).toBe(0);
    });

    it("follows once nothing newer is left", async () => {
      const thread = await openAtShortEnd();
      for (let sequence = 11; sequence <= 40; sequence++) thread.hidden.add(sequence);
      await thread.refresh();
      expect(jump()).toBeNull();
      thread.arrive(2);
      await thread.wake();
      expect(listed()).toEqual([...run(1, 10), ...run(41, 42)]);
      expect(atBottom()).toBe(0);
    });

    it("keeps a linked message in place when its refreshed page no longer reaches the newest", async () => {
      const thread = startThread();
      thread.arrive(8);
      await thread.refresh(at(7).id);
      expect(listed()).toEqual(run(3, 8));
      await scrollTo(1400);
      expect(atBottom()).toBe(0);
      thread.arrive(30);
      await thread.refresh(at(7).id);
      expect(top).toBe(1400);
      expect(jump()).not.toBeNull();
    });
  });

  it("does not reopen a closed end when a slower page answers last", async () => {
    const thread = startThread("announcements");
    thread.arrive(25);
    await thread.refresh(at(4).id);
    const release = thread.hold("afterSequence=10");
    await press("Load newer announcements");
    await press("Jump to newest");
    expect(listed()).toEqual(run(1, 25).reverse());
    await release();
    expect(container.textContent).not.toContain("Load newer announcements");
  });

  describe("while a catch-up request hangs", () => {
    const failed = "We couldn’t catch up. Try again.";
    const deadline = 30_000;
    beforeEach(() => { vi.useFakeTimers(); });

    const pass = (time: number) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
    const draft = () => container.querySelector<HTMLTextAreaElement>("textarea[name=message]")?.value;

    /** Opens with 1 to 3 loaded and read. */
    async function open(feed: "community" | "announcements" = "community") {
      const thread = startThread(feed);
      thread.arrive(3);
      thread.server.readSequence = 3;
      await thread.refresh();
      return { thread, inOrder: (count: number) => feed === "announcements" ? run(1, count).reverse() : run(1, count) };
    }

    describe.each(["community", "announcements"] as const)("in %s", (feed) => {
      it("brings the messages by itself when more arrived meanwhile, and leaves the draft and the place alone", async () => {
        const { thread, inOrder } = await open(feed);
        await interact(() => write("On my way"));
        await scrollTo(150);
        thread.hold("/changes");
        thread.arrive(1);
        await thread.wake();
        thread.arrive(1);
        await thread.wake();
        await interact(() => window.dispatchEvent(new Event("focus")));
        expect(listed()).toEqual(inOrder(3));
        await pass(deadline);
        expect(listed()).toEqual(inOrder(5));
        // In Announcements the two new posts are above the one in view.
        expect(top).toBe(feed === "announcements" ? 150 + 2 * 300 : 150);
        expect(draft()).toBe("On my way");
        expect(status()).not.toContain(failed);
      });

      it("offers the retry when nothing else asked meanwhile", async () => {
        const { thread, inOrder } = await open(feed);
        thread.hold("/changes");
        thread.arrive(1);
        await thread.wake();
        await pass(deadline);
        expect(listed()).toEqual(inOrder(3));
        expect(status()).toContain(failed);
        await press("Retry catch-up");
        expect(listed()).toEqual(inOrder(4));
        expect(status()).not.toContain(failed);
      });
    });

    it("tries again on the next message after giving up", async () => {
      const { thread } = await open();
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await pass(deadline);
      thread.arrive(1);
      await thread.wake();
      expect(listed()).toEqual(run(1, 5));
      expect(status()).not.toContain(failed);
    });

    it("waits for a slow answer that still comes, with no error and no second request", async () => {
      const { thread } = await open();
      const release = thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await pass(deadline - 1_000);
      expect(status()).not.toContain(failed);
      await release();
      expect(listed()).toEqual(run(1, 4));
      await pass(deadline);
      expect(status()).not.toContain(failed);
      expect(thread.asked("/changes")).toBe(1);
    });

    it("gives each page its own time, and goes on from the pages that came", async () => {
      const { thread } = await open();
      thread.arrive(37);
      const first = thread.hold("after=3");
      const second = thread.hold("after=13");
      thread.hold("after=23");
      await thread.wake();
      await pass(deadline - 1_000);
      await first();
      await pass(deadline - 1_000);
      await second();
      expect(listed()).toEqual(run(1, 23));
      expect(status()).not.toContain(failed);
      await pass(deadline);
      expect(listed()).toEqual(run(1, 23));
      expect(status()).toContain(failed);
      await press("Retry catch-up");
      expect(listed()).toEqual(run(1, 40));
      expect(thread.asked("after=13&")).toBe(1);
      expect(atBottom()).toBe(0);
    });

    it("gives up on an answer whose body never ends", async () => {
      const { thread } = await open();
      thread.holdBody("/changes");
      thread.arrive(1);
      await thread.wake();
      await pass(deadline);
      expect(status()).toContain(failed);
      await press("Retry catch-up");
      expect(listed()).toEqual(run(1, 4));
    });

    it.each([
      { request: "first", part: "around=" },
      { request: "later", part: "afterSequence=" },
    ])("changes nothing when the $request request after a reset hangs, and starts over on a retry", async ({ part }) => {
      const thread = startThread();
      thread.arrive(40);
      await thread.refresh();
      await press("Jump to bottom");
      thread.arrive(15);
      thread.server.reset = true;
      thread.hold(part);
      await thread.wake();
      await pass(deadline);
      expect(listed()).toEqual(run(1, 40));
      expect(atBottom()).toBe(0);
      expect(status()).toContain(failed);
      await press("Retry catch-up");
      expect(listed()).toEqual(run(35, 55));
      expect(atBottom()).toBe(0);
      expect(status()).not.toContain(failed);
    });

    it("cancels the request, and an answer after that changes nothing", async () => {
      const { thread } = await open();
      const release = thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      const signal = thread.signalOf("/changes");
      expect(signal?.aborted).toBe(false);
      await pass(deadline);
      expect(signal?.aborted).toBe(true);
      await release();
      expect(listed()).toEqual(run(1, 3));
      expect(status()).toContain(failed);
    });

    it("keeps the retry in sight while its own next tries hang too, and never asks faster than the deadline", async () => {
      const { thread } = await open();
      for (let count = 0; count < 3; count++) thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await thread.wake();
      await pass(deadline);
      expect(thread.asked("/changes")).toBe(2);
      expect(status()).toContain(failed);
      await thread.wake();
      await pass(deadline / 2);
      expect(thread.asked("/changes")).toBe(2);
      await pass(deadline / 2);
      expect(thread.asked("/changes")).toBe(3);
      expect(status()).toContain(failed);
      // Nobody asked again during the third.
      await pass(3 * deadline);
      expect(thread.asked("/changes")).toBe(3);
      expect(status()).toContain(failed);
      await press("Retry catch-up");
      expect(listed()).toEqual(run(1, 4));
      expect(status()).not.toContain(failed);
    });

    it("asks at once when the member retries during a try that hangs", async () => {
      const { thread } = await open();
      thread.hold("/changes");
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await thread.wake();
      await pass(deadline);
      expect(status()).toContain(failed);
      await press("Retry catch-up");
      expect(listed()).toEqual(run(1, 4));
      expect(status()).not.toContain(failed);
      await pass(deadline);
      expect(status()).not.toContain(failed);
    });

    it("offers the retry again when the member's retry hangs", async () => {
      const { thread } = await open();
      thread.hold("/changes");
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await pass(deadline);
      await press("Retry catch-up");
      expect(status()).not.toContain(failed);
      await pass(deadline);
      expect(status()).toContain(failed);
      await press("Retry catch-up");
      expect(listed()).toEqual(run(1, 4));
    });

    it("asks at once on return to a page whose timers stood still past the deadline", async () => {
      const { thread } = await open();
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      // The clock moves on while the timers do not, as on a phone that suspended the page.
      vi.setSystemTime(Date.now() + 10 * deadline);
      await interact(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(status()).not.toContain(failed);
      await settle();
      expect(listed()).toEqual(run(1, 4));
      await pass(deadline);
      expect(status()).not.toContain(failed);
    });

    it.each([
      { request: "first", part: "around=" },
      { request: "later", part: "afterSequence=" },
    ])("keeps the retry in sight when the $request request after a reset hangs twice", async ({ part }) => {
      const thread = startThread();
      thread.arrive(40);
      await thread.refresh();
      await press("Jump to bottom");
      thread.arrive(15);
      thread.server.reset = true;
      thread.hold(part);
      thread.hold(part);
      const before = thread.asked(part);
      await thread.wake();
      await thread.wake();
      await pass(deadline);
      // The second try has its answer to `/changes` and waits for the reload.
      expect(thread.asked(part)).toBe(before + 2);
      expect(status()).toContain(failed);
      await pass(deadline);
      expect(status()).toContain(failed);
      expect(listed()).toEqual(run(1, 40));
      await thread.wake();
      expect(listed()).toEqual(run(35, 55));
      expect(status()).not.toContain(failed);
    });

    it("keeps the retry in sight on return to a page whose timers stood still during another try", async () => {
      const { thread } = await open();
      for (let count = 0; count < 3; count++) thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await thread.wake();
      await pass(deadline);
      expect(status()).toContain(failed);
      vi.setSystemTime(Date.now() + 10 * deadline);
      await interact(() => document.dispatchEvent(new Event("visibilitychange")));
      await settle();
      expect(thread.asked("/changes")).toBe(3);
      expect(status()).toContain(failed);
      await press("Retry catch-up");
      expect(listed()).toEqual(run(1, 4));
      expect(status()).not.toContain(failed);
    });

    it.each([
      { cause: "a message", ask: (thread: ReturnType<typeof startThread>) => thread.wake() },
      { cause: "focus", ask: () => interact(() => window.dispatchEvent(new Event("focus"))) },
      { cause: "the connection", ask: () => interact(() => window.dispatchEvent(new Event("online"))) },
    ])("keeps the retry in sight until an answer comes when $cause starts another try", async ({ ask }) => {
      const { thread } = await open();
      thread.hold("/changes");
      const release = thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await pass(deadline);
      expect(status()).toContain(failed);
      await ask(thread);
      await settle();
      expect(thread.asked("/changes")).toBe(2);
      expect(status()).toContain(failed);
      await release();
      expect(listed()).toEqual(run(1, 4));
      expect(status()).not.toContain(failed);
    });

    it("ends with no error when a failed try is followed by a good one", async () => {
      const { thread } = await open();
      thread.fail("/changes");
      thread.arrive(1);
      await thread.wake();
      expect(status()).toContain(failed);
      thread.arrive(1);
      await thread.wake();
      expect(listed()).toEqual(run(1, 5));
      expect(status()).not.toContain(failed);
    });

    it("leaves an error from loading earlier messages in sight when the next try starts", async () => {
      const thread = startThread();
      thread.arrive(25);
      thread.server.readSequence = 25;
      await thread.refresh();
      thread.fail("beforeSequence=");
      await press("Load earlier messages");
      expect(status()).toContain("We couldn’t load earlier messages. Try again.");
      const release = thread.hold("/changes");
      await thread.wake();
      expect(status()).toContain("We couldn’t load earlier messages. Try again.");
      await release();
      expect(status()).toContain("We couldn’t load earlier messages. Try again.");
    });

    it("leaves a request alone on return within the deadline", async () => {
      const { thread } = await open();
      const release = thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await pass(deadline / 2);
      await interact(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(thread.signalOf("/changes")?.aborted).toBe(false);
      await release();
      expect(listed()).toEqual(run(1, 4));
    });

    it("starts over when the connection returns, with nothing left of the first try", async () => {
      const { thread } = await open();
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await pass(deadline / 2);
      await interact(() => window.dispatchEvent(new Event("online")));
      await settle();
      expect(listed()).toEqual(run(1, 4));
      await pass(deadline);
      expect(status()).not.toContain(failed);
    });

    it("catches up when the connection returns after giving up", async () => {
      const { thread } = await open();
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await pass(deadline);
      expect(status()).toContain(failed);
      await interact(() => window.dispatchEvent(new Event("online")));
      await settle();
      expect(listed()).toEqual(run(1, 4));
      expect(status()).not.toContain(failed);
    });

    it("leaves no timer and no request behind when the conversation closes", async () => {
      const idle = vi.getTimerCount();
      const { thread } = await open();
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await interact(() => root.render(null));
      expect(thread.signalOf("/changes")?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(idle);
      const asked = thread.asked("/changes");
      await pass(2 * deadline);
      expect(thread.asked("/changes")).toBe(asked);
    });

    it.each([
      { change: "community", shown: { ...community, id: "1b0f5a52-5c0e-4c0c-8f0a-6a3f3f1c7a10", slug: "morning-grove", name: "Morning Grove" }, feed: "community" as const },
      { change: "feed", shown: community, feed: "announcements" as const },
    ])("shows nothing of it after a change of $change", async ({ shown, feed }) => {
      const { thread } = await open();
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      const old = thread.signalOf("/changes");
      const other = { ...initial, items: [{ ...firstMessage, feed, body: "Somewhere else" }], hasOlder: false, changeCursor: 4, readSequence: 4, firstUnreadSequence: null };
      await act(() => Promise.resolve(root.render(<ChatPageView key={shown.id + feed} community={shown} feed={feed} initial={other} contextMessageId={undefined} />)));
      expect(old?.aborted).toBe(true);
      await pass(2 * deadline);
      expect(listed()).toEqual(["Somewhere else"]);
      expect(status()).not.toContain(failed);
    });

    it("brings the messages before the member's own once it gives up", async () => {
      const { thread } = await open();
      thread.hold("/changes");
      thread.arrive(2);
      await thread.wake();
      await send();
      expect(listed()).toEqual([...run(1, 3), "From me"]);
      await interact(() => write("Something else"));
      await pass(deadline);
      expect(listed()).toEqual([...run(1, 5), "From me"]);
      expect(atBottom()).toBe(0);
      expect(draft()).toBe("Something else");
      expect(status()).not.toContain(failed);
    });

    it("sends a message that is on its way only once", async () => {
      const { thread } = await open();
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      const release = thread.hold("/messages");
      await send();
      await pass(2 * deadline);
      expect(container.querySelector(".chat-outbound")?.textContent).toContain("From me");
      expect(thread.signalOf("/messages")?.aborted).toBe(false);
      await release();
      expect(listed()).toEqual([...run(1, 4), "From me"]);
      expect(thread.asked("POST ")).toBe(1);
    });

    it("joins nothing across the gap when a refreshed page arrives meanwhile", async () => {
      const { thread } = await open();
      thread.arrive(17);
      thread.server.readSequence = 20;
      thread.hold("/changes");
      await thread.wake();
      await thread.refresh();
      expect(listed()).toEqual(run(1, 3));
      await pass(deadline);
      expect(listed()).toEqual(run(1, 20));
      expect(atBottom()).toBe(0);
    });

    it.each([
      { load: "newer", part: "afterSequence=10", name: "Jump to bottom", all: run(1, 26) },
      { load: "earlier", part: "beforeSequence=", name: "Load earlier messages", all: run(6, 26) },
    ])("leaves a load of $load messages under way alone", async ({ load, part, name, all }) => {
      const thread = startThread();
      thread.arrive(25);
      if (load === "earlier") thread.server.readSequence = 25;
      await thread.refresh();
      thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await pass(deadline / 2);
      const release = thread.hold(part);
      await press(name);
      await pass(deadline / 2);
      expect(status()).toContain(failed);
      // It has its own deadline.
      expect(thread.signalOf(part)?.aborted).toBe(false);
      await release();
      await press("Retry catch-up");
      expect(listed()).toEqual(all);
      expect(status()).not.toContain(failed);
    });

    it("keeps another error in sight while it tries again by itself", async () => {
      const thread = startThread();
      thread.arrive(25);
      thread.server.readSequence = 25;
      await thread.refresh();
      thread.hold("/changes");
      const release = thread.hold("/changes");
      thread.arrive(1);
      await thread.wake();
      await thread.wake();
      await pass(deadline);
      thread.fail("beforeSequence=");
      await press("Load earlier messages");
      expect(status()).toContain("We couldn’t load earlier messages. Try again.");
      await release();
      expect(listed()).toEqual(run(16, 26));
      expect(status()).toContain("We couldn’t load earlier messages. Try again.");
    });
  });

  describe("while loading earlier or newer messages hangs", () => {
    const earlierFailed = "We couldn’t load earlier messages. Try again.";
    const newerFailed = "We couldn’t load newer messages. Try again.";
    const catchupFailed = "We couldn’t catch up. Try again.";
    const deadline = 30_000;
    beforeEach(() => { vi.useFakeTimers(); });

    const pass = (time: number) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
    const draft = () => container.querySelector<HTMLTextAreaElement>("textarea[name=message]")?.value;
    const suspend = async () => {
      // The clock moves on while the timers do not, as on a phone that suspended the page.
      vi.setSystemTime(Date.now() + 10 * deadline);
      await interact(() => document.dispatchEvent(new Event("visibilitychange")));
      await settle();
    };

    /** Opens at the newest ten of 25, all read. */
    async function openWithEarlier(feed: "community" | "announcements" = "community") {
      const thread = startThread(feed);
      thread.arrive(25);
      thread.server.readSequence = 25;
      await thread.refresh();
      return thread;
    }
    /** Announcements that show 1 to 3 while a refresh found many more. */
    async function openWithGap() {
      const thread = startThread("announcements");
      thread.arrive(3);
      thread.server.readSequence = 3;
      await thread.refresh();
      thread.arrive(22);
      await thread.refresh();
      expect(listed()).toEqual(run(1, 3).reverse());
      return thread;
    }
    /** Community Chat that opens at the first unread message, with 11 to 40 still to load. */
    async function openUnread() {
      const thread = startThread();
      thread.arrive(40);
      await thread.refresh();
      expect(listed()).toEqual(run(1, 10));
      return thread;
    }

    it.each([
      { name: "Load earlier messages", part: "beforeSequence=", failed: earlierFailed, open: () => openWithEarlier(), before: run(16, 25), after: run(6, 25) },
      { name: "Load earlier announcements", part: "beforeSequence=", failed: earlierFailed, open: () => openWithEarlier("announcements"), before: run(16, 25).reverse(), after: run(6, 25).reverse() },
      { name: "Load newer announcements", part: "afterSequence=", failed: newerFailed, open: openWithGap, before: run(1, 3).reverse(), after: run(1, 13).reverse() },
    ])("gives $name back with an error, and loads when pressed again", async ({ name, part, failed, open, before, after }) => {
      const thread = await open();
      await interact(() => write("On my way"));
      await scrollTo(450);
      const release = thread.hold(part);
      await press(name);
      const [asked, top_, read] = [thread.asked(part), top, thread.server.readSequence];
      expect(button(name).disabled).toBe(true);
      await pass(deadline - 20);
      expect(button(name).disabled).toBe(true);
      expect(status()).not.toContain(failed);
      await pass(20);
      expect(button(name).disabled).toBe(false);
      expect(status()).toContain(failed);
      expect(thread.signalOf(part)?.aborted).toBe(true);
      // An answer after that changes nothing, and nothing asks again by itself.
      await release();
      await pass(2 * deadline);
      expect(thread.asked(part)).toBe(asked);
      expect(listed()).toEqual(before);
      expect([draft(), top, thread.server.readSequence]).toEqual(["On my way", top_, read]);
      await press(name);
      expect(listed()).toEqual(after);
      expect(status()).not.toContain(failed);
      expect(draft()).toBe("On my way");
    });

    // The error floats over the top of the timeline, where it can cover the load button.
    it.each([
      { name: "Load earlier messages", part: "beforeSequence=", failed: earlierFailed, open: () => openWithEarlier(), after: run(6, 25) },
      { name: "Load earlier announcements", part: "beforeSequence=", failed: earlierFailed, open: () => openWithEarlier("announcements"), after: run(6, 25).reverse() },
      { name: "Load newer announcements", part: "afterSequence=", failed: newerFailed, open: openWithGap, after: run(1, 13).reverse() },
      { name: "Jump to bottom", part: "afterSequence=", failed: newerFailed, open: openUnread, after: run(1, 40) },
      { name: "Jump to newest", part: "afterSequence=", failed: newerFailed, open: openWithGap, after: run(1, 25).reverse() },
    ])("repeats $name from its error, as often as it takes", async ({ name, part, failed, open, after }) => {
      const thread = await open();
      thread.hold(part);
      thread.fail(part);
      await press(name);
      await pass(deadline);
      expect(status()).toContain(failed);
      expect(status()).not.toContain("Retry catch-up");
      await press("Try again");
      expect(status()).toContain(failed);
      await press("Try again");
      expect(listed()).toEqual(after);
      expect(status()).toBe("");
      if (name.startsWith("Jump")) expect(name === "Jump to newest" ? top : atBottom()).toBe(0);
    });

    it.each([
      { cause: "a message", ask: (thread: ReturnType<typeof startThread>) => { thread.arrive(1); return thread.wake(); } },
      { cause: "focus", ask: () => interact(() => window.dispatchEvent(new Event("focus"))) },
      { cause: "a refreshed page", ask: (thread: ReturnType<typeof startThread>) => { thread.arrive(1); return thread.refresh(); } },
    ])("keeps the error in sight when $cause starts a catch-up that succeeds", async ({ ask }) => {
      const thread = await openWithEarlier();
      thread.hold("beforeSequence=");
      await press("Load earlier messages");
      await pass(deadline);
      const asked = thread.asked("/changes");
      await ask(thread);
      await settle();
      expect(thread.asked("/changes")).toBeGreaterThan(asked);
      expect(status()).toContain(earlierFailed);
      await press("Try again");
      expect(listed()).toEqual(expect.arrayContaining(run(6, 25)));
      expect(status()).toBe("");
    });

    it("keeps the error in sight on a return that also brings focus", async () => {
      const thread = await openWithEarlier();
      thread.hold("beforeSequence=");
      await press("Load earlier messages");
      vi.setSystemTime(Date.now() + 10 * deadline);
      await interact(() => document.dispatchEvent(new Event("visibilitychange")));
      await interact(() => window.dispatchEvent(new Event("focus")));
      await settle();
      expect(status()).toContain(earlierFailed);
      expect(button("Try again")).toBeDefined();
    });

    it("shows no error when the connection returns after the page was suspended", async () => {
      const thread = await openWithEarlier();
      thread.hold("beforeSequence=");
      await press("Load earlier messages");
      vi.setSystemTime(Date.now() + 10 * deadline);
      await interact(() => window.dispatchEvent(new Event("online")));
      await settle();
      expect(button("Load earlier messages").disabled).toBe(false);
      expect(status()).not.toContain(earlierFailed);
    });

    it("takes the error away once a refreshed page closes the gap", async () => {
      const thread = startThread();
      thread.arrive(15);
      await thread.refresh();
      expect(listed()).toEqual(run(1, 10));
      thread.hold("afterSequence=10");
      await press("Jump to bottom");
      await pass(deadline);
      expect(status()).toContain(newerFailed);
      thread.server.readSequence = 15;
      await thread.refresh();
      expect(listed()).toEqual(run(1, 15));
      expect(status()).not.toContain(newerFailed);
    });

    it.each(["before", "after"])("shows no error for earlier messages once a page %s the deadline brought the first one", async (when) => {
      const thread = startThread();
      thread.arrive(15);
      thread.server.readSequence = 15;
      await thread.refresh();
      expect(listed()).toEqual(run(6, 15));
      thread.hold("beforeSequence=");
      await press("Load earlier messages");
      if (when === "after") {
        await pass(deadline);
        expect(status()).toContain(earlierFailed);
      }
      await thread.show(thread.page(new URLSearchParams({ around: at(3).id })));
      expect(listed()).toEqual(run(1, 15));
      if (when === "before") await pass(deadline);
      expect(status()).not.toContain(earlierFailed);
    });

    it("takes the error away when a reset replaces the messages", async () => {
      const thread = await openWithEarlier();
      thread.hold("beforeSequence=");
      await press("Load earlier messages");
      await pass(deadline);
      expect(status()).toContain(earlierFailed);
      thread.arrive(1);
      thread.server.reset = true;
      await thread.wake();
      expect(status()).not.toContain(earlierFailed);
    });

    it.each(["Try again", "Retry catch-up"])("offers both retries when catch-up failed too, and %s clears only its own error", async (first) => {
      const thread = await openWithEarlier();
      thread.fail("/changes");
      thread.arrive(1);
      await thread.wake();
      thread.hold("beforeSequence=");
      await press("Load earlier messages");
      await pass(deadline);
      expect(status()).toContain(earlierFailed);
      expect(status()).toContain(catchupFailed);
      await press(first);
      expect(listed()).toEqual(first === "Try again" ? run(6, 25) : run(16, 26));
      expect(status()?.includes(earlierFailed)).toBe(first !== "Try again");
      expect(status()?.includes(catchupFailed)).toBe(first === "Try again");
      await press(first === "Try again" ? "Retry catch-up" : "Try again");
      expect(listed()).toEqual(run(6, 26));
      expect(status()).toBe("");
    });

    it.each([
      { end: "passes its deadline", finish: () => pass(deadline) },
      { end: "is cancelled as the connection returns", finish: () => interact(() => window.dispatchEvent(new Event("online"))) },
      { end: "answers late", finish: (release: () => Promise<void>) => release() },
    ])("leaves the reader where they went after a second jump when the first one $end", async ({ finish }) => {
      const thread = await openUnread();
      const release = thread.hold("afterSequence=10");
      await press("Jump to bottom");
      await press("Jump to bottom");
      expect(listed()).toEqual(run(1, 40));
      expect(atBottom()).toBe(0);
      await scrollTo(450);
      await finish(release);
      await settle();
      expect(top).toBe(450);
      expect(jump()).not.toBeNull();
      expect(status()).not.toContain(newerFailed);
    });

    it("gives up the first newer load when a jump takes its place, and says so when the jump fails", async () => {
      const thread = await openWithGap();
      thread.hold("afterSequence=3");
      await press("Load newer announcements");
      const signal = thread.signalOf("afterSequence=3");
      thread.fail("afterSequence=3");
      await press("Jump to newest");
      expect(signal?.aborted).toBe(true);
      expect(button("Load newer announcements").disabled).toBe(false);
      expect(status()).toContain(newerFailed);
      // A later load succeeds, and nothing of the first one comes back over it.
      await press("Load newer announcements");
      expect(listed()).toEqual(run(1, 13).reverse());
      await pass(deadline);
      expect(status()).toBe("");
      expect(listed()).toEqual(run(1, 13).reverse());
    });

    it("keeps a later newer load pending past the deadline of the first one", async () => {
      const thread = await openWithGap();
      thread.hold("afterSequence=3");
      await press("Load newer announcements");
      thread.fail("afterSequence=3");
      await press("Jump to newest");
      await pass(deadline / 2);
      const release = thread.hold("afterSequence=3");
      await press("Load newer announcements");
      await pass(deadline / 2);
      expect(button("Load newer announcements").disabled).toBe(true);
      expect(status()).not.toContain(newerFailed);
      await release();
      expect(listed()).toEqual(run(1, 13).reverse());
      expect(button("Load newer announcements").disabled).toBe(false);
    });

    it.each(["Load newer announcements", "Jump to newest"])("fills in the posts before the member's own while %s hangs", async (name) => {
      const thread = await openWithGap();
      thread.hold("afterSequence=3");
      await press(name);
      await send();
      expect(listed()).toEqual(["From me", ...run(1, 25).reverse()]);
      expect(top).toBe(0);
      expect(status()).toBe("");
      await pass(deadline);
      expect(status()).toBe("");
    });

    it("still fills in every post before the member's own when Load newer takes over", async () => {
      const thread = await openWithGap();
      thread.hold("afterSequence=3");
      await send();
      expect(listed()).toEqual(["From me", ...run(1, 3).reverse()]);
      await press("Load newer announcements");
      expect(listed()).toEqual(["From me", ...run(1, 25).reverse()]);
      await pass(deadline);
      expect(status()).toBe("");
    });

    /** A jump whose load hangs, pressed while the member's own post still waits for its answer. */
    async function jumpWhilePosting() {
      vi.setSystemTime(new Date(firstMessage.createdAt));
      const thread = await openWithGap();
      const answerPost = thread.hold("/announcements/messages");
      await send();
      await scrollTo(450);
      thread.hold("afterSequence=3");
      await press("Jump to newest");
      expect(top).toBe(450);
      return { thread, answerPost };
    }

    it.each(["answer", "live update"])("still takes the reader to the newest when the %s to the member's own post comes during the jump", async (what) => {
      const { thread, answerPost } = await jumpWhilePosting();
      await (what === "answer" ? answerPost() : thread.wake());
      expect(listed()).toEqual(["From me", ...run(1, 25).reverse()]);
      expect(top).toBe(0);
      expect(status()).toBe("");
    });

    it("leaves the reader where they are when they ask for one page after the jump and their own post", async () => {
      const { thread, answerPost } = await jumpWhilePosting();
      thread.hold("afterSequence=3");
      await answerPost();
      await press("Load newer announcements");
      expect(listed()).toEqual(["From me", ...run(1, 25).reverse()]);
      expect(top).toBeGreaterThan(0);
    });

    it("waits for a slow page that still comes", async () => {
      const thread = await openWithEarlier();
      const release = thread.hold("beforeSequence=");
      await press("Load earlier messages");
      await pass(deadline - 1_000);
      await release();
      expect(listed()).toEqual(run(6, 25));
      await pass(deadline);
      expect(status()).not.toContain(earlierFailed);
    });

    it("gives a jump back with an error, keeps the pages that came, and jumps when pressed again", async () => {
      const thread = await openUnread();
      const release = thread.hold("afterSequence=20");
      await press("Jump to bottom");
      expect(listed()).toEqual(run(1, 20));
      await pass(deadline);
      expect(status()).toContain(newerFailed);
      expect(jump()).not.toBeNull();
      await release();
      expect(listed()).toEqual(run(1, 20));
      await press("Jump to bottom");
      expect(listed()).toEqual(run(1, 40));
      expect(atBottom()).toBe(0);
      expect(jump()).toBeNull();
      expect(status()).not.toContain(newerFailed);
      thread.arrive(1);
      await thread.wake();
      expect(listed()).toEqual(run(1, 41));
      expect(atBottom()).toBe(0);
    });

    it("says nothing of a newer page that hangs once a jump has loaded everything", async () => {
      const thread = await openWithGap();
      thread.hold("afterSequence=3");
      await press("Load newer announcements");
      await press("Jump to newest");
      expect(listed()).toEqual(run(1, 25).reverse());
      await pass(deadline);
      expect(status()).not.toContain(newerFailed);
    });

    it("keeps the member's own announcement and offers the ones before it", async () => {
      const thread = await openWithGap();
      thread.hold("afterSequence=3");
      await send();
      expect(listed()).toEqual(["From me", ...run(1, 3).reverse()]);
      await pass(deadline);
      expect(status()).toContain(newerFailed);
      await press("Jump to newest");
      expect(listed()).toEqual(["From me", ...run(1, 25).reverse()]);
      expect(status()).not.toContain(newerFailed);
    });

    it.each([
      { where: "a conversation", open: () => openWithEarlier(), before: run(16, 25), after: run(6, 25) },
      { where: "a linked message", open: async () => {
        const thread = startThread();
        thread.arrive(25);
        await thread.refresh(at(20).id);
        return thread;
      }, before: run(16, 25), after: run(6, 25) },
    ])("gives the button back at once on return to $where whose timers stood still past the deadline", async ({ open, before, after }) => {
      const thread = await open();
      expect(listed()).toEqual(before);
      thread.hold("beforeSequence=");
      await press("Load earlier messages");
      await suspend();
      expect(button("Load earlier messages").disabled).toBe(false);
      expect(status()).toContain(earlierFailed);
      await press("Load earlier messages");
      expect(listed()).toEqual(after);
    });

    it("leaves a request alone on return within the deadline", async () => {
      const thread = await openWithEarlier();
      const release = thread.hold("beforeSequence=");
      await press("Load earlier messages");
      await pass(deadline / 2);
      await interact(() => window.dispatchEvent(new Event("focus")));
      expect(thread.signalOf("beforeSequence=")?.aborted).toBe(false);
      await release();
      expect(listed()).toEqual(run(6, 25));
    });

    it("gives the button back without an error when the connection returns", async () => {
      const thread = await openWithEarlier();
      thread.hold("beforeSequence=");
      await press("Load earlier messages");
      await interact(() => window.dispatchEvent(new Event("online")));
      await settle();
      expect(button("Load earlier messages").disabled).toBe(false);
      await pass(deadline);
      expect(status()).not.toContain(earlierFailed);
    });

    it("drops a page asked for before a reset without an error", async () => {
      const thread = await openWithEarlier();
      thread.hold("beforeSequence=16");
      await press("Load earlier messages");
      thread.arrive(1);
      thread.server.reset = true;
      await thread.wake();
      const shown = listed();
      await pass(deadline);
      expect(button("Load earlier messages").disabled).toBe(false);
      expect(status()).not.toContain(earlierFailed);
      expect(listed()).toEqual(shown);
    });

    it("keeps the catch-up retry in sight after the member loads earlier messages again", async () => {
      const thread = await openWithEarlier();
      thread.fail("/changes");
      thread.arrive(1);
      await thread.wake();
      expect(status()).toContain(catchupFailed);
      thread.hold("beforeSequence=");
      await press("Load earlier messages");
      await pass(deadline);
      expect(status()).toContain(earlierFailed);
      await press("Load earlier messages");
      expect(listed()).toEqual(run(6, 25));
      expect(status()).toContain(catchupFailed);
      await press("Retry catch-up");
      expect(listed()).toEqual(run(6, 26));
      expect(status()).toBe("");
    });

    it.each([
      { name: "Load earlier messages", part: "beforeSequence=", open: () => openWithEarlier() },
      { name: "Load newer announcements", part: "afterSequence=", open: openWithGap },
      { name: "Jump to bottom", part: "afterSequence=", open: openUnread },
    ])("leaves no timer and no request behind when the conversation closes during $name", async ({ name, part, open }) => {
      const idle = vi.getTimerCount();
      const thread = await open();
      thread.hold(part);
      await press(name);
      await interact(() => root.render(null));
      expect(thread.signalOf(part)?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(idle);
      const asked = thread.asked(part);
      await pass(2 * deadline);
      expect(thread.asked(part)).toBe(asked);
    });
  });

  describe("after a reset", () => {
    /** Opens at 1 to 10 and loads the rest up to 40, then lets 15 more arrive on a server that no longer has their changes. */
    async function openBeforeReset() {
      const thread = startThread();
      thread.arrive(40);
      await thread.refresh();
      await press("Jump to bottom");
      expect(listed()).toEqual(run(1, 40));
      thread.arrive(15);
      thread.server.reset = true;
      return thread;
    }

    it("takes a reader at the bottom through to the newest message", async () => {
      const thread = await openBeforeReset();
      await thread.wake();
      expect(listed()).toEqual(run(35, 55));
      expect(atBottom()).toBe(0);
      expect(jump()).toBeNull();
      expect(button("Load earlier messages")).toBeDefined();
    });

    it("starts over, still at the newest, when the way there fails", async () => {
      const thread = await openBeforeReset();
      thread.fail("afterSequence=44");
      await thread.wake();
      expect(listed()).toEqual(run(1, 40));
      expect(status()).toContain("We couldn’t catch up. Try again.");
      await press("Retry catch-up");
      expect(listed()).toEqual(run(35, 55));
      expect(atBottom()).toBe(0);
      expect(jump()).toBeNull();
    });

    it.each([
      { request: "first", part: "around=" },
      { request: "later", part: "afterSequence=44" },
    ])("keeps the place of a reader who scrolls away during a $request request", async ({ part }) => {
      const thread = await openBeforeReset();
      const release = thread.hold(part);
      await thread.wake();
      await scrollTo(14 * 300 + 50);
      await release();
      expect(listed()).toEqual(run(11, 20));
      // Message 15 is still the first one in view, 50 px in.
      expect(top).toBe(4 * 300 + 50);
      await press("Jump to bottom");
      expect(listed()).toEqual(run(11, 55));
    });

    it("goes on to the newest message with a reader who returns there while it loads", async () => {
      const thread = await openBeforeReset();
      await scrollTo(20 * 300 + 50);
      const release = thread.hold("around=");
      await thread.wake();
      await scrollTo(40 * 300 - 400);
      await release();
      expect(listed()).toEqual(run(17, 55));
      expect(atBottom()).toBe(0);
      expect(jump()).toBeNull();
    });

    it("gives up with a retry when the reader keeps scrolling away", async () => {
      const thread = await openBeforeReset();
      let release = thread.hold("around=");
      await thread.wake();
      for (const [index, message] of [15, 30, 5].entries()) {
        const next = index < 2 ? thread.hold("around=") : undefined;
        await scrollTo((message - 1) * 300 + 50);
        await release();
        if (next) release = next;
      }
      expect(thread.asked("around=")).toBe(3);
      expect(listed()).toEqual(run(1, 40));
      expect(top).toBe(4 * 300 + 50);
      expect(status()).toContain("We couldn’t catch up. Try again.");
      await press("Retry catch-up");
      expect(listed()).toEqual(run(1, 10));
      expect(top).toBe(4 * 300 + 50);
    });

    it("keeps a reader who scrolled up on the same message, with both ends to load", async () => {
      const thread = await openBeforeReset();
      await scrollTo(20 * 300 + 50);
      await thread.wake();
      expect(listed()).toEqual(run(17, 26));
      // Message 21 is still the first one in view, 50 px in.
      expect(top).toBe(4 * 300 + 50);
      await press("Jump to bottom");
      expect(listed()).toEqual(run(17, 55));
    });

    it("keeps a message sent while the new window loads", async () => {
      const thread = await openBeforeReset();
      await scrollTo(20 * 300 + 50);
      const release = thread.hold("around=");
      await thread.wake();
      await send();
      await scrollTo(20 * 300 + 50);
      await release();
      expect(listed()).toEqual([...run(17, 26), "From me"]);
      expect(jump()).not.toBeNull();
      await press("Jump to bottom");
      expect(listed()).toEqual([...run(17, 55), "From me"]);
    });

    it("drops an earlier page that was asked for before the new window", async () => {
      const thread = startThread();
      thread.arrive(40);
      thread.server.readSequence = 40;
      await thread.refresh();
      expect(listed()).toEqual(run(31, 40));
      await press("Load earlier messages");
      await press("Load earlier messages");
      const release = thread.hold("beforeSequence=11");
      await press("Load earlier messages");
      thread.arrive(1);
      thread.server.reset = true;
      await scrollTo(25 * 300 + 50);
      await thread.wake();
      expect(listed()).toEqual(run(32, 41));
      await release();
      expect(listed()).toEqual(run(32, 41));
      await press("Load earlier messages");
      expect(listed()).toEqual(run(22, 41));
    });
  });

  it("offers the messages between when a refreshed page ends before the window", async () => {
    const thread = startThread();
    thread.arrive(40);
    await thread.show(thread.page(new URLSearchParams({ around: at(30).id })));
    expect(listed()).toEqual(run(26, 35));
    await scrollTo(3 * 300);
    // Nothing was marked read, so this page opens at the first message and has nothing older.
    await thread.refresh();
    expect(listed()).toEqual(run(26, 35));
    expect(top).toBe(3 * 300);
    for (let count = 0; count < 3; count++) await press("Load earlier messages");
    expect(listed()).toEqual(run(1, 35));
    expect(container.textContent).not.toContain("Load earlier messages");
  });

  it.each([
    { end: "stops short of the loaded end", loaded: 12 },
    { end: "reaches past it", loaded: 8 },
  ])("keeps a linked message highlighted and in place when its refreshed page $end", async ({ loaded }) => {
    const thread = startThread();
    thread.arrive(loaded);
    await thread.refresh(at(5).id);
    if (loaded > pageSize) await press("Jump to bottom");
    expect(listed()).toEqual(run(1, loaded));
    await scrollTo(3 * 300);
    thread.arrive(30);
    await thread.refresh(at(5).id);
    expect(top).toBe(3 * 300);
    expect(container.querySelector("[data-highlighted]")?.id).toBe("message-" + at(5).id);
    await press("Jump to bottom");
    expect(listed()).toEqual(run(1, loaded + 30));
    expect(jump()).toBeNull();
  });
});
