import { Link } from "@tanstack/react-router";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import type { Community } from "@folkstead/contracts/community";
import { meetupTimeOptions, meetupWallTime, saveMeetupTimeSuggestionSchema } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupTimeSuggestion } from "@folkstead/contracts/meetup";
import { Button, Field, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { Sheet } from "@folkstead/ui/sheet";
import { Tray } from "@folkstead/ui/tray";
import {
  knowsTimeZone, localZone, NoticeContext, sameTimeZone, timeZoneCity, UpdateNotice, usableTimeZone, useNow, useUnsaved,
} from "#platform/web";
import { joinStart, splitStart } from "./form-parts";
import { formatMeetupStart, plannedTime } from "./meetup-time";
import { useMeetupWrite } from "./resource";
import type { useMeetupResource } from "./resource";
import { chosenOffset, resolvedOffset, timeProblem, WhichTimeField } from "./time-choice";

type Member = Extract<MeetupTimeSuggestion, { role: "member" }>;

type Shared = {
  meetup: MeetupDetail;
  path: string;
  refreshing: boolean;
  refresh: () => Promise<void>;
  refreshError: string;
  denyAccess: () => Promise<void>;
  /** A save can give a series date its own address. */
  onSaved: (id: string) => Promise<void>;
};

const organizerName = (meetup: MeetupDetail) => meetup.organizerDisplayName ?? "The organizer";

/** The private time suggestions of one Meetup: the organizer reads the volunteered ones, and a member manages their own. */
export function TimeSuggestionPanel({ suggestions, slug, timeReason, suggestButton, onSuggest, onWithdrawn, ...shared }: Shared & {
  suggestions: MeetupTimeSuggestion;
  slug: string;
  /** A Maybe said the time doesn’t work, which is never saved. */
  timeReason: boolean;
  suggestButton: RefObject<HTMLButtonElement>;
  onSuggest: () => void;
  onWithdrawn: () => void;
}) {
  if (suggestions.role === "member") {
    return <OwnSuggestion own={suggestions} timeReason={timeReason} suggestButton={suggestButton} onSuggest={onSuggest} onWithdrawn={onWithdrawn} {...shared} />;
  }
  const { meetup } = shared;
  return <section className="panel stack-tight time-suggestions" aria-label="Time Suggestions">
    <SectionHeading><h2>Time Suggestions</h2></SectionHeading>
    {suggestions.suggestions.length === 0 ? <p className="hint">No suggestions yet.</p> : <>
      <ul className="time-suggestion-list">{suggestions.suggestions.map((given, index) => <li key={index} className="stack-tight">
        <h3>{given.authorDisplayName}</h3>
        <p><time dateTime={given.startAt}>{formatMeetupStart(given.startAt)}</time></p>
        {meetup.canEdit && meetup.canReschedule && <div><Button asChild variant="secondary">
          <Link to="/c/$slug/meetups/$meetupId/edit" params={{ slug, meetupId: meetup.id }} search={{ start: given.startAt }}
            aria-label={`Change the time to ${given.authorDisplayName}’s suggestion`}>Change the time</Link>
        </Button></div>}
      </li>)}</ul>
      <p className="hint">Check the fit before saving. Only you can see suggestions.</p>
    </>}
  </section>;
}

/** Under a saved Maybe. Choosing it only changes what the suggestion section says. */
export function MaybeTimeReason({ pressed, onToggle }: { pressed: boolean; onToggle: () => void }) {
  return <div className="reply-reasons">
    <div className="reply-chips"><Button type="button" variant="secondary" aria-pressed={pressed} onClick={onToggle}>
      {pressed && <Icon name="check" size={16} />}The time doesn’t work
    </Button></div>
    <p className="hint">This won’t save a reason with your Maybe.</p>
  </div>;
}

function OwnSuggestion({ own, meetup, path, refreshing, refresh, refreshError, denyAccess, onSaved, timeReason, suggestButton, onSuggest, onWithdrawn }: Shared & {
  own: Member; timeReason: boolean; suggestButton: RefObject<HTMLButtonElement>; onSuggest: () => void; onWithdrawn: () => void;
}) {
  const [withdrawing, setWithdrawing] = useState(false);
  const action = useMeetupWrite(denyAccess, refresh);
  const notice = useContext(NoticeContext);
  const withdrawButton = useRef<HTMLButtonElement>(null);
  const prompt = useRef<HTMLElement>(null);
  const { answer, declineReason } = meetup.ownRsvp;
  const offered = declineReason === "time" || (answer === "maybe" && timeReason);
  const wasOffered = useRef(offered);
  useEffect(() => {
    // Choosing the reason brings the offer into view. A page opened with it already chosen stays where it is.
    if (offered && !wasOffered.current) prompt.current?.scrollIntoView({ block: "nearest" });
    wasOffered.current = offered;
  }, [offered]);
  useUnsaved(action.uncertain, action.pending);
  const busy = action.pending || refreshing || !!refreshError;
  const organizer = organizerName(meetup);

  function withdraw() {
    if (busy) return;
    const input = saveMeetupTimeSuggestionSchema.parse({ action: "withdraw", proposalRevision: meetup.proposalRevision, expectedVersion: own.version });
    setWithdrawing(false);
    void action.write(path + "/time-suggestion", "PUT", input, async (id) => {
      notice("Suggestion withdrawn.");
      await onSaved(id);
      onWithdrawn();
    }, refresh);
  }

  return <section ref={prompt} className="stack-tight time-suggestions" aria-label={own.suggestion ? "Your Suggestion" : "Another Time"} aria-busy={action.pending}>
    <SectionHeading><h2>{own.suggestion ? "Your Suggestion" : "Another Time"}</h2></SectionHeading>
    {own.suggestion ? <>
      <p className="item-title"><time dateTime={own.suggestion.startAt}>{formatMeetupStart(own.suggestion.startAt)}</time></p>
      {own.canWrite && <p className="hint">Only {organizer} can see your name with this time.</p>}
    </> : own.canWrite && <p className="hint">{offered ? "Offer a time that works for you." : "You can offer a time with or without a reply."}</p>}
    {!own.canWrite && <p className="hint">You can’t share a suggestion with this organizer right now.</p>}
    <div className="row">
      {own.canWrite && <Button ref={suggestButton} type="button" variant="secondary" disabled={busy || action.uncertain} onClick={onSuggest}>
        {own.suggestion ? "Edit suggestion" : "Suggest another time"}
      </Button>}
      {own.suggestion && <Button ref={withdrawButton} type="button" variant="quiet" aria-haspopup="dialog" pending={action.pending}
        disabled={busy || action.uncertain} onClick={() => setWithdrawing(true)}>Withdraw suggestion</Button>}
    </div>
    <InlineError>{action.status.message}</InlineError>
    {action.uncertain && <div className="stack-tight">
      <p className="hint">Your change may have been saved. Retry the same request to check.</p>
      <div><Button type="button" variant="secondary" disabled={busy} onClick={() => void action.retry()}>Try again</Button></div>
    </div>}
    {withdrawing && <Sheet title="Withdraw Suggestion?" opener={withdrawButton} onClose={() => setWithdrawing(false)}>
      <div className="stack-tight time-suggestion-confirm">
        <p>{organizer} will no longer see this time. Your reply stays the same.</p>
        <div className="dialog-actions">
          <Button type="button" variant="secondary" onClick={() => setWithdrawing(false)}>Keep suggestion</Button>
          <Button type="button" variant="danger" disabled={busy} onClick={withdraw}>Withdraw suggestion</Button>
        </div>
      </div>
    </Sheet>}
  </section>;
}

/** The step a member writes a suggestion on. Nothing is sent until they choose to. */
export function TimeSuggestionForm({ community, own, meetup, path, resource, refreshing, refresh, refreshError, denyAccess, onSaved, onClose }: Shared & {
  community: Community; own: Member; resource: ReturnType<typeof useMeetupResource<MeetupDetail>>; onClose: () => void;
}) {
  // In a zone this browser does not know, the member writes the time in the device's zone, and the request names it.
  const saved = usableTimeZone(meetup.planningZone);
  const known = knowsTimeZone(saved);
  const zone = known ? saved : localZone();
  const [initial] = useState(() => splitStart(own.suggestion ? meetupWallTime(own.suggestion.startAt, zone) : ""));
  const [draft, setDraft] = useState(initial);
  const [initialOffset] = useState(() => own.suggestion
    ? chosenOffset(meetupTimeOptions(joinStart(initial), zone), own.suggestion.startAt) : null);
  const [offset, setOffset] = useState(initialOffset);
  // What the member was looking at when they wrote the draft. A newer Meetup is pointed out before anything is sent.
  const [revision, setRevision] = useState(meetup.proposalRevision);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const action = useMeetupWrite(denyAccess, refresh);
  const notice = useContext(NoticeContext);
  const form = useRef<HTMLFormElement>(null);
  const startErrorId = useId();
  const now = useNow();
  const localStart = joinStart(draft);
  const options = useMemo(() => meetupTimeOptions(localStart, zone), [localStart, zone]);
  const selected = resolvedOffset(options, offset);
  const changed = revision !== meetup.proposalRevision;
  const dirty = draft.date !== initial.date || draft.time !== initial.time || offset !== initialOffset;
  const top = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLElement | null>(null);
  useEffect(() => {
    title.current = top.current?.querySelector("h1") ?? null;
    title.current?.focus({ preventScroll: true });
  }, []);
  useUnsaved(dirty || action.uncertain, action.pending);
  const busy = action.pending || refreshing || !!refreshError;
  const organizer = organizerName(meetup);
  const current = plannedTime(meetup.startAt, meetup.durationMinutes, zone, now);
  const fieldError = (name: string) => (fields[name] ?? action.status.fields[name])?.[0];
  const startError = fieldError("localStart") ? { "aria-invalid": true, "aria-describedby": startErrorId } : {};

  useEffect(() => {
    if (Object.keys(fields).length || Object.keys(action.status.fields).length) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [fields, action.status]);

  function change(values: Partial<typeof draft>) {
    setFields({});
    action.acknowledge();
    setOffset(null);
    setDraft((previous) => ({ ...previous, ...values }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (action.uncertain) {
      void action.retry();
      return;
    }
    if (changed || !own.canWrite) return;
    const problem = draft.date && draft.time ? timeProblem({ localStart, planningZone: zone, options, offset: selected }) : undefined;
    const found = {
      ...(!draft.date && { date: ["Enter a date."] }), ...(!draft.time && { time: ["Enter a start time."] }),
      ...(problem && { [problem.field]: [problem.message] }),
    };
    if (Object.keys(found).length) {
      setFields(found);
      return;
    }
    const input = saveMeetupTimeSuggestionSchema.parse({
      action: "suggest", localStart, utcOffsetMinutes: selected, ...(!known && { timeZone: zone }),
      proposalRevision: revision, expectedVersion: own.version, consent: true,
    });
    void action.write(path + "/time-suggestion", "PUT", input, async (id) => {
      notice("Suggestion sent.");
      await onSaved(id);
      onClose();
    }, refresh);
  }

  return <>
    <div ref={top} className="time-suggestion-top">
      <PageHeader plain eyebrow={community.name} title={own.suggestion ? "Edit Suggestion" : "Suggest Another Time"}
        back={{ label: "Meetup", onSelect: onClose, disabled: action.pending }} />
    </div>
    <form ref={form} className="form-stack meetup-form time-suggestion-form" onSubmit={submit} aria-busy={action.pending} noValidate>
      <div>
        <p className="item-title">{meetup.title}</p>
        <p className="hint">Now planned for {current.day}, {current.time}</p>
      </div>
      <div className="stack-tight">
        <div className="meetup-start">
          <Field label="Date" error={fieldError("date")} controlProps={{ name: "date", type: "date", value: draft.date, required: true, disabled: action.uncertain,
            ...startError, onChange: (event) => change({ date: event.target.value }) }} />
          <Field label="Starts" error={fieldError("time")} controlProps={{ name: "time", type: "time", value: draft.time, required: true, disabled: action.uncertain,
            ...startError, onChange: (event) => change({ time: event.target.value }) }} />
        </div>
        <InlineError id={startErrorId}>{fieldError("localStart")}</InlineError>
        {(!known || !sameTimeZone(zone, localZone())) && <p className="hint">
          {!known && `This browser can’t work out times in ${timeZoneCity(meetup.planningZone)}. `}These times are in {timeZoneCity(zone)} time.
        </p>}
      </div>
      <WhichTimeField options={options} value={offset} error={fieldError("utcOffsetMinutes")} disabled={action.uncertain} name="utcOffsetMinutes"
        onChange={(chosen) => { setFields({}); setOffset(chosen); }} />
      <p className="hint">The meetup will still last {meetup.durationMinutes} minutes.</p>
      <div className="notice stack-tight">
        <p><strong>Only the organizer sees your suggestion.</strong></p>
        <p>{organizer} will see your name ({community.membership.displayName}), the date and the start time. Your reply and reason stay separate.</p>
        <p className="hint">In a small group, {organizer} may be able to guess your answer from the reply and reason totals.</p>
      </div>
      <Tray label="Send your suggestion" className="meetup-tray">
        <InlineError>{action.status.message}</InlineError>
        {!own.canWrite && <p className="hint" role="status">You can’t share a suggestion with this organizer right now.</p>}
        {action.uncertain && <p className="hint">Your suggestion may have been sent. Send it again to check.</p>}
        {changed && <div className="stack-tight" role="status">
          <p>The meetup changed. Check the time it is planned for now.</p>
          <div><Button type="button" variant="secondary" disabled={busy} onClick={() => { action.acknowledge(); setRevision(meetup.proposalRevision); }}>I checked the new time</Button></div>
        </div>}
        <div className="row">
          <Button type="button" variant="quiet" disabled={action.pending} onClick={onClose}>Cancel</Button>
          <Button type="submit" pending={action.pending} disabled={refreshing || !!refreshError || (!action.uncertain && (changed || !own.canWrite))}>
            {own.suggestion ? "Replace suggestion" : "Send suggestion"}
          </Button>
        </div>
      </Tray>
    </form>
    <UpdateNotice message="This meetup was updated." resource={resource} focusAfter={title} />
  </>;
}
