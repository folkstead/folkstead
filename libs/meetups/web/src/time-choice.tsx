import type { meetupTimeOptions } from "@folkstead/contracts/meetup";
import { Field } from "@folkstead/ui/controls";
import { usableTimeZone } from "#platform/web";

export type TimeOption = ReturnType<typeof meetupTimeOptions>[number];

export function validZone(zone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/**
 * The name to start a form with: the saved one, or, when this browser does not know that spelling, another it does.
 * A zone it knows under no name stays unknown.
 */
export function spelledZone(zone: string) {
  return validZone(zone) ? zone : usableTimeZone(zone);
}

function offsetLabel(minutes: number) {
  const absolute = Math.abs(minutes);
  return "UTC" + (minutes < 0 ? "−" : "+") + String(Math.floor(absolute / 60)).padStart(2, "0")
    + ":" + String(absolute % 60).padStart(2, "0");
}

/** The offset a wall time resolves to: the only one that exists, or the one the member chose when it occurs twice. */
export function resolvedOffset(options: TimeOption[], chosen: number | null) {
  return options.length === 1 ? options[0]?.utcOffsetMinutes : chosen ?? undefined;
}

/** The offset that keeps an instant on its own side of a repeated hour, or null where the wall time names only one. */
export function chosenOffset(options: TimeOption[], startAt: string) {
  return options.length > 1 ? options.find((option) => Date.parse(option.startAt) === Date.parse(startAt))?.utcOffsetMinutes ?? null : null;
}

type TimeField = "planningZone" | "utcOffsetMinutes" | "localStart";

/** Why a wall time cannot be turned into an instant yet, naming the field that needs attention. */
export function timeProblem(
  { localStart, planningZone, options, offset }: { localStart: string; planningZone: string; options: TimeOption[]; offset: number | null | undefined },
): { field: TimeField; message: string } | undefined {
  if (offset !== undefined && offset !== null) return undefined;
  if (!validZone(planningZone)) return { field: "planningZone", message: "Enter a valid IANA time zone, such as America/Los_Angeles." };
  if (options.length > 1) return { field: "utcOffsetMinutes", message: "Choose which occurrence of this time you mean." };
  return { field: "localStart", message: localStart ? "This time does not exist on this date in this time zone. Choose another time." : "Enter a date and time." };
}

/** Asks which occurrence is meant when the clocks change and a wall time happens twice. */
export function WhichTimeField({ options, value, error, disabled, name, label = "Which time did you mean?", onChange }: {
  options: TimeOption[];
  value: number | null;
  error: string | undefined;
  disabled: boolean;
  name: string;
  label?: string;
  onChange: (offset: number | null) => void;
}) {
  if (options.length < 2) return null;
  return <Field as="select" label={label} hint="The clocks change on this date, so this local time occurs twice." error={error}
    controlProps={{ name, value: value ?? "", required: true, disabled,
      onChange: (event) => onChange(event.target.value === "" ? null : Number(event.target.value)),
      children: <><option value="">Choose a time</option>{options.map((option, index) => (
        <option value={option.utcOffsetMinutes} key={option.startAt}>{index === 0 ? "Earlier" : "Later"} ({offsetLabel(option.utcOffsetMinutes)})</option>
      ))}</>,
    }} />;
}
