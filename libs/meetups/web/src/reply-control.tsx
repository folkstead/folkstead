import { Link } from "@tanstack/react-router";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import { meetupAnswerSchema, meetupDeclineReasonSchema, meetupDetailSchema, meetupRsvpSchema } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupRsvp } from "@folkstead/contracts/meetup";
import { Button, InlineError } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import type { IconName } from "@folkstead/ui/icons";
import { Sheet } from "@folkstead/ui/sheet";
import { accessDenied, api, NoticeContext, ReplyChip, replyStateLabel, useAction, useUnsaved } from "#platform/web";
import { compactNameHint } from "./reply-naming";
import { answerLabels, declineReasonLabels, modeLabels } from "./meetup-labels";
import { meetupPath, useMeetupWrite } from "./resource";

type Answer = NonNullable<MeetupRsvp["answer"]>;
type Joining = Exclude<Answer, "no">;
type Reply = Pick<MeetupRsvp, "answer" | "participationMode" | "declineReason" | "shareNameWith">;

/** What a reply needs to know about its Meetup. */
export type ReplyMeetup = Pick<MeetupDetail, "id" | "mode" | "proposalRevision" | "ownRsvp" | "canRsvp" | "ownAttendanceShown" | "viewerIsOrganizer">;

const answerIcons: Record<Answer, IconName> = { yes: "check", maybe: "help", no: "x" };
const savedWords: Record<Answer, string> = { yes: "You’re going", maybe: "You said maybe", no: "You can’t go" };
const changedWords = "This meetup changed. Check the details, then reply.";
const replyChangedWords = "Your reply changed somewhere else.";
const settleMs = 500;

/** True for half a second after `view` changes, so the second tap of a double tap never presses what has just appeared. */
function useSettling(view: string, start = view) {
  const [settled, setSettled] = useState(start);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(view), settleMs);
    return () => window.clearTimeout(timer);
  }, [view]);
  return settled !== view;
}

/** Whether the Meetup, read back, holds what was sent, the choice about the member's name included. */
function savedAs(saved: ReplyMeetup["ownRsvp"], sent: Reply) {
  return saved.answer === sent.answer && saved.participationMode === sent.participationMode && saved.declineReason === sent.declineReason
    && (sent.shareNameWith === undefined || (saved.nameSharing?.shared ?? false) === (sent.shareNameWith !== null));
}

interface ReplyAttempt { key: string; control: string; input: MeetupRsvp }

/** A dashboard visit can outlive the mounted control. Only an explicit retry may reuse a pending operation. */
interface InlineReply {
  path: string;
  read: (refreshPage?: boolean) => Promise<ReplyMeetup>;
  start: (attempt: ReplyAttempt) => void;
  settled: (attempt: ReplyAttempt, detached: boolean) => void;
  message: string;
  setMessage: (message: string) => void;
  proposalChanged?: (message: string, refreshPage: boolean) => void;
  retry: ReplyAttempt | undefined;
  editing: (open: boolean) => void;
}

/**
 * A member's reply to one Meetup: the question, the saved reply, and everything between them. It sends each reply and reads the
 * Meetup back, and brings no layout, so a page puts it in its own tray or card. Give back what `onRead` hands over as `meetup`:
 * the next reply is sent against it. It keeps state for one Meetup, so each card in a list needs its own instance, keyed by its
 * Meetup. A series date's change of id is still the same Meetup and must not remount it.
 */
export function ReplyControl({ meetup, community, namesOn, offersName, compact, agendaTitle, maybeNote, held = false, holdUnread = false, onBusy, onRead, inline, onDenied, onClosed, onAnswered }: {
  meetup: ReplyMeetup;
  community: Pick<Community, "id" | "slug">;
  /** Whether Attendee Names is on; off, nothing is said about the member's name. */
  namesOn: boolean;
  /** Whether a No could be named to the organizer afterwards, where the Meetup read does not say yet. */
  offersName?: boolean | undefined;
  /** A Chat card keeps one row in place and opens longer questions in a sheet. */
  compact?: { title: string; othersGoing: number } | undefined;
  /** An agenda row opens the reply sheet from its status chip. */
  agendaTitle?: string | undefined;
  /** Follows a saved Maybe. */
  maybeNote?: ReactNode;
  /** Something else is changing this Meetup, or its page is moving to another address, so no reply can be sent yet. */
  held?: boolean | undefined;
  /** A list may lose the card when a saved reply removes it from its priorities. */
  holdUnread?: boolean | undefined;
  /** Whether a reply is on its way or being read back, so nothing else changes this Meetup meanwhile. */
  onBusy?: ((busy: boolean) => void) | undefined;
  onDenied: () => Promise<void>;
  /** The Meetup turned out to take no more replies. The control then renders nothing. */
  onClosed?: (() => void) | undefined;
  /** Called after an answer is saved, not after a reason alone or a cleared reply. */
  onAnswered?: (() => void) | undefined;
} & ({ inline?: never; onRead: (detail: MeetupDetail) => void } | { inline: InlineReply; onRead?: never })) {
  const [changing, setChanging] = useState(false);
  const [offering, setOffering] = useState(false);
  const [joining, setJoining] = useState<{ answer: Joining; proposalRevision: number; version: number }>();
  const [sheetVersion, setSheetVersion] = useState<{ proposalRevision: number; version: number }>();
  const [localMessage, setLocalMessage] = useState("");
  const message = inline?.message ?? localMessage;
  const setMessage = inline?.setMessage ?? setLocalMessage;
  // Saved, but not read back yet.
  const [unread, setUnread] = useState<{ id: string; input: MeetupRsvp }>();
  const [sending, setSending] = useState("");
  const [retrying, setRetrying] = useState(false);
  // Counts the presses of Try again, so each one that fails is announced.
  const [retries, setRetries] = useState(0);
  const sent = useRef<{ control: string; input: MeetupRsvp }>();
  // Two taps can arrive before the first one's render.
  const inFlight = useRef(false);
  // Why the server's refusal left the reply unsaved, when reading the Meetup again does not show it.
  const refusal = useRef<string>();
  const action = useMeetupWrite(onDenied, refused);
  const reading = useAction();
  const notice = useContext(NoticeContext);
  const questionId = useId();
  const reasonsId = useId();
  const hintId = useId();
  const nameHintId = useId();
  const root = useRef<HTMLDivElement>(null);
  const outcome = useRef<HTMLElement | null>(null);
  const changeButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  // A reschedule can move this row to another day and mount the control again.
  const focusNext = useRef<"outcome" | "change" | undefined>(inline?.message ? "outcome" : undefined);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // A Meetup read some other way since the save says what the reply is now.
  const behind = unread && unread.input.proposalRevision === meetup.proposalRevision && meetup.ownRsvp.version <= unread.input.expectedRsvpVersion
    ? unread : undefined;
  const reply: Reply = behind?.input ?? meetup.ownRsvp;
  const naming = behind ? undefined : meetup.ownRsvp.nameSharing;
  const shared = reply.answer === "no" && naming?.shared === true;
  const couldName = meetup.ownRsvp.nameSharing?.available ?? offersName ?? (namesOn && !meetup.viewerIsOrganizer);
  const working = action.pending || reading.pending;
  const sameSheetVersion = sheetVersion?.proposalRevision === meetup.proposalRevision && sheetVersion.version === meetup.ownRsvp.version;
  const sheetChanged = changing && !working && !sameSheetVersion;
  const busy = working || held || sheetChanged;
  const uncertain = (inline ? !!inline.retry && !working && !behind : action.uncertain) || (action.pending && retrying);
  const editing = inline?.editing;
  useLayoutEffect(() => {
    editing?.(!!joining || changing);
    return () => editing?.(false);
  }, [editing, joining, changing]);
  const asking = !behind && reply.answer === null;
  const reasonsInSheet = !!(compact || agendaTitle);
  const reasonsOpen = !behind && reply.answer === "no" && (changing || (offering && (!reasonsInSheet || sameSheetVersion)));
  const optionsSheet = changing || (reasonsInSheet && reasonsOpen);
  const settling = useSettling(uncertain ? "uncertain" : behind ? "unread" : changing ? "change" : asking ? "ask" : reasonsOpen ? (shared ? "reasons-shared" : "reasons") : "saved");
  useUnsaved(joining !== undefined || uncertain || changing || (holdUnread && behind !== undefined), working);
  useEffect(() => {
    onBusy?.(working);
  }, [onBusy, working]);

  useLayoutEffect(() => {
    if (!action.uncertain) return;
    focusNext.current = "outcome";
    if (!compact && !agendaTitle) setChanging(false);
  }, [action.uncertain, compact, agendaTitle]);
  useLayoutEffect(() => {
    // Wait for the inline retry to replace the sheet before moving focus.
    if (action.uncertain && changing && !reasonsInSheet) return;
    const target = focusNext.current === "change" ? changeButton.current : outcome.current;
    if (!focusNext.current || !target) return;
    focusNext.current = undefined;
    // The member may have gone on to something else while the reply was on its way.
    const focused = document.activeElement;
    if (focused === null || focused === document.body || root.current?.contains(focused)) target.focus({ preventScroll: true });
  });

  function send(control: string, next: Reply, against = { proposalRevision: meetup.proposalRevision, version: meetup.ownRsvp.version }) {
    if (busy || inFlight.current) return;
    const { shareNameWith, ...answered } = next;
    // Every No states its choice about the name; leaving it out is what an older client does, and never gives consent.
    const input = meetupRsvpSchema.parse({
      ...answered, ...(next.answer === "no" ? { shareNameWith: shareNameWith ?? null } : {}),
      proposalRevision: against.proposalRevision, expectedRsvpVersion: against.version,
    });
    sent.current = { control, input };
    setSending(control);
    setRetrying(false);
    setUnread(undefined);
    setMessage("");
    // An earlier reply's toast would read as if this one was saved.
    notice("");
    if (inline) sendInline({ control, input, key: crypto.randomUUID() });
    else track(action.write(meetupPath(community.id, meetup.id) + "/rsvp", "PUT", input, (id) => readBack(id, input), refused));
  }

  function sendInline(attempt: ReplyAttempt) {
    if (!inline) return;
    sent.current = attempt;
    inline.start(attempt);
    track(action.write(inline.path, "PUT", attempt.input, (id) => readBack(id, attempt.input), refused, {
      key: attempt.key, settled: (detached) => inline.settled(attempt, detached),
    }));
  }

  async function read(id: string, refreshPage = true): Promise<ReplyMeetup> {
    if (inline) return inline.read(refreshPage);
    const detail = await api(meetupPath(community.id, id), meetupDetailSchema);
    if (mounted.current) onRead(detail);
    return detail;
  }

  function proposalChanged(refreshPage = false) {
    if (inline?.proposalChanged) inline.proposalChanged(changedWords, refreshPage);
    else setMessage(changedWords);
  }

  function track(request: Promise<void> | undefined) {
    inFlight.current = true;
    refusal.current = undefined;
    void request?.finally(() => {
      inFlight.current = false;
      if (mounted.current && refusal.current !== undefined) action.setStatus({ message: refusal.current, fields: {} });
    });
  }

  /** `told` says the member already knows this reply was saved, because only reading it back failed. */
  async function readBack(id: string, input: MeetupRsvp, told = false) {
    let detail: ReplyMeetup;
    try {
      detail = await read(id);
    } catch (error) {
      if (!mounted.current) return;
      if (accessDenied(error)) return onDenied();
      // Focus stays on Try again.
      if (told) return;
      confirm(input);
      setUnread({ id, input });
      close();
      return;
    }
    if (!mounted.current) return;
    setUnread(undefined);
    close();
    if (!detail.canRsvp) {
      onClosed?.();
    } else if (detail.proposalRevision !== input.proposalRevision) {
      proposalChanged();
      return;
    } else if (!savedAs(detail.ownRsvp, input)) {
      setMessage(replyChangedWords);
      return;
    }
    if (["no", "share", "hide"].includes(sent.current?.control ?? "")) {
      setOffering(true);
      if (reasonsInSheet) setSheetVersion({ proposalRevision: detail.proposalRevision, version: detail.ownRsvp.version });
    }
    if (!told) confirm(input);
  }

  function confirm(input: MeetupRsvp) {
    notice(input.answer === null ? "Reply cleared." : "Reply saved.");
    if (input.answer !== null && !/^(reason|share|hide)/.test(sent.current?.control ?? "")) onAnswered?.();
  }

  function close() {
    setChanging(false);
    setOffering(false);
    focusNext.current = "outcome";
  }

  /** The server turned a reply down because something changed first. It is never sent again for the member. */
  async function refused() {
    action.acknowledge();
    refusal.current = "";
    const input = sent.current?.input;
    let detail: ReplyMeetup;
    try {
      detail = await read(meetup.id);
    } catch (error) {
      if (!mounted.current) return;
      if (accessDenied(error)) return onDenied();
      refusal.current = "Your reply wasn’t saved. Try again.";
      return;
    }
    if (!mounted.current) return;
    close();
    if (!detail.canRsvp) onClosed?.();
    else if (detail.proposalRevision !== input?.proposalRevision) proposalChanged();
    else if (input.shareNameWith && detail.ownRsvp.version === input.expectedRsvpVersion) setMessage("Your name wasn’t shared. Sharing isn’t available for this reply.");
    else setMessage(replyChangedWords);
  }

  function choose(answer: Answer, button: HTMLButtonElement) {
    if (busy) return;
    if (answer !== "no" && meetup.mode === "hybrid") {
      opener.current = button;
      setJoining({ answer, proposalRevision: meetup.proposalRevision, version: meetup.ownRsvp.version });
    } else if (changing && answer === reply.answer) {
      keep();
    } else {
      send(answer, { answer, participationMode: answer === "no" || meetup.mode === "hybrid" ? null : meetup.mode, declineReason: null });
    }
  }

  function keep() {
    setChanging(false);
    setOffering(false);
    focusNext.current = uncertain ? "outcome" : "change";
  }

  function changeReply() {
    if (busy) return;
    setMessage("");
    if (!compact && !agendaTitle) {
      setSheetVersion({ proposalRevision: meetup.proposalRevision, version: meetup.ownRsvp.version });
      setChanging(true);
      focusNext.current = "outcome";
      return;
    }
    void reading.run(async () => {
      try {
        const detail = await read(meetup.id, false);
        if (!mounted.current) return;
        if (!detail.canRsvp) onClosed?.();
        else if (detail.proposalRevision !== meetup.proposalRevision || detail.ownRsvp.version !== meetup.ownRsvp.version) {
          focusNext.current = "outcome";
          if (detail.proposalRevision === meetup.proposalRevision) setMessage(replyChangedWords);
          else proposalChanged(true);
        } else {
          setSheetVersion({ proposalRevision: detail.proposalRevision, version: detail.ownRsvp.version });
          setChanging(true);
        }
      } catch (error) {
        if (!mounted.current) return;
        if (accessDenied(error)) return onDenied();
        setMessage(agendaTitle ? "We couldn’t load your reply. Try the reply button again." : "We couldn’t load your reply. Try Change again.");
      }
    });
  }

  if (!meetup.canRsvp) return null;
  const going = reply.answer === "yes" || reply.answer === "maybe";
  const organizer = naming?.organizerName ?? "the organizer";
  const keptName = shared ? naming.organizerId : null;
  function chooseName(control: "share" | "hide", shareNameWith: string | null) {
    send(control, { answer: "no", participationMode: null, declineReason: reply.declineReason, shareNameWith });
  }
  const sharingSaid = (node: HTMLElement | null) => {
    if (node && !message && /^(share|hide)$/.test(sent.current?.control ?? "")) outcome.current = node;
  };
  // An online Meetup has no place to change.
  const reasons = meetupDeclineReasonSchema.options.filter((reason) => reason !== "place" || meetup.mode !== "online");
  const error = inline && action.uncertain && !inline.retry ? "" : Object.values(action.status.fields)[0]?.[0] ?? action.status.message;
  const nameHint = couldName && reply.answer !== "no";
  // A Chat card reserves one height while its controls load, so its copy stays short enough to fit inside it.
  const shortNameHint = compact && !optionsSheet;
  const answers = <>
    <div className="reply-question">
      <p id={questionId} tabIndex={-1} ref={(node) => { if (node && !message) outcome.current = node; }}>Can you make it?</p>
      {reply.answer !== null && <span className="meta">Saved reply: {answerLabels[reply.answer]}</span>}
      {nameHint && shortNameHint && <span className="meta" id={nameHintId}>{compactNameHint}</span>}
    </div>
    {nameHint && !shortNameHint && <p className="hint" id={nameHintId}>No saves without your name. Sharing it is optional.</p>}
    <div className={changing ? "reply-options sheet-rows" : "reply-answers"} role="group" aria-labelledby={questionId}
      aria-describedby={nameHint ? nameHintId : undefined}>
      {meetupAnswerSchema.options.map((answer) =>
        <Button key={answer} type="button" variant="secondary" autoFocus={changing && answer === reply.answer}
          aria-pressed={changing ? answer === reply.answer : undefined} pending={action.pending && sending === answer} aria-disabled={busy || undefined}
          ref={(node) => { if (node && changing && answer === reply.answer && !message) outcome.current = node; }}
          onClick={(event) => choose(answer, event.currentTarget)}><Icon name={answerIcons[answer]} size={18} />{answerLabels[answer]}</Button>
      )}
      {changing && reply.answer !== null && <Button type="button" variant="secondary" pending={action.pending && sending === "clear"} aria-disabled={busy || undefined}
        onClick={() => send("clear", { answer: null, participationMode: null, declineReason: null })}><Icon name="x" size={18} />Remove my reply</Button>}
    </div>
  </>;
  const reasonsPanel = reasonsOpen && <div className="reply-reasons" role="group" aria-labelledby={reasonsId} aria-describedby={hintId}>
    <div className="reply-question">
      <p id={reasonsId}>What’s in the way? <span className="meta">(optional)</span></p>
      {!changing && <Button type="button" variant="quiet" aria-disabled={busy || undefined} onClick={() => { if (!busy) keep(); }}>{shared ? "Done" : "Skip"}</Button>}
    </div>
    <div className="reply-chips">
      {reasons.map((reason) => {
        const pressed = reply.declineReason === reason;
        return <Button key={reason} type="button" variant="secondary" aria-pressed={pressed} pending={action.pending && sending === "reason:" + reason}
          aria-disabled={busy || undefined}
          onClick={() => send("reason:" + reason, { answer: "no", participationMode: null, declineReason: pressed ? null : reason, shareNameWith: keptName })}>
          {pressed && <Icon name="check" size={16} />}{declineReasonLabels[reason]}
        </Button>;
      })}
    </div>
    <p className="hint" id={hintId}>The organizer sees how many chose each reason, never who.</p>
    {naming && (shared || naming.available) && !naming.needsNewReply && <div className="reply-naming">
      {shared && <p className="reply-message" tabIndex={-1} ref={sharingSaid}>
        {naming.available ? `Your name is shared with ${organizer}.` : `You chose to show ${organizer} your name. It isn’t shown right now.`}
      </p>}
      {naming.available && <p className="hint" tabIndex={-1} ref={shared ? undefined : sharingSaid}>
        Only {organizer} {shared ? "sees" : "will see"} your name on this reply. In a small group, reason totals can let someone guess your reason.
      </p>}
      <div><Button type="button" variant="secondary" pending={action.pending && (sending === "share" || sending === "hide")} aria-disabled={busy || undefined}
        onClick={() => shared ? chooseName("hide", null) : chooseName("share", naming.organizerId)}>
        {shared ? "Hide my name" : "Show my name to the organizer"}
      </Button></div>
    </div>}
    {naming?.needsNewReply && <p className="hint">To share your name with {organizer}, remove this reply and answer No again.</p>}
  </div>;
  const retry = <div className="reply-row">
      <InlineError key={retrying && action.pending ? retries - 1 : retries} className="reply-said">Your reply may not have been saved.</InlineError>
      <Button type="button" variant="secondary" pending={action.pending} aria-disabled={working || held || undefined}
        ref={(node) => { if (node) outcome.current = node; }} onClick={() => {
          if (working || held || inFlight.current) return;
          setRetrying(true);
          setRetries((count) => count + 1);
          if (inline?.retry) sendInline(inline.retry);
          else track(action.retry());
        }}>Try again</Button>
    </div>;
  return <div ref={root} className="reply" aria-busy={working} data-settling={settling ? "" : undefined} data-release-editing={working || uncertain || undefined}>
    {message && <p className="reply-message" tabIndex={-1} ref={(node) => { if (node) outcome.current = node; }}>{message}</p>}
    {uncertain && !optionsSheet ? retry : <>
      {agendaTitle ? <Button type="button" variant="quiet" className="agenda-reply-trigger" ref={changeButton}
          aria-label={reply.answer ? `Change reply for ${agendaTitle} (${replyStateLabel(reply.answer)})` : `Reply to ${agendaTitle}`}
          aria-haspopup="dialog" aria-disabled={busy || !!behind || undefined} pending={reading.pending} onClick={() => { if (!behind) changeReply(); }}>
          <ReplyChip state={reply.answer ?? "needed"} />
        </Button>
        : asking && !optionsSheet ? answers : reply.answer === null ? !optionsSheet &&
          <p className="reply-said" tabIndex={-1} ref={(node) => { if (node) outcome.current = node; }}>Your reply is cleared.</p>
        : <div className="reply-row">
          <span className="reply-mark" data-answer={reply.answer} aria-hidden="true"><Icon name={answerIcons[reply.answer]} size={17} /></span>
          <div className="reply-said">
            <p className="item-title" tabIndex={-1} ref={(node) => { if (node && !message) outcome.current = node; }}>{savedWords[reply.answer]}</p>
            <p className="meta">
              {compact && reply.answer === "yes" && compact.othersGoing > 0 && <span>with {compact.othersGoing} {compact.othersGoing === 1 ? "other" : "others"}</span>}
              {!compact && going && meetup.mode === "hybrid" && reply.participationMode && <span>{modeLabels[reply.participationMode]}</span>}
              {going && namesOn && !(inline && behind) && <span>
                {compact ? meetup.ownAttendanceShown ? "Name shown." : "Name hidden."
                  : meetup.ownAttendanceShown ? "Your name is on the attendee list." : "Your name is hidden from the attendee list."}{" "}
                <Link to="/c/$slug/profile" params={{ slug: community.slug }} hash="privacy">Privacy settings</Link>
              </span>}
              {!compact && reply.declineReason && <span>{declineReasonLabels[reply.declineReason]}</span>}
              {shared && naming.available && <span>Name shared with {organizer}.</span>}
            </p>
          </div>
          {!behind && <Button type="button" variant="quiet" ref={changeButton} aria-haspopup="dialog" aria-disabled={busy || undefined}
            pending={!!compact && reading.pending} onClick={changeReply}>Change</Button>}
        </div>}
      {behind && <div className="reply-row">
        <InlineError key={reading.pending ? retries - 1 : retries} className="reply-said">We couldn’t load the latest details.</InlineError>
        <Button type="button" variant="secondary" pending={reading.pending} aria-disabled={busy || undefined} onClick={() => {
          if (busy) return;
          setRetries((count) => count + 1);
          void reading.run(() => readBack(behind.id, behind.input, true));
        }}>Try again</Button>
      </div>}
      {!optionsSheet && !behind && reply.answer === "maybe" && maybeNote}
      {!optionsSheet && reasonsPanel}
      {!optionsSheet && <InlineError>{error}</InlineError>}
    </>}
    {optionsSheet && <Sheet title={changing ? reply.answer === null ? "Reply to Meetup" : "Change Your Reply" : "Can’t Go"} opener={changeButton} onClose={() => { if (!working) keep(); }}>
      <div className="reply reply-options-sheet" data-settling={settling ? "" : undefined}>
        {(agendaTitle ?? compact?.title) && <p className="item-title">{agendaTitle ?? compact?.title}</p>}
        {uncertain ? retry : <>{changing && answers}{reasonsPanel}
          <InlineError>{sheetChanged ? sheetVersion?.proposalRevision === meetup.proposalRevision ? replyChangedWords : changedWords : error}</InlineError>
        </>}
      </div>
    </Sheet>}
    {joining && <JoinSheet held={held} answer={joining.answer} saved={meetup.ownRsvp.participationMode} opener={opener}
      changed={joining.proposalRevision !== meetup.proposalRevision || joining.version !== meetup.ownRsvp.version || meetup.mode !== "hybrid"}
      onClose={() => setJoining(undefined)} onSave={(participationMode) => {
        setJoining(undefined);
        send(joining.answer, { answer: joining.answer, participationMode, declineReason: null }, joining);
      }} />}
  </div>;
}

const joinModes = ["in-person", "online"] as const;

/** Asks how a member will join a hybrid Meetup. Closing it saves nothing. */
function JoinSheet({ answer, saved, changed, held, opener, onClose, onSave }: {
  held: boolean;
  answer: Joining;
  saved: MeetupRsvp["participationMode"];
  /** The Meetup or the reply changed since the sheet opened. */
  changed: boolean;
  opener: { readonly current: HTMLButtonElement | null };
  onClose: () => void;
  onSave: (mode: (typeof joinModes)[number]) => void;
}) {
  const [mode, setMode] = useState(saved);
  const [missing, setMissing] = useState(false);
  const settling = useSettling("open", "");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (changed || held) return;
    if (mode) onSave(mode);
    else setMissing(true);
  }
  return <Sheet title="How will you join?" opener={opener} onClose={() => { if (!settling) onClose(); }}>
    <form className="reply-join" onSubmit={submit} noValidate data-settling={settling ? "" : undefined}>
      <p className="hint">Your reply: {answerLabels[answer]}</p>
      <fieldset>
        <legend className="sr-only">How will you join?</legend>
        {joinModes.map((option) => <label key={option}>
          <input type="radio" name="participationMode" value={option} checked={mode === option} disabled={changed} onChange={() => {
            setMode(option);
            setMissing(false);
          }} />{modeLabels[option]}
        </label>)}
      </fieldset>
      <InlineError>{changed ? changedWords : missing && "Choose how you’ll join."}</InlineError>
      <div className="dialog-actions"><Button type="submit" disabled={changed || held}>Save</Button></div>
    </form>
  </Sheet>;
}
