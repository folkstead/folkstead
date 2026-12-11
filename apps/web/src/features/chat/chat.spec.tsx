import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatMessage, ChatPage } from "../../../../../libs/contracts/src/chat";
import type { Community } from "../../../../../libs/contracts/src/community";
import { ChatPageView, mergeMessages } from "./chat";
import { clearChatDrafts } from "./draft-store";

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

it("keeps the composer stable and preserves a newer draft while an earlier send finishes", async () => {
  const outgoing = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", vi.fn(() => outgoing.promise));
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

it("renders accessible actions, safe tombstones, and an isolated permalink context", async () => {
  const removed: ChatPage = {
    ...initial,
    items: [{ ...firstMessage, body: null, removed: true, quote: { messageId: firstMessage.id, version: 2, body: null, edited: false, unavailable: true } }],
  };
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ sequence: 4 }))));
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" initial={removed} contextMessageId={firstMessage.id} />)));
  expect(container.textContent).toContain("Message removed");
  expect(container.textContent).toContain("Original message unavailable");
  expect(container.querySelector("summary")?.textContent).toBe("Actions");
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
  vi.stubGlobal("fetch", fetcher);
  await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" initial={initial} contextMessageId={undefined} />)));
  await interact(() => button("Load earlier messages").click());
  expect(container.textContent).toContain("Earlier");
  expect(container.querySelector('[data-change-cursor="7"]')).not.toBeNull();
  expect(fetcher.mock.calls[0]?.[0]).toContain("beforeSequence=4");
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
  vi.stubGlobal("fetch", vi.fn((_input: string | URL | Request, init?: RequestInit) => {
    requests.push(typeof init?.body === "string" ? init.body : "");
    if (requests.length === 1) return Promise.resolve(Response.json({ code: "CHAT_VERSION_CONFLICT" }, { status: 409 }));
    return Promise.resolve(Response.json({ ...own, version: 3, body: "My draft", edited: true }));
  }));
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
  vi.stubGlobal("fetch", vi.fn(() => outgoing.promise));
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
