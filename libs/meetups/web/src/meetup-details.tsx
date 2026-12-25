import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { meetupCancellationPreviewSchema, meetupDetailSchema, meetupShareDraftSchema } from "@folkstead/contracts/meetup";
import type { MeetupCancellation, MeetupDetail } from "@folkstead/contracts/meetup";
import { MeetupScope } from "./meetup-scope";
import { Button, InlineError, Notice, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { usePhone } from "@folkstead/ui/media-query";
import type { PageAction } from "@folkstead/ui/page-title";
import { Tray } from "@folkstead/ui/tray";
import { api, CommunityMark, communityLogo, isNative, NoticeContext, PageUnavailable, UnsavedContext, UpdateNotice, urls, useLivePage, useLoad, useUnsaved } from "#platform/web";
import type { OnDemand } from "#platform/web";
import { stageChatMeetup } from "#messaging/web/shell";
import { formatMeetupCalendar } from "./meetup-calendar";
import { MeetupFacts } from "./meetup-facts";
import { meetupCompleted, MeetupStatusChips, MeetupTime } from "./meetup-time";
import { useDeviceCalendar } from "./device-calendar/use-device-calendar";
import { meetupPath, useMeetupResource, useMeetupWrite } from "./resource";
import { UsualTimesReminderLine } from "#usual-times/web";
import { MeetupPhotosPanel } from "./meetup-photos";
import { MeetupFeedbackPanel } from "./meetup-feedback";
import { MeetupWelcomePanel } from "./meetup-welcome";
import type { MeetupMessageAction } from "./meetup-welcome";
import { ReplyControl } from "./reply-control";
import { MeetupDetailChangeNotice } from "./meetup-change-notice";
import { DeclineTotals, WhoSaidNo, WhosComing } from "./whos-coming";
import { MaybeTimeReason, TimeSuggestionForm, TimeSuggestionPanel } from "./meetup-time-suggestion";
import { meetupAncestors } from "./meetup-ancestors";

type Transition = "confirm" | "cancel";

export function MeetupDetails({ community, initial, account, messageAction, onMoved }: {
  community: Community; initial: MeetupDetail; account: string; messageAction?: OnDemand<MeetupMessageAction> | undefined;
  /** Called just before the page goes to the address a series date got when it was saved. */
  onMoved?: ((id: string) => void) | undefined;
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
  const [attempt, setAttempt] = useState<{ transition: Transition; version: number; following: boolean; inPills: boolean }>();
  const action = useMeetupWrite(denyAccess);
  useUnsaved(cancelling !== undefined || action.conflict || action.uncertain, action.pending, report);
  const refreshButton = useRef<HTMLButtonElement | null>(null);
  const cancelButton = useRef<HTMLButtonElement | null>(null);
  const header = useRef<HTMLDivElement>(null);
  const review = useRef<HTMLDivElement>(null);
  const kept = useRef<"button" | "heading">();
  const closedLine = useRef<HTMLParagraphElement>(null);
  const onPhone = usePhone();
  // A reply was turned down because the Meetup had closed.
  const [closed, setClosed] = useState(false);
  // One change at a time: each may give a series date its own address, and the page must not move under the other.
  const [replying, setReplying] = useState(false);
  const [moving, setMoving] = useState(false);
  const notice = useContext(NoticeContext);
  const router = useRouter();
  const calendarHint = useId();
  const [galleryRefresh, setGalleryRefresh] = useState(0);
  const [expiredStart, setExpiredStart] = useState<number>();
  const [answeredRsvps, setAnsweredRsvps] = useState(0);
  // The step a member writes a time suggestion on, in place of the page.
  const [suggesting, setSuggesting] = useState(false);
  const suggestButton = useRef<HTMLButtonElement>(null);
  // The step closed or a suggestion was withdrawn, so the control that had focus may be gone.
  const [returning, setReturning] = useState(false);
  const [timeReason, setTimeReason] = useState(false);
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
  const joinUrl = /^https:\/\//i.test(meetup.meetingUrl) && meetup.canJoin ? meetup.meetingUrl : undefined;
  const startDate = new Date(meetup.startAt);
  const heroMonth = new Intl.DateTimeFormat(undefined, { month: "short" }).format(startDate);
  const heroDay = new Intl.DateTimeFormat(undefined, { day: "numeric" }).format(startDate);
  const reviewing = cancelling !== undefined;
  const confirming = attempt?.transition === "confirm" && (action.pending || action.conflict || action.uncertain || action.status.message !== "");
  const unresolved = confirming && (action.pending || action.uncertain);
  // The Meetup takes no confirmation any more, which leaves the member a message and nothing to decide.
  const confirmRefused = confirming && !unresolved && !meetup.canConfirm;
  const inPills = meetup.canConfirm ? meetup.canRsvp : attempt?.inPills === true;
  const confirmTray = !meetup.canRsvp && (meetup.canConfirm || (unresolved && !inPills));
  const hosting = meetup.viewerIsOrganizer && !meetup.seriesId && meetup.canReschedule;

  const move = async (id: string) => {
    setMoving(true);
    onMoved?.(id);
    // It settles once the page it led to is shown, even when that is this address again.
    await router.navigate({ to: "/c/$slug/meetups/$meetupId", params: { slug: community.slug, meetupId: id }, replace: true });
    setMoving(false);
  };
  const latestMove = useRef(move);
  useEffect(() => { latestMove.current = move; });

  useEffect(() => {
    if (!returning) return;
    setReturning(false);
    // A refresh can hold the button disabled, and a disabled button takes no focus.
    const button = suggestButton.current;
    (button && !button.disabled ? button : header.current?.querySelector("h1"))?.focus({ preventScroll: true });
  }, [returning]);

  // The reason belongs to the Maybe it was chosen under, and a later Maybe starts without it.
  useEffect(() => {
    if (meetup.ownRsvp.answer !== "maybe") setTimeReason(false);
  }, [meetup.ownRsvp.answer]);

  useEffect(() => {
    // A write in flight or a draft keeps the address it began at, and moves on itself once it is saved.
    if (meetup.id === initial.id || unsaved()) return;
    void latestMove.current(meetup.id);
  }, [initial.id, meetup.id, unsaved]);

  useEffect(() => {
    const node = review.current;
    if (!reviewing || !node) {
      // Only now is the button that opened the review enabled again, if the Meetup can still be cancelled.
      if (kept.current === "button") cancelButton.current?.focus({ preventScroll: true });
      else if (kept.current) header.current?.querySelector("h1")?.focus();
      kept.current = undefined;
      return;
    }
    node.scrollIntoView({ block: "start" });
    node.querySelector<HTMLElement>("input, button:not(:disabled)")?.focus({ preventScroll: true });
  }, [reviewing]);

  useEffect(() => {
    // The button that had the focus is gone.
    if (confirmRefused && (document.activeElement === null || document.activeElement === document.body)) header.current?.querySelector("h1")?.focus();
  }, [confirmRefused]);

  useEffect(() => {
    if (closed) closedLine.current?.focus();
  }, [closed]);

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
    else await move(id);
  }

  function keepMeetup() {
    kept.current = meetup.canCancel ? "button" : "heading";
    setCancelling(undefined);
    if (attempt?.transition !== "cancel") return;
    setAttempt(undefined);
    action.acknowledge();
  }

  function change(transition: Transition, input: MeetupCancellation) {
    if (writeBlocked || replying || moving) return;
    const following = "scope" in input;
    setAttempt({ transition, version: input.expectedVersion, following, inPills: meetup.canRsvp });
    void action.write(path + "/" + transition, "POST", input, async (id) => {
      setAttempt(undefined);
      setCancelling(undefined);
      notice(transition === "confirm" ? "Meetup confirmed." : following ? "Meetups cancelled." : "Meetup cancelled.");
      await showSavedDate(id);
      header.current?.querySelector("h1")?.focus();
    }, refresh);
  }

  const actions: PageAction[] = [{
    label: "Refresh", icon: "refresh", variant: "quiet", pending: refreshing, controlRef: refreshButton,
    onSelect: () => {
      if (confirmRefused) {
        setAttempt(undefined);
        action.acknowledge();
      }
      void refresh();
      setGalleryRefresh((current) => current + 1);
    },
  }];
  if (meetup.canEdit) actions.push({ label: "Edit meetup", icon: "pencil", link: <Link to="/c/$slug/meetups/$meetupId/edit" params={params} /> });
  if (meetup.canCancel || reviewing) actions.push({
    label: "Cancel meetup", icon: "block", variant: "danger", expanded: reviewing, controlRef: cancelButton,
    disabled: reviewing || !meetup.canCancel || writeBlocked || action.conflict || action.uncertain,
    onSelect: () => {
      // What is left of a finished confirmation gives way to the review.
      setAttempt(undefined);
      action.acknowledge();
      setCancelling({ version: meetup.version, following: false });
    },
  });

  /** What became of the last Confirm or Cancel, beside the button that sent it. */
  const outcome = <>
    <InlineError>{action.status.message}</InlineError>
    {action.conflict && (stale || attempt?.following) && <div><Button type="button" variant="secondary" disabled={writeBlocked} onClick={() => {
      if (reviewing) keepMeetup();
      setAttempt(undefined);
      action.acknowledge();
    }}>I reviewed the latest meetup</Button></div>}
    {action.uncertain && attempt && <div className="stack-tight">
      <p className="hint">The change may have gone through. Retry this action to check.</p>
      <div><Button type="button" variant="secondary" disabled={writeBlocked || replying || moving}
        onClick={() => void action.retry()}>Retry {attempt.transition === "confirm" ? "confirmation" : "cancellation"}</Button></div>
    </div>}
  </>;
  const confirmButton = meetup.canConfirm && <Button type="button" pending={action.pending && attempt?.transition === "confirm"}
    disabled={writeBlocked || replying || moving || action.conflict || action.uncertain || reviewing}
    onClick={() => change("confirm", { expectedVersion: meetup.version })}>Confirm meetup</Button>;
  const about = (meetup.description || meetup.sourceIdea) && <section aria-label="About this meetup">
    <SectionHeading><h2>About This Meetup</h2></SectionHeading>
    <div className="stack-tight">
      {meetup.description && <p className="reading-text">{meetup.description}</p>}
      {meetup.sourceIdea && <p className="hint">From Activity Ideas{" · "}
        <Link to="/c/$slug/meetups/ideas/$ideaId" params={{ slug: community.slug, ideaId: meetup.sourceIdea.id }}>{meetup.sourceIdea.title}</Link>
      </p>}
    </div>
  </section>;

  if (unavailable) return <PageUnavailable />;
  const suggestions = meetup.timeSuggestions;
  const suggestionProps = { meetup, path, refreshing, refresh, refreshError, denyAccess, onSaved: showSavedDate };
  const closeSuggestion = () => {
    setSuggesting(false);
    setReturning(true);
  };
  // The Meetup stopped taking suggestions while the member was writing one.
  if (suggesting && suggestions?.role !== "member") closeSuggestion();
  if (suggesting && suggestions?.role === "member") return (
    <UnsavedContext.Provider value={report}>
      <InlineError className="meetup-page-error">{refreshError}</InlineError>
      <TimeSuggestionForm community={community} own={suggestions} resource={resource} onClose={closeSuggestion} {...suggestionProps} />
    </UnsavedContext.Provider>
  );
  return (
    <UnsavedContext.Provider value={report}>
      <div className="meetup-masthead" ref={header}>
        <PageHeader eyebrow={community.name} title={meetup.title} ancestors={meetupAncestors(community.slug)} actions={actions}
          lead={<div className="calendar-tile calendar-tile--lg" aria-hidden="true">
            <span className="calendar-tile-month">{heroMonth}</span>
            <span className="calendar-tile-day">{heroDay}</span>
          </div>}
          status={<MeetupStatusChips meetup={meetup} />}
          details={<p className="meetup-community"><CommunityMark name={community.name} logo={communityLogo(community)} /><span>{community.name}</span></p>} />
      </div>
      {cancelling && <div ref={review} className="meetup-cancel-review"><Notice tone="danger" role="group" aria-label="Cancel meetup" aria-busy={action.pending}>
        {meetup.canCancel ? <>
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
        </> : <p>This meetup can no longer be cancelled.</p>}
        {outcome}
        <div className="row">
          {meetup.canCancel && <Button type="button" variant="danger" pending={action.pending || (reviewingFollowing && (preview.state.status === "loading" || preview.reloading))}
            disabled={writeBlocked || replying || moving || cancellationStale || action.conflict || action.uncertain || (cancelling.following && !reviewed)}
            onClick={() => {
              if (!cancelling.following) change("cancel", { expectedVersion: cancelling.version });
              else if (reviewed) change("cancel", { scope: "future", expectedVersion: cancelling.version, revision: reviewed.revision });
            }}>{cancelling.following ? "Cancel dates and stop repeating" : "Yes, cancel meetup"}</Button>}
          <Button type="button" variant="secondary" disabled={action.pending || action.uncertain} onClick={keepMeetup}>{meetup.canCancel ? "Keep meetup" : "Close"}</Button>
        </div>
      </Notice></div>}
      <InlineError className="meetup-page-error">{refreshError}</InlineError>
      <div className="layout meetup-detail-layout">
        <MeetupFacts meetup={meetup} joinUrl={joinUrl} busy={refreshing || !!refreshError} />
        <div className="stack meetup-aside">
          {meetup.ownChangeNotice && <MeetupDetailChangeNotice notice={meetup.ownChangeNotice} answer={meetup.ownRsvp.answer} />}
          {meetup.canRsvp ? <Tray label="Your reply">
            <ReplyControl meetup={meetup} community={community} namesOn={namesOn} held={action.pending || moving} onBusy={setReplying}
              onDenied={denyAccess} onClosed={() => setClosed(true)}
              maybeNote={suggestions?.role === "member" && !suggestions.suggestion && suggestions.canWrite
                && <MaybeTimeReason pressed={timeReason} onToggle={() => setTimeReason(!timeReason)} />}
              onAnswered={() => setAnsweredRsvps((count) => count + 1)} onRead={(detail) => {
                resource.replace(() => detail);
                if (detail.id !== initial.id) void move(detail.id);
              }} />
          </Tray> : confirmTray || hosting ? <Tray label={confirmTray ? "Confirm meetup" : "Your reply"}>
            <div className="stack-tight" aria-busy={action.pending}>
              {hosting && <p className="item-title">You’re hosting</p>}
              {confirmTray && confirming && !inPills && outcome}
              {confirmTray && confirmButton}
            </div>
          </Tray> : closed && <p className="hint" tabIndex={-1} ref={closedLine}>This meetup no longer takes replies.</p>}
          {confirming && !inPills && !confirmTray && <div className="stack-tight">{outcome}</div>}
          <UsualTimesReminderLine check={answeredRsvps} />
          {suggestions && <TimeSuggestionPanel suggestions={suggestions} slug={community.slug} timeReason={timeReason}
            suggestButton={suggestButton} onWithdrawn={() => setReturning(true)}
            onSuggest={() => { setSuggesting(true); window.scrollTo(0, 0); }} {...suggestionProps} />}
          {onPhone && about}
          <WhosComing meetup={meetup} namesOn={namesOn} />
          <WhoSaidNo meetup={meetup} />
          <DeclineTotals meetup={meetup} slug={community.slug} />
        </div>
        <div className="stack meetup-more">
          {!onPhone && about}
          <div className="stack-tight">
            <div className="row meetup-pills">
              {meetup.canRsvp && confirmButton}
              {chatOn && <Button type="button" variant="secondary" disabled={writeBlocked} onClick={() => {
                stageChatMeetup(community.id, meetupShareDraftSchema.parse(meetup));
                void router.navigate({ to: "/c/$slug/chat", params: { slug: community.slug } });
              }}><Icon name="chat" size={18} />Share in Community Chat</Button>}
              {meetup.seriesId && <Button asChild variant="secondary"><Link to="/c/$slug/meetups/series/$seriesId"
                params={{ slug: community.slug, seriesId: meetup.seriesId }}><Icon name="list" size={18} />View series dates</Link></Button>}
              {meetupCompleted(meetup) && <Button asChild variant="secondary"><Link to="/c/$slug/meetups/new" params={{ slug: community.slug }}
                search={{ from: meetup.id }}><Icon name="plus" size={18} />Meet again</Link></Button>}
              {showCalendar && <Button type="button" variant="secondary" aria-describedby={calendarHint} disabled={calendarBlocked}
                onClick={downloadCalendar}><Icon name="calendar" size={18} />Download calendar file</Button>}
              {showPhoneAdd && <Button type="button" variant="secondary" ref={phone.addButton} aria-describedby={calendarHint} pending={phoneAdding}
                disabled={calendarBlocked} onClick={phone.start}><Icon name="calendar" size={18} />Add to phone calendar</Button>}
            </div>
            {confirming && inPills && <div className="stack-tight">{outcome}</div>}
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
          <p className="hint meetup-audience">Visible to members of {community.name}.</p>
        </div>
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
