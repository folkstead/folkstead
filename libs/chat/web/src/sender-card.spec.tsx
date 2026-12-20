import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import type { SharedMemberProfile } from "#profile-dates/contracts";
import { ChatPageView } from "./chat";
import { clearChatDrafts } from "#messaging/web";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "Share food.",
  guidelines: "Make room for everyone.", theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory"],
  membership: { displayName: "North", role: "member" },
};
const riverId = "405a1877-a1bd-4c1d-8fe4-08e00a97219f";
const message: ChatMessage = {
  id: "f2bc488f-2120-4b20-b00d-cf188761c507", feed: "community", sequence: 4, version: 1, body: "Welcome to the table",
  createdAt: "2026-12-10T18:00:00.000Z", updatedAt: "2026-12-10T18:00:00.000Z", author: { id: riverId, displayName: "River" },
  isOwn: false, edited: false, removed: false, quote: null, meetup: null, thread: null, reactions: [], reactionRevision: 0,
  pinned: false, pinRevision: 0, mentions: [], mentionsYou: false,
};
const page = (items: ChatMessage[]): ChatPage => ({
  items, hasOlder: false, hasNewer: false, changeCursor: 7, feedHead: 4, readSequence: 4, firstUnreadSequence: null, unreadCount: 0,
  viewerMembershipId: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a",
});
const ids = [1, 2, 3, 4, 5].map((n) => "10000000-0000-4000-8000-00000000010" + n);
const date = (n: number, name: string) => ({ id: ids[n - 1] ?? "", name, type: "date" as const, format: "month-day" as const, value: "0" + n + "-01", audience: "community-members" as const });
const profilePath = "/api/communities/" + community.id + "/members/" + riverId + "/profile";
const profile: SharedMemberProfile = {
  displayName: "River Stone", photoVersion: null, isViewer: false, owner: true, badges: [],
  // The layout order differs from the response order and from the ID order.
  fields: [date(4, "Fourth"), date(2, "Second"), date(1, "First"), date(3, "Third")],
  layout: { sections: [
    { id: "10000000-0000-4000-8000-000000000201", name: "Dates", icon: null, fieldIds: [ids[0] ?? ""], subsections: [
      { id: "10000000-0000-4000-8000-000000000202", name: "More", fieldIds: [ids[1] ?? "", ids[4] ?? ""] },
    ] },
    { id: "10000000-0000-4000-8000-000000000203", name: "Other", icon: null, fieldIds: [ids[2] ?? "", ids[3] ?? ""], subsections: [] },
  ] },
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
  vi.useRealTimers();
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const interact = (action: () => void) => act(() => { action(); return Promise.resolve(); });
function stubFetch(answer: () => Response) {
  const fetcher = vi.fn((input: string) => Promise.resolve(input.endsWith("/pins")
    ? Response.json({ items: [], nextCursor: null, changeCursor: 0 }) : input === profilePath ? answer() : Response.json({})));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
const render = (items: ChatMessage[], navigate?: (url: string) => void) => act(() => Promise.resolve(root.render(
  <ChatPageView community={community} feed="community" initial={page(items)} contextMessageId={undefined} navigate={navigate} />,
)));
const trigger = () => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog][aria-label^='View profile for']");
const card = () => document.querySelector<HTMLDialogElement>("dialog.chat-sender-card");
async function open() {
  const button = trigger();
  if (!button) throw new Error("Missing sender button");
  button.focus();
  await interact(() => button.click());
  await act(() => Promise.resolve());
  return button;
}

it("opens a card with the first three shared fields in layout order, the Owner label, and a link to the full profile", async () => {
  const fetcher = stubFetch(() => Response.json(profile));
  const navigate = vi.fn();
  await render([message], navigate);
  expect(trigger()?.getAttribute("aria-label")).toBe("View profile for River");
  await open();
  expect(fetcher).toHaveBeenCalledWith(profilePath, expect.objectContaining({ cache: "no-store" }));
  expect(card()?.querySelector("h2")?.textContent).toBe("River Stone");
  expect(card()?.querySelector(".chip")?.textContent).toBe("Owner");
  expect([...card()?.querySelectorAll("dt") ?? []].map((item) => item.textContent)).toEqual(["First", "Second", "Third"]);
  const link = card()?.querySelector("a");
  expect(link?.textContent).toBe("View full profile");
  expect(link?.getAttribute("href")).toBe("/c/sunday-table/members/" + riverId);
  await interact(() => link?.click());
  expect(navigate).toHaveBeenCalledWith("/c/sunday-table/members/" + riverId);
  expect(card()).toBeNull();
});

it("shows the sender's photo beside the message and on the card when they have one, and the initial otherwise", async () => {
  const src = "/api/communities/" + community.id + "/members/" + riverId + "/photo?v=0123456789abcdef";
  stubFetch(() => Response.json({ ...profile, photoVersion: "0123456789abcdef" }));
  await render([{ ...message, author: { id: riverId, displayName: "River", photoVersion: "0123456789abcdef" } }]);
  expect(container.querySelector(".chat-message-avatar img")?.getAttribute("src")).toBe(src);
  await open();
  expect(card()?.querySelector(".avatar--lg img")?.getAttribute("src")).toBe(src);
  expect(card()?.querySelector(".avatar--lg")?.textContent).toBe("");
});

it("shows the initial beside the message and on the card without a photo", async () => {
  stubFetch(() => Response.json(profile));
  await render([message]);
  expect(container.querySelector(".chat-message-avatar img")).toBeNull();
  expect(container.querySelector(".chat-message-avatar")?.textContent).toBe("R");
  await open();
  expect(card()?.querySelector(".avatar--lg img")).toBeNull();
});

it("shows only the fields the response holds and no Owner label for a member", async () => {
  stubFetch(() => Response.json({ ...profile, owner: false, fields: [date(2, "Second")] }));
  await render([message]);
  await open();
  expect([...card()?.querySelectorAll("dt") ?? []].map((item) => item.textContent)).toEqual(["Second"]);
  expect(card()?.querySelector(".chip")).toBeNull();
});

it("keeps the bio join month off the sender card when there are no shared fields", async () => {
  stubFetch(() => Response.json({ ...profile, memberSince: "2026-03", fields: [], layout: { sections: [] } }));
  await render([message]);
  await open();
  expect(card()?.querySelector("dl")).toBeNull();
  expect(card()?.textContent).not.toMatch(/Member since|March 2026/);
  expect(card()?.textContent).toContain("River Stone hasn’t shared any profile details with you.");
  expect(card()?.querySelector("a")?.textContent).toBe("View full profile");
});

it("closes on Escape and returns focus to the name, then closes on Close and on a backdrop press", async () => {
  stubFetch(() => Response.json(profile));
  await render([message]);
  const button = await open();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Close");
  await interact(() => { card()?.dispatchEvent(new Event("cancel", { bubbles: false, cancelable: true })); });
  expect(card()).toBeNull();
  expect(document.activeElement).toBe(button);
  await open();
  await interact(() => card()?.querySelector<HTMLButtonElement>("button[aria-label=Close]")?.click());
  expect(card()).toBeNull();
  expect(document.activeElement).toBe(button);
  await open();
  const dialog = card();
  if (!dialog) throw new Error("Missing card");
  await interact(() => {
    dialog.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: -5, clientY: -5 }));
    dialog.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: -5, clientY: -5 }));
  });
  expect(card()).toBeNull();
  expect(document.activeElement).toBe(button);
});

it("loads again each time the card opens", async () => {
  const fetcher = stubFetch(() => Response.json(profile));
  await render([message]);
  await open();
  await interact(() => card()?.querySelector<HTMLButtonElement>("button[aria-label=Close]")?.click());
  await open();
  expect(fetcher.mock.calls.filter(([input]) => input === profilePath)).toHaveLength(2);
});

it("gives no button to your own messages, a Former member, or grouped rows", async () => {
  stubFetch(() => Response.json(profile));
  const own = { ...message, id: "a60f3249-b8c5-4c0b-a239-b1c87352fd29", sequence: 5, isOwn: true };
  const former = { ...message, id: "b60f3249-b8c5-4c0b-a239-b1c87352fd29", sequence: 6, author: null };
  await render([own, former]);
  expect(trigger()).toBeNull();
  expect(container.textContent).toContain("Former member");
  const next = { ...message, id: "c60f3249-b8c5-4c0b-a239-b1c87352fd29", sequence: 5, createdAt: "2026-12-10T18:01:00.000Z" };
  await render([message, next]);
  expect(container.querySelectorAll("button[aria-label^='View profile for']")).toHaveLength(1);
});

it("says the profile is not available, with no link, when the member is gone", async () => {
  stubFetch(() => Response.json({ code: "NOT_FOUND" }, { status: 404 }));
  await render([message]);
  await open();
  expect(card()?.textContent).toContain("This profile isn’t available.");
  expect(card()?.querySelector("a")).toBeNull();
});

it("offers Retry after a failed load", async () => {
  let fail = true;
  stubFetch(() => fail ? Response.json({}, { status: 500 }) : Response.json(profile));
  await render([message]);
  await open();
  expect(card()?.querySelector("[role=alert]")?.textContent).toBe("We couldn’t load this profile.");
  fail = false;
  const retry = [...card()?.querySelectorAll("button") ?? []].find((item) => item.textContent === "Retry");
  await interact(() => retry?.click());
  await act(() => Promise.resolve());
  expect(card()?.querySelector("h2")?.textContent).toBe("River Stone");
  expect(card()?.querySelector("[role=alert]")).toBeNull();
});

it("starts no message hold from a press inside the card, but a hold on the name still opens the actions", async () => {
  vi.useFakeTimers();
  stubFetch(() => Response.json(profile));
  await render([message]);
  const touch = (target: Element, type: string) => interact(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "touch", isPrimary: true }));
  });
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); return Promise.resolve(); });
  await open();
  const inside = card()?.querySelector("h2");
  if (!inside) throw new Error("Missing heading");
  await touch(inside, "pointerdown");
  await advance(700);
  expect(document.querySelector("dialog.chat-action-sheet")).toBeNull();
  await interact(() => card()?.querySelector<HTMLButtonElement>("button[aria-label=Close]")?.click());
  const name = trigger();
  if (!name) throw new Error("Missing sender button");
  await touch(name, "pointerdown");
  await advance(500);
  expect(document.querySelector("dialog.chat-action-sheet[open]")).not.toBeNull();
  // The release after a hold is not a request for the card.
  await interact(() => { name.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })); });
  expect(card()).toBeNull();
});
