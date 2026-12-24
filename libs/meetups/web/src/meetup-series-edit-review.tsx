import { useEffect, useRef } from "react";
import type { MeetupSeriesEditPreview } from "@folkstead/contracts/meetup";
import { SectionHeading } from "@folkstead/ui/controls";
import { monthlyRuleLabel } from "./meetup-labels";
import { MeetupTime } from "./meetup-time";

function renewal(count: number, mayCarry: boolean) {
  const verb = mayCarry ? "may need" : count === 1 ? "needs" : "need";
  return `${count} ${count === 1 ? "reply" : "replies"} ${verb} to be renewed.`;
}

export function MeetupSeriesEditReview({ review, following }: { review: MeetupSeriesEditPreview; following: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [review]);
  const cancellations = review.dates.filter((date) => date.saved && date.after === null).length;
  const stale = review.dates.filter((date) => date.freshReplies);
  const staleReplies = stale.reduce((total, date) => total + date.replyCount, 0);
  const overrides = review.dates.filter((date) => date.overridden.length > 0).length;
  return <section className="panel stack-tight meetup-review" aria-labelledby="meetup-edit-review">
    <SectionHeading><h2 id="meetup-edit-review" ref={heading} tabIndex={-1}>Review Meetup Changes</h2></SectionHeading>
    {following && <p className="hint">Saved dates and up to eight weeks of upcoming dates are shown. The changes apply from this date in the series schedule.</p>}
    {review.monthlyRule && <p>Following dates will repeat {monthlyRuleLabel(review.monthlyRule.weekday, review.monthlyRule.position)
      .replace("Monthly", "monthly")}.</p>}
    {cancellations > 0 && <p>{cancellations} {cancellations === 1 ? "saved meetup will be cancelled." : "saved meetups will be cancelled."}</p>}
    {staleReplies > 0 && <p>{renewal(staleReplies, stale.some((date) => date.yesMayCarry && date.replyCount > 0))}</p>}
    {overrides > 0 && <p>{overrides} {overrides === 1 ? "date has" : "dates have"} custom details that will be overwritten.</p>}
    {review.dates.length ? <details className="stack-tight" open={review.dates.length <= 3}>
      <summary>Review affected dates ({review.dates.length})</summary>
      <ul className="stack-tight meetup-edit-impact" aria-label="Affected dates">
      {review.dates.map(({ ordinal, title, before, after, saved, adjusted, overridden, freshReplies, yesMayCarry, replyCount }) => {
        const moved = before && after && (before.startAt !== after.startAt || before.durationMinutes !== after.durationMinutes);
        return <li className="stack-tight" key={ordinal}>
          <strong>{title}</strong>
          {moved ? <div className="meetup-fields">
            <div><span className="meta">Previously</span><MeetupTime meetup={before} /></div>
            <div><span className="meta">Now</span><MeetupTime meetup={after} /></div>
          </div> : (before ? <MeetupTime meetup={before} /> : after && <MeetupTime meetup={after} />)}
          {!before && <p className="hint">Added to the schedule</p>}
          {!after && <p className="hint">{saved ? "Will be cancelled" : "Removed from the schedule"}</p>}
          {adjusted && <p className="hint">Time adjusted for a clock change.</p>}
          {overridden.length > 0 && <p className="hint">Overwrites this date’s custom {overridden.join(", ")}.</p>}
          {after && freshReplies && (replyCount > 0 || saved) && <p className="hint">{replyCount
            ? renewal(replyCount, yesMayCarry)
            : "Returns to Proposed."}</p>}
          {after && !freshReplies && replyCount > 0 && <p className="hint">Replies kept.</p>}
        </li>;
      })}
      </ul>
    </details> : <p role="status">{review.ruleChanged ? "The repeating schedule will change." : "There are no changes to apply."}</p>}
  </section>;
}
