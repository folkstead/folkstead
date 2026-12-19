import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { PageTitleContext } from "@folkstead/ui/page-title";
import type { PageTitleHandoff } from "@folkstead/ui/page-title";
import { ChatPageView } from "./chat";
import { useChatNavUnread } from "./chat-nav-unread";
import { clearChatDrafts } from "#messaging/web";

/* How Chat reads as a conversation: one name, time, and avatar for each group, the band over it, and the reader's place. */

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "Share food.", guidelines: "",
  theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory", "meetups", "chat", "announcements"],
  membership: { displayName: "North", role: "member" },
};
const river = { id: "405a1877-a1bd-4c1d-8fe4-08e00a97219f", displayName: "River" };
const sky = { id: "d0d0d0d0-0000-4000-8000-000000000000", displayName: "Sky" };
const north = { id: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a", displayName: "North" };

/** A message on Dec 10, 2026, on the device's own clock. */
function message(sequence: number, clock: string, overrides: Partial<ChatMessage> = {}): ChatMessage {
  const createdAt = new Date("2026-12-10T" + clock).toISOString();
  return {
    id: "00000000-0000-4000-8000-" + String(sequence).padStart(12, "0"), feed: "community", sequence, version: 1, body: "Message " + sequence,
    createdAt, updatedAt: createdAt, author: river, isOwn: false, edited: false, removed: false, quote: null, meetup: null, thread: null,
    reactions: [], reactionRevision: 0, pinned: false, pinRevision: 0, mentions: [], mentionsYou: false, ...overrides,
  };
}
const page = (items: ChatMessage[], overrides: Partial<ChatPage> = {}): ChatPage => ({
  items, hasOlder: false, hasNewer: false, changeCursor: 7, feedHead: 90, readSequence: 0, firstUnreadSequence: null, unreadCount: 0,
  viewerMembershipId: north.id, ...overrides,
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  clearChatDrafts();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", class { close() {} addEventListener() {} });
  answer(() => Response.json({}));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  vi.useRealTimers();
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function answer(respond: (path: string) => Response) {
  vi.stubGlobal("fetch", vi.fn((input: string) => Promise.resolve(input.endsWith("/pins")
    ? Response.json({ items: [], nextCursor: null, changeCursor: 0 }) : respond(input))));
}
const render = (initial: ChatPage) => act(() => Promise.resolve(root.render(
  <ChatPageView community={community} feed="community" initial={initial} contextMessageId={undefined} />,
)));
const rows = () => [...container.querySelectorAll<HTMLElement>("article.chat-message")];
const shownName = (row: HTMLElement) => row.querySelector(".chat-message-meta .author")?.textContent ?? null;
const hasAvatar = (row: HTMLElement) => row.querySelector(".chat-message-avatar .avatar") !== null;
const shownTime = (row: HTMLElement) => row.querySelector("time")?.closest(".sr-only") === null;

describe("groups", () => {
  it("shows one name and time above the first bubble and one avatar on the last", async () => {
    await render(page([message(1, "09:00"), message(2, "09:02"), message(3, "09:06")]));
    expect(rows().map(shownName)).toEqual(["River", null, null]);
    expect(rows().map(shownTime)).toEqual([true, false, false]);
    expect(rows().map(hasAvatar)).toEqual([false, false, true]);
    expect(container.querySelectorAll(".chat-sender")).toHaveLength(1);
  });

  it("keeps the sender and the time of every message for assistive technology", async () => {
    const items = [message(1, "09:00"), message(2, "09:02"), message(3, "09:03", { author: north, isOwn: true }), message(4, "09:04", { author: north, isOwn: true })];
    await render(page(items));
    expect(rows().map((row) => row.querySelectorAll("time").length)).toEqual([1, 1, 1, 1]);
    expect(rows().map((row) => row.querySelector("time")?.dateTime)).toEqual(items.map(({ createdAt }) => createdAt));
    for (const [index, name] of ["River", "River", "North", "North"].entries()) expect(rows()[index]?.textContent).toContain(name);
  });

  it("starts a group for another sender, after five minutes, and at midnight", async () => {
    await render(page([
      message(1, "09:00"), message(2, "09:01", { author: sky }), message(3, "09:02"), message(4, "09:07:01"),
      message(5, "23:59"), { ...message(6, "00:00"), createdAt: new Date("2026-12-11T00:01").toISOString() },
    ]));
    expect(rows().map(shownName)).toEqual(["River", "Sky", "River", "River", "River", "River"]);
    expect(rows().map(hasAvatar)).toEqual([true, true, true, true, true, true]);
  });

  it("starts a group at the unread line", async () => {
    await render(page([message(1, "09:00"), message(2, "09:01"), message(3, "09:02")], { firstUnreadSequence: 2 }));
    expect(rows().map(shownName)).toEqual(["River", "River", null]);
    expect(rows().map(hasAvatar)).toEqual([true, false, true]);
    const line = container.querySelector(".chat-unread-divider");
    expect(line?.textContent).toBe("New");
    expect(line?.getAttribute("aria-label")).toBe("New messages");
  });

  it("names the right sender after a removed message or a notice in the middle", async () => {
    await render(page([
      message(1, "09:00"), message(2, "09:01", { author: sky, removed: true, body: null }), message(3, "09:02"),
      message(4, "09:03", { author: sky, body: null, notice: { kind: "member-joined" } }), message(5, "09:03:30"),
    ]));
    expect(rows().map(shownName)).toEqual(["River", "Sky", "River", "River"]);
    expect(rows().map(hasAvatar)).toEqual([true, true, true, true]);
    expect(rows()[1]?.textContent).toContain("Message removed");
  });

  it("puts your own messages at the end with no avatar, and the time under the last", async () => {
    const mine = { author: north, isOwn: true };
    await render(page([message(1, "09:00", mine), message(2, "09:01", { ...mine, edited: true }), message(3, "09:02", mine)]));
    expect(rows().every((row) => row.classList.contains("own-message"))).toBe(true);
    expect(rows().some(hasAvatar)).toBe(false);
    expect(rows().map(shownName)).toEqual([null, null, null]);
    expect(rows().map(shownTime)).toEqual([false, false, true]);
    expect(rows()[1]?.querySelector(".chat-message-meta")?.textContent).toBe("Edited");
  });

  it("keeps a card out of the bubble, and draws no empty bubble", async () => {
    const meetup = {
      available: true as const, id: "11ebc2cf-0cff-417b-94c8-394d56cae67e", title: "Garden Meetup", mode: "in-person" as const, status: "proposed" as const,
      startAt: "2040-01-15T20:00:00.000Z", durationMinutes: 60, planningZone: "America/New_York", version: 1,
    };
    await render(page([message(1, "09:00", { meetup }), message(2, "09:20", { meetup, body: null })]));
    expect(rows().map((row) => row.querySelectorAll(".chat-bubble").length)).toEqual([1, 0]);
    expect(rows().every((row) => row.querySelector(".chat-card") !== null && row.querySelector(".chat-bubble .chat-card") === null)).toBe(true);
  });
});

it("labels days in near time", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T12:00"));
  await render(page([
    { ...message(1, "09:00"), createdAt: new Date("2025-12-30T09:00").toISOString() },
    message(2, "09:00"), { ...message(3, "09:00"), createdAt: new Date("2026-12-11T09:00").toISOString() },
    { ...message(4, "09:00"), createdAt: new Date("2026-12-12T09:00").toISOString() },
  ]));
  const days = [...container.querySelectorAll(".chat-day")];
  expect(days.map((day) => day.textContent)).toEqual(["Tue, Dec 30, 2025", "Thu, Dec 10", "Yesterday", "Today"]);
  expect(days.map((day) => day.getAttribute("aria-label"))).toEqual(days.map((day) => day.textContent));
});

describe("a shared item that is gone", () => {
  const items = { meetup: { meetup: { available: false } }, discussion: { thread: { available: false } } } as const;

  // The focus ring, highlight, mention bar, and room for reactions are drawn on these three shapes only.
  it.each([
    ["meetup", null], ["meetup", "Who is coming?"], ["discussion", null], ["discussion", "Have a read"],
  ] as const)("keeps the card shape for a %s with the caption %s", async (kind, body) => {
    await render(page([message(1, "09:00", { body, ...items[kind], reactions: [{ emoji: "love", count: 1, isOwn: false }] })]));
    const line = container.querySelector(".chat-message-body > .chat-card:last-child > .chat-gone");
    expect(line?.textContent).toBe("This " + kind + " is no longer available.");
    expect(container.querySelectorAll(".chat-message-body > .chat-bubble")).toHaveLength(body ? 1 : 0);
  });
});

describe("the band", () => {
  const handoffs: (PageTitleHandoff | undefined)[] = [];
  const renderInShell = (feed: "community" | "announcements" = "community") => act(() => Promise.resolve(root.render(
    <PageTitleContext.Provider value={(handoff) => { handoffs.push(handoff); }}>
      <ChatPageView community={community} feed={feed} initial={page([message(1, "09:00")])} contextMessageId={undefined} />
    </PageTitleContext.Provider>,
  )));

  it("hands Search Messages to the place bar on a phone, and keeps it in the header on wider screens", async () => {
    const searches = () => container.querySelectorAll("a[aria-label='Search Messages']").length;
    await renderInShell();
    expect(searches()).toBe(1);
    expect(handoffs.at(-1)?.placeActions).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(container);
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 620px)", addEventListener: () => undefined, removeEventListener: () => undefined }));
    await renderInShell();
    expect(searches()).toBe(0);
    expect(handoffs.at(-1)?.placeActions?.map(({ label }) => label)).toEqual(["Search Messages"]);
    expect(handoffs.at(-1)?.plain).toBe(false);
  });

  it("counts the other feeds' unread messages without changing a tab's name", async () => {
    answer((path) => path.endsWith("/chat/unread") ? Response.json({ announcements: 2, community: 3 }) : Response.json({}));
    function Watch() {
      useChatNavUnread(community, "/chat");
      return null;
    }
    await act(() => Promise.resolve(root.render(<><Watch />
      <ChatPageView community={community} feed="community" initial={page([])} contextMessageId={undefined} /></>)));
    const tabs = () => [...container.querySelectorAll("nav[aria-label='Chat feeds'] a")];
    expect(tabs().map((tab) => tab.querySelector(".unread-count")?.textContent)).toEqual([undefined, "2"]);
    expect(tabs()[1]?.getAttribute("aria-description")).toBe("2 unread messages");
    // Leaving the community forgets its counts.
    await act(() => Promise.resolve(root.render(<ChatPageView community={community} feed="community" initial={page([])} contextMessageId={undefined} />)));
    expect(tabs().map((tab) => tab.querySelector(".unread-count"))).toEqual([null, null]);
  });
});

describe("the reader's place", () => {
  const tops = { scroll: 0 };

  it("keeps the words still when an older message joins the first one's group", async () => {
    // The first message starts at 40 px with a 22 px name line over its bubble, which goes when an older message joins the group.
    const prototype = HTMLElement.prototype;
    vi.spyOn(prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const row = this.closest("article");
      const rowTop = row ? rows().indexOf(row) * 60 + 40 - tops.scroll : 0;
      const top = row && this !== row ? rowTop + (row.hasAttribute("data-grouped") ? 0 : 22) : rowTop;
      return new DOMRect(0, top, 300, row ? 58 : 400);
    });
    Object.defineProperty(prototype, "scrollTop", { configurable: true, get: () => tops.scroll, set: (value: number) => { tops.scroll = value; } });
    try {
      answer((path) => Response.json(path.includes("beforeSequence") ? page([message(1, "08:59")]) : {}));
      await render(page([message(2, "09:00")], { hasOlder: true }));
      tops.scroll = 0;
      const words = () => container.querySelector<HTMLElement>("#message-" + message(2, "09:00").id + " .chat-message-body")?.getBoundingClientRect().top;
      const before = words();
      await act(() => {
        [...container.querySelectorAll("button")].find((button) => button.textContent === "Load earlier messages")?.click();
        return Promise.resolve();
      });
      await act(() => Promise.resolve());
      expect(rows().map((row) => row.hasAttribute("data-grouped"))).toEqual([false, true]);
      expect(words()).toBe(before);
    } finally {
      Reflect.deleteProperty(prototype, "scrollTop");
    }
  });
});
