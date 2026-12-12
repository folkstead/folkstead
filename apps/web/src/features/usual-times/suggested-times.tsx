import { useEffect, useState } from "react";
import { suggestedTimesSchema, usualDays, usualPartDefaultStart } from "../../../../../libs/contracts/src/usual-times";
import type { SuggestedTimes as SuggestedTimesData, UsualDay, UsualPart } from "../../../../../libs/contracts/src/usual-times";
import { Button } from "../../../../../libs/ui/src/controls";
import { api, communityPath } from "../../api";
import "./usual-times.css";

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

/**
 * Optional help for organizers: the day and time of day that suit the most members, from totals only. Nothing renders
 * while loading, on failure, or when nobody has shared, so it never blocks its form. `onUse` returns the message announced.
 */
export function SuggestedTimes({ communityId, planningZone, disabled, actionLabel, usedStarts, full, fullHint, onUse }: {
  communityId: string;
  planningZone: string;
  disabled: boolean;
  actionLabel: "Add" | "Use";
  usedStarts: readonly string[];
  full?: boolean;
  fullHint?: string;
  onUse: (localStart: string, label: string) => string;
}) {
  const [data, setData] = useState<SuggestedTimesData>();
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    let current = true;
    api(communityPath(communityId) + "/suggested-times", suggestedTimesSchema, { cache: "no-store" }).then((result) => {
      if (current) setData(result);
    }, () => undefined);
    return () => { current = false; };
  }, [communityId]);

  if (!data || data.suggestions.length === 0) return null;
  const zone = planningZone.trim();
  return (
    <div className="suggested-times stack-tight" role="group" aria-label="Suggested times">
      <h3 className="suggested-times-heading">Suggested times</h3>
      <p className="hint">From the usual times {data.membersShared} of {data.membersTotal} members have shared.</p>
      <ul className="suggested-list">
        {data.suggestions.map(({ day, part, suits }) => {
          const label = suggestedLabel(day, part);
          const start = suggestedLocalStart(day, part, zone);
          return (
            <li key={day + part} className="suggested-row">
              <span className="suggested-what">
                <span className="suggested-label">{label}</span>
                <span className="hint">Suits {suits} of {data.membersShared}</span>
              </span>
              <Button type="button" variant="secondary" aria-label={actionLabel + " " + label}
                disabled={disabled || full === true || usedStarts.includes(start)}
                onClick={() => setAnnouncement(onUse(start, label))}>{actionLabel}</Button>
            </li>
          );
        })}
      </ul>
      {full && fullHint && <p className="hint">{fullHint}</p>}
      <p className={announcement ? "hint" : "sr-only"} role="status">{announcement}</p>
    </div>
  );
}
