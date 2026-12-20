import { useEffect, useState } from "react";
import { suggestedTimesSchema, usualDays, usualPartDefaultStart } from "#usual-times/contracts";
import type { SuggestedTimes as SuggestedTimesData, UsualDay, UsualPart } from "#usual-times/contracts";
import { api, communityPath } from "#platform/web";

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

/** The community's totals. Undefined while loading, on failure, and when nobody has shared, so they never block a form. */
function useSuggestedTimes(communityId: string) {
  const [data, setData] = useState<SuggestedTimesData>();
  useEffect(() => {
    let current = true;
    api(communityPath(communityId) + "/suggested-times", suggestedTimesSchema, { cache: "no-store" }).then((result) => {
      if (current) setData(result);
    }, () => undefined);
    return () => { current = false; };
  }, [communityId]);
  return data && data.suggestions.length > 0 ? data : undefined;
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

  if (!data) return null;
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
      <p className="hint">From the usual times {data.membersShared} of {data.membersTotal} members have shared.</p>
      {full && fullHint && <p className="hint">{fullHint}</p>}
      <p className={announcement ? "hint" : "sr-only"} role="status">{announcement}</p>
    </div>
  );
}

/**
 * The same suggestions as cards, for a form with one time. Choosing a card fills the time, and the card stays marked for as long
 * as `start` is the time it fills.
 */
export function SuggestedTimeCards({ communityId, planningZone, disabled, start, onChoose }: {
  communityId: string;
  planningZone: string;
  disabled: boolean;
  /** The form's date and time, as `YYYY-MM-DDTHH:MM`. */
  start: string;
  onChoose: (localStart: string) => void;
}) {
  const data = useSuggestedTimes(communityId);
  const [announcement, setAnnouncement] = useState("");

  if (!data) return null;
  return (
    <div className="suggested-times suggested-times--cards" role="group" aria-label="Suggested times">
      <h3>Suggested times</h3>
      <ul className="suggested-cards">
        {data.suggestions.map(({ day, part, suits }) => {
          const label = suggestedLabel(day, part);
          const suggested = suggestedLocalStart(day, part, planningZone);
          return <li key={day + part}>
            <button type="button" className="suggested-card" aria-pressed={suggested === start} disabled={disabled} onClick={() => {
              onChoose(suggested);
              setAnnouncement(label + " filled in. You can change the time.");
            }}>
              <span className="suggested-card-label">{label}</span>{" "}
              <span className="meta">Suits {suits} of {data.membersShared}</span>
              <span className="suggested-share" aria-hidden="true"><span style={{ width: `${100 * suits / data.membersShared}%` }} /></span>
            </button>
          </li>;
        })}
      </ul>
      <p className="hint">From the usual times {data.membersShared} of {data.membersTotal} members have shared.</p>
      <p className="sr-only" role="status">{announcement}</p>
    </div>
  );
}
