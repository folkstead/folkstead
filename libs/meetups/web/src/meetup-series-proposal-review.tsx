import { useEffect, useId, useRef, useState } from "react";
import type { MeetupSeriesProposal, MeetupSeriesProposalPreview } from "@folkstead/contracts/meetup";
import { Button, SectionHeading } from "@folkstead/ui/controls";
import { timeZoneCity } from "#platform/web";
import { monthlyRuleLabel } from "./meetup-labels";

const dayOptions: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
const clockOptions: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

export function MeetupSeriesProposalReview({ input, review, disabled }: {
  input: MeetupSeriesProposal; review: MeetupSeriesProposalPreview; disabled: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const extraId = useId();
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { heading.current?.focus(); }, [review]);

  const { endDate, frequency, localStart, monthlyPosition, planningZone, durationMinutes } = input;
  const firstWallTime = new Date(localStart + ":00.000Z");
  const localWeekday = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" });
  const wallClock = new Intl.DateTimeFormat(undefined, { ...clockOptions, timeZone: "UTC" });
  const endDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const day = new Intl.DateTimeFormat(undefined, { ...dayOptions, timeZone: planningZone });
  const clock = new Intl.DateTimeFormat(undefined, { ...clockOptions, timeZone: planningZone });
  const zonedClock = new Intl.DateTimeFormat(undefined, { ...clockOptions, timeZone: planningZone, timeZoneName: "short" });
  const zoneAt = (instant: Date) => zonedClock.formatToParts(instant).find(({ type }) => type === "timeZoneName")?.value;
  const extra = review.dates.slice(3);
  const hiddenClockChanges = extra.filter(({ clockChange }) => clockChange !== null);

  function renderDate({ ordinal, localStart, startAt, clockChange }: MeetupSeriesProposalPreview["dates"][number]) {
    const start = new Date(startAt);
    const finish = new Date(start.getTime() + durationMinutes * 60_000);
    const startDay = day.format(start);
    const finishDay = day.format(finish);
    const startClock = zoneAt(start) === zoneAt(finish) ? clock.format(start) : zonedClock.format(start);
    const finishClock = zonedClock.format(finish);
    return <li key={ordinal}>
      <strong>{startDay}</strong>
      <time dateTime={startAt}>{startClock} – {finishDay !== startDay ? finishDay + " " : ""}{finishClock}</time>
      {clockChange === "adjusted" && <p className="hint">
        Time adjusted for a clock change. {wallClock.format(new Date(localStart + ":00.000Z"))} is skipped.
      </p>}
      {(clockChange === "earlier" || clockChange === "later") && <p className="hint">
        This time occurs twice. The {clockChange} time is shown.
      </p>}
    </li>;
  }

  return <section className="panel stack-tight meetup-review" aria-labelledby={headingId}>
    <SectionHeading><h2 id={headingId} ref={heading} tabIndex={-1}>Review Meetup Dates</h2></SectionHeading>
    <p><strong>{monthlyPosition !== undefined ? monthlyRuleLabel(firstWallTime.getUTCDay(), monthlyPosition)
      : `Every ${frequency === "daily" ? "day" : localWeekday.format(firstWallTime)}`} at {wallClock.format(firstWallTime)} · {timeZoneCity(planningZone)} time</strong></p>
    <p className="hint">{endDate ? "Ends on " + endDay.format(new Date(endDate + "T00:00Z")) : "No end date"} · {review.dates.length} {review.dates.length === 1 ? "date" : "dates"} in the first eight weeks</p>
    {hiddenClockChanges.length > 0 && <p className="hint">
      Clock {hiddenClockChanges.length === 1 ? "change" : "changes"} on {hiddenClockChanges.map(({ startAt }) => day.format(new Date(startAt))).join("; ")}.
    </p>}
    <ul className="meetup-proposal-dates" aria-label="Upcoming dates">{review.dates.slice(0, 3).map(renderDate)}</ul>
    {extra.length > 0 && <>
      <Button type="button" variant="quiet" className="meetup-proposal-expand" disabled={disabled}
        aria-expanded={expanded} aria-controls={extraId} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Show fewer dates" : "Show all " + review.dates.length + " dates"}
      </Button>
      <ul id={extraId} hidden={!expanded} className="meetup-proposal-dates" aria-label="Additional dates">{extra.map(renderDate)}</ul>
    </>}
    <p className="hint">Members RSVP separately for each date. You confirm each Meetup separately.</p>
  </section>;
}
