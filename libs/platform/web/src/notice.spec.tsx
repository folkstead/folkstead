import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useNotice } from "./state";

let raise: (notice: string) => void = () => undefined;

function Probe() {
  const { notice, setNotice } = useNotice();
  raise = setNotice;
  return <p>{notice}</p>;
}

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  container = document.createElement("div");
  root = createRoot(container);
  act(() => root.render(<Probe />));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shows a confirmation for four seconds", () => {
  act(() => raise("Community logo saved."));
  act(() => {
    vi.advanceTimersByTime(3_999);
  });
  expect(container.textContent).toBe("Community logo saved.");
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(container.textContent).toBe("");
});

it("keeps a confirmation raised just as the one before it expires", () => {
  act(() => raise("Community appearance saved."));
  act(() => {
    vi.advanceTimersByTime(3_999);
  });
  // The second save finishes, and the first confirmation's time runs out before React has rendered again.
  act(() => {
    raise("Community logo saved.");
    vi.advanceTimersByTime(1);
  });
  expect(container.textContent).toBe("Community logo saved.");
  // It was raised a millisecond before that, so it has 3,999ms left.
  act(() => {
    vi.advanceTimersByTime(3_998);
  });
  expect(container.textContent).toBe("Community logo saved.");
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(container.textContent).toBe("");
});

it("gives a repeated confirmation its full four seconds", () => {
  act(() => raise("Community logo saved."));
  act(() => {
    vi.advanceTimersByTime(3_000);
  });
  act(() => raise("Community logo saved."));
  act(() => {
    vi.advanceTimersByTime(3_999);
  });
  expect(container.textContent).toBe("Community logo saved.");
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(container.textContent).toBe("");
});

it("clears a confirmation at once when asked", () => {
  act(() => raise("Community logo saved."));
  act(() => raise(""));
  expect(container.textContent).toBe("");
});
