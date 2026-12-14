import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ClipboardEvent, MouseEvent, PointerEvent, ReactNode } from "react";
import { chatPhotoHourlyLimit, chatPhotoMaxBytes } from "@folkstead/contracts/chat";
import { chatPhotosOffCode, chatPhotoUploadSchema } from "@folkstead/contracts/chat";
import type { ChatPhoto as StoredPhoto, ChatPhotoUpload } from "@folkstead/contracts/chat";
import { Button, InlineError } from "@folkstead/ui/controls";
import { api, ApiError, formatPostedAt, urls } from "#platform/web";

/**
 * Photos in a message, shared by Chat, direct messages, and Discussions: the checks on a chosen file, the words for a
 * refusal, the bubble that opens the full-size view, and the picker a plain form uses.
 */

/** Where a photo is being added; each place has its own owner switch and so its own wording when it is off. */
export type PhotoPlace = "chat" | "direct" | "discussion" | "meetup";

const placeNames: Record<PhotoPlace, string> = { chat: "Community Chat", direct: "direct messages", discussion: "Discussions", meetup: "Meetups" };
const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const photoTooLarge = "This photo is too large. Choose one under 8 MB.";
const notAPhoto = "This file is not a photo. Choose a JPEG, PNG, or WebP image.";

/** Why a chosen file cannot be used as a photo, or undefined when it can. */
export function photoFileProblem(file: File) {
  if (!photoTypes.has(file.type)) return notAPhoto;
  if (file.size > chatPhotoMaxBytes) return photoTooLarge;
  return undefined;
}

/** What to tell the member when the server refuses their photo; undefined when retrying could still help. */
export function photoRefusal(error: unknown, place: PhotoPlace) {
  if (!(error instanceof ApiError)) return undefined;
  if (error.status === 413 || error.code === "CHAT_PHOTO_TOO_LARGE") return photoTooLarge;
  if (error.status === 429) return `You can send ${chatPhotoHourlyLimit} photos an hour. Try again later.`;
  if (error.code === "INVALID_CHAT_PHOTO") return "We couldn’t use this photo. Choose a JPEG, PNG, or WebP image.";
  if (error.code === chatPhotosOffCode) return `Photos are turned off in ${placeNames[place]}.`;
  if (error.code === "CHAT_PHOTO_NOT_FOUND") return "We couldn’t send this photo. Add it again.";
  return undefined;
}

/** The first image on a paste or drop, or the first file when none is marked as an image so the checks can explain. */
export function pickedImage(files: FileList | undefined | null, fallbackToFirst: boolean) {
  const all = Array.from(files ?? []);
  return all.find((file) => file.type.startsWith("image/")) ?? (fallbackToFirst ? all[0] : undefined);
}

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

/** What the bubble and viewer read of the post that holds the photo: its caption and when it was posted. */
type PhotoPost = { body: string | null; createdAt: string };

export function PhotoViewer({ message, name, src, photo, onClose, children }: {
  message: PhotoPost; name: string; src: string; photo: StoredPhoto; onClose: () => void; children?: ReactNode;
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
        <time dateTime={message.createdAt}>{formatPostedAt(message.createdAt)}</time>
      </p>
      <div className="chat-photo-actions">
        <Button asChild variant="quiet"><a href={src} download="photo.webp">Save</a></Button>
        <Button type="button" variant="quiet" data-initial-focus onClick={close}>Close</Button>
      </div>
    </div>
    <div className="chat-photo-stage"><img src={src} alt="" width={photo.width} height={photo.height} draggable={false} /></div>
    {message.body && <p className="chat-photo-caption reading-text" id={descriptionId}>{message.body}</p>}
    {children}
  </dialog>;
}

/** A post's photo: a button that fills the bubble at its stored proportions and opens the photo full size. */
export function ChatPhoto({ message, photo, messagePath, name }: { message: PhotoPost; photo: StoredPhoto; messagePath: string; name: string }) {
  return <ProtectedPhoto message={message} photo={photo} src={chatPhotoUrl(messagePath)} name={name} />;
}

export function ProtectedPhoto({ message, photo, src, name }: { message: PhotoPost; photo: StoredPhoto; src: string; name: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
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

/** A chosen photo waiting to be sent: its thumbnail, a label, and the way to take it back. */
export function PhotoDraftCard({ id, previewUrl, disabled, onRemove }: { id: string; previewUrl: string | undefined; disabled?: boolean; onRemove: () => void }) {
  return <div className="chat-photo-draft">
    <span className="chat-photo-thumb">{previewUrl && <img src={previewUrl} alt="" />}</span>
    <span className="chat-photo-draft-info" id={id}><span className="chat-card-kind">Photo</span>Ready to send</span>
    <Button type="button" variant="quiet" disabled={disabled} onClick={onRemove}>Remove photo</Button>
  </div>;
}

/** A photo chosen in a form, uploaded once under its own key so a retry reuses the stored upload. */
export type FormPhoto = { file: File; previewUrl: string | undefined; uploadKey: string; uploaded?: ChatPhotoUpload };

const newPreviewUrl = (file: File) => typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : undefined;
const releasePreview = (photo: FormPhoto | undefined) => { if (photo?.previewUrl) URL.revokeObjectURL(photo.previewUrl); };

/**
 * The photo in a plain form: the member's chosen file, the reason a file or upload was refused, and whether the owner
 * has since turned photos off. `enabled` is what the server last said about the viewer's right to add one here.
 */
export function useFormPhoto({ place, enabled, busy }: { place: PhotoPlace; enabled: boolean; busy: boolean }) {
  const [photo, setPhotoState] = useState<FormPhoto>();
  const [error, setError] = useState("");
  const [off, setOff] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const latest = useRef<FormPhoto>();
  latest.current = photo;
  useEffect(() => () => releasePreview(latest.current), []);
  const allowed = enabled && !off;
  function add(file: File | undefined) {
    if (!file || !allowed || busy) return;
    const problem = photoFileProblem(file);
    if (problem) return setError(problem);
    setError("");
    releasePreview(photo);
    setPhotoState({ file, previewUrl: newPreviewUrl(file), uploadKey: crypto.randomUUID() });
    setAnnouncement("Photo attached.");
  }
  /** The photo was sent: forget it and any refusal an earlier attempt left behind. */
  function clear() {
    releasePreview(photo);
    setPhotoState(undefined);
    setError("");
  }
  function remove() {
    clear();
    setError("");
    setAnnouncement("Photo removed.");
  }
  /** Uploads the chosen photo to `path` once, under its own key, and returns its id; a retry reuses the stored upload. */
  async function upload(path: string) {
    // A new attempt starts without the last attempt's refusal.
    setError("");
    if (!photo) return undefined;
    if (photo.uploaded) return photo.uploaded.id;
    const uploaded = await api(path, chatPhotoUploadSchema, {
      method: "POST", headers: { "Content-Type": photo.file.type, "idempotency-key": photo.uploadKey }, body: photo.file,
    });
    setPhotoState((current) => current && { ...current, uploaded });
    return uploaded.id;
  }
  /**
   * Shows why the server refused the photo and keeps the form as it is, returning true; false when the failure is not
   * about the photo. A stored upload the server no longer knows is sent again from the file under a new key, and a
   * switch turned off hides Add a photo.
   */
  function refused(failure: unknown) {
    const reason = photo ? photoRefusal(failure, place) : undefined;
    if (!reason) return false;
    const code = failure instanceof ApiError ? failure.code : undefined;
    if (code === "CHAT_PHOTO_NOT_FOUND") setPhotoState((current) => current && { file: current.file, previewUrl: current.previewUrl, uploadKey: crypto.randomUUID() });
    if (code === chatPhotosOffCode) setOff(true);
    setError(reason);
    return true;
  }
  return {
    photo, allowed, error, setError, announcement, add, remove, clear, upload, refused,
    onPaste: (event: ClipboardEvent) => {
      const pasted = allowed ? pickedImage(event.clipboardData.files, false) : undefined;
      if (!pasted) return;
      event.preventDefault();
      add(pasted);
    },
  };
}

export type FormPhotoField = ReturnType<typeof useFormPhoto>;

/** Add a photo and the chosen photo's preview for a plain form, with the file input kept out of sight. */
export function PhotoPicker({ field, disabled }: { field: FormPhotoField; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const cardId = useId();
  if (!field.allowed && !field.photo) return <InlineError>{field.error}</InlineError>;
  return <div className="photo-picker">
    {field.photo
      ? <PhotoDraftCard id={cardId} previewUrl={field.photo.previewUrl} disabled={disabled} onRemove={field.remove} />
      : <div><Button type="button" variant="quiet" disabled={disabled} onClick={() => input.current?.click()}>Add a photo</Button></div>}
    <input ref={input} type="file" accept="image/*" hidden tabIndex={-1} onChange={(event) => {
      field.add(event.currentTarget.files?.[0]);
      event.currentTarget.value = "";
    }} />
    <InlineError>{field.error}</InlineError>
    <p className="sr-only" role="status">{field.announcement}</p>
  </div>;
}
