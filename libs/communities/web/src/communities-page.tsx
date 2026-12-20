import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { Community } from "@folkstead/contracts/community";
import { Button, ChevronIcon, EmptyState, InlineError, PageHeader, SectionHeading, UnreadCount } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { SummaryPhrases } from "@folkstead/ui/summary-phrases";
import { AgendaPreview, CommunityMark, communityLogo, formatNearStart, greeting, localZone, NearTime, useNow, useRefreshedRead } from "#platform/web";
import type { CommunitiesOverview } from "#communities/contracts";
import { readCommunities } from "./communities-data";
import type { CommunitiesData } from "./communities-data";
import { agendaRow, weekCounts, WeekSummary } from "./week-parts";
import type { WeekCounts } from "./week-parts";
import { mergeWeek, repliesNeeded } from "./your-week";

/** How many Meetups the preview of Your Week shows. The dashboard has the rest. */
const previewLength = 2;

function Greeting() {
  return <p className="display">{greeting(localZone(), useNow())}</p>;
}

/** The dashboard's counts, or those the overview knows of. Undefined when that is none, because meetups may still be coming up. */
function pageCounts({ week, overview }: CommunitiesData): WeekCounts | undefined {
  if (week) return weekCounts(week);
  const needsReply = overview?.reduce((sum, row) => sum + row.needsReply, 0) ?? 0;
  const unread = overview?.filter((row) => row.unread > 0).length ?? 0;
  return needsReply + unread > 0 ? { needsReply, unread } : undefined;
}

function YourWeek({ week, retrying, onRetry }: { week: CommunitiesData["week"]; retrying: boolean; onRetry: () => void }) {
  const id = useId();
  const next = week && mergeWeek(week).meetups.slice(0, previewLength);
  return (
    <section className="featured-surface your-week" aria-labelledby={id}>
      <SectionHeading link={<Link to="/communities/dashboard">Open dashboard</Link>}><h2 id={id}>Your Week</h2></SectionHeading>
      {next?.length ? <AgendaPreview label="Next meetups" rows={next.map(agendaRow)} />
        : next ? <p className="hint">No upcoming meetups in your communities.</p>
          : <div className="row">
            <InlineError>We couldn’t load your week.</InlineError>
            <Button variant="secondary" pending={retrying} onClick={onRetry}>Try again</Button>
          </div>}
    </section>
  );
}

/** One community: what waits there, or else what it is for. The whole row is its link. */
function CommunityRow({ community, waiting, named }: {
  community: Community;
  /** Undefined when the overview could not be read. */
  waiting: CommunitiesOverview[number] | undefined;
  /** Say the member's name here, because their names differ between communities. */
  named: boolean;
}) {
  const id = useId();
  const { unread = 0, needsReply = 0, nextStartAt = null } = waiting ?? {};
  const describedBy = [id + "-line", named && id + "-name"].filter(Boolean).join(" ");
  return (
    <li data-theme={community.theme}>
      <Link className="community-row" to="/c/$slug/home" params={{ slug: community.slug }}
        aria-label={unread > 0 ? `${community.name}, ${unread} unread` : community.name} aria-describedby={describedBy}>
        <span className="community-mark"><CommunityMark name={community.name} logo={communityLogo(community)} /></span>
        <span className="community-row-body">
          <span className="item-title">{community.name}</span>
          {needsReply > 0 || nextStartAt !== null ? <span className="meta" id={id + "-line"}>
            <SummaryPhrases parts={[
              needsReply > 0 && <b>{repliesNeeded(needsReply)}</b>,
              nextStartAt !== null && <>Next: <NearTime at={nextStartAt} format={formatNearStart} /></>,
            ]} />
          </span> : <span className="meta clamp-2" id={id + "-line"}>{community.purpose}</span>}
          {named && <span className="meta" id={id + "-name"}>Your name here is {community.membership.displayName}.</span>}
        </span>
        {unread > 0 ? <UnreadCount>{unread > 99 ? "99+" : unread}</UnreadCount> : <ChevronIcon />}
      </Link>
    </li>
  );
}

/** A refresh that lacks the overview or the week keeps the last ones, unless the member's communities changed since. */
function keepKnown(fresh: CommunitiesData, shown: CommunitiesData): CommunitiesData {
  const ids = ({ list }: CommunitiesData) => list.map(({ id }) => id).sort().join();
  if (ids(fresh) !== ids(shown)) return fresh;
  return { ...fresh, overview: fresh.overview ?? shown.overview, week: fresh.week ?? shown.week };
}

export function CommunitiesPage({ initial }: { initial: CommunitiesData }) {
  const id = useId();
  const { data, refreshing, refresh } = useRefreshedRead<CommunitiesData>(initial, "/api/me/communities", async (signal): Promise<CommunitiesData> => keepKnown(await readCommunities(signal), data), {
    // Coming back to the page reads it again. When that fails, what it shows still works.
    failureMessage: "We couldn’t refresh this page.", keepEqual: true,
  });
  const { list: communities, setupOpen, overview } = data;
  const counts = pageCounts(data);
  const waiting = new Map(overview?.map((row) => [row.communityId, row]));
  const named = new Set(communities.map(({ membership }) => membership.displayName)).size > 1;
  const setup = setupOpen && <div className="panel settings-list">
    <ul className="item-rows">
      <li>
        <Link to="/account/setup" aria-labelledby={id + "-setup-title"} aria-describedby={id + "-setup-description"}>
          <span className="item-title" id={id + "-setup-title"}>Finish Account Setup</span>
          <span className="hint" id={id + "-setup-description"}>Usual times, notifications, and account recovery.</span>
          <ChevronIcon />
        </Link>
      </li>
    </ul>
  </div>;
  return (
    <>
      <PageHeader title="Your Communities" headline={<Greeting />} details={<p className="week-summary">
        {communities.length && counts ? <WeekSummary counts={counts} /> : "Choose where you’d like to spend time today."}
      </p>} />
      <div className="stack">
        {setup}
        {communities.length ? <div className="communities-grid">
          <YourWeek week={data.week} retrying={refreshing} onRetry={() => void refresh()} />
          <section aria-labelledby={id + "-list"}>
            <SectionHeading count={{ value: communities.length, label: `${communities.length} ${communities.length === 1 ? "community" : "communities"}` }}>
              <h2 id={id + "-list"}>Your Communities</h2>
            </SectionHeading>
            <ul className="panel item-rows community-rows">
              {communities.map((community) => <CommunityRow key={community.id} community={community} waiting={waiting.get(community.id)} named={named} />)}
            </ul>
            <Link to="/communities/new" className="community-create"><Icon name="plus" />Create a community</Link>
          </section>
        </div> : <EmptyState title="No communities yet" action={<Button asChild><Link to="/communities/new">Create a community</Link></Button>}>
          Create a community, or open an invitation link from someone you know.
        </EmptyState>}
      </div>
    </>
  );
}
