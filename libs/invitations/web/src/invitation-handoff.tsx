import { useEffect, useRef, useState } from "react";
import { isNative, openNativeSmsDraft } from "#platform/web";
import { Button, InlineError } from "@folkstead/ui/controls";
import { smsDraftUrl, textHandoffFor } from "./sms-draft";

type TextHandoff = ReturnType<typeof textHandoffFor>;

export function invitationTextHandoff(phone: boolean): TextHandoff {
  return textHandoffFor({
    phone, native: isNative, webShare: typeof navigator.share === "function",
    userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints,
  });
}

export function InvitationHandoff({ message, expiresAt, handoff, disabled, dismiss, setNotice, heading: Heading = "h3" }: {
  message: string;
  expiresAt: string;
  handoff: TextHandoff;
  disabled: boolean;
  /** Left out where the link stays until the member moves on. */
  dismiss?: () => void;
  setNotice: (notice: string) => void;
  /** Right under a page title it is a second-level heading. */
  heading?: "h2" | "h3";
}) {
  const [expired, setExpired] = useState(false);
  const [opening, setOpening] = useState(false);
  const [handedOff, setHandedOff] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [manual, setManual] = useState(false);
  const fullMessage = useRef<HTMLTextAreaElement>(null);
  const textButton = useRef<HTMLButtonElement>(null);
  const textUnavailable = disabled || opening;

  useEffect(() => {
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, Date.parse(expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  useEffect(() => {
    if (manual) {
      fullMessage.current?.focus();
      fullMessage.current?.select();
    }
  }, [manual]);

  function canUseLink() {
    if (Date.parse(expiresAt) > Date.now()) return true;
    setExpired(true);
    return false;
  }

  async function text(trigger: HTMLButtonElement) {
    if (!handoff || textUnavailable || !canUseLink()) return;
    setOpening(true);
    let failed = false;
    try {
      if (handoff === "share") await navigator.share({ text: message });
      else if (handoff === "native") await openNativeSmsDraft(message);
      else window.location.assign(smsDraftUrl(handoff, message));
      setHandedOff(true);
    } catch (error) {
      failed = !(error instanceof DOMException && error.name === "AbortError");
    } finally {
      if (!failed && (document.activeElement === trigger || document.activeElement === document.body)) {
        textButton.current?.focus();
      }
      setShareFailed(failed);
      setOpening(false);
    }
  }

  async function copy() {
    if (!canUseLink()) return;
    setNotice("");
    try {
      await navigator.clipboard.writeText(message);
      setCopyFailed(false);
      setManual(false);
      setNotice("Invitation copied.");
    } catch {
      setCopyFailed(true);
    }
  }

  if (expired || Date.parse(expiresAt) <= Date.now()) return <p>This invitation has expired.</p>;

  return <section className="form-stack" aria-label="Invitation message">
    <Heading tabIndex={-1}>Invitation Message</Heading>
    <div className="stack-tight">
      <p><strong>{handedOff ? "Folkstead didn’t send this one." : handoff
        ? "Not sent yet. Text it to them yourself." : "Not sent yet. Copy it and send it yourself."}</strong></p>
      <p className="meta">{handoff === "share" ? "Choose Messages, pick their contact and tap Send."
        : handoff ? "Pick their contact in Messages and tap Send."
          : "Paste the full invitation into a message and send it to them."}</p>
    </div>
    <div className="invitation-message">{message}</div>
    <div className="row">
      {handoff && <Button ref={textButton} type="button" aria-disabled={textUnavailable || undefined}
        onClick={(event) => void text(event.currentTarget)}>Text invitation</Button>}
      <Button type="button" variant={handoff ? "secondary" : "primary"} disabled={disabled} onClick={() => void copy()}>Copy invitation</Button>
      {dismiss && <Button type="button" variant="quiet" onClick={dismiss}>Dismiss</Button>}
    </div>
    {shareFailed && <div className="stack-tight">
      <InlineError>We couldn’t open sharing. Try again or copy the invitation.</InlineError>
      <div><Button type="button" variant="secondary" aria-disabled={textUnavailable || undefined}
        onClick={(event) => void text(event.currentTarget)}>Try again</Button></div>
    </div>}
    {copyFailed && <div className="stack-tight">
      <InlineError>We couldn’t copy the invitation. Select the full message and use Copy on your device.</InlineError>
      <div><Button type="button" variant="secondary" disabled={disabled} onClick={() => {
        if (!canUseLink()) return;
        if (manual) {
          fullMessage.current?.focus();
          fullMessage.current?.select();
        } else setManual(true);
      }}>Select full message</Button></div>
      {manual && <textarea ref={fullMessage} aria-label="Full invitation message" readOnly value={message} rows={5} />}
    </div>}
  </section>;
}
