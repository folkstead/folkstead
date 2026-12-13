import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type * as Platform from "#platform/web";

const platform = vi.hoisted(() => ({ native: true }));
vi.mock("#platform/web", async (importOriginal) => {
  const original = await importOriginal<typeof Platform>();
  return { ...original, get isNative() { return platform.native; }, urls: { ...original.urls, share: (path: string) => path } };
});

const app = vi.hoisted(() => ({ onResume: undefined as (() => void) | undefined, remove: vi.fn(() => Promise.resolve()) }));
vi.mock("@capacitor/app", () => ({
  App: { addListener: (_name: string, listener: () => void) => { app.onResume = listener; return Promise.resolve({ remove: app.remove }); } },
}));

const syncAll = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("./calendar-sync", () => ({ calendarSyncFor: vi.fn(() => ({ syncAll })) }));

import { calendarSyncFor } from "./calendar-sync";
import { useCalendarSyncOnOpen } from "./use-device-calendar";

function Probe({ account }: { account: string | undefined }) {
  useCalendarSyncOnOpen(account);
  return null;
}

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  platform.native = true;
  app.onResume = undefined;
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const render = (account: string | undefined) => act(async () => { root.render(<Probe account={account} />); await Promise.resolve(); });

it("syncs when mounted with an account and each time the app resumes, then stops listening", async () => {
  await render("a@x.com");
  expect(calendarSyncFor).toHaveBeenCalledWith("a@x.com");
  expect(syncAll).toHaveBeenCalledTimes(1);
  await act(async () => { app.onResume?.(); await Promise.resolve(); });
  expect(syncAll).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
  await Promise.resolve();
  expect(app.remove).toHaveBeenCalledOnce();
  root = createRoot(container);
});

it("does nothing when signed out", async () => {
  await render(undefined);
  expect(syncAll).not.toHaveBeenCalled();
  expect(app.onResume).toBeUndefined();
});

it("does nothing in a browser", async () => {
  platform.native = false;
  await render("a@x.com");
  expect(syncAll).not.toHaveBeenCalled();
  expect(app.onResume).toBeUndefined();
});
