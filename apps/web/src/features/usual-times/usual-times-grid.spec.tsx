import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsualTimeSlot } from "../../../../../libs/contracts/src/usual-times";
import { UsualTimesGrid } from "./usual-times-grid";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let latest: UsualTimeSlot[] = [];

function Harness({ initial = [] }: { initial?: UsualTimeSlot[] }) {
  const [value, setValue] = useState(initial);
  latest = value;
  return <UsualTimesGrid value={value} onChange={setValue} />;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function named(name: string) {
  const control = container.querySelector<HTMLButtonElement>("button[aria-label=\"" + name + "\"]")
    ?? [...container.querySelectorAll("button")].find((item) => item.textContent.startsWith(name));
  if (!control) throw new Error("Missing button " + name);
  return control;
}
const press = (name: string) => act(() => { named(name).click(); });
const cells = () => [...container.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")];
const pressed = () => cells().filter((cell) => cell.getAttribute("aria-pressed") === "true");

describe("UsualTimesGrid", () => {
  it("is a labelled group of 21 unpressed cells with day and time-of-day buttons", () => {
    act(() => root.render(<Harness />));
    expect(container.querySelector("[role=group]")?.getAttribute("aria-label")).toBe("Usual free times");
    expect(cells()).toHaveLength(21);
    expect(pressed()).toHaveLength(0);
    expect(cells()[0]?.getAttribute("aria-label")).toBe("Monday morning");
    expect(named("Monday, all day").textContent).toBe("Mon");
    expect(named("Morning").textContent).toBe("Morning before noon");
    expect(container.textContent).toContain("Tap a day or a time of day to fill or clear all of it.");
    for (const control of container.querySelectorAll("button")) expect(control.type).toBe("button");
  });

  it("toggles a single cell and shows a check while selected", () => {
    act(() => root.render(<Harness />));
    press("Tuesday afternoon");
    expect(latest).toEqual([{ day: "tue", part: "afternoon" }]);
    expect(named("Tuesday afternoon").getAttribute("aria-pressed")).toBe("true");
    expect(named("Tuesday afternoon").querySelector("svg")).not.toBeNull();
    press("Tuesday afternoon");
    expect(latest).toEqual([]);
    expect(named("Tuesday afternoon").querySelector("svg")).toBeNull();
  });

  it("fills a day, then clears it when every cell is already selected", () => {
    act(() => root.render(<Harness />));
    press("Monday, all day");
    expect(pressed().map((cell) => cell.getAttribute("aria-label"))).toEqual(["Monday morning", "Monday afternoon", "Monday evening"]);
    press("Monday, all day");
    expect(pressed()).toHaveLength(0);
  });

  it("fills a partly selected day instead of clearing it", () => {
    act(() => root.render(<Harness initial={[{ day: "mon", part: "evening" }]} />));
    press("Monday, all day");
    expect(pressed()).toHaveLength(3);
  });

  it("fills a time of day across the week, then clears it, leaving other cells alone", () => {
    act(() => root.render(<Harness />));
    press("Monday morning");
    press("Evening");
    expect(pressed()).toHaveLength(8);
    expect(latest.filter(({ part }) => part === "evening")).toHaveLength(7);
    press("Evening");
    expect(latest).toEqual([{ day: "mon", part: "morning" }]);
  });
});
