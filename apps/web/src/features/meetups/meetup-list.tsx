import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import type { Community } from "../../../../../libs/contracts/src/community";
import { meetupPageSchema } from "../../../../../libs/contracts/src/meetup";
import type { MeetupListSummary } from "../../../../../libs/contracts/src/meetup";
import type { MeetupBallotList } from "../../../../../libs/contracts/src/meetup-ballot";
import { Button, Chip, EmptyState, PageHeader } from "../../../../../libs/ui/src/controls";
import { api } from "../../api";
import { useAction, useOlderPages } from "../../state";
import { BallotSection, useBallotList } from "./ballot-section";
import { MeetupNoticeCard } from "./meetup-change-notice";
import { answerLabels, localZone, MeetupStatus, MeetupTime } from "./meetup-time";
import { meetupAccessDenied, meetupListPath, useMeetupResource } from "./resource";
import type { MeetupPage, MeetupView } from "./resource";

function MeetupCard({ meetup, slug, featured = false }: { meetup: MeetupListSummary; slug: string; featured?: boolean }) {
  return (
    <article className={featured ? "panel linked-card meetup-card meetup-next" : "panel linked-card meetup-card"}>
      <div className="meetup-card-heading">
        <h3><Link to="/c/$slug/meetups/$meetupId" params={{ slug, meetupId: meetup.id }}>{meetup.title}</Link></h3>
        <MeetupStatus meetup={meetup} />
      </div>
      <MeetupTime meetup={meetup} showPlanningTime={meetup.planningZone !== localZone()} />
      <p className="meta">{meetup.organizerDisplayName ? "Organized by " + meetup.organizerDisplayName : "Organizer unavailable"}</p>
      {meetup.ownAnswer && <p><Chip tone="accent">Your reply: {answerLabels[meetup.ownAnswer]}</Chip></p>}
    </article>
  );
}

export function MeetupList({ community, initial, ballots: initialBallots, view }: {
  community: Community;
  initial: MeetupPage;
  /** Open time ballots for the upcoming view; `null` when they could not be loaded. */
  ballots: MeetupBallotList | null;
  view: MeetupView;
}) {
  const ballots = useBallotList(community.id, initialBallots);
  const resource = useMeetupResource(initial, meetupListPath(community.id, view), meetupPageSchema);
  const page = useOlderPages(resource.data);
  const more = useAction();
  const upcomingTab = useRef<HTMLAnchorElement>(null);
  const params = { slug: community.slug };
  const nextConfirmed = view === "upcoming" ? resource.data.nextConfirmed : null;
  const needsReply = view === "upcoming" ? resource.data.needsReply : [];
  const changeNotices = view === "upcoming" ? resource.data.changeNotices : [];
  const priorityIds = new Set([...(nextConfirmed ? [nextConfirmed.id] : []), ...needsReply.map(({ id }) => id)]);
  const chronological = page.items.filter(({ id }) => !priorityIds.has(id));
  if (resource.unavailable) return <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>;
  return (
    <>
      <PageHeader eyebrow={community.name} title="Meetups"
        actions={<Button asChild><Link to="/c/$slug/meetups/new" params={params}>Propose a meetup</Link></Button>} />
      <div className="stack">
        <div><Button asChild variant="secondary"><Link to="/c/$slug/meetups/find-a-time" params={params}>Find a time</Link></Button></div>
        <div className="row spread meetup-toolbar">
          <nav className="segmented" aria-label="Meetup views">
            <Link ref={upcomingTab} to="/c/$slug/meetups" params={params} search={{ view: "upcoming" }} aria-current={view === "upcoming" ? "page" : undefined}>Upcoming</Link>
            <Link to="/c/$slug/meetups" params={params} search={{ view: "past" }} aria-current={view === "past" ? "page" : undefined}>Past</Link>
          </nav>
          <Button variant="quiet" disabled={resource.refreshing} aria-busy={resource.refreshing}
            onClick={() => {
              void resource.refresh();
              if (view === "upcoming") void ballots.load();
            }}>Refresh</Button>
        </div>
        {resource.refreshError && <p className="error" role="alert">{resource.refreshError}</p>}
        {page.reset && <p className="hint" role="status">Showing the latest meetups.</p>}
        {changeNotices.length > 0 && <section className="stack meetup-group" aria-labelledby="meetup-changes-heading">
          <h2 id="meetup-changes-heading">Meetup Changes</h2>
          {changeNotices.map((notice) => <MeetupNoticeCard key={`${notice.meetupId}:${notice.version}`} notice={notice} community={community}
            stale={resource.refreshing || !!resource.refreshError} onDenied={resource.denyAccess} onDismissed={async (restoreFocus) => {
              if (restoreFocus) upcomingTab.current?.focus({ preventScroll: true });
              await resource.refresh();
            }} />)}
        </section>}
        {nextConfirmed && <section className="stack meetup-group" aria-labelledby="next-confirmed-heading">
          <h2 id="next-confirmed-heading">Next Confirmed Meetup</h2>
          <MeetupCard meetup={nextConfirmed} slug={community.slug} featured />
        </section>}
        {needsReply.length > 0 && <section className="stack meetup-group" aria-labelledby="needs-reply-heading">
          <h2 id="needs-reply-heading">Needs Your Reply</h2>
          {needsReply.map((meetup) => <MeetupCard key={meetup.id} meetup={meetup} slug={community.slug} />)}
        </section>}
        {view === "upcoming" && <BallotSection slug={community.slug} list={ballots.list} loading={ballots.loading} retry={() => void ballots.load()} />}
        {chronological.length > 0 && <section className="stack meetup-group" aria-labelledby="chronological-heading">
          <h2 id="chronological-heading">{view === "upcoming" ? "Upcoming Meetups" : "Past Meetups"}</h2>
          {chronological.map((meetup) => <MeetupCard key={meetup.id} meetup={meetup} slug={community.slug} />)}
        </section>}
        {!page.items.length && !priorityIds.size
          ? <EmptyState title={view === "upcoming" ? "No upcoming meetups" : "No past meetups"}>
            {view === "upcoming" ? "Propose a time to get together with your community." : "Meetups appear here after they end."}
          </EmptyState> : null}
        {page.nextCursor && <div>
          <Button variant="secondary" disabled={more.pending || resource.refreshing} aria-busy={more.pending} onClick={() => {
            const cursor = page.nextCursor;
            if (cursor) void more.run(async (isCurrent) => {
              try {
                const next = await api(meetupListPath(community.id, view, cursor), meetupPageSchema);
                if (isCurrent()) page.append(next);
              } catch (error) {
                if (isCurrent() && meetupAccessDenied(error)) await resource.denyAccess();
                else throw error;
              }
            }, "We couldn’t load more meetups. Try again.");
          }}>Load more meetups</Button>
          {more.status.message && <p className="error" role="alert">{more.status.message}</p>}
        </div>}
      </div>
    </>
  );
}
