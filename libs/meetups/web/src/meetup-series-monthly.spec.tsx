import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetupSeriesEditReview } from "./meetup-series-edit-review";
import { MeetupSeriesProposalReview } from "./meetup-series-proposal-review";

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

it("states the monthly rule of a new series", () => {
  act(() => root.render(<MeetupSeriesProposalReview disabled={false}
    input={{
      title: "Potluck", description: "", localStart: "2040-01-19T18:00", planningZone: "UTC", utcOffsetMinutes: 0,
      durationMinutes: 60, mode: "in-person", location: "Hall", meetingUrl: "", arrivalNote: "",
      frequency: "monthly", monthlyPosition: 3, endDate: null,
    }}
    review={{ revision: "a", dates: [{ ordinal: 0, localStart: "2040-01-19T18:00", startAt: "2040-01-19T18:00:00.000Z", clockChange: null }] }} />));
  expect(container.textContent).toMatch(/Monthly on the third Thursday at .+ · UTC time/);
});

it("states the new monthly rule when following dates move", () => {
  act(() => root.render(<MeetupSeriesEditReview following
    review={{ revision: "a", ruleChanged: true, dates: [], monthlyRule: { weekday: 4, position: -1 } }} />));
  expect(container.textContent).toContain("Following dates will repeat monthly on the last Thursday.");
});
