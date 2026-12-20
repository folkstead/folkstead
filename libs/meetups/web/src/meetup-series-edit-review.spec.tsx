import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MeetupSeriesEditPreview } from "@folkstead/contracts/meetup";
import { MeetupSeriesEditReview } from "./meetup-series-edit-review";

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

type Entry = MeetupSeriesEditPreview["dates"][number];
const date = (ordinal: number, replyCount: number, yesMayCarry: boolean): Entry => ({
  ordinal, title: "Book club", saved: true, adjusted: false, overridden: [], freshReplies: true, yesMayCarry, replyCount,
  before: { startAt: "2040-06-15T17:00:00.000Z", durationMinutes: 60 }, after: { startAt: "2040-06-15T18:00:00.000Z", durationMinutes: 60 },
});
const show = (...dates: Entry[]) => act(() => root.render(<MeetupSeriesEditReview review={{ revision: "a", ruleChanged: false, dates }} following />));

it("says replies need renewal, or may need it where a Yes can stand", () => {
  show(date(0, 1, false), date(1, 2, false));
  expect(container.textContent).toContain("3 replies need to be renewed.");
  expect(container.textContent).toContain("1 reply needs to be renewed.");
  show(date(0, 1, true), date(1, 2, false));
  expect(container.textContent).toContain("3 replies may need to be renewed.");
  expect(container.textContent).toContain("1 reply may need to be renewed.");
  expect(container.textContent).toContain("2 replies need to be renewed.");
});

it("shows the full date on both sides of a time change", () => {
  show(date(0, 1, false));
  const times = [...container.querySelectorAll("time")];
  expect(times.map((time) => time.dateTime)).toEqual(["2040-06-15T17:00:00.000Z", "2040-06-15T18:00:00.000Z"]);
  for (const time of times) expect(time.textContent).toContain("2040");
});
