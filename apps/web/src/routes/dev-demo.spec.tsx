import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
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
    expect(button("Enter as Alex").disabled).toBe(true);
    await act(async () => { resolveStatus(Response.json({ seeded: false })); await status; });
    expect(button("Seed examples").disabled).toBe(false);
    expect(button("Enter as Alex").disabled).toBe(true);
    await act(() => Promise.resolve(button("Seed examples").click()));
    expect(button("Enter as Alex").disabled).toBe(false);
    expect(button("Enter as Blair").disabled).toBe(false);
    expect(button("Enter as Casey").disabled).toBe(false);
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
