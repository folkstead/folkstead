import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { meetupAnswerSchema, meetupCancellationPreviewSchema, meetupDetailSchema, meetupShareDraftSchema } from "@folkstead/contracts/meetup";
import type { MeetupCancellation, MeetupDetail } from "@folkstead/contracts/meetup";
import { MeetupScope } from "./meetup-scope";
import { Button, InlineError, Notice, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { IconTile } from "@folkstead/ui/icons";
import { api, isNative, NoticeContext, UnsavedContext, UpdateNotice, urls, useLivePage, useLoad, useUnsaved } from "#platform/web";
import type { OnDemand } from "#platform/web";
import { stageChatMeetup } from "#messaging/web/shell";
import { formatMeetupCalendar } from "./meetup-calendar";
import { answerLabels, declineReasonLabels, meetupCompleted, MeetupStatus, MeetupTime, modeLabels } from "./meetup-time";
import { useDeviceCalendar } from "./device-calendar/use-device-calendar";
import { meetupPath, useMeetupResource, useMeetupWrite } from "./resource";
import { UsualTimesReminderLine } from "#usual-times/web";
import { MeetupPhotosPanel } from "./meetup-photos";
import { MeetupFeedbackPanel } from "./meetup-feedback";
import { MeetupWelcomePanel } from "./meetup-welcome";
import type { MeetupMessageAction } from "./meetup-welcome";
import { RsvpControls } from "./rsvp-controls";
import { meetupAncestors } from "./meetup-ancestors";

type Transition = "confirm" | "cancel";

export function MeetupDetails({ community, initial, account, messageAction }: {
  community: Community; initial: MeetupDetail; account: string; messageAction?: OnDemand<MeetupMessageAction> | undefined;
}) {
  const path = meetupPath(community.id, initial.id);
  const namesOn = hasFeature(community, "attendee-names");
  const feedbackOn = hasFeature(community, "meetup-feedback");
  // Sharing leads into Chat, so it goes with Chat.
  const chatOn = hasFeature(community, "chat");
  const resource = useMeetupResource(initial, path, meetupDetailSchema);
  const { data: meetup, unavailable, refresh, refreshing, refreshError, denyAccess } = resource;
  const { report, unsaved } = useLivePage("meetups", resource);
  const [cancelling, setCancelling] = useState<{ version: number; following: boolean }>();
  const [attempt, setAttempt] = useState<{ transition: Transition; version: number; following: boolean }>();
  const action = useMeetupWrite(denyAccess);
  useUnsaved(cancelling !== undefined || action.conflict || action.uncertain, action.pending, report);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const notice = useContext(NoticeContext);
  const router = useRouter();
  const calendarHint = useId();
  const [galleryRefresh, setGalleryRefresh] = useState(0);
  const [expiredStart, setExpiredStart] = useState<number>();
  const [answeredRsvps, setAnsweredRsvps] = useState(0);
  const phone = useDeviceCalendar(account, community, meetup, unavailable, refresh);
  const params = { slug: community.slug, meetupId: meetup.id };
  const writeBlocked = action.pending || refreshing || !!refreshError;
  const start = Date.parse(meetup.startAt);
  const upcoming = expiredStart !== start && start > Date.now();
  const reviewingFollowing = cancelling?.following === true && meetup.canCancelFollowing === true;
  const preview = useLoad((signal) => api(path + "/cancel-preview", meetupCancellationPreviewSchema, { signal }), {
    key: reviewingFollowing ? path : "", revision: meetup.version, enabled: reviewingFollowing, refreshOnFocus: true,
  });
  const reviewed = preview.state.status === "ready" && !preview.reloading && preview.state.data.expectedVersion === cancelling?.version
    ? preview.state.data : undefined;
  // A blob download does nothing in the native WebView; adding to the phone's calendar replaces it there.
  const showCalendar = !isNative && meetup.status === "confirmed" && upcoming;
  const showPhoneAdd = isNative && !phone.linked && meetup.status === "confirmed" && upcoming;
  const showPhoneLinked = isNative && phone.linked && meetup.status !== "cancelled" && upcoming;
  const phoneAdding = phone.state === "adding";
  const calendarBlocked = writeBlocked || action.conflict || action.uncertain;
  const version = attempt?.version;
  const stale = version !== undefined && version !== meetup.version;
  const cancellationStale = cancelling !== undefined && cancelling.version !== meetup.version;
  const reasons = meetup.declineReasons;
  const showReasons = reasons !== null && meetup.counts.no > 0;
  const timeLeads = reasons !== null && reasons.time > reasons.place && reasons.time > reasons.notThisTime;
  const joinUrl = /^https:\/\//i.test(meetup.meetingUrl) && meetup.canJoin ? meetup.meetingUrl : undefined;
  const startDate = new Date(meetup.startAt);
  const heroMonth = new Intl.DateTimeFormat(undefined, { month: "short" }).format(startDate);
  const heroDay = new Intl.DateTimeFormat(undefined, { day: "numeric" }).format(startDate);
  const responseTotal = meetup.counts.yes + meetup.counts.maybe + meetup.counts.no + (meetup.awaitingReplyCount ?? 0);

  useEffect(() => {
    // Moving to a series date's saved address starts the page over, so a draft keeps this one until its save moves on.
    if (meetup.id === initial.id || unsaved()) return;
    void router.navigate({ to: "/c/$slug/meetups/$meetupId", params: { slug: community.slug, meetupId: meetup.id }, replace: true });
  }, [community.slug, initial.id, meetup.id, router, unsaved]);

  useEffect(() => {
    if (meetup.status !== "confirmed" || start <= Date.now()) return;
    let timer: number;
    function scheduleExpiry() {
      const remaining = start - Date.now();
      if (remaining <= 0) setExpiredStart(start);
      else timer = window.setTimeout(scheduleExpiry, Math.min(remaining, 2_147_483_647));
    }
    scheduleExpiry();
    return () => window.clearTimeout(timer);
  }, [meetup.status, start]);

  function downloadCalendar() {
    if (!showCalendar || calendarBlocked || start <= Date.now()) return;
    const location = router.buildLocation({ to: "/c/$slug/meetups/$meetupId", params });
    const url = new URL(urls.share(location.href));
    const file = new Blob([formatMeetupCalendar(meetup, url)], { type: "text/calendar;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = "meetup.ics";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1_000);
  }

  async function showSavedDate(id: string) {
    if (id === initial.id) await refresh();
    else await router.navigate({ to: "/c/$slug/meetups/$meetupId", params: { slug: community.slug, meetupId: id }, replace: true });
  }

  function change(transition: Transition, input: MeetupCancellation) {
    if (writeBlocked) return;
    const following = "scope" in input;
    setAttempt({ transition, version: input.expectedVersion, following });
    void action.write(path + "/" + transition, "POST", input, async (id) => {
      setAttempt(undefined);
      setCancelling(undefined);
      notice(transition === "confirm" ? "Meetup confirmed." : following ? "Meetups cancelled." : "Meetup cancelled.");
      await showSavedDate(id);
    }, async () => {
      setAttempt(undefined);
      setCancelling(undefined);
      await refresh();
    });
  }

  if (unavailable) return <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>;
  return (
    <UnsavedContext.Provider value={report}>
      <div className="page-toolbar">
        <Button ref={refreshButton} variant="quiet" pending={refreshing} onClick={() => { void refresh(); setGalleryRefresh((current) => current + 1); }}>Refresh</Button>
      </div>
      <InlineError className="meetup-page-error">{refreshError}</InlineError>
      <section className="panel meetup-hero" aria-label="Meetup summary">
        <div className="meetup-hero-main">
          <div className="calendar-tile calendar-tile--lg" aria-hidden="true">
            <span className="calendar-tile-month">{heroMonth}</span>
            <span className="calendar-tile-day">{heroDay}</span>
          </div>
          <div className="meetup-hero-content stack-tight">
            <MeetupStatus meetup={meetup} />
            <PageHeader eyebrow={community.name} title={meetup.title} ancestors={meetupAncestors(community.slug)} />
            <div className="meetup-hero-meta">
              <MeetupTime meetup={meetup} />
              <p className="meta">{meetup.organizerDisplayName ? "Organized by " + meetup.organizerDisplayName : "Organizer unavailable"}</p>
            </div>
          </div>
        </div>
      </section>
      <div className="layout meetup-detail-layout">
        <section className="panel stack meetup-info" aria-label="Meetup details">
          {(meetup.location || meetup.meetingUrl || meetup.arrivalNote) && <dl className="meetup-facts">
            {meetup.location && <div><dt><IconTile name="map-pin" size="sm" />Location</dt><dd className="reading-text">{meetup.location}</dd></div>}
            {meetup.arrivalNote && <div><dt><IconTile name="compass" size="sm" />Arrival note</dt><dd className="reading-text">{meetup.arrivalNote}</dd></div>}
            {meetup.meetingUrl && <div>
              <dt><IconTile name="link" size="sm" />Meeting URL</dt>
              <dd className="reading-text">{meetup.meetingUrl}</dd>
              {joinUrl && <dd>
                {refreshing || refreshError ? <Button disabled>Join online</Button>
                  : <Button asChild><a href={joinUrl} target="_blank" rel="noreferrer">Join online</a></Button>}
              </dd>}
            </div>}
          </dl>}
          {meetup.description && <p className="reading-text meetup-description">{meetup.description}</p>}
          {meetup.sourceIdea && <p className="hint">From Activity Ideas{" · "}
            <Link to="/c/$slug/meetups/ideas/$ideaId" params={{ slug: community.slug, ideaId: meetup.sourceIdea.id }}>{meetup.sourceIdea.title}</Link>
          </p>}
          <div className="stack-tight">
            <div className="row">
              {chatOn && <Button type="button" variant="secondary" disabled={writeBlocked} onClick={() => {
                stageChatMeetup(community.id, meetupShareDraftSchema.parse(meetup));
                void router.navigate({ to: "/c/$slug/chat", params: { slug: community.slug } });
              }}>Share in Community Chat</Button>}
              {meetup.seriesId && <Button asChild variant="secondary"><Link to="/c/$slug/meetups/series/$seriesId"
                params={{ slug: community.slug, seriesId: meetup.seriesId }}>View series dates</Link></Button>}
              {meetupCompleted(meetup) && <Button asChild variant="secondary"><Link to="/c/$slug/meetups/new" params={{ slug: community.slug }}
                search={{ from: meetup.id }}>Meet again</Link></Button>}
              {showCalendar && <Button type="button" variant="secondary" aria-describedby={calendarHint} disabled={calendarBlocked}
                onClick={downloadCalendar}>Download calendar file</Button>}
              {showPhoneAdd && <Button type="button" variant="secondary" ref={phone.addButton} aria-describedby={calendarHint} pending={phoneAdding}
                disabled={calendarBlocked} onClick={phone.start}>Add to phone calendar</Button>}
            </div>
            {showCalendar && <p className="hint" id={calendarHint}>This is a copy. If the meetup changes, update or remove it in your calendar.</p>}
            {showPhoneAdd && <p className="hint" id={calendarHint}>Adds this meetup to your phone’s calendar. Folkstead updates the event when you open the app.</p>}
            {showPhoneAdd && phone.state === "explaining" && <Notice label="Calendar access">
              <p>Folkstead needs access to your calendar to add this meetup, and to update or remove the event if the meetup changes. It only changes events it added.</p>
              <div className="row">
                <Button type="button" variant="secondary" ref={phone.continueButton} disabled={calendarBlocked} onClick={phone.continueAdd}>Continue</Button>
                <Button type="button" variant="secondary" onClick={phone.dismiss}>Not now</Button>
              </div>
            </Notice>}
            {showPhoneAdd && phone.state === "denied" && <InlineError>Folkstead can’t add this meetup without calendar access. Try again, or allow calendar access for Folkstead in your phone’s settings.</InlineError>}
            {showPhoneAdd && phone.state === "failed" && <InlineError>We couldn’t add this meetup to your phone’s calendar. Try again.</InlineError>}
            {showPhoneLinked && <>
              <p>In your phone’s calendar.</p>
              <p className="hint">Folkstead updates the event when you open the app. If you delete it in your calendar, it won’t be added back.</p>
            </>}
            {meetupCompleted(meetup) && <p className="hint">Start a new proposal with the same details and a new date.</p>}
          </div>
          <p className="hint">Meetup details are visible to members of {community.name}.</p>
          {(meetup.canEdit || meetup.canConfirm || meetup.canCancel || cancelling || action.uncertain || action.conflict) && (
            <div className="stack meetup-section" aria-busy={action.pending}>
              <div className="row">
                {meetup.canEdit && <Button asChild variant="secondary"><Link to="/c/$slug/meetups/$meetupId/edit" params={params}>Edit meetup</Link></Button>}
                {meetup.canConfirm && <Button type="button" disabled={writeBlocked || action.conflict || action.uncertain || !!cancelling}
                  onClick={() => change("confirm", { expectedVersion: meetup.version })}>Confirm meetup</Button>}
                {meetup.canCancel && <Button type="button" variant="danger" disabled={writeBlocked || action.conflict || action.uncertain || !!cancelling}
                  onClick={() => setCancelling({ version: meetup.version, following: false })}>Cancel meetup</Button>}
              </div>
              {cancelling && <Notice tone="danger">
                {meetup.canCancelFollowing && <MeetupScope action="cancel" following={cancelling.following}
                  disabled={action.pending || action.uncertain} onChange={(following) => setCancelling({ ...cancelling, following })} />}
                {cancelling.following ? <>
                  <p>Cancel the affected dates and stop the series from repeating from this date in its original schedule. Members can still open dates that were saved.</p>
                  {reviewed && <details className="stack-tight">
                    <summary>Review affected dates</summary>
                    <ul className="stack-tight">{reviewed.dates.map((date) => <li key={date.id}><MeetupTime meetup={date} /></li>)}</ul>
                  </details>}
                  {preview.state.status === "error" && <div className="stack-tight">
                    <InlineError>We couldn’t load the affected dates.</InlineError>
                    <div><Button type="button" variant="secondary" disabled={preview.reloading} onClick={preview.reload}>Try again</Button></div>
                  </div>}
                </> : <p>Cancel this meetup? Members can still see it, and RSVPs and online joining will close.</p>}
                {cancellationStale && <p className="hint">Review the updated meetup. Choose Cancel meetup again if you still want to cancel.</p>}
                <div className="row">
                  <Button type="button" variant="danger" pending={action.pending || (reviewingFollowing && (preview.state.status === "loading" || preview.reloading))}
                    disabled={writeBlocked || !meetup.canCancel || cancellationStale || action.conflict || action.uncertain || (cancelling.following && !reviewed)}
                    onClick={() => {
                      if (!cancelling.following) change("cancel", { expectedVersion: cancelling.version });
                      else if (reviewed) change("cancel", { scope: "future", expectedVersion: cancelling.version, revision: reviewed.revision });
                    }}>{cancelling.following ? "Cancel dates and stop repeating" : "Yes, cancel meetup"}</Button>
                  <Button type="button" variant="secondary" disabled={action.pending} onClick={() => setCancelling(undefined)}>Keep meetup</Button>
                </div>
              </Notice>}
              <InlineError>{action.status.message}</InlineError>
              {action.conflict && (stale || attempt?.following) && <div><Button type="button" variant="secondary" disabled={writeBlocked} onClick={() => {
                setCancelling(undefined);
                setAttempt(undefined);
                action.acknowledge();
              }}>I reviewed the latest meetup</Button></div>}
              {action.uncertain && attempt && <div className="stack-tight">
                <p className="hint">The change may have gone through. Retry this action to check.</p>
                <div><Button type="button" variant="secondary" disabled={writeBlocked}
                  onClick={() => void action.retry()}>Retry {attempt.transition === "confirm" ? "confirmation" : "cancellation"}</Button></div>
              </div>}
            </div>
          )}
        </section>
        <section className="panel panel--accent-top stack meetup-info meetup-rsvp-panel" aria-label="Attendance and RSVP">
          <RsvpControls meetup={meetup} slug={community.slug} namesOn={namesOn} path={path} refreshing={refreshing} refresh={refresh} refreshError={refreshError} denyAccess={denyAccess}
            onSaved={showSavedDate} onAnswered={() => setAnsweredRsvps((count) => count + 1)} />
          <UsualTimesReminderLine check={answeredRsvps} />
          <div className="stack-tight meetup-attendance-block">
            <SectionHeading><h2>Attendance</h2></SectionHeading>
            {responseTotal > 0 && <div className="meetup-ratio-bar" aria-hidden="true">
              {meetup.counts.yes > 0 && <span className="meetup-ratio-yes" style={{ width: `${(meetup.counts.yes / responseTotal) * 100}%` }} />}
              {meetup.counts.maybe > 0 && <span className="meetup-ratio-maybe" style={{ width: `${(meetup.counts.maybe / responseTotal) * 100}%` }} />}
              {meetup.counts.no > 0 && <span className="meetup-ratio-no" style={{ width: `${(meetup.counts.no / responseTotal) * 100}%` }} />}
            </div>}
            <dl className="meetup-counts">
              {meetupAnswerSchema.options.map((answer) => (
                <div key={answer} data-answer={answer}><dt>{answerLabels[answer]}</dt><dd>{meetup.counts[answer]}</dd></div>
              ))}
            </dl>
            {meetup.awaitingReplyCount !== null && <p className="hint">Awaiting replies: {meetup.awaitingReplyCount}</p>}
            {reasons && showReasons && <div className="decline-totals">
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
                <Button asChild variant="secondary"><Link to="/c/$slug/meetups/$meetupId/edit" params={params}>Change the time</Link></Button>
              </div>}
            </div>}
            {namesOn && meetup.attendees.length > 0 && <ul className="meetup-attendees">{meetup.attendees.map((person, index) => (
              <li key={index}>{person.displayName} <span className="hint">· {answerLabels[person.answer]} · {modeLabels[person.participationMode]}</span></li>
            ))}</ul>}
          </div>
        </section>
        {meetup.welcome && <MeetupWelcomePanel key={meetup.proposalRevision} welcome={meetup.welcome} community={community}
          proposalRevision={meetup.proposalRevision} expiresAt={start + meetup.durationMinutes * 60_000}
          arrivalNoteAvailable={meetup.status === "confirmed" && meetup.mode !== "online" && !!meetup.arrivalNote}
          path={path} refreshing={refreshing} refresh={refresh} refreshError={refreshError} denyAccess={denyAccess}
          messageAction={hasFeature(community, "direct-messages") ? messageAction : undefined} />}
        {feedbackOn && meetup.feedback && <MeetupFeedbackPanel feedback={meetup.feedback} meetup={meetup} path={path} refreshing={refreshing} refresh={refresh}
          refreshError={refreshError} denyAccess={denyAccess} />}
        {hasFeature(community, "meetup-photos") && meetup.status === "confirmed" && <MeetupPhotosPanel
          key={community.id + "/" + meetup.id} community={community} meetup={meetup} upcoming={upcoming} refreshRevision={galleryRefresh} />}
      </div>
      <UpdateNotice message="This meetup was updated." resource={resource} focusAfter={refreshButton} />
    </UnsavedContext.Provider>
  );
}
