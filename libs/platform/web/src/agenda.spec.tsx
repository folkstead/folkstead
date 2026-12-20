import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Agenda, AgendaPreview, AgendaSkeleton, ReplyChip } from "./agenda";
import type { AgendaRow } from "./agenda";

const container = document.createElement("div");
let root: Root;
const render = (element: React.ReactNode) => { act(() => root.render(element)); };
const local = (...args: [number, number, number, number, number]) => new Date(...args).toISOString();
const row = (id: string, startAt: string, extra: Partial<AgendaRow> = {}): AgendaRow => ({ id, startAt, title: "Garden swap " + id, link: <a href={"/meetup/" + id} />, ...extra });
const community = { id: "635e6d96-edfa-417a-976d-5e7df718e19f", name: "Sunday Table", theme: "clay", hasLogo: false } as const;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 9, 0));
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("gives each day a heading that names its list, with a countdown from 2 through 6 days ahead", () => {
  render(<Agenda rows={[
    row("1", local(2026, 11, 19, 18, 30)), row("2", local(2026, 11, 20, 11, 0)), row("3", local(2026, 11, 20, 15, 0)),
    row("4", local(2026, 11, 21, 7, 0)), row("5", local(2026, 11, 28, 7, 0)), row("6", local(2027, 0, 4, 10, 0)),
  ]} />);
  const headings = Array.from(container.querySelectorAll("h3"));
  expect(headings.map((heading) => heading.textContent)).toEqual([
    "Today Sat, Dec 19", "Tomorrow Sun, Dec 20", "Monday Dec 21 \u00b7 in 2 days", "Monday Dec 28", "Monday Jan 4, 2027",
  ]);
  const lists = Array.from(container.querySelectorAll("ul"));
  expect(lists.map((list) => list.children.length)).toEqual([1, 2, 1, 1, 1]);
  expect(lists.map((list) => list.getAttribute("aria-labelledby"))).toEqual(headings.map(({ id }) => id));
  expect(new Set(headings.map(({ id }) => id)).size).toBe(5);
});

it("puts the time, the title and one supporting line in one link, in that order", () => {
  render(<Agenda headingLevel={4} rows={[
    row("1", local(2026, 11, 19, 18, 30), { community, chip: <ReplyChip state="yes" /> }), row("2", local(2026, 11, 19, 19, 0), { detail: "Online \u00b7 Organized by Mary" }),
  ]} />);
  expect(container.querySelectorAll("h4")).toHaveLength(1);
  const [first, second] = container.querySelectorAll("li > a");
  expect(first?.getAttribute("href")).toBe("/meetup/1");
  expect(first?.textContent).toMatch(/^6:30\sPMGarden swap 1SSunday TableGoing$/);
  expect(first?.querySelector("time")?.getAttribute("datetime")).toBe(local(2026, 11, 19, 18, 30));
  expect(first?.querySelector("time")?.title).toContain("Saturday, December 19, 2026");
  expect(first?.querySelector(".community-mark")?.getAttribute("data-theme")).toBe("clay");
  expect(first?.querySelector(".mark")?.getAttribute("aria-hidden")).toBe("true");
  expect(second?.querySelector(".community-mark")).toBeNull();
  expect(second?.querySelector(".chip")).toBeNull();
  expect(second?.querySelector(".agenda-support")?.textContent).toBe("Online \u00b7 Organized by Mary");
  expect(container.querySelector(".calendar-tile")).toBeNull();
});

it("groups midnight under its new local day and prints the full date for series", () => {
  render(<Agenda fullDates rows={[
    row("1", local(2026, 11, 31, 23, 59)),
    row("2", local(2027, 0, 1, 0, 0)),
  ]} />);
  expect(Array.from(container.querySelectorAll("h3"), ({ textContent }) => textContent)).toEqual([
    "Thursday Dec 31, 2026", "Friday Jan 1, 2027",
  ]);
  expect(Array.from(container.querySelectorAll("time"), ({ textContent }) => textContent?.replace(/\s/g, " "))).toEqual([
    "11:59 PM", "12:00 AM",
  ]);
});

it("shows a community's logo in its mark, and no supporting line when there is nothing to say", () => {
  render(<Agenda rows={[row("1", local(2026, 11, 19, 18, 30), { community: { ...community, hasLogo: true, logoVersion: "0123456789abcdef" } }), row("2", local(2026, 11, 19, 19, 0))]} />);
  expect(container.querySelector("img.mark")?.getAttribute("src")).toBe(`/api/communities/${community.id}/logo?v=0123456789abcdef`);
  expect(container.querySelectorAll(".agenda-support")).toHaveLength(1);
});

it("names each row's day in its gutter in a preview, with no headings", () => {
  render(<AgendaPreview label="Next meetups" rows={[
    row("1", local(2026, 11, 19, 18, 30), { community, chip: <ReplyChip state="yes" /> }), row("2", local(2026, 11, 20, 11, 0)),
    row("3", local(2026, 11, 25, 7, 0)), row("4", local(2026, 11, 26, 7, 0)), row("5", local(2027, 0, 4, 7, 0)),
  ]} />);
  expect(Array.from(container.querySelectorAll("time"), ({ textContent }) => textContent?.replace(/\s/g, " "))).toEqual(["Today 6:30 PM", "Sun 11:00 AM", "Fri 7:00 AM", "Dec 26 7:00 AM", "Jan 4, 2027 7:00 AM"]);
  expect(container.querySelector("time")?.title).toContain("Saturday, December 19, 2026");
  expect(container.querySelector("ul")?.getAttribute("aria-label")).toBe("Next meetups");
  expect(container.querySelector(":is(h3, h4, .panel)")).toBeNull();
  expect(container.querySelector("li > a")?.textContent).toContain("Garden swap 1SSunday TableGoing");
});

it("says a reply in words, with a tone only where it needs one", () => {
  render(<>{(["needed", "organizing", "yes", "maybe", "no"] as const).map((state) => <ReplyChip key={state} state={state} />)}</>);
  expect(Array.from(container.querySelectorAll(".chip"), (chip) => [chip.textContent, chip.getAttribute("data-tone")])).toEqual([
    ["Reply", "accent"], ["Organizing", null], ["Going", "success"], ["Maybe", null], ["Can\u2019t go", null],
  ]);
});

it("builds its skeleton from the row's own parts, hidden behind one label", () => {
  render(<><AgendaSkeleton label="Loading your week" count={3} /><Agenda rows={[row("1", local(2026, 11, 19, 18, 30), { community })]} /></>);
  const parts = (link: Element | null) => Array.from(link?.children ?? [], (child) => child.className);
  const status = container.querySelector("[role=status]");
  expect(status?.textContent).toBe("Loading your week");
  expect(status?.querySelectorAll("li")).toHaveLength(3);
  expect(status?.querySelector("h3")).toBeNull();
  expect(parts(status?.querySelector("li > a") ?? null)).toEqual(parts(container.querySelector("a[href]")));
});
