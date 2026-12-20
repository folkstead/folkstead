import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupChangeNotice } from "@folkstead/contracts/meetup";
import { Button, SectionHeading } from "@folkstead/ui/controls";
import { MeetupNoticeCard } from "./meetup-change-notice";

const homeLimit = 3;
const noticeKey = ({ meetupId, version }: MeetupChangeNotice) => `${meetupId}:${version}`;

/** Home shows and dismisses the member's Meetup change notices. The agenda shows their status beside the affected item. */
export function MeetupUpdates({ community, notices, focusFallback, onChanged, onDenied }: {
  community: Community;
  notices: MeetupChangeNotice[];
  focusFallback: RefObject<HTMLElement | null>;
  onChanged: () => void;
  onDenied: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreFocus = useRef(false);
  const firstExtra = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    (heading.current ?? focusFallback.current)?.focus({ preventScroll: true });
  }, [dismissed, focusFallback]);
  useEffect(() => {
    if (expanded) firstExtra.current?.querySelector("a")?.focus();
  }, [expanded]);
  const current = notices.filter((notice) => !dismissed.has(noticeKey(notice)));
  if (!current.length) return null;
  return (
    <section className="community-home-updates" aria-labelledby="community-home-updates">
      <div>
        <SectionHeading count={{ value: current.length, label: `${current.length} ${current.length === 1 ? "change" : "changes"}` }}>
          <h2 id="community-home-updates" tabIndex={-1} ref={heading}>Changes to Your Meetups</h2>
        </SectionHeading>
      </div>
      <div className="panel home-change-list">{(expanded ? current : current.slice(0, homeLimit)).map((notice, index) => (
        <div key={noticeKey(notice)} ref={index === homeLimit ? firstExtra : undefined}>
          <MeetupNoticeCard notice={notice} community={community} stale={false} compact
            onDenied={() => {
              onDenied();
              return Promise.resolve();
            }} onDismissed={(restore) => {
              restoreFocus.current = restore;
              setDismissed((keys) => new Set(keys).add(noticeKey(notice)));
              onChanged();
              return Promise.resolve();
            }} />
        </div>
      ))}</div>
      {current.length > homeLimit && !expanded && <div><Button variant="quiet" onClick={() => setExpanded(true)}>
        See all {current.length} changes
      </Button></div>}
    </section>
  );
}
