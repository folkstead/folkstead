import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiscardChangesDialog, SaveBar, UnsavedChangesGuard } from "./unsaved-changes";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom does not implement the modal methods.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function button(name: string) {
  const found = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.trim() === name);
  if (!found) throw new Error("Missing button " + name);
  return found;
}

describe("SaveBar", () => {
  const render = (node: ReactNode) => act(() => root.render(node));

  it("shows only while there are unsaved changes, a save is pending, or a message needs to stay visible", () => {
    render(<SaveBar dirty={false} onDiscard={vi.fn()}>{false}</SaveBar>);
    expect(container.querySelector(".save-bar")).toBeNull();
    render(<SaveBar dirty onDiscard={vi.fn()} />);
    expect(container.querySelector('.save-bar [role="status"]')?.textContent).toBe("Unsaved changes");
    render(<SaveBar dirty={false} pending onDiscard={vi.fn()} />);
    expect(container.querySelector(".save-bar")).not.toBeNull();
    render(<SaveBar dirty={false} onDiscard={vi.fn()}><p>Could not save.</p></SaveBar>);
    expect(container.querySelector(".save-bar-messages")?.textContent).toBe("Could not save.");
    expect(container.querySelector(".save-bar-dot")).toBeNull();
  });

  it("offers Discard and a submit button that can be disabled or relabeled", () => {
    const onDiscard = vi.fn();
    render(<SaveBar dirty onDiscard={onDiscard} saveLabel="Save fields" saveDisabled />);
    expect(button("Save fields").type).toBe("submit");
    expect(button("Save fields").disabled).toBe(true);
    act(() => button("Discard").click());
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});

describe("DiscardChangesDialog", () => {
  it("renders nothing while closed", () => {
    act(() => root.render(<DiscardChangesDialog open={false} onKeep={vi.fn()} onDiscard={vi.fn()} />));
    expect(container.querySelector("dialog")).toBeNull();
  });

  it("opens modally with Keep editing focused, and Escape keeps editing", () => {
    const onKeep = vi.fn();
    const onDiscard = vi.fn();
    act(() => root.render(<DiscardChangesDialog open onKeep={onKeep} onDiscard={onDiscard} />));
    const dialog = container.querySelector("dialog");
    expect(dialog?.open).toBe(true);
    expect(dialog?.getAttribute("aria-labelledby")).toBe(dialog?.querySelector("h2")?.id);
    expect(dialog?.querySelector("h2")?.textContent).toBe("Discard unsaved changes?");
    expect(dialog?.querySelector("p")?.textContent).toBe("Your changes haven’t been saved.");
    act(() => { dialog?.dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect(onKeep).toHaveBeenCalledTimes(1);
    act(() => button("Discard changes").click());
    expect(onDiscard).toHaveBeenCalledTimes(1);
    act(() => button("Keep editing").click());
    expect(onKeep).toHaveBeenCalledTimes(2);
  });
});

describe("UnsavedChangesGuard", () => {
  async function go(router: Awaited<ReturnType<typeof mount>>) {
    await act(async () => { void router.navigate({ to: "/away" }); await new Promise((resolve) => setTimeout(resolve, 50)); });
  }

  async function mount(when: boolean) {
    const rootRoute = createRootRoute();
    const form = createRoute({ getParentRoute: () => rootRoute, path: "/", component: () => <UnsavedChangesGuard when={when}>Your changes to Profile Fields haven’t been saved.</UnsavedChangesGuard> });
    const away = createRoute({ getParentRoute: () => rootRoute, path: "/away", component: () => <p>Elsewhere</p> });
    const router = createRouter({ routeTree: rootRoute.addChildren([form, away]), history: createMemoryHistory({ initialEntries: ["/"] }) });
    await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
    return router;
  }

  it("lets navigation through while nothing is unsaved", async () => {
    const router = await mount(false);
    await go(router);
    expect(router.state.location.pathname).toBe("/away");
    expect(container.querySelector("dialog")).toBeNull();
  });

  it("asks before leaving, stays on Keep editing, and leaves on Discard changes", async () => {
    const router = await mount(true);
    await go(router);
    expect(router.state.location.pathname).toBe("/");
    expect(container.querySelector("dialog")?.textContent).toContain("Your changes to Profile Fields haven’t been saved.");
    await act(async () => { button("Keep editing").click(); await Promise.resolve(); });
    expect(container.querySelector("dialog")).toBeNull();
    expect(router.state.location.pathname).toBe("/");
    await go(router);
    await act(async () => { button("Discard changes").click(); await Promise.resolve(); });
    expect(router.state.location.pathname).toBe("/away");
    expect(container.querySelector("dialog")).toBeNull();
  });
});
