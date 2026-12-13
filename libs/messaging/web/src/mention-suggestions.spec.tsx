import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Field } from "@folkstead/ui/controls";
import { useMentionSuggestions } from "./mention-suggestions";

const communityId = "635e6d96-edfa-417a-976d-5e7df718e19f";
const ana = { id: "405a1877-a1bd-4c1d-8fe4-08e00a97219f", displayName: "Ana Lopez" };
const andre = { id: "b0e3a0f6-2a3c-4a9e-9d36-7d62a1f63f5a", displayName: "Andre Wu" };

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const debounce = () => wait(250);

/** Answers suggestion requests with the members whose names contain the query, and records each query. */
function stubApi(members = [ana, andre]) {
  const queries: string[] = [];
  vi.stubGlobal("fetch", vi.fn((input: string) => {
    const q = new URL(input, "http://localhost").searchParams.get("q") ?? "";
    queries.push(q);
    return Promise.resolve(Response.json({ items: members.filter(({ displayName }) => displayName.toLowerCase().includes(q.toLowerCase())) }));
  }));
  return { queries };
}

function field() {
  const input = container.querySelector("textarea");
  if (!(input instanceof HTMLTextAreaElement)) throw new Error("Missing text field");
  return input;
}

function type(value: string, caret = value.length) {
  const input = field();
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, value);
  input.setSelectionRange(caret, caret);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function press(key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  field().dispatchEvent(event);
  return event;
}

const listbox = () => container.querySelector("[role=listbox]");
const options = () => Array.from(container.querySelectorAll("[role=option]"), (node) => node.textContent);

function Harness({ everyone, enabled = true }: { everyone: boolean; enabled?: boolean }) {
  const [value, setValue] = useState("");
  const mention = useMentionSuggestions({ communityId: communityId, everyone, enabled, value, maxLength: 1_000, onValueChange: setValue });
  return <div className="mention-field">
    <Field as="textarea" label="Reply" controlProps={{ ...mention.inputProps, value, maxLength: 1_000 }} />
    {mention.list}
  </div>;
}

describe("useMentionSuggestions in a Field", () => {
  it("offers no Everyone option when the caller does not allow it", async () => {
    stubApi([{ id: "5a3b6f0e-8d9e-4a3a-98a1-3b2d1c9a7f10", displayName: "Eve Park" }]);
    await act(() => Promise.resolve(root.render(<Harness everyone={false} />)));
    await act(() => { type("@e"); return Promise.resolve(); });
    await debounce();
    expect(options()).toEqual(["Eve Park"]);
  });

  it("asks for nothing and adds no combobox attributes when disabled, as in a direct conversation", async () => {
    const { queries } = stubApi();
    await act(() => Promise.resolve(root.render(<Harness everyone={false} enabled={false} />)));
    await act(() => { type("@an"); return Promise.resolve(); });
    await debounce();
    expect(queries).toEqual([]);
    expect(listbox()).toBeNull();
    expect(field().value).toBe("@an");
    expect(field().hasAttribute("aria-autocomplete")).toBe(false);
  });

  it("skips an insertion that would pass the length limit", async () => {
    stubApi();
    await act(() => Promise.resolve(root.render(<Harness everyone={false} />)));
    const long = "x".repeat(995) + " @an";
    await act(() => { type(long); return Promise.resolve(); });
    await debounce();
    await act(() => { press("Enter"); return Promise.resolve(); });
    expect(field().value).toBe(long);
  });
});
