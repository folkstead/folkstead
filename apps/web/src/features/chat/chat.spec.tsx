import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatMessage, ChatPage } from "../../../../../libs/contracts/src/chat";
import type { Community } from "../../../../../libs/contracts/src/community";
import type { SharedMeetup } from "../../../../../libs/contracts/src/meetup";
import { ChatPageView, mergeMessages } from "./chat";
import { clearChatDrafts, stageChatMeetup } from "./draft-store";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f",
  slug: "sunday-table",
  name: "Sunday Table",
  purpose: "Share food.",
  guidelines: "Make room for everyone.",
  theme: "clay",
  hasLogo: false,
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
    reactions: [],
    reactionRevision: 0,
    pinned: false,
    pinRevision: 0,
};

const meetup: SharedMeetup = {
  id: "11ebc2cf-0cff-417b-94c8-394d56cae67e", title: "Garden Meetup", mode: "in-person",
  status: "proposed", startAt: "2040-01-15T20:00:00.000Z", durationMinutes: 60,
  planningZone: "America/New_York", version: 1,
};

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
  const match = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === name);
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
  expect(container.textContent).toContain("Posting as North in Sunday Table");
  expect(container.textContent).toContain("New messages");
  await interact(() => write("First message"));
  await interact(() => button("Send").click());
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
      ...firstMessage, body: null, meetup, isOwn: true,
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
  expect(requests[1]).toEqual(requests[0]);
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
  expect(container.querySelector(".chat-actions summary")?.textContent).toBe("Actions");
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
  const earlier = { ...firstMessage, sequence: 2, id: "81fe190d-e535-4559-b24c-caa0d6a9cad3", body: null, meetup };
  const removed = { ...earlier, version: 2, meetup: null, removed: true };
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
  const chosen: ChatMessage = { ...firstMessage, version: 2, body: "Latest text", meetup,
    reactionRevision: 2, reactions: [{ emoji: "love", count: 1, isOwn: true }] };
  const laterCard: ChatMessage = { ...firstMessage, meetup: { ...meetup, status: "cancelled", version: 2 } };
  const merged = mergeMessages([chosen], [laterCard]);
  expect(merged[0]).toMatchObject({ body: chosen.body, reactions: chosen.reactions, meetup: laterCard.meetup });
  const removed = { ...chosen, version: 3, body: null, meetup: null, reactions: [], removed: true };
  expect(mergeMessages([removed], [laterCard, chosen])[0]).toMatchObject({ removed: true, body: null, meetup: null, reactions: [] });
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
  const summary = container.querySelector(".chat-actions summary");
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
  expect([...container.querySelectorAll("button")].some((item) => item.textContent === "Reply")).toBe(false);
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
