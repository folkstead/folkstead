import { usualDays, usualParts } from "../../../../../libs/contracts/src/usual-times";
import type { UsualDay, UsualPart, UsualTimeSlot } from "../../../../../libs/contracts/src/usual-times";
import "./usual-times.css";

const dayNames: Record<UsualDay, { short: string; full: string }> = {
  mon: { short: "Mon", full: "Monday" }, tue: { short: "Tue", full: "Tuesday" }, wed: { short: "Wed", full: "Wednesday" },
  thu: { short: "Thu", full: "Thursday" }, fri: { short: "Fri", full: "Friday" }, sat: { short: "Sat", full: "Saturday" },
  sun: { short: "Sun", full: "Sunday" },
};
const partNames: Record<UsualPart, { label: string; hours: string }> = {
  morning: { label: "Morning", hours: "before noon" },
  afternoon: { label: "Afternoon", hours: "noon to 5" },
  evening: { label: "Evening", hours: "after 5" },
};

const keyOf = ({ day, part }: UsualTimeSlot) => day + ":" + part;

/** Whether two grids hold the same slots, regardless of order. */
export function sameUsualTimes(a: readonly UsualTimeSlot[], b: readonly UsualTimeSlot[]) {
  const keys = new Set(a.map(keyOf));
  return keys.size === b.length && b.every((slot) => keys.has(keyOf(slot)));
}

/** Selecting fills every cell of a group; when the whole group is already selected it clears them instead. */
function toggleGroup(value: readonly UsualTimeSlot[], group: UsualTimeSlot[]): UsualTimeSlot[] {
  const selected = new Set(value.map(keyOf));
  const everySelected = group.every((slot) => selected.has(keyOf(slot)));
  const groupKeys = new Set(group.map(keyOf));
  const rest = value.filter((slot) => !groupKeys.has(keyOf(slot)));
  return everySelected ? rest : [...rest, ...group];
}

function Check() {
  return <svg className="usual-check" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
}

export function UsualTimesGrid({ value, onChange, disabled = false }: {
  value: readonly UsualTimeSlot[];
  onChange: (slots: UsualTimeSlot[]) => void;
  disabled?: boolean;
}) {
  const selected = new Set(value.map(keyOf));
  return (
    <div className="usual-times" role="group" aria-label="Usual free times">
      <div className="usual-grid">
        <span aria-hidden="true" />
        {usualParts.map((part) => (
          <button key={part} type="button" className="usual-header" disabled={disabled}
            onClick={() => onChange(toggleGroup(value, usualDays.map((day) => ({ day, part }))))}>
            {partNames[part].label}{" "}<span className="usual-hours">{partNames[part].hours}</span>
          </button>
        ))}
        {usualDays.map((day) => [
          <button key={day} type="button" className="usual-header usual-day" disabled={disabled} aria-label={dayNames[day].full + ", all day"}
            onClick={() => onChange(toggleGroup(value, usualParts.map((part) => ({ day, part }))))}>
            {dayNames[day].short}
          </button>,
          ...usualParts.map((part) => {
            const on = selected.has(keyOf({ day, part }));
            return (
              <button key={day + part} type="button" className="usual-cell" disabled={disabled} aria-pressed={on}
                aria-label={dayNames[day].full + " " + part}
                onClick={() => onChange(on ? value.filter((slot) => keyOf(slot) !== keyOf({ day, part })) : [...value, { day, part }])}>
                {on && <Check />}
              </button>
            );
          }),
        ])}
      </div>
      <p className="hint">Tap a day or a time of day to fill or clear all of it.</p>
    </div>
  );
}
