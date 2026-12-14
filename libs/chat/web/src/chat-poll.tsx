import { useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { createChatPollSchema, pollOptionLimit, pollOptionMax, pollQuestionMax } from "@folkstead/contracts/chat-poll";
import type { ChatPoll, CreateChatPoll, SetChatPoll } from "@folkstead/contracts/chat-poll";
import type { ChatMessage } from "@folkstead/contracts/chat";
import { Button, InlineError, Textarea } from "@folkstead/ui/controls";
import { ModalDialog } from "@folkstead/ui/modal-dialog";
import { api, ApiError, useCreateOperation } from "#platform/web";
import type { ThreadSource } from "./chat";
import "./chat-poll.css";

const directPollTotalsHint = "The totals can reveal how the other person voted.";

export function CreatePollDialog({ direct, existingAttachment, onClose, onCreate }: {
  direct: boolean;
  existingAttachment: string | undefined;
  onClose: () => void;
  onCreate: (poll: CreateChatPoll, request: (body: object) => RequestInit) => Promise<void>;
}) {
  const titleId = useId();
  const nextId = useRef(2);
  const inFlight = useRef(false);
  const focusedOption = useRef<HTMLInputElement>(null);
  const [options, setOptions] = useState([{ id: 0, label: "" }, { id: 1, label: "" }]);
  const [focusId, setFocusId] = useState<number>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const operation = useCreateOperation();

  useLayoutEffect(() => { focusedOption.current?.focus(); }, [focusId, options.length]);

  function close() {
    if (!inFlight.current) onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = new FormData(event.currentTarget);
    const draft = createChatPollSchema.safeParse({
      question: form.get("question"), options: options.map(({ label }) => label),
      showResultsWhileOpen: form.has("showResultsWhileOpen"),
    });
    if (!draft.success) {
      setError("Enter a question and give each option a different label.");
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      await onCreate(draft.data, (body) => operation.request(body));
    } catch {
      setError("We couldn’t create the poll. Try again.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <ModalDialog labelledBy={titleId} onClose={close} wide>
    <form className="stack chat-poll-editor" data-release-editing onSubmit={(event) => void submit(event)}>
      <h2 id={titleId}>Create a Poll</h2>
      {existingAttachment && <p className="hint">A message can have one attachment. Creating this poll will replace {existingAttachment}.</p>}
      <fieldset className="stack-tight" disabled={pending}>
        <label className="stack-tight">Question
          <Textarea name="question" rows={2} maxLength={pollQuestionMax} required />
        </label>
        {options.map(({ id, label }, index) => <div className="chat-poll-editor-option" key={id}>
          <label className="stack-tight">Option {index + 1}
            <input className="input" ref={id === focusId ? focusedOption : undefined} value={label} required maxLength={pollOptionMax}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setOptions((current) => current.map((option) => option.id === id ? { id, label: value } : option));
              }} />
          </label>
          {options.length > 2 && <Button type="button" variant="quiet" aria-label={"Remove option " + (index + 1)}
            onClick={() => {
              setFocusId(options[index - 1]?.id ?? options[1]?.id);
              setOptions((current) => current.filter((option) => option.id !== id));
            }}>Remove</Button>}
        </div>)}
        {options.length < pollOptionLimit && <Button type="button" variant="secondary" className="chat-poll-add"
          onClick={() => {
            const id = nextId.current++;
            setOptions((current) => [...current, { id, label: "" }]);
            setFocusId(id);
          }}>Add option</Button>}
        <label className="chat-poll-checkbox"><input type="checkbox" name="showResultsWhileOpen" /> Show totals while voting is open</label>
        <p className="hint">{direct
          ? "Both participants see totals when the poll closes. If you turn this on, they also see totals while voting is open. " + directPollTotalsHint
          : "Otherwise, totals appear when the poll closes. Individual votes are private."}</p>
      </fieldset>
      <InlineError>{error}</InlineError>
      <div className="row dialog-actions">
        <Button type="button" variant="quiet" disabled={pending} onClick={close}>{existingAttachment ? "Keep attachment" : "Cancel"}</Button>
        <Button type="submit" pending={pending}>Create poll</Button>
      </div>
    </form>
  </ModalDialog>;
}

type PollAction = { action: "vote"; optionIndex: number } | { action: "close" };

export function ChatPollCard({ messageId, question, poll, source, onChanged }: {
  messageId: string;
  question: string;
  poll: ChatPoll;
  source: ThreadSource;
  onChanged: (message: ChatMessage) => void;
}) {
  const headingId = useId();
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const focusAfterClose = useRef(false);
  const attempt = useRef<SetChatPoll>();
  const inFlight = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState<PollAction>();
  const [error, setError] = useState("");
  const total = poll.totals?.reduce((sum, count) => sum + count, 0);
  const direct = source.kind === "direct";
  const hiddenTotals = direct ? "Both participants see totals when the poll closes." : "Results appear when the poll closes.";

  useLayoutEffect(() => {
    if (poll.closed && focusAfterClose.current) {
      questionHeading.current?.focus({ preventScroll: true });
      focusAfterClose.current = false;
    } else if (confirm) {
      cancelButton.current?.focus();
    }
  }, [confirm, poll.closed]);

  async function change(action: PollAction) {
    if (inFlight.current || poll.closed) return;
    if (action.action === "vote" && (!source.canReact || poll.selectedOptionIndex === action.optionIndex)) return;
    if (action.action === "close" && !poll.canClose) return;
    const prior = attempt.current;
    const same = prior?.action === action.action && (action.action === "close" || (prior.action === "vote" && prior.optionIndex === action.optionIndex));
    const input = same ? prior : { ...action, operationKey: crypto.randomUUID() };
    attempt.current = input;
    inFlight.current = true;
    setPending(action);
    setError("");
    try {
      const changed = await api(source.base + "/messages/" + encodeURIComponent(messageId) + "/poll", source.parse.message, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      if (action.action === "close") focusAfterClose.current = true;
      onChanged(changed);
      attempt.current = undefined;
      setConfirm(false);
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : undefined;
      setError(code === "CHAT_POLL_CLOSED" ? "Voting has ended." : "We couldn’t update the poll. Try again.");
      if (code === "DIRECT_CONVERSATION_UNAVAILABLE") source.onSendRefused?.(code);
    } finally {
      inFlight.current = false;
      setPending(undefined);
    }
  }

  return <section className="chat-poll" aria-labelledby={headingId}
    onKeyDown={(event) => {
      if (event.key === "Escape" && confirm && !pending) {
        setConfirm(false);
        requestAnimationFrame(() => closeButton.current?.focus());
      }
    }}>
    <div className="chat-poll-header"><span className="chat-card-kind">Poll</span><span className="hint">{poll.closed ? "Closed" : "Open"}</span></div>
    <h3 id={headingId} ref={questionHeading} tabIndex={-1} className="item-title">{question}</h3>
    {direct ? <>
      {!poll.closed && source.canReact && <p className="hint">{poll.selectedOptionIndex === null
        ? "Choose one option." : "Choose another option to change your vote."}</p>}
      <p className="hint">{total !== undefined && "Both participants can see the totals. "}{directPollTotalsHint}</p>
    </> : <p className="hint">{poll.closed ? "Votes are private." : poll.selectedOptionIndex === null
      ? "Choose one option. Your vote is private." : "Your vote is private. Choose another option to change it."}</p>}
    <ul className="chat-poll-options">
      {poll.options.map((option, index) => {
        const selected = poll.selectedOptionIndex === index;
        const count = poll.totals?.[index];
        const content = <>
          {total !== undefined && total > 0 && !!count && <span className="chat-poll-fill" style={{ width: count / total * 100 + "%" }} aria-hidden="true" />}
          <span className="chat-poll-mark" aria-hidden="true">{selected ? "✓" : ""}</span>
          <span className="chat-poll-option-label">{option}{selected && (poll.closed || !source.canReact) && <span className="hint">Your vote</span>}</span>
          {count !== undefined && <span className="chat-poll-count">{count}<span className="sr-only">{count === 1 ? " vote" : " votes"}</span></span>}
        </>;
        return <li key={option}>
          {poll.closed || !source.canReact
            ? <div className="chat-poll-option" data-selected={selected}>{content}</div>
            : <Button type="button" variant="secondary" className="chat-poll-option" data-selected={selected} aria-pressed={selected}
              aria-disabled={Boolean(pending) || undefined} pending={pending?.action === "vote" && pending.optionIndex === index}
              onClick={() => void change({ action: "vote", optionIndex: index })}>{content}</Button>}
        </li>;
      })}
    </ul>
    <div className="chat-poll-header">
      <p className="hint" role="status">{total === undefined ? hiddenTotals : total + (total === 1 ? " vote" : " votes")}</p>
      {poll.canClose && !confirm && <Button type="button" variant="quiet" ref={closeButton} disabled={Boolean(pending)} onClick={() => setConfirm(true)}>Close poll</Button>}
    </div>
    {poll.canClose && confirm && <div className="chat-poll-confirm stack-tight">
      <p><strong>Close this poll?</strong></p>
      <p className="hint">{direct
        ? "Voting will end. Both participants will see the totals."
        : "Voting will end. Everyone in this conversation will see the totals."}</p>
      <div className="row">
        <Button type="button" variant="quiet" ref={cancelButton} disabled={Boolean(pending)} onClick={() => {
          setConfirm(false);
          requestAnimationFrame(() => closeButton.current?.focus());
        }}>Cancel</Button>
        <Button type="button" pending={pending?.action === "close"} disabled={pending?.action === "vote"} onClick={() => void change({ action: "close" })}>Close poll</Button>
      </div>
    </div>}
    <InlineError>{error}</InlineError>
  </section>;
}
