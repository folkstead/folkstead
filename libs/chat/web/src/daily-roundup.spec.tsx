import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DailyRoundupNotice } from "@folkstead/contracts/daily-roundup";
import type * as Platform from "#platform/web";

vi.mock("#platform/web", async (importOriginal) => ({ ...await importOriginal<typeof Platform>(), localZone: () => "America/Los_Angeles" }));

import { DailyRoundupCard } from "./daily-roundup";

const roundup: DailyRoundupNotice = {
  kind: "daily-roundup", date: "2040-06-15", timeZone: "America/New_York", endsAt: "2040-06-16T04:00:00.000Z",
  meetups: [{ id: "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10", title: "Garden walk", startAt: "2040-06-15T17:00:00.000Z", location: "Gate", status: "confirmed" }],
  quickInvites: [], idea: null,
};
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function show(timeZone: string) {
  await act(async () => {
    root.render(<DailyRoundupCard id="post" roundup={{ ...roundup, timeZone }} postedAt="2040-06-15T12:00:00.000Z" slug="sunday-table" navigate={undefined} />);
    await Promise.resolve();
  });
  return (container.textContent ?? "").replace(/\u202f/g, " ");
}

it("shows the community’s times when the browser knows its zone", async () => {
  const text = await show("America/New_York");
  expect(text).toContain("1:00 PM");
  expect(text).not.toContain("can’t work out times");
});

it("shows the device’s times, and names that zone, when the community’s is unknown", async () => {
  const Native = Intl.DateTimeFormat;
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function format(locale, options) {
    if (options?.timeZone === "America/Coyhaique") throw new RangeError("Invalid time zone");
    return new Native(locale, options);
  });
  const text = await show("America/Coyhaique");
  expect(text).toContain("This browser can’t work out times in Coyhaique. These times are in Los Angeles time.");
  expect(text).toContain("Fri 10:00 AM");
});
