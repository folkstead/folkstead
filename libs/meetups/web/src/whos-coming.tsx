import { Link } from "@tanstack/react-router";
import type { MeetupDetail } from "@folkstead/contracts/meetup";
import { Avatar, Button, SectionHeading } from "@folkstead/ui/controls";
import { ReplyChip } from "#platform/web";
import { declineReasonLabels, modeLabels } from "./meetup-time";

/** The counts for everyone, then each member whose name shows, with the viewer first. */
export function WhosComing({ meetup, namesOn }: { meetup: MeetupDetail; namesOn: boolean }) {
  const { counts, awaitingReplyCount: awaiting } = meetup;
  const total = counts.yes + counts.maybe + counts.no + (awaiting ?? 0);
  const people = namesOn ? [...meetup.attendees].sort((one, other) => Number(other.isViewer ?? false) - Number(one.isViewer ?? false)) : [];
  return <section aria-label="Who’s coming">
    <SectionHeading><h2>Who’s Coming</h2></SectionHeading>
    <div className="panel meetup-coming">
      <div className="meetup-tally">
        {total > 0 && (awaiting !== null || total > 1) && <div className="meetup-ratio-bar" aria-hidden="true">
          {(["yes", "maybe", "no"] as const).map((answer) => counts[answer] > 0
            && <span key={answer} className={"meetup-ratio-" + answer} style={{ width: `${(counts[answer] / total) * 100}%` }} />)}
        </div>}
        <p className="meetup-counts meta">
          <strong>{counts.yes}</strong> going · <strong>{counts.maybe}</strong> maybe · <strong>{counts.no}</strong> can’t
          {awaiting !== null && <> · {awaiting} {awaiting === 1 ? "hasn’t" : "haven’t"} replied</>}
        </p>
        {namesOn && people.length < counts.yes + counts.maybe && <p className="hint">The counts include replies from people whose names aren’t shown.</p>}
      </div>
      {people.length > 0 && <ul className="meetup-attendees">{people.map((person, index) => (
        <li key={index} data-viewer={person.isViewer}>
          <Avatar name={person.displayName} />
          <span className="meetup-attendee">
            <span className="item-title">{person.isViewer ? "You" : person.displayName}</span>
            {meetup.mode === "hybrid" && <span className="meta">{modeLabels[person.participationMode]}</span>}
          </span>
          <ReplyChip state={person.answer} />
        </li>
      ))}</ul>}
    </div>
  </section>;
}

/** The members who chose to show their name with a No. Only the organizer receives them, and no reason goes with a name. */
export function WhoSaidNo({ meetup }: { meetup: MeetupDetail }) {
  const names = meetup.volunteeredNoNames;
  if (!names?.length) return null;
  return <section aria-label="Who said no">
    <SectionHeading><h2>Who Said No</h2></SectionHeading>
    <div className="panel meetup-coming">
      <div className="meetup-tally"><p className="hint">These members chose to show you their name. Only you see this list.</p></div>
      <ul className="meetup-attendees">{names.map((name, index) => (
        <li key={index}>
          <Avatar name={name} />
          <span className="meetup-attendee"><span className="item-title">{name}</span></span>
        </li>
      ))}</ul>
    </div>
  </section>;
}

/** Why members said No, for the organizer and owners. Totals only: the API never says who gave which reason. */
export function DeclineTotals({ meetup, slug }: { meetup: MeetupDetail; slug: string }) {
  const reasons = meetup.declineReasons;
  if (reasons === null || meetup.counts.no === 0) return null;
  const timeLeads = reasons.time > reasons.place && reasons.time > reasons.notThisTime;
  return <div className="panel decline-totals">
    <h3>Why people said No</h3>
    <dl className="decline-total-rows">
      <div><dt>{declineReasonLabels.time}</dt><dd>{reasons.time}</dd></div>
      {meetup.mode !== "online" && <div><dt>{declineReasonLabels.place}</dt><dd>{reasons.place}</dd></div>}
      <div><dt>{declineReasonLabels["not-this-time"]}</dt><dd>{reasons.notThisTime}</dd></div>
      <div><dt>No reason given</dt><dd>{reasons.none}</dd></div>
    </dl>
    <p className="hint">Totals only. Nobody’s reason is shown.</p>
    {meetup.canReschedule && timeLeads && <div className="decline-prompt">
      <p>Most who said No say the time doesn’t work.</p>
      <Button asChild variant="secondary"><Link to="/c/$slug/meetups/$meetupId/edit" params={{ slug, meetupId: meetup.id }}>Change the time</Link></Button>
    </div>}
  </div>;
}
