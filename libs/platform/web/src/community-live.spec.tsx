import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CommunityLiveProvider, useCommunityLiveTopic } from "./community-live";

class FakeStream extends EventTarget {
  readyState = 1;
  closed = false;
  constructor(readonly url: string) {
    super();
    streams.push(this);
  }
  close() { this.closed = true; }
  open() { this.dispatchEvent(new Event("open")); }
  wake(data: string) { this.dispatchEvent(new MessageEvent("wakeup", { data })); }
  fail(readyState: number) {
    this.readyState = readyState;
    this.dispatchEvent(new Event("error"));
  }
}

const streams: FakeStream[] = [];
const container = document.createElement("div");
const onMeetups = vi.fn<() => void>();
const onHome = vi.fn<() => void>();
let visibility: DocumentVisibilityState = "visible";
let root: ReturnType<typeof createRoot>;
/** Longer than the settling time and its jitter together. */
const settled = 500;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", FakeStream);
  vi.useFakeTimers();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  streams.length = 0;
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Page() {
  useCommunityLiveTopic("meetups", onMeetups);
  return null;
}
function HomeCard() {
  useCommunityLiveTopic("home", onHome);
  return null;
}
const show = (communityId = "c1") => act(() => root.render(
  <CommunityLiveProvider communityId={communityId}><Page /><Page /><HomeCard /></CommunityLiveProvider>,
));
const settle = (time = settled) => act(() => { vi.advanceTimersByTime(time); });
const open = () => streams.filter((stream) => !stream.closed);
function only() {
  const [stream, ...others] = open();
  if (!stream || others.length > 0) throw new Error(`Expected one open stream, found ${open().length}`);
  return stream;
}
function see(state: DocumentVisibilityState) {
  visibility = state;
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

it("shares one stream between every subscriber and runs only the topic that changed, once for a burst", () => {
  show();
  expect(only().url).toBe("/api/communities/c1/events");
  act(() => {
    for (let index = 0; index < 5; index += 1) only().wake('{"topic":"meetups"}');
  });
  expect(onMeetups).not.toHaveBeenCalled();
  settle();
  expect(onMeetups).toHaveBeenCalledTimes(2);
  expect(onHome).not.toHaveBeenCalled();
});

it("ignores the connected event and anything it does not know", () => {
  show();
  act(() => { for (const data of ['{"topic":null}', '{"topic":"unknown"}', "not json", '{"topic":"meetups","id":"1"}']) only().wake(data); });
  settle();
  expect(onMeetups).not.toHaveBeenCalled();
});

it("catches every topic up when the stream opens, and again when the browser reconnects it", () => {
  show();
  for (const times of [1, 2]) {
    act(() => only().open());
    settle();
    expect(onHome).toHaveBeenCalledTimes(times);
    // A dropped connection that the browser is retrying by itself.
    act(() => only().fail(0));
    settle();
    expect(onHome).toHaveBeenCalledTimes(times);
  }
  expect(streams).toHaveLength(1);
});

it("holds no stream and runs nothing while the tab is hidden, then catches up once it is shown", () => {
  show();
  act(() => only().wake('{"topic":"meetups"}'));
  see("hidden");
  settle();
  expect(open()).toEqual([]);
  expect(onMeetups).not.toHaveBeenCalled();
  see("visible");
  expect(only()).not.toBe(streams[0]);
  settle();
  expect(onMeetups).toHaveBeenCalledTimes(2);
  expect(onHome).toHaveBeenCalledTimes(1);
});

it("asks the page once why a stream was refused, then tries again more slowly", () => {
  show();
  act(() => only().fail(2));
  settle();
  expect(onHome).toHaveBeenCalledTimes(1);
  settle(5_000);
  expect(streams).toHaveLength(2);
  act(() => streams[1]?.fail(2));
  settle(5_000);
  expect(streams).toHaveLength(2);
  settle(5_000);
  expect(streams).toHaveLength(3);
  expect(onHome).toHaveBeenCalledTimes(1);
});

it("moves to the other community's stream on a switch and closes on leaving", () => {
  show();
  show("c2");
  expect(only().url).toBe("/api/communities/c2/events");
  act(() => root.render(null));
  expect(open()).toEqual([]);
});

it("does nothing outside a community frame", () => {
  act(() => root.render(<Page />));
  expect(streams).toEqual([]);
});
