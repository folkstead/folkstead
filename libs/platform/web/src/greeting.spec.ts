import { expect, it } from "vitest";
import { greeting } from "./greeting";

it.each([
  ["04:59", "Good evening"], ["05:00", "Good morning"], ["11:59", "Good morning"], ["12:00", "Good afternoon"],
  ["16:59", "Good afternoon"], ["17:00", "Good evening"], ["00:00", "Good evening"],
])("greets at %s with %s", (clock, words) => {
  expect(greeting("UTC", Date.parse(`2026-12-19T${clock}:00Z`))).toBe(words);
});

it("goes by the viewer's clock", () => {
  const now = Date.parse("2026-12-19T14:00:00Z");
  expect([greeting("America/New_York", now), greeting("Asia/Tokyo", now)]).toEqual(["Good morning", "Good evening"]);
});
