import { Link } from "@tanstack/react-router";
import type { Community } from "../../../../../libs/contracts/src/community";
import { meetupPageSchema } from "../../../../../libs/contracts/src/meetup";
import type { MeetupSummary } from "../../../../../libs/contracts/src/meetup";
import { Button } from "../../../../../libs/ui/src/controls";
import { api } from "../../api";
import { Intro } from "../../routes/communities";
import { useAction, useOlderPages } from "../../state";
import { MeetupStatus, MeetupTime } from "./meetup-time";
import { meetupAccessDenied, meetupListPath, useMeetupResource } from "./resource";
import type { MeetupPage, MeetupView } from "./resource";

function MeetupCard({ meetup, slug }: { meetup: MeetupSummary; slug: string }) {
  return (
    <article className="panel post meetup-card">
      <MeetupStatus meetup={meetup} />
      <h2><Link to="/c/$slug/meetups/$meetupId" params={{ slug, meetupId: meetup.id }}>{meetup.title}</Link></h2>
      <MeetupTime meetup={meetup} />
      <p className="hint">{meetup.organizerDisplayName ? "Organized by " + meetup.organizerDisplayName : "Organizer unavailable"}</p>
    </article>
  );
}

export function MeetupList({ community, initial, view }: { community: Community; initial: MeetupPage; view: MeetupView }) {
  const resource = useMeetupResource(initial, meetupListPath(community.id, view), meetupPageSchema);
  const page = useOlderPages(resource.data);
  const more = useAction();
  const params = { slug: community.slug };
  if (resource.unavailable) return <Intro title="This page is unavailable." />;
  return (
    <>
      <div className="row spread meetup-header">
        <Intro title="Make time together.">Meetups in {community.name}</Intro>
        <Button asChild><Link to="/c/$slug/meetups/new" params={params}>Propose a meetup</Link></Button>
      </div>
      <div className="stack">
        <div className="row spread">
          <nav className="row meetup-views" aria-label="Meetup views">
            <Link to="/c/$slug/meetups" params={params} search={{ view: "upcoming" }} aria-current={view === "upcoming" ? "page" : undefined}>Upcoming</Link>
            <Link to="/c/$slug/meetups" params={params} search={{ view: "past" }} aria-current={view === "past" ? "page" : undefined}>Past</Link>
          </nav>
          <Button variant="secondary" disabled={resource.refreshing} aria-busy={resource.refreshing} onClick={() => void resource.refresh()}>Refresh</Button>
        </div>
        {resource.refreshError && <p className="error" role="alert">{resource.refreshError}</p>}
        {page.reset && <p className="hint" role="status">Showing the latest meetups.</p>}
        {page.items.length
          ? page.items.map((meetup) => <MeetupCard key={meetup.id} meetup={meetup} slug={community.slug} />)
          : <section className="empty"><h2>{view === "upcoming" ? "No upcoming meetups" : "No past meetups"}</h2>
            {view === "upcoming" && <p className="hint">Propose a time to get together with your community.</p>}
          </section>}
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
