import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import { meetupPageSchema } from "@folkstead/contracts/meetup";
import { Button, InlineError, Spinner } from "@folkstead/ui/controls";
import { accessDenied, api, communityPath, formatNearStart, NearTime, useLoad } from "#platform/web";
import type { EditorActions } from "./setup-editors";

/**
 * The owner's first Meetup. It opens Meetups' own form, where Repeat is chosen, and reads what the server saved, so
 * coming back never proposes a second one.
 */
export function PlanFirstMeetup({ community, actions, onAccessDenied }: {
  community: Community;
  actions: (state: EditorActions) => ReactNode;
  onAccessDenied: () => Promise<void>;
}) {
  const upcoming = useLoad(async (signal) => {
    try {
      return await api(communityPath(community.id) + "/meetups?view=upcoming", meetupPageSchema, { signal, cache: "no-store" });
    } catch (error) {
      // Meetups turned off, a lost membership or an ended session: reading the page again drops the step or leaves it.
      if (accessDenied(error) && !signal.aborted) await onAccessDenied();
      throw error;
    }
  }, { key: community.id });
  const meetup = upcoming.data?.items.find(({ status }) => status !== "cancelled");

  if (!upcoming.data) return <>
    {upcoming.state.status === "error" ? <div className="stack-tight">
      <InlineError>We couldn’t check your meetups.</InlineError>
      <div><Button type="button" variant="secondary" onClick={upcoming.reload}>Try again</Button></div>
    </div> : <div className="panel"><Spinner label="Checking your meetups" /></div>}
    {actions({ waitingForEditor: true })}
  </>;

  if (meetup) return <>
    <section className="panel stack-tight wrap-anywhere" aria-label="Your first meetup">
      <p><strong>{meetup.title}</strong></p>
      <p className="hint"><NearTime at={meetup.startAt} format={formatNearStart} />{meetup.seriesId ? " · Repeats" : ""}</p>
    </section>
    {actions({ ready: "primary" })}
  </>;

  return <>
    <p>Pick a date and time. To meet every week, set <strong>Repeat</strong> to Weekly.</p>
    <p className="hint">Your community description doesn’t schedule anything.</p>
    {actions({ primary: <Button asChild>
      <Link to="/c/$slug/meetups/new" params={{ slug: community.slug }} state={{ setupReturn: { slug: community.slug } }}>Plan your first meetup</Link>
    </Button> })}
  </>;
}
