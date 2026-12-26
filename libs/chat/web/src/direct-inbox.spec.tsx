import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DirectConversation } from "#direct-messages/contracts";
import { ChatCommunityScope, clearChatDrafts } from "#messaging/web";
import { directInbox, loadDirectInbox, refreshDirectUnread, retainDirectInbox, useLiveDirectInbox } from "./direct-inbox";

const table = "635e6d96-edfa-417a-976d-5e7df718e19f";
const grove = "1b0f5a52-5c0e-4c0c-8f0a-6a3f3f1c7a10";
const deadline = 30_000;
const list = "?limit=50";
const secondPage = "cursor=more";
const summary = "/summary";
/** Whether a request is for this part of the inbox. The second page's address starts as the first one's does. */
const matches = (url: string, part: string) => part === list ? url.endsWith(list) : url.includes(part);

const conversation = (name: string, index: number): DirectConversation => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, otherMember: { membershipId: `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`, displayName: name },
  lastActivityAt: "2026-12-11T10:00:00.000Z", unreadCount: 0, muted: false, blockedByMe: false, canSend: true, sendBlockedReason: null,
});

class Stream extends EventTarget {
  closed = false;
  constructor() {
    super();
    streams.push(this);
  }
  close() { this.closed = true; }
  /** A closed stream delivers nothing. */
  override dispatchEvent(event: Event) { return this.closed || super.dispatchEvent(event); }
}
const streams: Stream[] = [];

/** A server whose list takes two pages. Each answer is worked out when its request arrives. */
function startServer() {
  const server = { names: ["River", "Sage"], unread: 1 };
  const calls: Array<{ url: string; signal: AbortSignal | null | undefined }> = [];
  const held: Array<{ part: string; gate: Promise<void> }> = [];
  function answer(url: string) {
    if (url.includes(summary)) return { unread: server.unread };
    const items = server.names.map(conversation);
    return url.includes(secondPage) ? { items: items.slice(1), nextCursor: null } : { items: items.slice(0, 1), nextCursor: items.length > 1 ? "more" : null };
  }
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, signal: init?.signal });
    const body = answer(url);
    const index = held.findIndex(({ part }) => matches(url, part));
    const [hold] = index < 0 ? [] : held.splice(index, 1);
    if (hold) await Promise.race([hold.gate, new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    })]);
    return Response.json(body);
  }));
  return {
    server, calls,
    /** Holds back the next answer whose address includes `part`, until the returned function is called. */
    hold: (part: string) => {
      const gate = Promise.withResolvers<void>();
      held.push({ part, gate: gate.promise });
      return async () => { gate.resolve(); await settle(); };
    },
    asked: (part: string) => calls.filter(({ url }) => matches(url, part)).length,
    signalOf: (part: string) => calls.findLast(({ url }) => matches(url, part))?.signal,
  };
}

const pass = (time: number) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
const settle = () => pass(1);
const names = (communityId = table) => directInbox(communityId).items.map((item) => item.otherMember.displayName);
const wake = async () => { streams.at(-1)?.dispatchEvent(new MessageEvent("wakeup", { data: "{}" })); await settle(); };
const returnToPage = async () => { document.dispatchEvent(new Event("visibilitychange")); await settle(); };

const releases: Array<() => void> = [];
let root: ReturnType<typeof createRoot>;
const render = (page: ReactNode) => act(() => Promise.resolve(root.render(page)));
const enterCommunity = (communityId: string) => render(<ChatCommunityScope communityId={communityId}>{null}</ChatCommunityScope>);

/** Holds the inbox as a Chat page does, and lets its first read through. */
async function openChat(communityId = table) {
  await enterCommunity(communityId);
  releases.push(retainDirectInbox(communityId));
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", Stream);
  streams.length = 0;
  clearChatDrafts();
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  clearChatDrafts();
  for (const release of releases.splice(0)) release();
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([
  { request: "first page", part: list },
  { request: "second page", part: secondPage },
  { request: "unread total", part: summary },
])("while the $request hangs", ({ part }) => {
  it("reads again by itself when something asked meanwhile, and keeps what it shows until then", async () => {
    const { server, hold } = startServer();
    await openChat();
    expect(names()).toEqual(["River", "Sage"]);
    hold(part);
    server.names = ["Wren", "River", "Sage"];
    server.unread = 2;
    await wake();
    server.names = ["Aspen", "Wren", "River", "Sage"];
    server.unread = 3;
    await wake();
    await pass(deadline - 10);
    expect(directInbox(table)).toMatchObject({ status: "ready", unread: 1 });
    expect(names()).toEqual(["River", "Sage"]);
    await pass(10);
    expect(directInbox(table)).toMatchObject({ status: "ready", unread: 3 });
    expect(names()).toEqual(["Aspen", "Wren", "River", "Sage"]);
  });

  it("keeps the list and the count when nothing else asked, and reads on the next change", async () => {
    const { server, hold, calls } = startServer();
    await openChat();
    hold(part);
    server.unread = 2;
    await wake();
    const asked = calls.length;
    await pass(3 * deadline);
    expect(calls).toHaveLength(asked);
    expect(directInbox(table)).toMatchObject({ status: "ready", unread: 1 });
    server.unread = 3;
    await wake();
    expect(directInbox(table)).toMatchObject({ status: "ready", unread: 3 });
  });

  it("ends the first read in an error, which the next change clears", async () => {
    const { hold } = startServer();
    hold(part);
    await openChat();
    expect(directInbox(table).status).toBe("loading");
    await pass(deadline);
    expect(directInbox(table)).toMatchObject({ status: "error", items: [], unread: null });
    await wake();
    expect(directInbox(table)).toMatchObject({ status: "ready", unread: 1 });
  });

  it("starts over at once when the connection returns", async () => {
    const { hold, signalOf } = startServer();
    const release = hold(part);
    await openChat();
    await pass(deadline / 2);
    const signal = signalOf(part);
    window.dispatchEvent(new Event("online"));
    // Nothing failed as far as the member can tell.
    expect(directInbox(table).status).toBe("loading");
    await settle();
    expect(signal?.aborted).toBe(true);
    expect(directInbox(table).status).toBe("ready");
    expect(names()).toEqual(["River", "Sage"]);
    await release();
    await pass(deadline);
    expect(directInbox(table).status).toBe("ready");
  });

  it("cancels the request, and an answer after that changes nothing", async () => {
    const { server, hold, signalOf } = startServer();
    await openChat();
    const release = hold(part);
    server.names = ["Wren"];
    if (part === secondPage) server.names.push("Sage");
    server.unread = 2;
    await wake();
    expect(signalOf(part)?.aborted).toBe(false);
    await pass(deadline);
    expect(signalOf(part)?.aborted).toBe(true);
    await release();
    expect(directInbox(table).unread).toBe(1);
    expect(names()).toEqual(["River", "Sage"]);
  });

  it.each([
    { change: "a change of community", leave: () => enterCommunity(grove) },
    { change: "signing out", leave: () => Promise.resolve(clearChatDrafts()) },
  ])("shows nothing of it after $change, and leaves no timer or request behind", async ({ leave }) => {
    const idle = vi.getTimerCount();
    const { hold, calls, signalOf } = startServer();
    const release = hold(part);
    await openChat();
    await wake();
    await leave();
    await settle();
    expect(signalOf(part)?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(idle);
    const asked = calls.length;
    await release();
    await pass(2 * deadline);
    expect(calls).toHaveLength(asked);
    expect(directInbox(table)).toEqual(directInbox(grove));
    expect(directInbox(table).status).toBe("idle");
  });
});

it("waits for slow answers that still come, giving each request its own time", async () => {
  const { hold, calls } = startServer();
  const releases = [hold(list), hold(secondPage), hold(summary)];
  await openChat();
  for (const release of releases) {
    await pass(deadline - 1_000);
    expect(directInbox(table).status).toBe("loading");
    await release();
  }
  expect(directInbox(table).status).toBe("ready");
  expect(names()).toEqual(["River", "Sage"]);
  expect(calls).toHaveLength(3);
  await pass(deadline);
  expect(directInbox(table).status).toBe("ready");
});

it("never asks faster than the deadline while every read hangs", async () => {
  const { hold, asked } = startServer();
  await openChat();
  for (let count = 0; count < 3; count++) hold(list);
  await wake();
  for (let count = 0; count < 5; count++) await wake();
  await pass(deadline - 10);
  expect(asked(list)).toBe(2);
  await pass(10);
  expect(asked(list)).toBe(3);
  for (let count = 0; count < 5; count++) await wake();
  await pass(deadline / 2);
  expect(asked(list)).toBe(3);
  await pass(deadline / 2);
  expect(asked(list)).toBe(4);
  // Nobody asked again during the last.
  await pass(3 * deadline);
  expect(asked(list)).toBe(4);
});

it("reads at once on return to a page whose timers stood still past the deadline", async () => {
  const { server, hold } = startServer();
  await openChat();
  hold(list);
  await wake();
  server.unread = 4;
  // The clock moves on while the timers do not, as on a phone that suspended the page.
  vi.setSystemTime(Date.now() + 10 * deadline);
  await returnToPage();
  expect(directInbox(table)).toMatchObject({ status: "ready", unread: 4 });
});

it("leaves a request alone on return within the deadline", async () => {
  const { hold, signalOf } = startServer();
  await openChat();
  const release = hold(list);
  await wake();
  await pass(deadline / 2);
  await returnToPage();
  expect(signalOf(list)?.aborted).toBe(false);
  await release();
  expect(directInbox(table).status).toBe("ready");
});

it("keeps one community's hung read out of the next one's list", async () => {
  const { server, hold } = startServer();
  const release = hold(summary);
  await openChat();
  server.names = ["Fern"];
  server.unread = 5;
  await openChat(grove);
  expect(names(grove)).toEqual(["Fern"]);
  await release();
  await pass(deadline);
  expect(names(grove)).toEqual(["Fern"]);
  expect(directInbox(grove).unread).toBe(5);
  expect(directInbox(table).status).toBe("idle");
});

it("counts for the navigation badge while an earlier count hangs", async () => {
  const { server, hold } = startServer();
  hold(summary);
  void refreshDirectUnread(table);
  await settle();
  server.unread = 6;
  await refreshDirectUnread(table);
  expect(directInbox(table).unread).toBe(6);
});

describe("turning Direct Messages off", () => {
  function Page({ features }: { features: string[] }) {
    useLiveDirectInbox({ id: table, features });
    return null;
  }
  const on = <Page features={["chat", "direct-messages"]} />;
  const off = <Page features={["chat"]} />;
  const show = async (page: ReactNode) => { await render(page); await settle(); };

  it("asks for nothing more while a read hangs", async () => {
    const { hold, calls, signalOf } = startServer();
    hold(list);
    await show(on);
    await wake();
    await show(off);
    const asked = calls.length;
    await pass(3 * deadline);
    expect(signalOf(list)?.aborted).toBe(true);
    expect(calls).toHaveLength(asked);
    // Turned on again, it starts from nothing.
    await show(on);
    expect(directInbox(table).status).toBe("ready");
  });

  it.each([
    { cause: "a live update", ask: () => { streams[0]?.dispatchEvent(new MessageEvent("wakeup", { data: "{}" })); } },
    { cause: "focus", ask: () => { window.dispatchEvent(new Event("focus")); } },
    { cause: "the connection", ask: () => { window.dispatchEvent(new Event("online")); } },
  ])("closes the stream at once, and asks for nothing on $cause right after", async ({ ask }) => {
    const { calls } = startServer();
    await show(on);
    await show(off);
    const asked = calls.length;
    ask();
    await pass(50);
    expect(calls).toHaveLength(asked);
    expect(streams.map(({ closed }) => closed)).toEqual([true]);
    expect(directInbox(table).status).toBe("idle");
    await pass(deadline);
    expect(directInbox(table).status).toBe("idle");
  });

  it("reads again when it is turned on again right away", async () => {
    const { asked } = startServer();
    await show(on);
    await show(off);
    await show(on);
    expect(asked(list)).toBe(2);
    expect(directInbox(table).status).toBe("ready");
    expect(streams.map(({ closed }) => closed)).toEqual([true, false]);
    // Nothing left from before closes the new stream.
    await pass(deadline);
    expect(streams[1]?.closed).toBe(false);
  });
});

it("keeps one stream while the member moves between Chat pages", async () => {
  startServer();
  await openChat();
  releases.pop()?.();
  await pass(100);
  releases.push(retainDirectInbox(table));
  await pass(deadline);
  expect(streams.map(({ closed }) => closed)).toEqual([false]);
});

it("collapses calls during a read that answers into one more", async () => {
  const { hold, asked } = startServer();
  const release = hold(list);
  void loadDirectInbox(table);
  await settle();
  for (let count = 0; count < 3; count++) void loadDirectInbox(table);
  await release();
  expect(asked(list)).toBe(2);
  expect(directInbox(table).status).toBe("ready");
});
