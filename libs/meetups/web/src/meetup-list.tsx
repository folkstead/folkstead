import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { meetupPageSchema } from "@folkstead/contracts/meetup";
import type { MeetupListSummary } from "@folkstead/contracts/meetup";
import type { MeetupBallotList } from "#meetups/contracts";
import { Button, EmptyState, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { accessDenied, api, UpdateNotice, useAction, useCommunityLiveTopic, useOlderPages } from "#platform/web";
import { BallotSection, useBallotList } from "./ballot-section";
import { MeetupNoticeCard } from "./meetup-change-notice";
import { answerLabels, MeetupStatus, MeetupTime } from "./meetup-time";
import { meetupListPath, useMeetupResource } from "./resource";
import type { MeetupPage, MeetupView } from "./resource";

function MeetupCard({ meetup, slug, featured = false }: { meetup: MeetupListSummary; slug: string; featured?: boolean }) {
  const title = <h3 className={featured ? "featured-title" : undefined}><Link to="/c/$slug/meetups/$meetupId" params={{ slug, meetupId: meetup.id }}>{meetup.title}</Link></h3>;
  const status = <MeetupStatus meetup={meetup} />;
  const time = <MeetupTime meetup={meetup} />;
  return (
    <article className={featured ? "panel featured-surface linked-card meetup-card meetup-next" : "panel linked-card meetup-card"}>
      {featured ? <>
        <div className="meetup-card-heading">{title}{status}</div>
        {time}
      </> : (
        <div className="meetup-card-heading">
          <div className="stack-tight">{title}{time}</div>
          {status}
        </div>
      )}
      {meetup.ownAnswer && <p className="meetup-saved-reply">Your reply: <strong>{answerLabels[meetup.ownAnswer]}</strong></p>}
      <p className="meta">{meetup.organizerDisplayName ? "Organized by " + meetup.organizerDisplayName : "Organizer unavailable"}</p>
      {meetup.seriesId && <p><Link to="/c/$slug/meetups/series/$seriesId" params={{ slug, seriesId: meetup.seriesId }}>View series dates</Link></p>}
    </article>
  );
}

/** The view being shown or, while its data loads, the view just chosen, so the tab is current before the list arrives. */
function useChosenView(slug: string, view: MeetupView): MeetupView {
  return useRouterState({
    select: ({ location }) => location.pathname === "/c/" + slug + "/meetups"
      ? (new URLSearchParams(location.searchStr).get("view") === "past" ? "past" : "upcoming")
      : view,
  });
}

function MeetupsFrame({ community, view, upcomingTab, refresh, children }: {
  community: Community;
  view: MeetupView;
  upcomingTab?: RefObject<HTMLAnchorElement>;
  refresh: { busy: boolean; disabled: boolean; run: () => void };
  children: ReactNode;
}) {
  const params = { slug: community.slug };
  return (
    <>
      <PageHeader eyebrow={community.name} title="Meetups" barAction="plus"
        actions={<Button asChild><Link to="/c/$slug/meetups/new" params={params}>Propose a meetup</Link></Button>} />
      <div className="stack">
        <nav className="row" aria-label="Plan a meetup">
          <Button asChild variant="secondary"><Link to="/c/$slug/meetups/quick-invites" params={params}>Quick Invites</Link></Button>
          {hasFeature(community, "find-a-time") && <Button asChild variant="secondary"><Link to="/c/$slug/meetups/find-a-time" params={params}>Find a time</Link></Button>}
          <Button asChild variant="secondary"><Link to="/c/$slug/meetups/ideas" params={params}>Activity Ideas</Link></Button>
        </nav>
        <div className="row spread meetup-toolbar">
          <nav className="segmented" aria-label="Meetup views">
            {(["upcoming", "past"] as const).map((option) => (
              <Link key={option} ref={option === "upcoming" ? upcomingTab : undefined} to="/c/$slug/meetups" params={params} search={{ view: option }} preload="intent"
                aria-current={view === option ? "page" : undefined}>{option === "upcoming" ? "Upcoming" : "Past"}</Link>
            ))}
          </nav>
          <Button variant="quiet" pending={refresh.busy} disabled={refresh.disabled} onClick={refresh.run}>Refresh</Button>
        </div>
        {children}
      </div>
    </>
  );
}

/** Shown in place of the list when a view fails to load, keeping the chosen tab and offering a retry. */
export function MeetupListFailure({ community, view, retry }: { community: Community; view: MeetupView; retry: () => void }) {
  return (
    <MeetupsFrame community={community} view={view} refresh={{ busy: false, disabled: false, run: retry }}>
      <div className="row">
        <InlineError>We couldn’t load these meetups. Try again.</InlineError>
        <Button variant="secondary" onClick={retry}>Try again</Button>
      </div>
    </MeetupsFrame>
  );
}

export function MeetupList({ community, initial, ballots: initialBallots, view, onFollowed }: {
  community: Community;
  initial: MeetupPage;
  /** Open time ballots for the upcoming view; `null` when they could not be loaded. */
  ballots: MeetupBallotList | null;
  view: MeetupView;
  /** Called when a live update changed the list, so what the route loaded is out of date. */
  onFollowed?: () => void;
}) {
  const ballots = useBallotList(community.id, initialBallots);
  const resource = useMeetupResource(initial, meetupListPath(community.id, view), meetupPageSchema);
  const chosen = useChosenView(community.slug, view);
  const switching = chosen !== view;
  const upcomingTab = useRef<HTMLAnchorElement>(null);
  if (resource.unavailable) return <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>;
  return (
    <MeetupsFrame community={community} view={chosen} upcomingTab={upcomingTab} refresh={{
      busy: resource.refreshing,
      disabled: resource.refreshing || switching,
      run: () => {
        void resource.refresh();
        if (view === "upcoming" && hasFeature(community, "find-a-time")) void ballots.load();
      },
    }}>
      {/* The list keeps the previous view, marked busy, until the chosen view arrives; its own state resets per view. */}
      <div className="stack meetup-view" aria-busy={switching || undefined}>
        <InlineError>{resource.refreshError}</InlineError>
        <MeetupViewList key={view} community={community} view={view} resource={resource} ballots={ballots} stale={switching} onFollowed={onFollowed}
          focusViews={() => upcomingTab.current?.focus({ preventScroll: true })} />
      </div>
    </MeetupsFrame>
  );
}

function MeetupViewList({ community, view, resource, ballots, stale, onFollowed, focusViews }: {
  community: Community;
  view: MeetupView;
  resource: ReturnType<typeof useMeetupResource<MeetupPage>>;
  ballots: ReturnType<typeof useBallotList>;
  stale: boolean;
  onFollowed: (() => void) | undefined;
  focusViews: () => void;
}) {
  const page = useOlderPages(resource.data);
  const more = useAction();
  // A new first page drops the pages loaded after it, so a member who has read further is asked first.
  const reading = more.pending || page.items.length > resource.data.items.length;
  const readingRef = useRef(reading);
  useEffect(() => { readingRef.current = reading; });
  useCommunityLiveTopic("meetups", () => {
    void resource.follow(() => readingRef.current).then((changed) => { if (changed) onFollowed?.(); });
    if (view === "upcoming" && hasFeature(community, "find-a-time")) void ballots.load({ keep: true });
  });
  const nextConfirmed = view === "upcoming" ? resource.data.nextConfirmed : null;
  const needsReply = view === "upcoming" ? resource.data.needsReply : [];
  const changeNotices = view === "upcoming" ? resource.data.changeNotices : [];
  const priorityIds = new Set([...(nextConfirmed ? [nextConfirmed.id] : []), ...needsReply.map(({ id }) => id)]);
  const chronological = page.items.filter(({ id }) => !priorityIds.has(id));
  return (
    <>
      {page.reset && <p className="hint" role="status">Showing the latest meetups.</p>}
      {changeNotices.length > 0 && <section className="stack meetup-group" aria-labelledby="meetup-changes-heading">
        <SectionHeading><h2 id="meetup-changes-heading">Meetup Changes</h2></SectionHeading>
        {changeNotices.map((notice) => <MeetupNoticeCard key={`${notice.meetupId}:${notice.version}`} notice={notice} community={community}
          stale={stale || resource.refreshing || !!resource.refreshError} onDenied={resource.denyAccess} onDismissed={async (restoreFocus) => {
            if (restoreFocus) focusViews();
            await resource.refresh();
          }} />)}
      </section>}
      {nextConfirmed && <section className="stack meetup-group" aria-labelledby="next-confirmed-heading">
        <SectionHeading><h2 id="next-confirmed-heading">Next Confirmed Meetup</h2></SectionHeading>
        <MeetupCard meetup={nextConfirmed} slug={community.slug} featured />
      </section>}
      {needsReply.length > 0 && <section className="stack meetup-group" aria-labelledby="needs-reply-heading">
        <SectionHeading><h2 id="needs-reply-heading">Needs Your Reply</h2></SectionHeading>
        {needsReply.map((meetup) => <MeetupCard key={meetup.id} meetup={meetup} slug={community.slug} />)}
      </section>}
      {view === "upcoming" && hasFeature(community, "find-a-time") && <BallotSection slug={community.slug} list={ballots.list} loading={ballots.loading} retry={() => void ballots.load()} />}
      {chronological.length > 0 && <section className="stack meetup-group" aria-labelledby="chronological-heading">
        <SectionHeading><h2 id="chronological-heading">{view === "upcoming" ? "Upcoming Meetups" : "Past Meetups"}</h2></SectionHeading>
        {chronological.map((meetup) => <MeetupCard key={meetup.id} meetup={meetup} slug={community.slug} />)}
      </section>}
      {!page.items.length && !priorityIds.size
        ? <EmptyState title={view === "upcoming" ? "No upcoming meetups" : "No past meetups"}>
          {view === "upcoming" ? "Propose a time to get together with your community." : "Meetups appear here after they end."}
        </EmptyState> : null}
      {page.nextCursor && <div>
        <Button variant="secondary" pending={more.pending} disabled={resource.refreshing || stale} onClick={() => {
          const cursor = page.nextCursor;
          if (cursor) void more.run(async (isCurrent) => {
            try {
              const next = await api(meetupListPath(community.id, view, cursor), meetupPageSchema);
              if (isCurrent()) page.append(next);
            } catch (error) {
              if (isCurrent() && accessDenied(error)) await resource.denyAccess();
              else throw error;
            }
          }, "We couldn’t load more meetups. Try again.");
        }}>Load more meetups</Button>
        <InlineError>{more.status.message}</InlineError>
      </div>}
      <UpdateNotice message="These meetups were updated." resource={resource} />
    </>
  );
}
