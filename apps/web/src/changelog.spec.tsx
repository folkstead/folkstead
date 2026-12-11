import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReleaseUpdate } from "./changelog";

const release = (version: string, note: string) => ({ version, date: "2026-11-30", changes: [note], commitSha: "ad6d0133ef63235e1efee10df3711623ef905676" });
const history = [release("1.10.0", "Newest"), release("1.2.0", "Newer"), release("1.0.0", "Current"), release("0.9.9", "Older")];

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let served: unknown;
const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(served)));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetcher);
  served = history;
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren(container);
  fetcher.mockClear();
  vi.unstubAllGlobals();
});

async function mount(version: string) {
  await act(async () => {
    root.render(<ReleaseUpdate version={version} />);
    await Promise.resolve();
  });
}

const prompt = () => document.querySelector<HTMLDialogElement>("dialog.release-update-dialog");
function shownPrompt() {
  const dialog = prompt();
  if (!dialog) throw new Error("Expected the update prompt");
  return dialog;
}
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 20)));

/** What the browser does for Escape: a cancelable `cancel` event, then the dialog closes. */
function escape(dialog: HTMLDialogElement) {
  return act(() => {
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    dialog.close();
    return Promise.resolve();
  });
}

function editingForm() {
  const form = document.createElement("form");
  form.setAttribute("data-release-editing", "");
  document.body.append(form);
  return form;
}

it("stays off for a development build", async () => {
  await mount("1.0.0-dev");
  await settle();
  expect(fetcher).not.toHaveBeenCalled();
  expect(prompt()).toBeNull();
});

it("checks for releases without caching and prompts only when something is newer", async () => {
  served = history.slice(2);
  await mount("1.0.0");
  await settle();
  expect(fetcher).toHaveBeenCalledWith("/changelog.json", expect.objectContaining({ cache: "no-store" }));
  expect(prompt()).toBeNull();
});

it("lists only the newer releases, newest first, in a modal prompt", async () => {
  await mount("1.0.0");
  await vi.waitFor(() => expect(prompt()?.open).toBe(true));
  const dialog = prompt();
  expect(dialog?.getAttribute("aria-labelledby")).toBe("release-update-title");
  expect(dialog?.getAttribute("aria-describedby")).toBe("release-update-copy");
  expect(dialog?.querySelector("h2")?.textContent).toBe("A new version is available");
  expect(dialog?.querySelector("#release-update-copy")?.textContent).toBe("Refresh Folkstead to get these updates.");
  expect(Array.from(dialog?.querySelectorAll("article h3") ?? [], (heading) => heading.textContent)).toEqual(["v1.10.0", "v1.2.0"]);
  expect(dialog?.textContent).toContain("Newest");
  expect(dialog?.textContent).not.toContain("Current");
  expect(dialog?.querySelector('section[aria-label="What changed"]')?.getAttribute("tabindex")).toBe("0");
  expect(document.activeElement?.textContent).toBe("OK, refresh");
  expect(dialog?.contains(document.activeElement)).toBe(true);
});

it("ignores a malformed response and checks again on focus", async () => {
  served = { releases: [] };
  await mount("1.0.0");
  await settle();
  expect(prompt()).toBeNull();
  served = history;
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(prompt()?.open).toBe(true));
});

it("waits for unsaved input and for other dialogs, then appears", async () => {
  const form = editingForm();
  await mount("1.0.0");
  await settle();
  expect(prompt()?.open).toBe(false);
  await act(() => {
    form.remove();
    return Promise.resolve();
  });
  await vi.waitFor(() => expect(prompt()?.open).toBe(true));
  await escape(shownPrompt());

  const other = document.createElement("dialog");
  document.body.append(other);
  other.setAttribute("open", "");
  served = [release("2.0.0", "Another"), ...history];
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await Promise.resolve();
  });
  await settle();
  expect(prompt()?.open).toBe(false);
  await act(() => {
    other.removeAttribute("open");
    return Promise.resolve();
  });
  await vi.waitFor(() => expect(prompt()?.open).toBe(true));
});

it("stays dismissed for the newest version it showed, and returns for a newer one", async () => {
  await mount("1.0.0");
  await vi.waitFor(() => expect(prompt()?.open).toBe(true));
  await escape(shownPrompt());
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await Promise.resolve();
  });
  await settle();
  expect(prompt()?.open).toBe(false);

  served = [release("1.11.0", "Later"), ...history];
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(prompt()?.open).toBe(true));
  expect(Array.from(prompt()?.querySelectorAll("article h3") ?? [], (heading) => heading.textContent)).toEqual(["v1.11.0", "v1.10.0", "v1.2.0"]);
});

it("reloads on OK, refresh unless a form started editing meanwhile", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const okButton = () => Array.from(prompt()?.querySelectorAll("button") ?? []).find((entry) => entry.textContent === "OK, refresh");
  await mount("1.0.0");
  await vi.waitFor(() => expect(prompt()?.open).toBe(true));
  await act(() => {
    okButton()?.click();
    return Promise.resolve();
  });
  expect(reload).toHaveBeenCalledTimes(1);

  const form = editingForm();
  await act(() => {
    okButton()?.click();
    return Promise.resolve();
  });
  expect(reload).toHaveBeenCalledTimes(1);
  expect(prompt()?.open).toBe(false);
  await act(() => {
    form.remove();
    return Promise.resolve();
  });
  await vi.waitFor(() => expect(prompt()?.open).toBe(true));
});
