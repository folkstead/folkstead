import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent, ReactNode } from "react";
import { flushSync } from "react-dom";
import type { ZodType } from "zod";
import { chatEmojiSchema } from "@folkstead/contracts/chat";
import type { ChatEmoji, ChatMessage, SetChatReaction } from "@folkstead/contracts/chat";
import { messagePlainText } from "@folkstead/contracts/message-markdown";
import { Button, Field, InlineError } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { Sheet } from "@folkstead/ui/sheet";
import { api, ApiError, formatFullTime, formatNearPosted, localZone, NoticeContext, useNow } from "#platform/web";
import { useMentionSuggestions } from "#messaging/web";

const holdDelay = 500;
const holdTolerance = 10;

const reactionLabels = {
  like: { icon: "👍", label: "Like" },
  love: { icon: "❤️", label: "Love" },
  laugh: { icon: "😂", label: "Laugh" },
  celebrate: { icon: "🎉", label: "Celebrate" },
  surprised: { icon: "😮", label: "Surprised" },
  "folded-hands": { icon: "🙏", label: "Folded hands" },
} satisfies Record<ChatEmoji, { icon: string; label: string }>;

type Panel = "none" | "sheet" | "picker" | "remove" | "report" | "edit";

function formatClock(value: string) {
  return new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(new Date(value));
}

/** When a message was sent, on the clock: the day chip above it says the day, and the title says both. */
export function MessageTime({ at }: { at: string }) {
  return <time className="chat-message-time" dateTime={at} title={formatFullTime(at, localZone())}>{formatClock(at)}</time>;
}

/** When a post went up, in near time, with the whole date and time as its title. */
export function PostTime({ at }: { at: string }) {
  const now = useNow();
  const zone = localZone();
  return <time dateTime={at} title={formatFullTime(at, zone)}>{formatNearPosted(at, zone, now)}</time>;
}

/** True when a click lands on the dialog's backdrop rather than on the dialog itself. */
function isBackdrop({ currentTarget, target, clientX, clientY }: MouseEvent<HTMLDialogElement>) {
  if (target !== currentTarget) return false;
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX > right || clientY < top || clientY > bottom;
}

function excerptOf(text: string) {
  return text.length > 160 ? text.slice(0, 160).trimEnd() + "…" : text;
}

/**
 * One message, as a bubble or a post card, with its actions: a hover toolbar on desktop, the shared sheet (opened by a touch tap,
 * a hold, or the "Message actions" button), dialogs for reactions, removal, and reports, and an inline editor.
 *
 * It knows nothing about feeds: the caller says what the viewer may do and where the message lives, so a shared feed and
 * a direct conversation can differ in permissions without changing the bubble.
 */
export function MessageBubble({
  message, messagePath, parseMessage, shareLink, author, post, fallbackText, canPost, canReact, canPin, canRemove, report,
  mentions, highlighted, grouped, last, sender, avatar, cards, foot, onReply, onChanged, children,
}: {
  message: ChatMessage;
  /** The API path of this message; reactions, pin, edit, and remove are requests beneath it. */
  messagePath: string;
  parseMessage: ZodType<ChatMessage>;
  /** The link that "Copy link" puts on the clipboard. */
  shareLink: string;
  /** Who sent it, as the action sheet's excerpt names them. */
  author: string;
  /** Draws a card across the timeline instead of a bubble. */
  post: boolean;
  /** Stands in for a body-less message in the action sheet and the remove confirmation. */
  fallbackText: string;
  /** The viewer may reply, and edit their own messages. */
  canPost: boolean;
  canReact: boolean;
  /** The viewer may pin and unpin. */
  canPin: boolean;
  /** The viewer may remove this message; removing another member's message requires a reason. */
  canRemove: boolean;
  /** Renders the report form for this message, or is undefined when the viewer may not report it. */
  report: ((close: () => void) => ReactNode) | undefined;
  /** Offers member suggestions while editing; undefined where there are no mentions, as in a direct conversation. */
  mentions: { communityId: string; everyone: boolean } | undefined;
  highlighted: boolean;
  /** It continues the group above it, and so shows no name. */
  grouped: boolean;
  /** It ends its group, and so has the avatar and the bubble's corner. */
  last: boolean;
  /** The line above the bubble, or the same words for assistive technology only. Every message says who sent it and when. */
  sender: ReactNode;
  avatar?: ReactNode;
  /** Cards under the bubble: a poll, a Quick Invite, or a shared item. */
  cards?: ReactNode;
  /** The line under the viewer's own bubble. */
  foot?: ReactNode;
  onReply: () => void;
  onChanged: (message: ChatMessage) => void;
  /** What the bubble holds. Without it there is no bubble. */
  children?: ReactNode;
}) {
  const [panel, setPanel] = useState<Panel>("none");
  const [body, setBody] = useState(message.body ?? "");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [reviewedVersion, setReviewedVersion] = useState(message.version);
  const [copyError, setCopyError] = useState("");
  const setNotice = useContext(NoticeContext);
  const [reactionPending, setReactionPending] = useState(false);
  const [failedReaction, setFailedReaction] = useState<SetChatReaction>();
  const [pinPending, setPinPending] = useState(false);
  const [pinError, setPinError] = useState(false);
  const pinAttempt = useRef<{ pinned: boolean; key: string }>();
  const [heldChip, setHeldChip] = useState<{ reaction: ChatMessage["reactions"][number]; trigger: HTMLButtonElement }>();
  const reactionInFlight = useRef(false);
  const article = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const desktopMore = useRef<HTMLButtonElement>(null);
  const touchMore = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const openedByGesture = useRef(false);
  const awaitingNewPress = useRef(false);
  const backdropPressed = useRef(false);
  const gesture = useRef<{
    timer: ReturnType<typeof setTimeout>;
    scroller: Element;
    anotherPointer: (event: globalThis.PointerEvent) => void;
    pointerId: number;
    x: number;
    y: number;
    tapBubble: Element | null;
  } | null>(null);
  const attempt = useRef<{ payload: string; key: string }>();
  const mention = useMentionSuggestions({
    communityId: mentions?.communityId ?? "", everyone: mentions?.everyone ?? false, enabled: mentions !== undefined,
    value: body, maxLength: 2_000, onValueChange: setBody,
  });
  const headingId = useId();
  const excerptId = useId();
  const actionable = !message.removed;
  const active: Panel = actionable ? panel : "none";
  const canEdit = canPost && message.isOwn && !message.notice && !message.poll;
  const path = messagePath;
  const chipDisappeared = heldChip && !message.reactions.some(({ emoji }) => emoji === heldChip.reaction.emoji);
  const visibleReactions = chipDisappeared ? [...message.reactions, heldChip.reaction] : message.reactions;

  /** Focus the control that opened a panel, or the nearest visible "Message actions" control, or the message itself. */
  function restoreFocus(from: HTMLElement | null) {
    const visible = [from, desktopMore.current, touchMore.current].find((element) => element?.isConnected && element.getClientRects().length > 0);
    (visible ?? (from?.isConnected ? from : undefined) ?? touchMore.current ?? article.current)?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (active === "edit") {
      article.current?.querySelector<HTMLTextAreaElement>(".chat-inline-form textarea")?.focus({ preventScroll: true });
    } else if (active !== "none") {
      const node = dialog.current;
      if (node && !node.open) node.showModal();
      (node?.querySelector<HTMLElement>("[data-initial-focus]") ?? node?.querySelector<HTMLElement>("input, textarea"))?.focus({ preventScroll: true });
    } else if (opener.current) {
      const from = opener.current;
      opener.current = null;
      if (openedByGesture.current) article.current?.focus({ preventScroll: true });
      else restoreFocus(from);
    }
  }, [active]);

  useLayoutEffect(() => {
    if (!heldChip || reactionPending) return;
    if (chipDisappeared && document.activeElement === heldChip.trigger) restoreFocus(null);
    setHeldChip(undefined);
  }, [heldChip, reactionPending, chipDisappeared]);

  const cancelGesture = useCallback(() => {
    const current = gesture.current;
    if (!current) return;
    clearTimeout(current.timer);
    current.scroller.removeEventListener("scroll", cancelGesture);
    current.scroller.ownerDocument.removeEventListener("pointerdown", current.anotherPointer, true);
    gesture.current = null;
  }, []);
  useEffect(() => cancelGesture, [actionable, panel, cancelGesture]);

  function open(next: Exclude<Panel, "none">, from?: HTMLElement | null) {
    if (from !== undefined) opener.current = from;
    openedByGesture.current = false;
    backdropPressed.current = false;
    setError("");
    setCopyError("");
    if (next === "edit") {
      dialog.current?.close();
      setBody(message.body ?? "");
    }
    if (next === "edit" || next === "remove") {
      setReviewedVersion(message.version);
      setStale(false);
      attempt.current = undefined;
    }
    setPanel(next);
  }

  function closePanel() {
    dialog.current?.close();
    setPanel("none");
  }

  function openFromGesture() {
    if (window.getSelection()?.isCollapsed === false) return;
    open("sheet", touchMore.current);
    openedByGesture.current = true;
    awaitingNewPress.current = true;
  }

  function startGesture(event: PointerEvent<HTMLElement>) {
    if (!actionable || panel !== "none" || !event.isPrimary || event.pointerType === "mouse") return;
    if (!(event.target instanceof Element) || event.target.closest("[data-no-message-hold]")) return;
    // The sender control opts into holds and keeps its own tap.
    const control = event.target.closest("button, a, input, textarea, select, label, [contenteditable], [role='button'], [role='link']");
    if (control && !control.hasAttribute("data-hold-through")) return;
    cancelGesture();
    const scroller = event.currentTarget.closest(".chat-timeline");
    if (!scroller) return;
    const { pointerId, clientX: x, clientY: y } = event;
    const tapBubble = !control && event.pointerType === "touch" ? event.target.closest(".chat-bubble") : null;
    const anotherPointer = (next: globalThis.PointerEvent) => {
      if (next.pointerType === "touch" && next.pointerId !== pointerId) cancelGesture();
    };
    const timer = setTimeout(() => {
      cancelGesture();
      openFromGesture();
    }, holdDelay);
    scroller.addEventListener("scroll", cancelGesture, { passive: true });
    scroller.ownerDocument.addEventListener("pointerdown", anotherPointer, true);
    gesture.current = { timer, scroller, anotherPointer, pointerId, x, y, tapBubble };
  }

  function moveGesture(event: PointerEvent<HTMLElement>) {
    const start = gesture.current;
    if (start?.pointerId === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > holdTolerance) cancelGesture();
  }

  function finishGesture(event: PointerEvent<HTMLElement>) {
    moveGesture(event);
    const start = gesture.current;
    if (start?.pointerId !== event.pointerId) return;
    cancelGesture();
    if (start.tapBubble && event.target instanceof Node && start.tapBubble.contains(event.target)) openFromGesture();
  }

  async function react(input: SetChatReaction, trigger?: HTMLButtonElement) {
    if (reactionInFlight.current) return;
    reactionInFlight.current = true;
    setReactionPending(true);
    try {
      const next = await api(path + "/reactions", parseMessage, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      if (trigger === document.activeElement) restoreFocus(null);
      setFailedReaction(undefined);
      onChanged(next);
    } catch {
      setFailedReaction(input);
    } finally {
      reactionInFlight.current = false;
      setReactionPending(false);
    }
  }

  const reactionBlocked = reactionPending || !!failedReaction || !canReact;

  function reactionChip(emoji: ChatEmoji) {
    const reaction = visibleReactions.find((item) => item.emoji === emoji);
    const { icon, label } = reactionLabels[emoji];
    const count = reaction?.count ?? 0;
    const pressed = reaction?.isOwn ?? false;
    return <Button key={emoji} type="button" variant="secondary" className="chat-reaction"
      aria-label={`${label}, ${count} ${count === 1 ? "reaction" : "reactions"}`}
      aria-pressed={pressed} aria-disabled={reactionBlocked}
      onClick={(event) => {
        if (reactionBlocked || reactionInFlight.current) return;
        if (reaction) setHeldChip({ reaction, trigger: event.currentTarget });
        void react({ emoji, active: !pressed, operationKey: crypto.randomUUID() });
      }}>
      <span aria-hidden="true">{icon}</span> {count}
    </Button>;
  }

  /** Reaction choices for the sheet and picker: choosing one closes the dialog, and any failure is retried inline. */
  function reactionOptions() {
    return <div className="chat-reaction-options" role="group" aria-label="Choose a reaction">
      {chatEmojiSchema.options.map((emoji) => {
        const pressed = message.reactions.find((item) => item.emoji === emoji)?.isOwn ?? false;
        const { icon, label } = reactionLabels[emoji];
        return <Button key={emoji} type="button" variant="secondary" className="chat-reaction-option" aria-label={label}
          aria-pressed={pressed} aria-disabled={reactionBlocked}
          onClick={() => {
            if (reactionBlocked || reactionInFlight.current) return;
            closePanel();
            void react({ emoji, active: !pressed, operationKey: crypto.randomUUID() });
          }}>
          <span aria-hidden="true">{icon}</span>
        </Button>;
      })}
    </div>;
  }

  async function copy(text: string, done: string, failed: string) {
    setCopyError("");
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(text);
      closePanel();
      setNotice(done);
    } catch {
      setCopyError(failed);
    }
  }

  /** Closes the sheet before the reply takes focus: the page behind an open sheet cannot have it. */
  function replyFromSheet() {
    opener.current = null;
    flushSync(closePanel);
    onReply();
  }

  async function setPin(pinned: boolean) {
    if (pinPending) return;
    setPinPending(true);
    setPinError(false);
    if (pinAttempt.current?.pinned !== pinned) pinAttempt.current = { pinned, key: crypto.randomUUID() };
    try {
      const next = await api(path + "/pin", parseMessage, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned, operationKey: pinAttempt.current.key }),
      });
      pinAttempt.current = undefined;
      onChanged(next);
    } catch {
      setPinError(true);
    } finally {
      setPinPending(false);
    }
  }

  async function mutate(kind: "edit" | "remove") {
    setPending(true);
    setError("");
    const payload = JSON.stringify(kind === "edit"
      ? { body, expectedVersion: reviewedVersion }
      : { expectedVersion: reviewedVersion, ...(reason.trim() ? { reason } : {}) });
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: crypto.randomUUID() };
    const operationKey = attempt.current.key;
    try {
      const next = await api(path, parseMessage, {
        method: kind === "edit" ? "PATCH" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "edit"
          ? { body, expectedVersion: reviewedVersion, operationKey }
          : { expectedVersion: reviewedVersion, operationKey, ...(reason.trim() ? { reason } : {}) }),
      });
      attempt.current = undefined;
      onChanged(next);
      closePanel();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "CHAT_VERSION_CONFLICT") {
        setError("This message changed. Your draft is still here; review the latest message before saving again.");
        setStale(true);
      } else {
        setError("We couldn’t save that change. Try again.");
      }
    } finally {
      setPending(false);
    }
  }

  const reviewLatest = stale && <Button type="button" variant="secondary" onClick={() => { setReviewedVersion(message.version); setStale(false); setError(""); attempt.current = undefined; }}>Review latest message</Button>;
  const reportDialog = active === "report";
  const removeDialog = active === "remove";
  const ownerReason = removeDialog && !message.isOwn;
  const excerpt = () => excerptOf(message.body === null ? fallbackText : messagePlainText(message.body) || message.body);
  const dialogOpen = active === "picker" || removeDialog || reportDialog;

  return <article ref={article} tabIndex={-1} id={"message-" + message.id}
    className={"chat-message" + (post ? " chat-post" : message.isOwn ? " own-message" : "") + (actionable ? " chat-message-actionable" : "")}
    data-sequence={message.sequence} data-mentions-you={message.mentionsYou || undefined} data-highlighted={highlighted || undefined} data-grouped={grouped || undefined} data-last={last || undefined}
    data-selected={active === "sheet" || undefined}
    onPointerDownCapture={() => { awaitingNewPress.current = false; }}
    onClickCapture={(event) => {
      // The click after a tap or hold can hit the new sheet without a new pointerdown.
      // Keyboard and assistive activation have no click count and need no pointer press.
      if (!awaitingNewPress.current || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    }}
    onPointerDown={startGesture} onPointerMove={moveGesture} onPointerUp={finishGesture}
    onPointerCancel={cancelGesture} onLostPointerCapture={cancelGesture}
    onContextMenu={(event) => { if (gesture.current || panel === "sheet") event.preventDefault(); }}>
    {message.mentionsYou && !message.removed && <span className="sr-only">Mentions you</span>}
    {sender}
    <div className="chat-message-body">
      {actionable && <>
        <div className="chat-message-toolbar" hidden={active === "edit"}>
          {canReact && <Button variant="quiet" aria-label="Add reaction" title="Add reaction" aria-haspopup="dialog"
            onClick={(event) => open("picker", event.currentTarget)}><Icon name="smile-plus" size={16} /></Button>}
          {canPost && <Button variant="quiet" aria-label="Reply" title="Reply" onClick={onReply}><Icon name="reply" size={16} /></Button>}
          {canEdit && <Button variant="quiet" aria-label="Edit" title="Edit" onClick={(event) => open("edit", event.currentTarget)}><Icon name="pencil" size={16} /></Button>}
          {canRemove && <Button variant="quiet" className="chat-danger-icon" aria-label="Remove" title="Remove" aria-haspopup="dialog"
            onClick={(event) => open("remove", event.currentTarget)}><Icon name="trash" size={16} /></Button>}
          <Button ref={desktopMore} variant="quiet" aria-label="Message actions" title="Message actions" aria-haspopup="dialog"
            onClick={(event) => open("sheet", event.currentTarget)}><Icon name="more" size={16} /></Button>
        </div>
        <Button ref={touchMore} variant="quiet" className="chat-message-more" aria-label="Message actions" aria-haspopup="dialog" hidden={active === "edit"}
          onClick={(event) => open("sheet", event.currentTarget)}><Icon name="more" size={20} /></Button>
      </>}
      {avatar && <div className="chat-message-avatar">{avatar}</div>}
      {children && <div className="chat-bubble">{children}</div>}
      {cards}
    </div>
    {actionable && visibleReactions.length > 0 && <div className="row chat-reactions" aria-label="Reactions" role="group">
      {chatEmojiSchema.options.map((emoji) => visibleReactions.some((reaction) => reaction.emoji === emoji) && reactionChip(emoji))}
    </div>}
    {actionable && failedReaction && <div className="row">
      <InlineError>We couldn’t save your reaction.</InlineError>
      <Button variant="secondary" aria-disabled={reactionPending} onClick={(event) => void react(failedReaction, event.currentTarget)}>Retry reaction</Button>
    </div>}
    {pinError && <InlineError>We couldn’t update the pin. Try again.</InlineError>}
    {active === "edit" && <form className="chat-inline-form form-stack" data-release-editing onSubmit={(event) => { event.preventDefault(); void mutate("edit"); }}>
      <div className="mention-field">
        <Field as="textarea" label="Edit message" error={error || undefined} controlProps={{ value: body, ...mention.inputProps, maxLength: 2_000, required: true }} />
        {mention.list}
      </div>
      {reviewLatest}
      <div className="row"><Button type="submit" pending={pending} disabled={stale}>Save changes</Button><Button type="button" variant="quiet" onClick={closePanel}>Cancel</Button></div>
    </form>}
    {foot}
    {active === "sheet" && <Sheet title="Message Actions" onClose={closePanel}>
      <div className="chat-sheet-message">
        <p className="chat-message-meta"><span className="author">{author}</span>{post ? <PostTime at={message.createdAt} /> : <MessageTime at={message.createdAt} />}</p>
        <blockquote><span>{excerpt()}</span></blockquote>
      </div>
      {canReact && reactionOptions()}
      <hr />
      <ul className="sheet-rows">
        {canPost && <li><button type="button" onClick={replyFromSheet}><Icon name="reply" />Reply</button></li>}
        {canEdit && <li><button type="button" onClick={() => open("edit")}><Icon name="pencil" />Edit</button></li>}
        {message.body !== null && <li><button type="button" onClick={() => void copy(message.body ?? "", "Text copied.", "We couldn’t copy the text. Please try again.")}><Icon name="copy" />Copy text</button></li>}
        <li><button type="button" onClick={() => void copy(shareLink, "Link copied.", "We couldn’t copy the link. Please try again.")}><Icon name="link" />Copy link</button></li>
        {canPin && <li><button type="button" aria-disabled={pinPending} onClick={() => { closePanel(); void setPin(!message.pinned); }}>
          <Icon name="pin" />{message.pinned ? "Unpin for everyone" : "Pin for everyone"}</button></li>}
        {report && <li><button type="button" className="chat-danger-row" onClick={() => open("report")}><Icon name="flag" />Report</button></li>}
        {canRemove && <li><button type="button" className="chat-danger-row" onClick={() => open("remove")}><Icon name="trash" />Remove</button></li>}
      </ul>
      <InlineError>{copyError}</InlineError>
    </Sheet>}
    {dialogOpen && <dialog ref={dialog}
      className={"chat-dialog" + (active === "picker" ? " chat-reaction-picker" : "")}
      role={removeDialog && message.isOwn ? "alertdialog" : undefined}
      aria-labelledby={reportDialog ? undefined : headingId} aria-label={reportDialog ? "Report message" : undefined}
      aria-describedby={removeDialog ? excerptId : undefined}
      onCancel={(event) => { event.preventDefault(); if (!pending) closePanel(); }}
      onPointerDown={(event) => { backdropPressed.current = isBackdrop(event); }}
      onPointerCancel={() => { backdropPressed.current = false; }}
      onClick={(event) => {
        // Releasing the long press can send a click to the newly opened backdrop.
        const clicked = backdropPressed.current && isBackdrop(event);
        backdropPressed.current = false;
        if (clicked && !pending) closePanel();
      }}>
      {active === "picker" && <>
        <h2 id={headingId}>Add reaction</h2>
        {reactionOptions()}
        <div className="row"><Button type="button" variant="quiet" data-initial-focus onClick={closePanel}>Cancel</Button></div>
      </>}
      {removeDialog && <>
        <h2 id={headingId}>Remove message?</h2>
        <blockquote id={excerptId} className="chat-message-excerpt">{excerpt()}</blockquote>
        <form className="chat-inline-form form-stack" data-release-editing={reason.trim() !== "" || pending || undefined}
          onSubmit={(event) => { event.preventDefault(); void mutate("remove"); }}>
          {ownerReason && <Field label="Reason" error={error || undefined} controlProps={{ value: reason, onChange: (event) => setReason(event.target.value), maxLength: 500, required: true }} />}
          {!ownerReason && error && <InlineError>{error}</InlineError>}
          {reviewLatest}
          <div className="row">
            <Button type="submit" variant="danger" pending={pending} disabled={stale || (ownerReason && !reason.trim())}>Remove message</Button>
            <Button type="button" variant="quiet" disabled={pending} data-initial-focus={!ownerReason || undefined} onClick={closePanel}>Cancel</Button>
          </div>
        </form>
      </>}
      {reportDialog && report?.(closePanel)}
    </dialog>}
  </article>;
}
