// @vitest-environment-options {"url": "http://localhost"}
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { communitySchema } from "@folkstead/contracts/community";
import type * as Invitations from "#invitations/web";
import type * as Platform from "#platform/web";

const open = vi.fn<(options: { url: string }) => Promise<void>>(() => Promise.resolve());
const minimizeApp = vi.fn(() => Promise.resolve());
let onBack: ((event: { canGoBack: boolean }) => void) | undefined;

async function load(native: boolean) {
  vi.resetModules();
  open.mockClear();
  minimizeApp.mockClear();
  vi.doMock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => native }, registerPlugin: () => ({ flush: () => Promise.resolve() }) }));
  vi.doMock("@capacitor/app", () => ({
    App: { minimizeApp, addListener: (_name: string, listener: (event: { canGoBack: boolean }) => void) => { onBack = listener; return Promise.resolve({ remove: () => Promise.resolve() }); } },
  }));
  vi.doMock("@capacitor/browser", () => ({ Browser: { open } }));
  return vi.importActual<typeof Platform>("#platform/web");
}

afterEach(() => {
  vi.doUnmock("@capacitor/core");
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** Clicks a link, then cancels whatever the browser would have done so jsdom does not navigate. */
function click(href: string, attributes: Record<string, string> = {}, handled = false) {
  const link = document.createElement("a");
  link.href = href;
  for (const [name, value] of Object.entries(attributes)) link.setAttribute(name, value);
  document.body.append(link);
  if (handled) link.addEventListener("click", (event) => event.preventDefault());
  document.addEventListener("click", (event) => event.preventDefault(), { once: true });
  link.click();
}

let stop: () => void = () => undefined;
afterEach(() => stop());

describe("external links", () => {
  it("opens cross-origin http and https links in the system browser", async () => {
    stop = (await load(true)).startNative();
    click("https://github.com/folkstead/folkstead/pull/1", { target: "_blank" });
    click("http://example.test/join");
    expect(open.mock.calls.map(([options]) => options.url)).toEqual(["https://github.com/folkstead/folkstead/pull/1", "http://example.test/join"]);
  });

  it("leaves same-origin, download, already-handled, and non-http links alone", async () => {
    stop = (await load(true)).startNative();
    click("/c/oak/chat");
    click("https://example.test/file.ics", { download: "file.ics" });
    click("https://example.test/handled", {}, true);
    click("mailto:someone@example.test");
    expect(open).not.toHaveBeenCalled();
  });

  it("installs nothing in a browser", async () => {
    stop = (await load(false)).startNative();
    click("https://example.test/");
    expect(open).not.toHaveBeenCalled();
  });
});

describe("Back button", () => {
  it("minimizes at the start of history and goes back otherwise", async () => {
    stop = (await load(true)).startNative();
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    onBack?.({ canGoBack: true });
    expect(minimizeApp).toHaveBeenCalledTimes(1);
    window.history.replaceState({ __TSR_index: 2 }, "");
    onBack?.({ canGoBack: true });
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  /** An open dialog that answers `cancel` the way the shared one does, by refusing the browser's own close. */
  function openDialog(onCancel: (event: Event) => void) {
    const dialog = document.body.appendChild(document.createElement("dialog"));
    dialog.setAttribute("open", "");
    dialog.append(document.createElement("button"));
    dialog.addEventListener("cancel", onCancel);
    return dialog;
  }

  it("cancels an open dialog as Escape does, and leaves the page and the app where they are", async () => {
    stop = (await load(true)).startNative();
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    window.history.replaceState({ __TSR_index: 2 }, "");
    const onCancel = vi.fn((event: Event) => event.preventDefault());
    const dialog = openDialog(onCancel);
    onBack?.({ canGoBack: true });
    expect(onCancel).toHaveBeenCalledTimes(1);
    // The dialog's owner refused the close, such as while it saves: Back still must not leave the page under it.
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(back).not.toHaveBeenCalled();
    expect(minimizeApp).not.toHaveBeenCalled();
    dialog.removeAttribute("open");
    onBack?.({ canGoBack: true });
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("cancels only the dialog in front, and closes one whose owner does not object", async () => {
    stop = (await load(true)).startNative();
    const behind = vi.fn();
    const front = openDialog(() => undefined);
    const other = openDialog(behind);
    front.querySelector("button")?.focus();
    onBack?.({ canGoBack: false });
    expect(front.hasAttribute("open")).toBe(false);
    expect(other.hasAttribute("open")).toBe(true);
    expect(behind).not.toHaveBeenCalled();
    expect(minimizeApp).not.toHaveBeenCalled();
  });
});

describe("native origin", () => {
  it("treats a Capacitor WebView on another origin as a website", async () => {
    // The page origin is http://localhost:3000 here, which no Folkstead shell serves.
    vi.resetModules();
    vi.doMock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true }, registerPlugin: () => ({}) }));
    vi.doMock("@capacitor/app", () => ({ App: {} }));
    vi.doMock("@capacitor/browser", () => ({ Browser: {} }));
    vi.stubGlobal("location", new URL("https://folkstead.app/c/oak"));
    const { isNative } = await vi.importActual<typeof Platform>("#platform/web");
    expect(isNative).toBe(false);
  });
});

describe("event streams", () => {
  it("sends credentials to the backend in the native app and stays relative in a browser", async () => {
    const created: { url: string; init: EventSourceInit | undefined }[] = [];
    vi.stubGlobal("EventSource", class { constructor(url: string, init?: EventSourceInit) { created.push({ url, init }); } });
    (await load(true)).openEventStream("/api/x/events");
    (await load(false)).openEventStream("/api/x/events");
    expect(created).toEqual([
      { url: "https://folkstead.app/api/x/events", init: { withCredentials: true } },
      { url: "/api/x/events", init: undefined },
    ]);
  });
});

const community = communitySchema.parse({
  id: "7b0c1c5e-0f3b-4c35-9a51-1f1f6f1f9a11", slug: "oak", name: "Oak", purpose: "Oak", guidelines: "Be kind", theme: "grove", timeZone: "UTC",
  hasLogo: true, features: ["members-directory"], logoVersion: "0123456789abcdef", membership: { displayName: "Sam", role: "member" },
});

describe("URLs that leave the page", () => {
  it("loads community logos from the backend in the native app", async () => {
    const { communityLogo } = await load(true);
    expect(communityLogo(community)).toBe(`https://folkstead.app/api/communities/${community.id}/logo?v=0123456789abcdef`);
  });

  it("keeps community logos relative in a browser", async () => {
    const { communityLogo } = await load(false);
    expect(communityLogo(community)).toBe(`/api/communities/${community.id}/logo?v=0123456789abcdef`);
  });

  it("points native invitation links at the website and leaves browser links alone", async () => {
    const generated = "http://127.0.0.1:5173/invitations/abc_123?x=1";
    await load(true);
    expect((await vi.importActual<typeof Invitations>("#invitations/web")).shareInvitationUrl(generated)).toBe("https://folkstead.app/invitations/abc_123?x=1");
    await load(false);
    expect((await vi.importActual<typeof Invitations>("#invitations/web")).shareInvitationUrl(generated)).toBe(generated);
  });
});

describe("release update prompt", () => {
  it("does not check for or offer updates in the native app", async () => {
    await load(true);
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json([{ version: "9.9.9", date: "2026-11-30", changes: ["New"], commitSha: "abc" }])));
    vi.stubGlobal("fetch", fetcher);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { ReleaseUpdate } = await import("./changelog");
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    await act(async () => {
      root.render(<ReleaseUpdate version="1.0.0" />);
      await Promise.resolve();
    });
    expect(fetcher).not.toHaveBeenCalled();
    expect(document.querySelector("dialog")).toBeNull();
    act(() => root.unmount());
  });
});
