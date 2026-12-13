import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type * as Platform from "#platform/web";
import { DevDemoPage } from "./dev-demo";

it("loads signed-out status without seeding, disables dependent actions, and retries failed reset", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let resolveStatus: (response: Response) => void = () => undefined;
  const status = new Promise<Response>((done) => { resolveStatus = done; });
  const fetcher = vi.fn<typeof fetch>()
    .mockReturnValueOnce(status)
    .mockResolvedValueOnce(Response.json({ seeded: true }))
    .mockResolvedValueOnce(Response.json({ code: "FAILURE" }, { status: 500 }))
    .mockResolvedValueOnce(Response.json({ seeded: true }));
  vi.stubGlobal("fetch", fetcher);
  const confirm = vi.fn(() => true);
  vi.stubGlobal("confirm", confirm);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  function button(label: string) {
    const control = [...container.querySelectorAll("button")].find((node) => node.textContent === label);
    if (!control) throw new Error("Missing button: " + label);
    return control;
  }
  try {
    await act(() => Promise.resolve(root.render(<DevDemoPage />)));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe("/api/dev/demo");
    expect(button("Seed examples").disabled).toBe(true);
    expect(button("Enter as Dylan H").disabled).toBe(true);
    await act(async () => { resolveStatus(Response.json({ seeded: false })); await status; });
    expect(button("Seed examples").disabled).toBe(false);
    expect(button("Enter as Dylan H").disabled).toBe(true);
    await act(() => Promise.resolve(button("Seed examples").click()));
    expect(button("Enter as Dylan H").disabled).toBe(false);
    const options = [...container.querySelectorAll("option")].map((node) => node.textContent);
    expect(options).toEqual(["Dylan H", "Mary B", "Kyle G", "Jan G", "John C", "Debbie N", "Val M", "Lisa M"]);
    expect(container.querySelectorAll("button")).toHaveLength(3);
    await act(() => Promise.resolve(button("Reset and reseed").click()));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(button("Reset and reseed").disabled).toBe(false);
    await act(() => Promise.resolve(button("Reset and reseed").click()));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ["/api/dev/demo", undefined], ["/api/dev/demo/seed", "POST"],
      ["/api/dev/demo/reset", "POST"], ["/api/dev/demo/reset", "POST"],
    ]);
    expect(confirm).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("saves the native session to disk before leaving the page when entering as a persona", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const order: string[] = [];
  const fetcher = vi.fn<typeof fetch>((input) => {
    order.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return Promise.resolve(Response.json({ seeded: true }));
  });
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("location", { origin: "http://localhost", assign: (url: string) => order.push("assign " + url) });
  vi.resetModules();
  vi.doMock("#platform/web", async (importOriginal) => {
    const original = await importOriginal<typeof Platform>();
    return {
      ...original,
      isNative: true,
      urls: { ...original.urls, api: (path: string) => path },
      flushSession: () => { order.push("flush"); return Promise.resolve(); },
    };
  });
  const { DevDemoPage: Page } = await import("./dev-demo");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(() => Promise.resolve(root.render(<Page />)));
    const enter = [...container.querySelectorAll("button")].find((node) => node.textContent === "Enter as Dylan H");
    if (!enter) throw new Error("Missing button: Enter as Dylan H");
    await act(() => Promise.resolve(enter.click()));
    expect(order).toEqual(["/api/dev/demo", "/api/dev/demo/enter/dylan-h", "flush", "assign /"]);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.doUnmock("#platform/web");
    vi.unstubAllGlobals();
  }
});
