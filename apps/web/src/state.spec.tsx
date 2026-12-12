import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLoad } from "#platform/web";

interface Request { key: string; signal: AbortSignal; resolve: (value: string) => void; reject: (error: unknown) => void }
type Probe = ReturnType<typeof useLoad<string>>;
type Options = Parameters<typeof useLoad<string>>[1];

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let requests: Request[];
let latest: Probe | undefined;

function Harness({ options }: { options: Options }) {
  latest = useLoad<string>((signal) => new Promise<string>((resolve, reject) => {
    requests.push({ key: options.key, signal, resolve, reject });
  }), options);
  return null;
}

function probe() {
  if (!latest) throw new Error("Expected the hook to have rendered");
  return latest;
}

function request(index: number) {
  const found = requests[index];
  if (!found) throw new Error("Expected request " + index);
  return found;
}

const render = (options: Options) => act(() => root.render(<Harness options={options} />));
const settle = (action: () => void) => act(async () => { action(); await Promise.resolve(); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.append(container);
  root = createRoot(container);
  requests = [];
  latest = undefined;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("aborts the request on unmount", () => {
  render({ key: "a" });
  const { signal } = request(0);
  expect(signal.aborted).toBe(false);
  act(() => root.unmount());
  expect(signal.aborted).toBe(true);
  root = createRoot(container);
});

it("ignores a superseded result and starts over on a new key", async () => {
  render({ key: "a" });
  render({ key: "b" });
  expect(request(0).signal.aborted).toBe(true);
  expect(probe().state).toEqual({ status: "loading" });
  await settle(() => request(0).resolve("stale"));
  expect(probe().state).toEqual({ status: "loading" });
  await settle(() => request(1).resolve("fresh"));
  expect(probe().state).toEqual({ status: "ready", data: "fresh" });
  render({ key: "c" });
  expect(probe().data).toBeUndefined();
  expect(probe().state).toEqual({ status: "loading" });
});

it("keeps the result on screen across a revision change and a reload", async () => {
  render({ key: "a", revision: 1 });
  await settle(() => request(0).resolve("one"));
  render({ key: "a", revision: 2 });
  expect(requests).toHaveLength(2);
  expect(probe()).toMatchObject({ state: { status: "ready", data: "one" }, data: "one", reloading: true });
  await settle(() => request(1).resolve("two"));
  expect(probe()).toMatchObject({ data: "two", reloading: false });
  act(() => probe().reload());
  expect(requests).toHaveLength(3);
  expect(probe()).toMatchObject({ data: "two", reloading: true });
  await settle(() => request(2).reject(new Error("down")));
  expect(probe().state.status).toBe("error");
  expect(probe()).toMatchObject({ data: "two", reloading: false });
  act(() => probe().reload());
  expect(probe()).toMatchObject({ state: { status: "error" }, reloading: true });
});

it("sends nothing while disabled", () => {
  render({ key: "a", enabled: false });
  expect(requests).toHaveLength(0);
  expect(probe().state).toEqual({ status: "idle" });
  act(() => probe().reload());
  expect(requests).toHaveLength(0);
  render({ key: "a", enabled: true });
  expect(requests).toHaveLength(1);
});

it("reloads on focus only when asked", () => {
  render({ key: "a" });
  act(() => { window.dispatchEvent(new Event("focus")); });
  expect(requests).toHaveLength(1);
  render({ key: "a", refreshOnFocus: true });
  act(() => { window.dispatchEvent(new Event("focus")); });
  expect(requests).toHaveLength(2);
  expect(request(0).signal.aborted).toBe(true);
});

it("reports each failure once, but not an aborted or superseded one", async () => {
  const onError = vi.fn();
  render({ key: "a", revision: 1, onError });
  render({ key: "a", revision: 2, onError });
  await settle(() => request(0).reject(new Error("superseded")));
  expect(onError).not.toHaveBeenCalled();
  const failure = new Error("failed");
  await settle(() => request(1).reject(failure));
  expect(onError).toHaveBeenCalledTimes(1);
  expect(onError).toHaveBeenCalledWith(failure);
  act(() => root.unmount());
  root = createRoot(container);
  expect(onError).toHaveBeenCalledTimes(1);
});
