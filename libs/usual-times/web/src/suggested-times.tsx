import { useId, useState } from "react";
import type { z } from "zod";
import { suggestedTimesSchema, usualDays, usualPartAt, usualPartDefaultStart } from "#usual-times/contracts";
import type { UsualDay, UsualPart } from "#usual-times/contracts";
import { api, communityPath, useLoad } from "#platform/web";

type SuggestedTimesData = z.infer<typeof suggestedTimesSchema>;

const dayNames: Record<UsualDay, string> = {
  mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday",
};

export function suggestedLabel(day: UsualDay, part: UsualPart) {
  return dayNames[day] + " " + part;
}

function datePart(date: Date, timeZone?: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day") };
}

function today(planningZone: string, now: Date) {
  try {
    return datePart(now, planningZone);
  } catch (error) {
    if (error instanceof RangeError) return datePart(now);
    throw error;
  }
}

/** The next date after today in the planning zone that falls on `day`, at the part's default start, for a datetime-local field. */
export function suggestedLocalStart(day: UsualDay, part: UsualPart, planningZone: string, now = new Date()) {
  const current = today(planningZone, now);
  const base = Date.UTC(current.year, current.month - 1, current.day);
  const weekday = (new Date(base).getUTCDay() + 6) % 7; // Monday is 0
  const ahead = ((usualDays.indexOf(day) - weekday + 6) % 7) + 1;
  return new Date(base + ahead * 86_400_000).toISOString().slice(0, 10) + "T" + usualPartDefaultStart[part];
}

const suggestedTimesPath = (communityId: string) => communityPath(communityId) + "/suggested-times";

/** For a route that shows the cards with its first render. A failed read answers null: nothing shows, and nothing arrives late. */
export function loadSuggestedTimes(communityId: string, signal: AbortSignal) {
  return api(suggestedTimesPath(communityId), suggestedTimesSchema, { cache: "no-store", signal }).catch(() => null);
}

/** `initial` is the route's answer, or null when its read failed. Only without one is it read here. */
function useSuggestedTimes(communityId: string, initial?: SuggestedTimesData | null) {
  const path = suggestedTimesPath(communityId);
  const loaded = useLoad((signal) => api(path, suggestedTimesSchema, { cache: "no-store", signal }), { key: path, enabled: initial === undefined });
  return initial === undefined ? loaded.data : initial;
}

/**
 * Optional help for organizers: the day and time of day that suit the most members, from totals only. Each is added to a list
 * of times. Nothing renders while loading, on failure, or when nobody has shared. `onUse` returns the message announced.
 */
export function SuggestedTimes({ communityId, planningZone, disabled, actionLabel, usedStarts, full, fullHint, onUse }: {
  communityId: string;
  planningZone: string;
  disabled: boolean;
  actionLabel: "Add";
  usedStarts: readonly string[];
  full?: boolean;
  fullHint?: string;
  onUse: (localStart: string, label: string) => string;
}) {
  const data = useSuggestedTimes(communityId);
  const [announcement, setAnnouncement] = useState("");

  if (!data?.suggestions.length) return null;
  const zone = planningZone.trim();
  return (
    <div className="suggested-times suggested-times--cards" role="group" aria-label="Suggested times">
      <h3>Suggested times</h3>
      <ul className="suggested-cards">
        {data.suggestions.map(({ day, part, suits }) => {
          const label = suggestedLabel(day, part);
          const start = suggestedLocalStart(day, part, zone);
          return (
            <li key={day + part}>
              <button type="button" className="suggested-card" aria-label={actionLabel + " " + label}
                aria-pressed={usedStarts.includes(start)}
                disabled={disabled || full === true || usedStarts.includes(start)}
                onClick={() => setAnnouncement(onUse(start, label))}>
                <span className="suggested-card-label">{label}</span>{" "}
                <span className="meta">Suits {suits} of {data.membersShared}</span>
                <span className="suggested-share" aria-hidden="true"><span style={{ width: `${100 * suits / data.membersShared}%` }} /></span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="hint">{data.membersShared} of {data.membersTotal} members shared their usual times.</p>
      {full && fullHint && <p className="hint">{fullHint}</p>}
      <p className={announcement ? "hint" : "sr-only"} role="status">{announcement}</p>
    </div>
  );
}

const refinements = {
  morning: ["09:00", "10:00", "11:00", "11:30"],
  afternoon: ["13:00", "14:00", "15:30", "16:30"],
  evening: ["17:30", "18:30", "19:00", "20:00"],
};

const clock = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
const calendar = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });

/** Format the draft wall time without shifting it into the device's zone. */
function clockLabel(time: string) {
  return clock.format(new Date("2000-01-01T" + time + "Z"));
}

export function SuggestedTimeCards({ communityId, initial, planningZone, disabled, start, onChoose }: {
  initial?: SuggestedTimesData | null | undefined;
  communityId: string;
  planningZone: string;
  disabled: boolean;
  /** The form's date and time, as `YYYY-MM-DDTHH:MM`. */
  start: string;
  onChoose: (localStart: string) => void;
}) {
  const data = useSuggestedTimes(communityId, initial);
  const name = useId();
  if (!data) return null;
  if (!data.suggestions.length) return <p className="hint">Pick a time. Nobody has shared usual times yet.</p>;

  const date = start.slice(0, 10);
  const time = start.slice(11);
  const cards = data.suggestions.map(({ day, part, suits }) => ({
    day, part, suits, label: suggestedLabel(day, part), suggested: suggestedLocalStart(day, part, planningZone),
  }));
  const selected = cards.find(({ suggested, part }) =>
    suggested.slice(0, 10) === date && part === usualPartAt(Number(time.slice(0, 2))));

  return <div className="stack-tight">
    <p>Pick a time. Suggestions come from the usual times {data.membersShared} of {data.membersTotal} members shared.</p>
    <div className="stack-tight" role="group" aria-label="Suggested times">
      <h3 className="suggested-heading">Suggested Times</h3>
      {cards.map((card) => {
        const checked = selected === card;
        const shown = checked ? start : card.suggested;
        const value = card.day + "-" + card.part;
        return <label className="suggested-choice" key={value}>
          <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={() => onChoose(card.suggested)} />
          <span className="suggested-details">
            <strong>{card.label}</strong>
            <span className="hint">{calendar.format(new Date(shown + "Z"))} · {clockLabel(shown.slice(11))}</span>
            <span className="suggested-count hint">Suits {card.suits} of {data.membersShared}
              <strong>{checked ? "Selected" : "Use this time"}</strong>
            </span>
          </span>
        </label>;
      })}
    </div>
    {selected && <div className="stack-tight" role="group" aria-labelledby={name}>
      <strong className="suggested-heading" id={name}>Start on {selected.label}</strong>
      <div className="suggested-refinements">
        {refinements[selected.part].map((value) =>
          <button key={value} type="button" disabled={disabled} aria-pressed={time === value}
            onClick={() => onChoose(date + "T" + value)}>{clockLabel(value)}</button>)}
      </div>
    </div>}
  </div>;
}
