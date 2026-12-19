import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { formatNearPosted, formatNearStart } from "./near-time";
import { NearTime } from "./near-time-text";

let root: Root;
let container: HTMLDivElement;
let visibility: DocumentVisibilityState;

function show(state: DocumentVisibilityState) {
  visibility = state;
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}
const texts = () => Array.from(container.querySelectorAll("time"), (time) => time.textContent?.replace(/\u202f/g, " "));
const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const Native = Intl.DateTimeFormat;
  class Pinned extends Native {
    constructor(locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
      super(locales ?? "en-US", { timeZone: "America/New_York", ...options });
    }
  }
  vi.stubGlobal("Intl", { ...Intl, DateTimeFormat: Pinned });
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const start = "2026-12-21T00:00:00.000Z";

it("gives the instant to machines and the full date as its title", () => {
  vi.setSystemTime("2026-12-19T14:00:00Z");
  act(() => root.render(<NearTime at={start} format={formatNearStart} className="meta" />));
  const time = container.querySelector("time");
  expect(time?.dateTime).toBe(start);
  expect(time?.className).toBe("meta");
  expect(time?.title).toMatch(/^Sunday, December 20, 2026.*7:00\sPM$/);
  expect(texts()).toEqual(["Tomorrow, 7:00 PM"]);
});

it("turns Tomorrow into Today at local midnight on an open page", () => {
  vi.setSystemTime("2026-12-20T04:58:30Z");
  act(() => root.render(<NearTime at={start} format={formatNearStart} />));
  pass(89_000);
  expect(texts()).toEqual(["Tomorrow, 7:00 PM"]);
  pass(1_000);
  expect(texts()).toEqual(["Today, 7:00 PM"]);
});

it("advances every time from one timer, which stops when the last one leaves", () => {
  vi.setSystemTime("2026-12-19T14:00:00Z");
  const posted = <NearTime at="2026-12-19T14:00:00.000Z" format={formatNearPosted} />;
  act(() => root.render(<>{posted}{posted}</>));
  expect(texts()).toEqual(["Just now", "Just now"]);
  expect(vi.getTimerCount()).toBe(1);
  pass(60_000);
  expect(texts()).toEqual(["1 min ago", "1 min ago"]);
  pass(240_000);
  expect(texts()).toEqual(["5 min ago", "5 min ago"]);
  act(() => root.render(<>{posted}</>));
  expect(vi.getTimerCount()).toBe(1);
  act(() => root.render(null));
  expect(vi.getTimerCount()).toBe(0);
  show("visible");
  expect(vi.getTimerCount()).toBe(0);
});

it("stops while the page is hidden and catches up when it returns to view", () => {
  vi.setSystemTime("2026-12-19T14:00:00Z");
  act(() => root.render(<NearTime at={start} format={formatNearStart} />));
  show("hidden");
  expect(vi.getTimerCount()).toBe(0);
  vi.setSystemTime("2026-12-20T15:00:00Z");
  expect(texts()).toEqual(["Tomorrow, 7:00 PM"]);
  show("visible");
  expect(texts()).toEqual(["Today, 7:00 PM"]);
  expect(vi.getTimerCount()).toBe(1);
});

it("starts no timer on a page that opens hidden", () => {
  vi.setSystemTime("2026-12-19T14:00:00Z");
  visibility = "hidden";
  act(() => root.render(<NearTime at={start} format={formatNearStart} />));
  expect(texts()).toEqual(["Tomorrow, 7:00 PM"]);
  expect(vi.getTimerCount()).toBe(0);
});
