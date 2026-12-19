import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { meetupBallotListSchema } from "#meetups/contracts";
import type { MeetupBallotList } from "#meetups/contracts";
import { Button, Chip, InlineError, SectionHeading } from "@folkstead/ui/controls";
import { api } from "#platform/web";
import { ballotPath } from "./resource";

/** The open ballots beside the Meetups list. A failed load is `null`, so it never blanks the list around it. */
export function useBallotList(communityId: string, initial: MeetupBallotList | null) {
  const [loaded, setLoaded] = useState<{ base: MeetupBallotList | null; list: MeetupBallotList | null }>();
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  return {
    list: loaded?.base === initial ? loaded.list : initial,
    loading,
    /** `keep` is a live update: it never shows as loading, and a failure leaves the list as it is. */
    async load({ keep = false } = {}) {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      if (!keep) setLoading(true);
      let list: MeetupBallotList | null;
      try {
        list = await api(ballotPath(communityId), meetupBallotListSchema, { signal: controller.signal });
      } catch {
        list = null;
      }
      if (controller.signal.aborted) return;
      if (list || !keep) setLoaded({ base: initial, list });
      setLoading(false);
    },
  };
}

export function BallotSection({ slug, list, loading, retry }: {
  slug: string;
  list: MeetupBallotList | null;
  loading: boolean;
  retry: () => void;
}) {
  if (list?.items.length === 0) return null;
  return (
    <section className="stack meetup-group" aria-labelledby="finding-a-time-heading" aria-busy={loading}>
      <SectionHeading><h2 id="finding-a-time-heading">Finding a Time</h2></SectionHeading>
      {list === null
        ? <div className="stack-tight">
          <InlineError>We couldn’t load the times being planned.</InlineError>
          <div><Button variant="secondary" pending={loading} onClick={retry}>Try again</Button></div>
        </div>
        : <div className="panel">
          <ul className="item-rows ballot-rows">
            {list.items.map((ballot) => {
              const chosen = ballot.ownOptionIds.length;
              return (
                <li key={ballot.id}>
                  <Link to="/c/$slug/meetups/ballots/$ballotId" params={{ slug, ballotId: ballot.id }}>
                    <span className="item-title">{ballot.title}</span>
                    <span className="meta">
                      {ballot.organizerDisplayName ? "Organized by " + ballot.organizerDisplayName : "Organizer unavailable"} · {ballot.options.length} times
                    </span>
                    {ballot.canVote && <Chip tone={chosen ? undefined : "accent"}>{chosen ? `You chose ${chosen === 1 ? "1 time" : `${chosen} times`}` : "Choose your times"}</Chip>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>}
    </section>
  );
}
