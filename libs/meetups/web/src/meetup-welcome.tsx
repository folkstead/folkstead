import { useContext, useEffect, useId, useRef, useState } from "react";
import type { ComponentType } from "react";
import type { Community } from "@folkstead/contracts/community";
import type { ChangeMeetupWelcome, MeetupWelcome } from "@folkstead/contracts/meetup";
import { Avatar, Button, Chip, InlineError, Notice, SectionHeading } from "@folkstead/ui/controls";
import { NoticeContext, useOnDemand, useUnsaved } from "#platform/web";
import type { OnDemand } from "#platform/web";
import { useMeetupWrite } from "./resource";

export type MeetupMessageAction = ComponentType<{
  community: Community; membershipId: string; label?: string; disabled?: boolean; navigate?(url: string): void; variant?: "secondary";
}>;

type Props = {
  welcome: MeetupWelcome;
  community: Community;
  proposalRevision: number;
  expiresAt: number;
  arrivalNoteAvailable: boolean;
  path: string;
  refreshing: boolean;
  refresh: () => Promise<void>;
  refreshError: string;
  denyAccess: () => Promise<void>;
  messageAction?: OnDemand<MeetupMessageAction> | undefined;
};

type WelcomeChange<Input = ChangeMeetupWelcome> = Input extends ChangeMeetupWelcome ? Omit<Input, "proposalRevision"> : never;

export function MeetupWelcomePanel({ welcome, community, proposalRevision, expiresAt, arrivalNoteAvailable, path, refreshing,
  refresh, refreshError, denyAccess, messageAction }: Props) {
  const [choice, setChoice] = useState<string>();
  const [confirming, setConfirming] = useState<"stop" | { requestId: string }>();
  const [saving, setSaving] = useState<WelcomeChange>();
  const [expiredDeadline, setExpiredDeadline] = useState<number>();
  const headingId = useId();
  const privacyId = useId();
  const volunteerInfoId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const action = useMeetupWrite(denyAccess, refresh);
  useUnsaved(choice !== undefined || confirming !== undefined || action.uncertain, action.pending);
  const notice = useContext(NoticeContext);
  const { greeting, volunteering, volunteers, incoming, canParticipate, ended } = welcome;
  const expired = expiredDeadline === expiresAt || expiresAt <= Date.now();
  const MessageAction = useOnDemand(!expired && greeting?.status === "accepted" ? messageAction : undefined, welcome);
  const chosen = volunteers.find(({ id }) => id === choice);
  const busy = refreshing || !!refreshError || action.pending || action.uncertain;

  useEffect(() => {
    let timer: number;
    function schedule() {
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) setExpiredDeadline(expiresAt);
      else timer = window.setTimeout(schedule, Math.min(remaining, 2_147_483_647));
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  function save(change: WelcomeChange, message: string) {
    if (busy) return;
    setSaving(change);
    void action.write(path + "/welcome", "PUT", { ...change, proposalRevision }, async () => {
      setConfirming(undefined);
      setChoice(undefined);
      await refresh();
      heading.current?.focus();
      notice(message);
    }, refresh);
  }

  function ask(value: NonNullable<typeof confirming>) {
    setConfirming(value);
    requestAnimationFrame(() => confirmButton.current?.focus());
  }

  const opener = useRef<HTMLButtonElement>(null);
  function keep() {
    setConfirming(undefined);
    requestAnimationFrame(() => opener.current?.focus());
  }

  const waiting = greeting?.status === "pending";
  const cancelLabel = waiting ? "Cancel request" : "Cancel greeting";
  const confirmingGreeting = confirming !== undefined && confirming !== "stop" && confirming.requestId === greeting?.id;
  const withdrawsOffer = greeting?.status === "accepted" && greeting.role === "volunteer";
  const showEnded = ended && !greeting && incoming.length === 0;
  const messageLabel = greeting ? `Message ${greeting.displayName}` : "";

  if (expired) return null;
  return <section className="panel stack meetup-info meetup-welcome" aria-labelledby={headingId} aria-busy={action.pending}>
    <SectionHeading><h2 id={headingId} ref={heading} tabIndex={-1}>Welcome Buddies</h2></SectionHeading>
    {showEnded && <Notice label="Update" role="status">
      <strong>{volunteering ? "A greeting request ended." : "Your greeting is no longer arranged."}</strong>
      {!volunteering && arrivalNoteAvailable && <p>Use the arrival note to find the group{canParticipate ? " or ask someone else." : "."}</p>}
    </Notice>}
    {greeting ? <div className="stack-tight">
      <div className="row">
        <Avatar name={greeting.displayName} /> <strong>{greeting.displayName}</strong>
        {waiting ? <Chip>Waiting for a reply</Chip> : <Chip tone="success">Greeting arranged</Chip>}
      </div>
      <p>{waiting ? `Your greeting depends on ${greeting.displayName} accepting your request.`
        : greeting.role === "volunteer" ? `You’ll greet ${greeting.displayName}.` : `${greeting.displayName} will greet you.`}
      {!waiting && MessageAction && " Agree on a meeting spot in a private message."}</p>
      <p className="hint">Only you and {greeting.displayName} can see this request.</p>
      <div className="row">
        {greeting.status === "accepted" && MessageAction &&
          <MessageAction community={community} membershipId={greeting.membershipId} label={messageLabel} disabled={busy || confirmingGreeting} />
        }
        <Button ref={opener} type="button" variant="quiet" disabled={busy} aria-expanded={confirmingGreeting}
          onClick={() => ask({ requestId: greeting.id })}>{cancelLabel}</Button>
      </div>
      {confirmingGreeting && <Notice tone="danger" className="stack-tight">
        <p>Cancel the {waiting ? "request" : "greeting"} with {greeting.displayName}?
          {withdrawsOffer && " This also withdraws your offer to greet someone."} Your RSVP stays the same.</p>
        <div className="row">
          <Button ref={confirmButton} type="button" variant="danger" disabled={busy} pending={action.pending && saving?.action === "cancel"}
            onClick={() => save({ action: "cancel", requestId: greeting.id }, waiting ? "Request cancelled." : "Greeting cancelled.")}>Yes, cancel</Button>
          <Button type="button" variant="secondary" disabled={action.pending} onClick={keep}>Keep it</Button>
        </div>
      </Notice>}
    </div> : volunteering ? <div className="stack-tight">
      <p>You volunteered to greet one person. Only you and each person who asks can see their request.</p>
      {incoming.length === 0 ? <p className="hint">No requests yet.</p> : <>
        <ul className="meetup-welcome-requests">
          {incoming.map(({ id, displayName }) => <li key={id}>
            <div className="row"><Avatar name={displayName} /><span><strong>{displayName}</strong> asked for a greeting</span></div>
            <div className="row">
              <Button type="button" variant="secondary" disabled={busy || confirming === "stop"} aria-label={`Accept ${displayName}’s request`}
                pending={action.pending && saving?.action === "accept" && saving.requestId === id}
                onClick={() => save({ action: "accept", requestId: id }, "Greeting arranged.")}>Accept</Button>
              <Button type="button" variant="quiet" disabled={busy || confirming === "stop"} aria-label={`Decline ${displayName}’s request`}
                pending={action.pending && saving?.action === "decline" && saving.requestId === id}
                onClick={() => save({ action: "decline", requestId: id }, "Request declined.")}>Decline</Button>
            </div>
          </li>)}
        </ul>
        <p className="hint">Accepting one request ends the others.</p>
      </>}
      <div><Button ref={opener} type="button" variant="quiet" disabled={busy} aria-expanded={confirming === "stop"}
        onClick={() => ask("stop")}>Stop volunteering</Button></div>
      {confirming === "stop" && <Notice tone="danger" className="stack-tight">
        <p>Stop volunteering and end any pending requests? Your RSVP stays the same.</p>
        <div className="row">
          <Button ref={confirmButton} type="button" variant="danger" disabled={busy} pending={action.pending && saving?.action === "stop"}
            onClick={() => save({ action: "stop" }, "You stopped volunteering.")}>Stop volunteering</Button>
          <Button type="button" variant="secondary" disabled={action.pending} onClick={keep}>Keep volunteering</Button>
        </div>
      </Notice>}
    </div> : canParticipate && <>
      {volunteers.length === 0 ? <p>No volunteers are available right now.{arrivalNoteAvailable && " The arrival note can help you find the group."}</p> : <>
        <fieldset className="meetup-welcome-picker" disabled={busy}>
          <legend>Who would you like to greet you?</legend>
          <div className="meetup-welcome-choices">
            {volunteers.map(({ id, displayName }) => <label key={id} className="meetup-welcome-choice">
              <input type="radio" name={headingId} value={id} checked={choice === id} onChange={() => setChoice(id)} />
              <Avatar name={displayName} /><span>{displayName}</span>
            </label>)}
          </div>
        </fieldset>
        <p id={privacyId} className="hint">{chosen ? `Only you and ${chosen.displayName} can see this request. ${chosen.displayName} will see your name and know you’re going, even if you hide your name on meetups.`
          : "Only you and the person you choose can see your request. They’ll see your name and know you’re going, even if you hide your name on meetups."}</p>
        <div><Button type="button" disabled={busy || !chosen} pending={action.pending && saving?.action === "request"} aria-describedby={privacyId}
          onClick={() => { if (chosen) save({ action: "request", offerId: chosen.id, shareName: true }, "Request sent."); }}>Send request</Button></div>
      </>}
      <div className="stack-tight meetup-section">
        <h3>Offer to greet someone</h3>
        <p className="hint" id={volunteerInfoId}>Members who replied Yes will see your name and know you’re going, even if you hide your name on meetups. You can accept one request.</p>
        <div><Button type="button" variant="secondary" disabled={busy} pending={action.pending && saving?.action === "volunteer"} aria-describedby={volunteerInfoId}
          onClick={() => save({ action: "volunteer", shareName: true }, "You volunteered.")}>Volunteer to greet someone</Button></div>
      </div>
    </>}
    <InlineError>{action.status.message}</InlineError>
    {action.uncertain && <div className="stack-tight">
      <p className="hint">The change may have gone through. Retry the same action to check.</p>
      <div><Button type="button" variant="secondary" disabled={action.pending || refreshing || !!refreshError} onClick={() => void action.retry()}>Retry action</Button></div>
    </div>}
  </section>;
}
