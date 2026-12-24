import type { MeetupMonthlyPosition } from "@folkstead/contracts/meetup";
const positionLabels = { 1: "first", 2: "second", 3: "third", 4: "fourth", [-1]: "last" };
const weekdayName = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
/** “Monthly on the third Thursday”. Sunday is weekday 0. */
export function monthlyRuleLabel(weekday: number, position: MeetupMonthlyPosition) {
  // January 1, 2023 was a Sunday.
  return `Monthly on the ${positionLabels[position]} ${weekdayName.format(Date.UTC(2023, 0, 1 + weekday))}`;
}
export const modeLabels = { "in-person": "In person", online: "Online", hybrid: "Hybrid" };
export const answerLabels = { yes: "Yes", maybe: "Maybe", no: "No" };
export const declineReasonLabels = { time: "The time doesn’t work", place: "The place doesn’t work", "not-this-time": "Not for me this time" };
