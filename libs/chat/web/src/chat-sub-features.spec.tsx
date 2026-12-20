import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { ChatPageView } from "./chat";
import { ChatSearchPage } from "./chat-search";
import { useChatNavUnread } from "./chat-nav-unread";
import { useLiveDirectInbox } from "./direct-inbox";
import { MessageMemberAction } from "./direct-messages";
import { UnreadFeeds } from "./unread-feeds";
import { MyReportsPage } from "./chat-reports";
import { clearChatDrafts } from "#messaging/web";

const subFeatures = ["announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices", "celebrations"];
const community = (features: readonly string[]): Community => ({
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone.",
  theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory", "chat", ...features], membership: { displayName: "North", role: "owner" },
});
const all = community(subFeatures);
const without = (id: string) => community(subFeatures.filter((feature) => feature !== id));

const message = (patch: Partial<ChatMessage>): ChatMessage => ({
  id: "f2bc488f-2120-4b20-b00d-cf188761c507", feed: "community", sequence: 4, version: 1, body: null,
  createdAt: "2026-12-10T18:00:00.000Z", updatedAt: "2026-12-10T18:00:00.000Z",
  author: { id: "405a1877-a1bd-4c1d-8fe4-08e00a97219f", displayName: "River" },
  isOwn: false, edited: false, removed: false, quote: null, meetup: null, thread: null, photo: null,
  reactions: [], reactionRevision: 0, pinned: false, pinRevision: 0, mentions: [], mentionsYou: false, ...patch,
});
const page = (items: ChatMessage[]): ChatPage => ({
  items, hasOlder: false, hasNewer: false, changeCursor: 7, feedHead: 4, readSequence: 4, firstUnreadSequence: null, unreadCount: 0,
  viewerMembershipId: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a",
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let streams: string[];

beforeEach(() => {
  clearChatDrafts();
  streams = [];
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", class { constructor(url: string) { streams.push(url); } close() {} addEventListener() {} });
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

const urlOf = (input: string | URL | Request) => typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
const requests = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.map(([input]) => urlOf(input));
const empty = (input: string | URL | Request) => urlOf(input).endsWith("/pins")
  ? Response.json({ items: [], nextCursor: null, changeCursor: 0 }) : Response.json({});
const rail = () => container.querySelector("nav[aria-label='Chat feeds']");
const railLinks = () => [...(rail()?.querySelectorAll("a") ?? [])].map((link) => link.textContent);
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const directList = {
  items: [{
    id: "a1b2c3d4-0000-4000-8000-000000000001", otherMember: { membershipId: "405a1877-a1bd-4c1d-8fe4-08e00a97219f", displayName: "River" },
    lastActivityAt: "2026-12-10T18:00:00.000Z", muted: false, unreadCount: 2, blockedByMe: false, canSend: true, sendBlockedReason: null,
  }], nextCursor: null,
};

async function inRouter(element: ReactNode) {
  const router = createRouter({ routeTree: createRootRoute({ component: () => element }), history: createMemoryHistory() });
  await act(async () => {
    root.render(<RouterProvider router={router} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function renderFeed(current: Community, items: ChatMessage[] = []) {
  await act(() => Promise.resolve(root.render(<ChatPageView community={current} feed="community" initial={page(items)} contextMessageId={undefined} />)));
}

describe("the Chat rail", () => {
  it("lists Announcements while it is on and leaves its link out while it is off", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((input) => Promise.resolve(empty(input))));
    await renderFeed(all);
    expect(railLinks()).toContain("Announcements");
    await renderFeed(without("announcements"));
    expect(railLinks()).toEqual(["Community Chat"]);
  });

  it("shows no Direct Messages section and no New message link while Direct Messages is off", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((input) => Promise.resolve(urlOf(input).endsWith("/direct-messages?limit=50") ? Response.json(directList) : urlOf(input).endsWith("/summary") ? Response.json({ unread: 2 }) : empty(input))));
    function Live() {
      useLiveDirectInbox(all);
      return <ChatPageView community={all} feed="community" initial={page([])} contextMessageId={undefined} />;
    }
    await act(() => Promise.resolve(root.render(<Live />)));
    await settle();
    expect(container.querySelector(".chat-dm-group")).not.toBeNull();
    expect(container.querySelector("a[aria-label='New message']")).not.toBeNull();
    await renderFeed(without("direct-messages"));
    expect(container.querySelector(".chat-dm-group")).toBeNull();
    expect(container.querySelector(".chat-messages-tab")).toBeNull();
    expect(container.querySelector("a[aria-label='New message']")).toBeNull();
  });
});

describe("what Direct Messages off never requests", () => {
  it("reads no list or summary and opens no stream, but does while it is on", async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ items: [], nextCursor: null, unread: 0 })));
    vi.stubGlobal("fetch", fetcher);
    function Live({ current }: { current: Community }) {
      useLiveDirectInbox(current);
      return null;
    }
    await act(() => Promise.resolve(root.render(<Live current={without("direct-messages")} />)));
    await settle();
    expect(fetcher).not.toHaveBeenCalled();
    expect(streams).toEqual([]);
    await act(() => Promise.resolve(root.render(<Live current={all} />)));
    await settle();
    expect(requests(fetcher).some((path) => path.includes("/direct-messages"))).toBe(true);
    expect(streams.some((path) => path.includes("/direct-messages/events"))).toBe(true);
  });

  it("counts only shared feeds on the Chat tab and does not read the direct summary", async () => {
    const fetcher = vi.fn<typeof fetch>((input) => Promise.resolve(Response.json(urlOf(input).endsWith("/chat/unread") ? { announcements: 1, community: 2 } : { unread: 7 })));
    vi.stubGlobal("fetch", fetcher);
    function Count({ current }: { current: Community }) {
      return <p data-count>{useChatNavUnread(current, "/c/sunday-table/chat")}</p>;
    }
    await act(() => Promise.resolve(root.render(<Count current={without("direct-messages")} />)));
    await settle();
    expect(container.querySelector("[data-count]")?.textContent).toBe("3");
    expect(requests(fetcher).filter((path) => path.includes("/direct-messages"))).toEqual([]);
  });

  it("shows no Message action and requests nothing while Direct Messages is off", async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(directList)));
    vi.stubGlobal("fetch", fetcher);
    await act(() => Promise.resolve(root.render(<MessageMemberAction community={without("direct-messages")} membershipId="405a1877-a1bd-4c1d-8fe4-08e00a97219f" navigate={() => undefined} />)));
    await settle();
    expect(container.querySelector("button")).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps the profile Message action in place while the inbox loads", async () => {
    const waiting = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((input) => urlOf(input).endsWith("/summary")
      ? Promise.resolve(Response.json({ unread: 0 })) : waiting.promise));
    await act(() => Promise.resolve(root.render(<MessageMemberAction community={all}
      membershipId="405a1877-a1bd-4c1d-8fe4-08e00a97219f" navigate={() => undefined}>
      {(action) => action && <button type="button" disabled={!action.link && action.disabled}>{action.label}</button>}
    </MessageMemberAction>)));
    const message = container.querySelector("button");
    expect(message?.disabled).toBe(true);
    await act(async () => {
      waiting.resolve(Response.json(directList));
      await waiting.promise;
    });
    await settle();
    expect(container.querySelector("button")).toBe(message);
    expect(message?.disabled).toBe(false);
  });
});

describe("Announcements off", () => {
  it("leaves the feed out of the search page, its description, and its streams", async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ items: [], nextCursor: null, changeCursors: { community: 0, announcements: 0 } })));
    vi.stubGlobal("fetch", fetcher);
    await act(() => Promise.resolve(root.render(<ChatSearchPage community={without("announcements")} q="soup" navigate={() => undefined} />)));
    await settle();
    expect(railLinks()).toEqual(["Community Chat", "Search Messages"]);
    expect(container.textContent).toContain("Search Community Chat in Sunday Table.");
    expect(streams.map((path) => path.split("/chat/")[1])).toEqual(["community/events"]);
    await act(() => Promise.resolve(root.render(<ChatSearchPage key="on" community={all} q="soup" navigate={() => undefined} />)));
    await settle();
    expect(container.textContent).toContain("Search Community Chat and Announcements in Sunday Table.");
  });

  it("drops the Announcements row from Home's unread card", async () => {
    const load = { status: "ready" as const, data: { announcements: 3, community: 0 } };
    await inRouter(<UnreadFeeds community={without("announcements")} load={load} onRetry={() => undefined} onChanged={() => undefined} onDenied={() => undefined} focusFallback={{ current: null }} />);
    expect(container.textContent).not.toContain("Announcements");
    expect(container.querySelector("h2")?.textContent).toBe("Community Chat");
    expect(container.querySelectorAll("li")).toHaveLength(1);
  });

  it("offers no link to an announcement in My Reports while it is off, and keeps the Community Chat link", async () => {
    const report = (feed: "community" | "announcements", id: string) => ({ id, feed, messageId: "f2bc488f-2120-4b20-b00d-cf188761c507", status: "open" as const, submittedAt: "2026-12-10T18:00:00.000Z", expiresAt: "2027-01-09T18:00:00.000Z" });
    const initial = { items: [report("announcements", "a1b2c3d4-0000-4000-8000-0000000000a1"), report("community", "a1b2c3d4-0000-4000-8000-0000000000a2")], nextCursor: null };
    await act(() => Promise.resolve(root.render(<MyReportsPage community={without("announcements")} initial={initial} navigate={() => undefined} />)));
    expect([...container.querySelectorAll("a")].map((link) => link.getAttribute("href")).filter((href) => href?.includes("message="))).toEqual([
      "/c/sunday-table/chat?message=f2bc488f-2120-4b20-b00d-cf188761c507",
    ]);
  });
});

describe("a photo that Photos off hides", () => {
  it("says the photo is no longer available when the message was only a photo", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((input) => Promise.resolve(empty(input))));
    await renderFeed(all, [message({ photoHidden: true })]);
    const row = container.querySelector(".chat-message");
    expect(row?.querySelector(".chat-gone")?.textContent).toBe("This photo is no longer available.");
    expect(row?.querySelector("img, button.chat-photo")).toBeNull();
  });

  it("shows the text alone when the message has text", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((input) => Promise.resolve(empty(input))));
    await renderFeed(all, [message({ photoHidden: true, body: "Look at this" })]);
    const row = container.querySelector(".chat-message");
    expect(row?.textContent).toContain("Look at this");
    expect(row?.querySelector(".chat-gone")).toBeNull();
  });
});
