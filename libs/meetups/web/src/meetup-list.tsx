import { Link, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ContextType, ReactNode, RefObject } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { meetupPageSchema } from "@folkstead/contracts/meetup";
import type { MeetupChangeNotice, MeetupListSummary } from "@folkstead/contracts/meetup";
import type { MeetupBallotList } from "#meetups/contracts";
import { Button, Chip, EmptyState, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { usePhone } from "@folkstead/ui/media-query";
import { SummaryPhrases } from "@folkstead/ui/summary-phrases";
import { Tray } from "@folkstead/ui/tray";
import {
  accessDenied, Agenda, api, formatNearDay, localZone, PageUnavailable, ReplyChip, UnsavedContext, UpdateNotice,
  useAction, useCommunityLiveTopic, useLivePage, useNow, useOlderPages, useRefreshedResource,
} from "#platform/web";
import type { AgendaRow } from "#platform/web";
import { BallotSection, useBallotList } from "./ballot-section";
import { modeLabels, newTimeLabel } from "./meetup-time";
import { useReplyPriorities } from "./reply-priorities";
import { meetupListPath } from "./resource";
import type { MeetupPage, MeetupView } from "./resource";

function agendaRow(meetup: MeetupListSummary, slug: string, notice: MeetupChangeNotice | undefined, view: MeetupView, now: number): AgendaRow {
  const newTime = notice?.change.kind === "updated" && notice.change.fields.includes("start");
  const whenChanged = newTime ? newTimeLabel : undefined;
  const unconfirmed = meetup.status === "proposed" && view === "past";
  const needsReply = meetup.status === "proposed" && view === "upcoming" && Date.parse(meetup.startAt) > now &&
    (!meetup.viewerIsOrganizer || !!meetup.seriesId);
  const reply = meetup.ownAnswer ?? (!needsReply && meetup.viewerIsOrganizer ? "organizing" : undefined);
  const chip = meetup.status === "cancelled" ? <Chip tone="danger">Cancelled</Chip>
    : notice?.needsReply ? <Chip tone="accent">Reply again</Chip>
    : reply ? <ReplyChip state={reply} />
    : newTime ? <Chip tone="accent">{newTimeLabel}</Chip>
    : needsReply ? <ReplyChip state="needed" /> : undefined;
  return {
    id: meetup.id, startAt: meetup.startAt, title: meetup.title,
    link: <Link id={`agenda-meetup-${meetup.id}`} to="/c/$slug/meetups/$meetupId" params={{ slug, meetupId: meetup.id }} />,
    detail: [modeLabels[meetup.mode], meetup.organizerDisplayName ?? "Organizer unavailable",
      unconfirmed && "Unconfirmed", (reply || notice?.needsReply) && whenChanged]
      .filter(Boolean).join(" · "),
    chip,
  };
}

/** The view just chosen is current even while its data loads. */
function useChosenView(slug: string, view: MeetupView): MeetupView {
  return useRouterState({
    select: ({ location }) => location.pathname === "/c/" + slug + "/meetups"
      ? (new URLSearchParams(location.searchStr).get("view") === "past" ? "past" : "upcoming")
      : view,
  });
}

function MeetupsFrame({ community, view, upcomingTab, pastTab, summary, children }: {
  community: Community;
  view: MeetupView;
  upcomingTab?: RefObject<HTMLAnchorElement>;
  pastTab?: RefObject<HTMLAnchorElement>;
  summary?: ReactNode;
  children: ReactNode;
}) {
  const params = { slug: community.slug };
  const phone = usePhone();
  const propose = <Link to="/c/$slug/meetups/new" params={params} />;
  return (
    <>
      <PageHeader eyebrow={community.name} title="Meetups"
        actions={!phone && view === "upcoming" ? [{ label: "Propose a meetup", icon: "plus", variant: "primary", link: propose }] : undefined}>
        {summary}
      </PageHeader>
      <div className="stack meetups-list">
        <nav className="meetups-planning" aria-label="Plan a meetup">
          <Button asChild variant="secondary"><Link to="/c/$slug/meetups/quick-invites" params={params}><Icon name="sparkles" />Quick Invites</Link></Button>
          {hasFeature(community, "find-a-time") && <Button asChild variant="secondary"><Link to="/c/$slug/meetups/find-a-time" params={params}><Icon name="clock" />Find a time</Link></Button>}
          <Button asChild variant="secondary"><Link to="/c/$slug/meetups/ideas" params={params}><Icon name="lightbulb" />Activity Ideas</Link></Button>
        </nav>
        <nav className="segmented meetups-views" aria-label="Meetup views">
          {(["upcoming", "past"] as const).map((option) => (
            <Link key={option} ref={option === "upcoming" ? upcomingTab : pastTab} to="/c/$slug/meetups" params={params} search={{ view: option }} preload="intent"
              aria-current={view === option ? "page" : undefined}>{option === "upcoming" ? "Upcoming" : "Past"}</Link>
          ))}
        </nav>
        {children}
      </div>
      {phone && view === "upcoming" && <Tray label="Propose a meetup" className="meetups-propose">
        <Button asChild variant="primary"><Link to="/c/$slug/meetups/new" params={params} aria-label="Propose a meetup"><Icon name="plus" />Propose</Link></Button>
      </Tray>}
    </>
  );
}

/** Keep the chosen tab and a retry when one view cannot load. */
export function MeetupListFailure({ community, view, retry }: { community: Community; view: MeetupView; retry: () => void }) {
  return (
    <MeetupsFrame community={community} view={view}>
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
  ballots: MeetupBallotList | null;
  view: MeetupView;
  onFollowed?: () => void;
}) {
  const chosen = useChosenView(community.slug, view);
  const switching = chosen !== view;
  const upcomingTab = useRef<HTMLAnchorElement>(null);
  const pastTab = useRef<HTMLAnchorElement>(null);
  const resource = useRefreshedResource(initial, meetupListPath(community.id, view), meetupPageSchema, {
    failureMessage: "We couldn’t refresh the meetup information. Try refreshing again.",
    refreshOnFocus: false,
    keepEqual: true,
  });
  const ballots = useBallotList(community.id, initialBallots);
  const ballotCount = hasFeature(community, "find-a-time") ? ballots.list?.items.length : undefined;
  const replies = resource.data.needsReplyTotal ?? resource.data.needsReply.length;
  const next = resource.data.nextConfirmed;
  const now = useNow();
  const day = next && formatNearDay(next.startAt, localZone(), now);
  const summary = view === "upcoming" ? [
    replies > 0 && (replies === 1 ? "1 proposal needs your reply" : `${replies} proposals need your reply`),
    ballotCount && (ballotCount === 1 ? "1 is choosing a time" : `${ballotCount} are choosing a time`),
    day && (replies || ballotCount ? "next is " : "Next is ") + day.replace(/^(Today|Tomorrow)$/, (word) => word.toLowerCase()),
  ].filter(Boolean) : [];
  if (resource.unavailable) return <PageUnavailable />;
  return (
    <MeetupsFrame community={community} view={chosen} upcomingTab={upcomingTab} pastTab={pastTab}
      summary={summary.length > 0 && <SummaryPhrases parts={summary} />}>
      {/* Keep the current list, marked busy, until the new view arrives. Its request and reply state belong to that view. */}
      <div className="stack meetup-view" aria-busy={switching || undefined}>
        <InlineError>{resource.refreshError}</InlineError>
        <MeetupViewList key={view} community={community} view={view} resource={resource} ballots={ballots} stale={switching}
          onFollowed={onFollowed} activeTab={view === "upcoming" ? upcomingTab : pastTab} now={now} />
      </div>
    </MeetupsFrame>
  );
}

function MeetupViewList({ community, view, resource, ballots, stale, onFollowed, activeTab, now }: {
  community: Community;
  view: MeetupView;
  resource: ReturnType<typeof useRefreshedResource<MeetupPage>>;
  ballots: ReturnType<typeof useBallotList>;
  stale: boolean;
  onFollowed: (() => void) | undefined;
  activeTab: RefObject<HTMLAnchorElement>;
  now: number;
}) {
  const page = useOlderPages(resource.data);
  const more = useAction();
  const loadMore = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<{ id: string | undefined }>();
  useLayoutEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = undefined;
    if (document.activeElement === document.body || document.activeElement === loadMore.current) {
      const row = next.id ? document.getElementById(`agenda-meetup-${next.id}`) : null;
      (row ?? activeTab.current)?.focus();
    }
  }, [page.items, activeTab]);
  const reading = useRef(false);
  // A new first page drops the pages after it, so a member who has read further is asked first.
  reading.current = more.pending || page.items.length > resource.data.items.length;
  const follow: typeof resource.follow = async (hold) => {
    const changed = await resource.follow((fresh, shown) => reading.current || hold(fresh, shown));
    if (changed) onFollowed?.();
    return changed;
  };
  const live = useLivePage("meetups", { follow });
  // Returning to the window rechecks access even when the member is mid-reply or paging the agenda.
  // A successful read uses the same guard as a live update.
  const focusRead = useRef<() => void>();
  focusRead.current = () => { void follow(live.unsaved); };
  useEffect(() => {
    const onFocus = () => focusRead.current?.();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  const [unsaved, setUnsaved] = useState(false);
  const report: ContextType<typeof UnsavedContext> = useCallback((place, state) => {
    live.report(place, state);
    setUnsaved(live.unsaved());
  }, [live]);
  const upcoming = view === "upcoming";
  const showBallots = upcoming && hasFeature(community, "find-a-time");
  useCommunityLiveTopic("meetups", () => {
    // Route caches can outlive a held or aborted read.
    onFollowed?.();
    if (showBallots) void ballots.load({ keep: true });
  });
  const priorities = useReplyPriorities({
    community,
    data: upcoming ? resource.data : undefined,
    onChanged: () => void follow(() => false),
    onDenied: () => void resource.denyAccess(),
    onReplyStarted: onFollowed,
    focusFallback: activeTab,
    count: resource.data.needsReplyTotal ?? resource.data.needsReply.length,
    held: stale || resource.refreshing,
  });
  const priorityIds = new Set(priorities.shownIds);
  const notices = new Map(resource.data.changeNotices.map((notice) => [notice.meetupId, notice]));
  const rows = page.items.filter(({ id }) => !priorityIds.has(id)).map((meetup) => agendaRow(meetup, community.slug, notices.get(meetup.id), view, now));
  return (
    <UnsavedContext.Provider value={report}>
      {page.reset && <p className="hint" role="status">Showing the latest meetups.</p>}
      {priorities.content}
      {showBallots && <BallotSection slug={community.slug} list={ballots.list} loading={ballots.loading}
        retry={() => void ballots.load()} focusFallback={activeTab} />}
      {rows.length > 0 && <section className="stack meetup-group" aria-labelledby="chronological-heading">
        <SectionHeading><h2 id="chronological-heading">{upcoming ? "Coming Up" : "Past Meetups"}</h2></SectionHeading>
        <Agenda rows={rows} />
      </section>}
      {!page.items.length && !priorities.showing && <EmptyState title={upcoming ? "No upcoming meetups" : "No past meetups"}>
        {upcoming ? "Propose a time to get together with your community." : "Meetups appear here after they end."}
      </EmptyState>}
      {page.nextCursor && <div>
        <Button ref={loadMore} variant="secondary" pending={more.pending} disabled={resource.refreshing || stale} onClick={() => {
          const cursor = page.nextCursor;
          if (cursor) void more.run(async (isCurrent) => {
            try {
              const next = await api(meetupListPath(community.id, view, cursor), meetupPageSchema);
              if (isCurrent()) {
                if (document.activeElement === loadMore.current) {
                  const shown = new Set([...page.items.map(({ id }) => id), ...priorityIds]);
                  focusNext.current = { id: next.items.find(({ id }) => !shown.has(id))?.id };
                }
                page.append(next);
              }
            } catch (error) {
              if (isCurrent() && accessDenied(error)) await resource.denyAccess();
              else throw error;
            }
          }, "We couldn’t load more meetups. Try again.");
        }}>Load more meetups</Button>
        <InlineError>{more.status.message}</InlineError>
      </div>}
      <div>
        <Button variant="quiet" pending={resource.refreshing} disabled={stale || unsaved} onClick={() => {
          onFollowed?.();
          void resource.refresh();
          if (showBallots) void ballots.load();
        }}>Refresh</Button>
      </div>
      <UpdateNotice message="These meetups were updated." resource={resource} focusAfter={activeTab} />
    </UnsavedContext.Provider>
  );
}
