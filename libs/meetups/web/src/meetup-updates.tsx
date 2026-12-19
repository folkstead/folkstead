import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupChangeNotice } from "@folkstead/contracts/meetup";
import { SectionHeading } from "@folkstead/ui/controls";
import { MeetupNoticeCard } from "./meetup-change-notice";

const homeLimit = 3;
const noticeKey = ({ meetupId, version }: MeetupChangeNotice) => `${meetupId}:${version}`;

/** Home's view of the member's Meetup change notices: the same cards, dismissal, and expiry as Upcoming Meetups. */
export function MeetupUpdates({ community, notices, focusFallback, onChanged, onDenied }: {
  community: Community;
  notices: MeetupChangeNotice[];
  focusFallback: RefObject<HTMLElement | null>;
  onChanged: () => void;
  onDenied: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreFocus = useRef(false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    (heading.current ?? focusFallback.current)?.focus({ preventScroll: true });
  }, [dismissed, focusFallback]);
  const current = notices.filter((notice) => !dismissed.has(noticeKey(notice)));
  if (!current.length) return null;
  return (
    <section className="community-home-updates" aria-labelledby="community-home-updates">
      <div>
        <SectionHeading><h2 id="community-home-updates" tabIndex={-1} ref={heading}>Updates to Your Meetups</h2></SectionHeading>
        <p className="hint">Schedule changes and cancellations for meetups you replied Yes or Maybe to.</p>
      </div>
      {current.slice(0, homeLimit).map((notice) => (
        <MeetupNoticeCard key={noticeKey(notice)} notice={notice} community={community} stale={false}
          onDenied={() => {
            onDenied();
            return Promise.resolve();
          }} onDismissed={(restore) => {
            restoreFocus.current = restore;
            setDismissed((keys) => new Set(keys).add(noticeKey(notice)));
            onChanged();
            return Promise.resolve();
          }} />
      ))}
      {current.length > homeLimit && <Link className="meetup-notice-rsvp" to="/c/$slug/meetups" params={{ slug: community.slug }}>
        View all {current.length} updates in Meetups
      </Link>}
    </section>
  );
}
