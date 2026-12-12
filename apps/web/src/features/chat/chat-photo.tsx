import { useId, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import type { ChatMessage, ChatPhoto as StoredPhoto } from "@folkstead/contracts/chat";
import { Button } from "@folkstead/ui/controls";
import { urls } from "../../native";

const captionLabelLength = 120;

/** Where the member's browser reads a message's photo. The server checks access on every request. */
export function chatPhotoUrl(messagePath: string) {
  return urls.api(messagePath + "/photo");
}

function excerpt(text: string) {
  return text.length > captionLabelLength ? text.slice(0, captionLabelLength).trimEnd() + "…" : text;
}

/** True when a click lands on the dialog's backdrop rather than on the dialog itself. */
function onBackdrop({ currentTarget, target, clientX, clientY }: MouseEvent<HTMLDialogElement>) {
  if (target !== currentTarget) return false;
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX > right || clientY < top || clientY > bottom;
}

// The viewer sits inside its message, so its touches must not start the message's press-and-hold.
const keepInside = (event: PointerEvent) => event.stopPropagation();

function PhotoViewer({ message, name, src, photo, onClose }: {
  message: ChatMessage; name: string; src: string; photo: StoredPhoto; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const descriptionId = useId();
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);
  function close() {
    // The page is inert while the dialog is modal, so it closes first and the caller then returns focus.
    dialog.current?.close();
    onClose();
  }
  return <dialog ref={dialog} className="chat-dialog chat-photo-viewer" aria-label={"Photo from " + name}
    aria-describedby={message.body ? descriptionId : undefined}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onPointerDown={keepInside} onPointerMove={keepInside} onPointerUp={keepInside} onPointerCancel={keepInside}
    onClick={(event) => { if (onBackdrop(event)) close(); }}>
    <div className="chat-photo-bar">
      <p className="chat-photo-sender">
        <span>{name}</span>
        <time dateTime={message.createdAt}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(message.createdAt))}</time>
      </p>
      <div className="chat-photo-actions">
        <Button asChild variant="quiet"><a href={src} download="photo.webp">Save</a></Button>
        <Button type="button" variant="quiet" data-initial-focus onClick={close}>Close</Button>
      </div>
    </div>
    <div className="chat-photo-stage"><img src={src} alt="" width={photo.width} height={photo.height} draggable={false} /></div>
    {message.body && <p className="chat-photo-caption reading-text" id={descriptionId}>{message.body}</p>}
  </dialog>;
}

/** A message's photo: a button that fills the bubble at its stored proportions and opens the photo full size. */
export function ChatPhoto({ message, photo, messagePath, name }: { message: ChatMessage; photo: StoredPhoto; messagePath: string; name: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const src = chatPhotoUrl(messagePath);
  return <>
    <button type="button" ref={trigger} className="chat-photo" data-hold-through aria-haspopup="dialog"
      aria-label={"Photo from " + name + (message.body ? ": " + excerpt(message.body) : "") + ". Open full size"}
      style={{ aspectRatio: photo.width + " / " + photo.height }}
      onClick={(event) => {
        // Releasing a press-and-hold sends a click here after the message actions opened.
        if (event.currentTarget.closest("article")?.querySelector("dialog[open]")) return;
        setOpen(true);
      }}>
      <img src={src} alt="" width={photo.width} height={photo.height} loading="lazy" decoding="async" draggable={false} />
    </button>
    {open && <PhotoViewer message={message} name={name} src={src} photo={photo}
      onClose={() => { setOpen(false); trigger.current?.focus({ preventScroll: true }); }} />}
  </>;
}
