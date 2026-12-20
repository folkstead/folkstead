import { useId, useState } from "react";
import type { RefObject } from "react";
import { ChevronIcon, Field, InlineError } from "@folkstead/ui/controls";

/** The halves of a wall time such as `2030-06-15T10:00`. Both are empty without one. */
export function splitStart(localStart: string) {
  const [date = "", time = ""] = localStart.split("T");
  return { date, time };
}

/** The wall time two fields make together, or "" until both are filled. */
export function joinStart({ date, time }: { date: string; time: string }) {
  return date && time ? date + "T" + time : "";
}

const commonDurations = [["60", "1 hr"], ["90", "1½ hr"], ["120", "2 hr"], ["180", "3 hr"]] as const;
const isCommon = (minutes: string) => commonDurations.some(([value]) => value === minutes);

/** A Meetup's length: a tap for the common ones, or Other, which takes any number of minutes. */
export function DurationField({ value, error, disabled, onChange }: {
  value: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (minutes: string) => void;
}) {
  // Kept apart from the value, so the field stays while a common length is typed into it.
  const [typing, setTyping] = useState(false);
  const other = typing || !isCommon(value);
  return <fieldset className="meetup-fieldset form-stack" disabled={disabled}>
    <legend>How long</legend>
    <div className="option-pills">
      {commonDurations.map(([minutes, label]) => <button key={minutes} type="button" aria-pressed={!other && value === minutes} onClick={() => {
        setTyping(false);
        onChange(minutes);
      }}>{label}</button>)}
      <button type="button" aria-pressed={other} onClick={() => setTyping(true)}>Other</button>
    </div>
    {other && <Field label="Duration (minutes)" error={error} controlProps={{ name: "durationMinutes", type: "number", inputMode: "numeric",
      min: 1, max: 1440, value, required: true, onChange: (event) => {
        setTyping(true);
        onChange(event.target.value);
      } }} />}
  </fieldset>;
}

/** A setting most people leave alone: its name and value in a row that opens a sheet. Put the rows in a `meetup-rows` panel. */
export function SheetRow({ label, value, sheetId, open, error, disabled, controlRef, onOpen }: {
  label: string;
  value: string;
  sheetId: string;
  open: boolean;
  error?: string | undefined;
  disabled: boolean;
  controlRef: RefObject<HTMLButtonElement>;
  onOpen: () => void;
}) {
  const errorId = useId();
  return <div>
    <button ref={controlRef} type="button" className="meetup-row" disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? sheetId : undefined} aria-describedby={error ? errorId : undefined} data-invalid={error ? "" : undefined} onClick={onOpen}>
      <span className="meetup-row-words"><span>{label}</span>{" "}<span className="hint">{value}</span></span>
      <ChevronIcon />
    </button>
    <InlineError id={errorId}>{error}</InlineError>
  </div>;
}
