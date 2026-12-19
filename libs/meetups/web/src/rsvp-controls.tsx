import { Link } from "@tanstack/react-router";
import { useContext, useId, useState } from "react";
import type { FormEvent } from "react";
import { meetupAnswerSchema, meetupDeclineReasonSchema, meetupParticipationModeSchema, meetupRsvpSchema } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupRsvp } from "@folkstead/contracts/meetup";
import { Button, Field, InlineError } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import type { IconName } from "@folkstead/ui/icons";
import { NoticeContext } from "#platform/web";
import { answerLabels, declineReasonLabels, modeLabels } from "./meetup-time";
import { useUnsaved } from "./meetup-live";
import { useMeetupWrite } from "./resource";

const answerIcons: Record<NonNullable<MeetupRsvp["answer"]>, IconName> = { yes: "check", maybe: "help", no: "x" };

function rsvpDraft(meetup: MeetupDetail): MeetupRsvp {
  const { answer, participationMode, declineReason, version } = meetup.ownRsvp;
  return { answer, participationMode, declineReason, proposalRevision: meetup.proposalRevision, expectedRsvpVersion: version };
}

export function RsvpControls({ meetup, slug, namesOn, path, refreshing, refresh, refreshError, denyAccess, onSaved, onAnswered }: {
  meetup: MeetupDetail;
  /** The community the Meetup belongs to, for the link to its Privacy settings. */
  slug: string;
  /** Whether Attendee Names is on; off, the page says nothing about the member's name choice. */
  namesOn: boolean;
  path: string;
  refreshing: boolean;
  refresh: () => Promise<void>;
  refreshError: string;
  denyAccess: () => Promise<void>;
  onSaved?: (id: string) => Promise<void>;
  /** Called after a reply with an answer is saved, not after it is cleared. */
  onAnswered?: () => void;
}) {
  const [draft, setDraft] = useState<MeetupRsvp>();
  const action = useMeetupWrite(denyAccess, refresh);
  useUnsaved(!!draft, action.pending);
  const notice = useContext(NoticeContext);
  const statusId = useId();
  const latest = rsvpDraft(meetup);
  const current = draft ?? latest;
  const stale = current.proposalRevision !== latest.proposalRevision || current.expectedRsvpVersion !== latest.expectedRsvpVersion;
  const joining = current.answer === "yes" || current.answer === "maybe";
  const declining = current.answer === "no";
  // An online Meetup has no place to change, so a reason saved or drafted for another mode is not carried over.
  const reasons = meetupDeclineReasonSchema.options.filter((reason) => reason !== "place" || meetup.mode !== "online");
  const declineReason = declining && current.declineReason !== null && reasons.includes(current.declineReason) ? current.declineReason : null;
  const disabled = !meetup.canRsvp || action.pending || action.uncertain;
  const blocked = disabled || refreshing || !!refreshError || stale || action.conflict;

  function setAnswer(answer: MeetupRsvp["answer"]) {
    const attending = answer === "yes" || answer === "maybe";
    setDraft({
      ...current, answer, participationMode: attending ? current.participationMode : null, declineReason: answer === "no" ? current.declineReason : null,
    });
  }

  function save(clear = false) {
    if (blocked) return;
    const respond = joining && !clear;
    const participationMode = respond ? meetup.mode === "hybrid" ? current.participationMode : meetup.mode : null;
    if (respond && !participationMode) {
      action.setStatus({ message: "", fields: { participationMode: ["Choose how you will join."] } });
      return;
    }
    const input = meetupRsvpSchema.parse({
      ...current, answer: clear ? null : current.answer, participationMode,
      declineReason: clear ? null : declineReason,
    });
    if (!draft) setDraft(current);
    void action.write(path + "/rsvp", "PUT", input, async (id) => {
      setDraft(undefined);
      notice(clear ? "RSVP cleared." : "RSVP saved.");
      if (input.answer !== null) onAnswered?.();
      if (onSaved) await onSaved(id);
      else await refresh();
    }, refresh);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save();
  }

  if (!meetup.canRsvp && !draft) return null;
  return (
    <form className="form-stack meetup-rsvp-form" onSubmit={submit} aria-busy={action.pending} data-release-editing={!!draft || action.pending || undefined} noValidate>
      <fieldset className="meetup-fieldset" disabled={disabled} aria-describedby={statusId}>
        <legend>Can you make it?</legend>
        <div className="theme-list theme-list--prominent meetup-rsvp-choices">
          {meetupAnswerSchema.options.map((answer) => (
            <label key={answer}>
              <input type="radio" name="answer" value={answer} checked={current.answer === answer} onChange={() => setAnswer(answer)} />
              <span className="theme-option" data-answer={answer}>
                <Icon name={answerIcons[answer]} size={24} />
                {answerLabels[answer]}
                {current.answer === answer && <span className="theme-option-check"><Icon name="check" size={14} /></span>}
              </span>
            </label>
          ))}
        </div>
        <p id={statusId} className="meetup-rsvp-status">{latest.answer === null ? "Awaiting your reply" : <>
          Your reply: <strong>{answerLabels[latest.answer]}</strong>{latest.participationMode && " · " + modeLabels[latest.participationMode]}
        </>}</p>
      </fieldset>
      {declining && <fieldset className="decline-reasons" disabled={disabled}>
        <legend>What’s in the way? <span className="optional">(optional)</span></legend>
        <p className="hint">The organizer sees how many chose each reason, never who.</p>
        <div className="decline-reason-options">
          {reasons.map((reason) => (
            <button key={reason} type="button" className="decline-reason" aria-pressed={declineReason === reason}
              onClick={() => setDraft({ ...current, declineReason: declineReason === reason ? null : reason })}>
              <span className="decline-reason-check" aria-hidden="true"><Icon name="check" size={14} /></span>
              {declineReasonLabels[reason]}
            </button>
          ))}
        </div>
        <InlineError>{action.status.fields.declineReason?.[0]}</InlineError>
      </fieldset>}
      {joining && meetup.mode === "hybrid" && <Field as="select" label="How will you join?" error={action.status.fields.participationMode?.[0]}
        controlProps={{ name: "participationMode", value: current.participationMode ?? "", required: true, disabled,
          onChange: (event) => {
            const mode = meetupParticipationModeSchema.safeParse(event.target.value);
            setDraft({ ...current, participationMode: mode.success ? mode.data : null });
          },
          children: <><option value="">Choose a participation mode</option>{meetupParticipationModeSchema.options.map((mode) => (
            <option key={mode} value={mode}>{modeLabels[mode]}</option>
          ))}</>,
        }} />}
      {joining && namesOn && <p className="hint">
        {meetup.ownAttendanceShown ? "Your name will appear on the attendee list." : "Your name is hidden from the attendee list."}{" "}
        <Link to="/c/$slug/profile" params={{ slug }} hash="privacy">Change in Privacy settings</Link>
      </p>}
      {!meetup.canRsvp && <p role="status" className="hint">This meetup is no longer accepting replies. Your draft is still here.</p>}
      <InlineError>{action.status.message}</InlineError>
      {action.uncertain && <div className="stack-tight">
        <p className="hint">Your reply may have been saved. Retry the same request to check.</p>
        <div><Button type="button" variant="secondary" disabled={action.pending || refreshing || !!refreshError}
          onClick={() => void action.retry()}>Retry RSVP</Button></div>
      </div>}
      {(stale || action.conflict) && <div className="stack-tight">
        <p className="hint">{stale ? "Review the latest meetup details above before applying your reply." : "Refresh the meetup before trying again."}</p>
        {stale && meetup.canRsvp && <div><Button type="button" variant="secondary" disabled={refreshing || disabled} onClick={() => {
          setDraft({
            ...current, proposalRevision: latest.proposalRevision, expectedRsvpVersion: latest.expectedRsvpVersion,
            participationMode: current.proposalRevision === latest.proposalRevision ? current.participationMode : null,
          });
          action.acknowledge();
        }}>Use latest meetup for my reply</Button></div>}
      </div>}
      <div className="row">
        <Button type="submit" disabled={blocked || current.answer === null}>Save RSVP</Button>
        {latest.answer !== null && <Button type="button" variant="secondary" disabled={blocked} onClick={() => save(true)}>Clear RSVP</Button>}
      </div>
    </form>
  );
}
