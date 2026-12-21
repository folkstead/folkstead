import { useEffect, useRef, useState } from "react";
import { isNative, openNativeSmsDraft } from "#platform/web";
import { Button, InlineError } from "@folkstead/ui/controls";
import { smsDraftUrl } from "./sms-draft";

type TextHandoff = "share" | "native" | "ios" | "android";

export function invitationTextHandoff(phone: boolean): TextHandoff | undefined {
  if (!phone && !isNative) return;
  if (typeof navigator.share === "function") return "share";
  if (isNative) return "native";
  if (/Android/i.test(navigator.userAgent)) return "android";
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
}

export function InvitationHandoff({ message, expiresAt, handoff, disabled, dismiss, setNotice }: {
  message: string;
  expiresAt: string;
  handoff: TextHandoff | undefined;
  disabled: boolean;
  dismiss: () => void;
  setNotice: (notice: string) => void;
}) {
  const [expired, setExpired] = useState(false);
  const [opening, setOpening] = useState(false);
  const [handedOff, setHandedOff] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [manual, setManual] = useState(false);
  const fullMessage = useRef<HTMLTextAreaElement>(null);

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

  async function text() {
    if (!handoff || !canUseLink()) return;
    setOpening(true);
    setShareFailed(false);
    try {
      if (handoff === "share") await navigator.share({ text: message });
      else if (handoff === "native") await openNativeSmsDraft(message);
      else window.location.assign(smsDraftUrl(handoff, message));
      setHandedOff(true);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareFailed(true);
    } finally {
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
    <h3>Invitation Message</h3>
    <div className="stack-tight">
      <p><strong>{handedOff ? "Folkstead didn’t send this one." : handoff
        ? "Not sent yet. Text it to them yourself." : "Not sent yet. Copy it and send it yourself."}</strong></p>
      <p className="meta">{handoff === "share" ? "Choose Messages, pick their contact and tap Send."
        : handoff ? "Pick their contact in Messages and tap Send."
          : "Paste the full invitation into a message and send it to them."}</p>
    </div>
    <div className="invitation-message">{message}</div>
    <div className="row">
      {handoff && <Button type="button" disabled={disabled || opening} onClick={() => void text()}>Text invitation</Button>}
      <Button type="button" variant={handoff ? "secondary" : "primary"} disabled={disabled} onClick={() => void copy()}>Copy invitation</Button>
      <Button type="button" variant="quiet" onClick={dismiss}>Dismiss</Button>
    </div>
    {shareFailed && <div className="stack-tight">
      <InlineError>We couldn’t open sharing. Try again or copy the invitation.</InlineError>
      <div><Button type="button" variant="secondary" disabled={disabled || opening} onClick={() => void text()}>Try again</Button></div>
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
