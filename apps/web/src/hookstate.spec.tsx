import { useHookstate } from "@hookstate/core";
import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

function Counter() {
  const count = useHookstate(0);
  return <button type="button" onClick={() => count.set((value) => value + 1)}>{count.get()}</button>;
}

it("updates Hookstate under React 18 StrictMode and unmounts cleanly", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<StrictMode><Counter /></StrictMode>));
    expect(container.textContent).toBe("0");
    const button = container.querySelector("button");
    if (!button) throw new Error("Expected a rendered Hookstate button");
    act(() => button.click());
    expect(container.textContent).toBe("1");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
  expect(container.childElementCount).toBe(0);
});
