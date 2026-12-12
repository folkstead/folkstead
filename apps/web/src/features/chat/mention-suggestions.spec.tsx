import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { Field } from "@folkstead/ui/controls";
import { ChatPageView } from "./chat";
import { clearChatDrafts } from "./draft-store";
import { useMentionSuggestions } from "./mention-suggestions";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "Share food.",
  guidelines: "Make room for everyone.", theme: "clay", timeZone: "UTC", hasLogo: false,
  membership: { displayName: "North", role: "owner" },
};
const ana = { id: "405a1877-a1bd-4c1d-8fe4-08e00a97219f", displayName: "Ana Lopez" };
const andre = { id: "b0e3a0f6-2a3c-4a9e-9d36-7d62a1f63f5a", displayName: "Andre Wu" };
const message: ChatMessage = {
  id: "f2bc488f-2120-4b20-b00d-cf188761c507", feed: "community", sequence: 4, version: 1, body: "Welcome to the table",
  createdAt: "2026-12-10T18:00:00.000Z", updatedAt: "2026-12-10T18:00:00.000Z", author: { id: ana.id, displayName: "Ana Lopez" },
  isOwn: false, edited: false, removed: false, quote: null, meetup: null, thread: null, reactions: [], reactionRevision: 0,
  pinned: false, pinRevision: 0, mentions: [], mentionsYou: false,
};
const page = (items: ChatMessage[]): ChatPage => ({
  items, hasOlder: false, hasNewer: false, changeCursor: 7, feedHead: 4, readSequence: 4, firstUnreadSequence: null, unreadCount: 0,
  viewerMembershipId: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a",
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
  localStorage.clear();
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const debounce = () => wait(250);

/** Answers suggestion requests with the members whose names contain the query, and records each query. */
function stubApi(members = [ana, andre]) {
  const queries: string[] = [];
  const sent: RequestInit[] = [];
  vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
    if (input.includes("/mention-suggestions")) {
      const q = new URL(input, "http://localhost").searchParams.get("q") ?? "";
      queries.push(q);
      return Promise.resolve(Response.json({ items: members.filter(({ displayName }) => displayName.toLowerCase().includes(q.toLowerCase())) }));
    }
    if (input.endsWith("/pins")) return Promise.resolve(Response.json({ items: [], nextCursor: null, changeCursor: 0 }));
    if (init?.method === "POST") {
      sent.push(init);
      return Promise.resolve(Response.json({ ...message, id: "a60f3249-b8c5-4c0b-a239-b1c87352fd29", isOwn: true }));
    }
    return Promise.resolve(Response.json({ changes: [], nextCursor: 7, capturedCursor: 7, hasMore: false, feedHead: 4, resetRequired: false }));
  }));
  return { queries, sent };
}

function field() {
  const input = container.querySelector("textarea");
  if (!(input instanceof HTMLTextAreaElement)) throw new Error("Missing text field");
  return input;
}

function type(value: string, caret = value.length) {
  const input = field();
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, value);
  input.setSelectionRange(caret, caret);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function press(key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  field().dispatchEvent(event);
  return event;
}

const listbox = () => container.querySelector("[role=listbox]");
const options = () => Array.from(container.querySelectorAll("[role=option]"), (node) => node.textContent);

async function renderChat(role: "owner" | "member" = "member", feed: "community" | "announcements" = "community") {
  await act(() => Promise.resolve(root.render(
    <ChatPageView community={{ ...community, membership: { displayName: "North", role } }} feed={feed} initial={page([message])} contextMessageId={undefined} />,
  )));
}

describe("mention suggestions in Chat", () => {
  it("offers matching members while an @ token is open and inserts the active one with the keyboard", async () => {
    const { queries } = stubApi();
    await renderChat();
    await act(() => { type("hello @an"); return Promise.resolve(); });
    await debounce();
    expect(queries).toEqual(["an"]);
    const list = listbox();
    expect(list?.getAttribute("aria-label")).toBe("Mention suggestions");
    expect(options()).toEqual(["Ana Lopez", "Andre Wu"]);
    expect(field().getAttribute("aria-autocomplete")).toBe("list");
    expect(field().getAttribute("aria-controls")).toBe(list?.id);
    expect(field().hasAttribute("aria-expanded")).toBe(false);
    const first = container.querySelector("[role=option]");
    expect(first?.getAttribute("aria-selected")).toBe("true");
    expect(field().getAttribute("aria-activedescendant")).toBe(first?.id);

    await act(() => { press("ArrowDown"); return Promise.resolve(); });
    const second = container.querySelectorAll("[role=option]")[1];
    expect(second?.getAttribute("aria-selected")).toBe("true");
    expect(field().getAttribute("aria-activedescendant")).toBe(second?.id);
    await act(() => { press("ArrowUp"); return Promise.resolve(); });
    await act(() => { press("Enter"); return Promise.resolve(); });
    expect(field().value).toBe("hello @Ana Lopez ");
    expect(field().selectionStart).toBe("hello @Ana Lopez ".length);
    expect(listbox()).toBeNull();
    expect(field().hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("does not send on Enter while the list is open, and sends once it is closed", async () => {
    const { sent } = stubApi();
    await renderChat();
    await act(() => { type("@an"); return Promise.resolve(); });
    await debounce();
    let event: KeyboardEvent | undefined;
    await act(() => { event = press("Enter"); return Promise.resolve(); });
    expect(event?.defaultPrevented).toBe(true);
    expect(sent).toHaveLength(0);
    expect(field().value).toBe("@Ana Lopez ");
    await act(() => { press("Enter"); return Promise.resolve(); });
    expect(sent).toHaveLength(1);
  });

  it("inserts with Tab and a mouse click, replacing only the open token", async () => {
    stubApi();
    await renderChat();
    await act(() => { type("a @an and more", 5); return Promise.resolve(); });
    await debounce();
    await act(() => { press("Tab"); return Promise.resolve(); });
    expect(field().value).toBe("a @Ana Lopez  and more");
    expect(field().selectionStart).toBe("a @Ana Lopez ".length);

    await act(() => { type("@an"); return Promise.resolve(); });
    await debounce();
    const second = container.querySelectorAll("[role=option]")[1];
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    second?.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    await act(() => { second?.dispatchEvent(new MouseEvent("click", { bubbles: true })); return Promise.resolve(); });
    expect(field().value).toBe("@Andre Wu ");
  });

  it("closes only the list on Escape and opens again for a new token", async () => {
    stubApi();
    await renderChat();
    await act(() => { type("@an"); return Promise.resolve(); });
    await debounce();
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    let event: KeyboardEvent | undefined;
    await act(() => { event = press("Escape"); return Promise.resolve(); });
    document.removeEventListener("keydown", outer);
    expect(event?.defaultPrevented).toBe(true);
    expect(outer).not.toHaveBeenCalled();
    expect(listbox()).toBeNull();
    expect(field().value).toBe("@an");
    // With the list closed, Escape is left alone.
    await act(() => { event = press("Escape"); return Promise.resolve(); });
    expect(event?.defaultPrevented).toBe(false);
    await act(() => { type("@and"); return Promise.resolve(); });
    await debounce();
    expect(options()).toEqual(["Andre Wu"]);
  });

  it.each([
    ["an email address", "mail me at a@an"],
    ["a token that contains a line break", "@an\nmore"],
    ["a query over 60 characters", "@" + "a".repeat(61)],
  ])("asks for nothing after %s", async (_name, text) => {
    const { queries } = stubApi();
    await renderChat();
    await act(() => { type(text); return Promise.resolve(); });
    await debounce();
    expect(queries).toEqual([]);
    expect(listbox()).toBeNull();
  });

  it("debounces requests and ignores a stale answer", async () => {
    const answers = new Map<string, PromiseWithResolvers<Response>>();
    vi.stubGlobal("fetch", vi.fn((input: string) => {
      if (input.endsWith("/pins")) return Promise.resolve(Response.json({ items: [], nextCursor: null, changeCursor: 0 }));
      if (!input.includes("/mention-suggestions")) return Promise.resolve(Response.json({ changes: [], nextCursor: 7, capturedCursor: 7, hasMore: false, feedHead: 4, resetRequired: false }));
      const q = new URL(input, "http://localhost").searchParams.get("q") ?? "";
      const answer = Promise.withResolvers<Response>();
      answers.set(q, answer);
      return answer.promise;
    }));
    await renderChat();
    await act(() => { type("@a"); return Promise.resolve(); });
    await act(() => { type("@an"); return Promise.resolve(); });
    await debounce();
    expect([...answers.keys()]).toEqual(["an"]);
    await act(() => { type("@and"); return Promise.resolve(); });
    await debounce();
    expect([...answers.keys()]).toEqual(["an", "and"]);
    await act(() => { answers.get("and")?.resolve(Response.json({ items: [andre] })); return Promise.resolve(); });
    await act(() => { answers.get("an")?.resolve(Response.json({ items: [ana, andre] })); return Promise.resolve(); });
    expect(options()).toEqual(["Andre Wu"]);
  });

  it("shows no list when nobody matches", async () => {
    stubApi();
    await renderChat();
    await act(() => { type("@zz"); return Promise.resolve(); });
    await debounce();
    expect(listbox()).toBeNull();
  });

  it.each(["community", "announcements"] as const)("offers Everyone first to the owner in %s", async (feed) => {
    stubApi();
    await renderChat("owner", feed);
    await act(() => { type("@ev"); return Promise.resolve(); });
    expect(options()).toEqual(["Everyone"]);
    await act(() => { type("@e"); return Promise.resolve(); });
    await debounce();
    expect(options()[0]).toBe("Everyone");
    await act(() => { press("Enter"); return Promise.resolve(); });
    expect(field().value).toBe("@everyone ");
  });

  it("does not offer Everyone to a member", async () => {
    stubApi([{ id: "5a3b6f0e-8d9e-4a3a-98a1-3b2d1c9a7f10", displayName: "Eve Park" }]);
    await renderChat("member");
    await act(() => { type("@ev"); return Promise.resolve(); });
    await debounce();
    expect(options()).toEqual(["Eve Park"]);
  });

  it("offers the owner no Everyone option when the query does not start it", async () => {
    stubApi();
    await renderChat("owner");
    await act(() => { type("@an"); return Promise.resolve(); });
    await debounce();
    expect(options()).toEqual(["Ana Lopez", "Andre Wu"]);
  });
});

describe("mentions in the timeline", () => {
  const mentioned: ChatMessage = {
    ...message, id: "0b2c1f0e-91f5-4a07-b8a3-3b1c1f6f4d11", sequence: 5, body: "hi @Ana", mentionsYou: true,
    mentions: [{ start: 3, end: 7, memberId: ana.id, displayName: "Ana Lopez" }],
  };

  it("shows the current name, marks a message that mentions the viewer, and announces it", async () => {
    stubApi();
    await act(() => Promise.resolve(root.render(
      <ChatPageView community={community} feed="community" initial={page([message, mentioned])} contextMessageId={undefined} />,
    )));
    const rows = container.querySelectorAll("article.chat-message");
    expect(rows[0]?.hasAttribute("data-mentions-you")).toBe(false);
    expect(rows[0]?.textContent).not.toContain("Mentions you");
    expect(rows[1]?.hasAttribute("data-mentions-you")).toBe(true);
    expect(rows[1]?.querySelector(".sr-only")?.textContent).toBe("Mentions you");
    expect(rows[1]?.querySelector(".message-mention")?.textContent).toBe("@Ana Lopez");
  });

  it("offers suggestions in the edit form and closes only the list on Escape", async () => {
    stubApi();
    const own: ChatMessage = { ...message, isOwn: true, author: { id: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a", displayName: "North" } };
    await act(() => Promise.resolve(root.render(
      <ChatPageView community={community} feed="community" initial={page([own])} contextMessageId={undefined} />,
    )));
    const edit = container.querySelector("button[aria-label=Edit]");
    if (!(edit instanceof HTMLButtonElement)) throw new Error("Missing Edit button");
    await act(() => { edit.click(); return Promise.resolve(); });
    const editor = container.querySelector(".chat-inline-form textarea");
    if (!(editor instanceof HTMLTextAreaElement)) throw new Error("Missing edit field");
    await act(() => {
      editor.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(editor, "Hello @an");
      editor.setSelectionRange(9, 9);
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      return Promise.resolve();
    });
    await debounce();
    expect(options()).toEqual(["Ana Lopez", "Andre Wu"]);
    await act(() => { editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); return Promise.resolve(); });
    expect(listbox()).toBeNull();
    expect(container.querySelector(".chat-inline-form")).not.toBeNull();
    expect(editor.value).toBe("Hello @an");
  });
});

function Harness({ everyone, enabled = true }: { everyone: boolean; enabled?: boolean }) {
  const [value, setValue] = useState("");
  const mention = useMentionSuggestions({ communityId: community.id, everyone, enabled, value, maxLength: 1_000, onValueChange: setValue });
  return <div className="mention-field">
    <Field as="textarea" label="Reply" controlProps={{ ...mention.inputProps, value, maxLength: 1_000 }} />
    {mention.list}
  </div>;
}

describe("useMentionSuggestions in a Field", () => {
  it("offers no Everyone option when the caller does not allow it", async () => {
    stubApi([{ id: "5a3b6f0e-8d9e-4a3a-98a1-3b2d1c9a7f10", displayName: "Eve Park" }]);
    await act(() => Promise.resolve(root.render(<Harness everyone={false} />)));
    await act(() => { type("@e"); return Promise.resolve(); });
    await debounce();
    expect(options()).toEqual(["Eve Park"]);
  });

  it("asks for nothing and adds no combobox attributes when disabled, as in a direct conversation", async () => {
    const { queries } = stubApi();
    await act(() => Promise.resolve(root.render(<Harness everyone={false} enabled={false} />)));
    await act(() => { type("@an"); return Promise.resolve(); });
    await debounce();
    expect(queries).toEqual([]);
    expect(listbox()).toBeNull();
    expect(field().value).toBe("@an");
    expect(field().hasAttribute("aria-autocomplete")).toBe(false);
  });

  it("skips an insertion that would pass the length limit", async () => {
    stubApi();
    await act(() => Promise.resolve(root.render(<Harness everyone={false} />)));
    const long = "x".repeat(995) + " @an";
    await act(() => { type(long); return Promise.resolve(); });
    await debounce();
    await act(() => { press("Enter"); return Promise.resolve(); });
    expect(field().value).toBe(long);
  });
});
