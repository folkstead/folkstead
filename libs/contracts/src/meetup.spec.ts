import { expect, it } from "vitest";
import { meetupMonthlyPositions } from "./meetup.js";

it("offers monthly positions only for a real date", () => {
  expect(meetupMonthlyPositions("2030-01-17T18:00")).toEqual([3]);
  expect(meetupMonthlyPositions("2030-02-28T18:00")).toEqual([4, -1]);
  expect(meetupMonthlyPositions("2030-05-30")).toEqual([-1]);
  for (const impossible of ["2030-99-99", "2030-02-30", ""]) expect(meetupMonthlyPositions(impossible)).toEqual([]);
});
