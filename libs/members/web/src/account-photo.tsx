import { useRouter } from "@tanstack/react-router";
import { useContext, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { createOperationHeader } from "@folkstead/contracts/create-operation";
import { profilePhotoMaxBytes } from "@folkstead/contracts/profile-photo";
import { accountPhotoSchema } from "#members/contracts";
import type { AccountPhoto } from "#members/contracts";
import { api, ApiError, NoticeContext, urls, useAction } from "#platform/web";
import { Button, ChevronIcon, InlineError } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { usePhotoCrop } from "@folkstead/ui/photo-crop";
import { Sheet } from "@folkstead/ui/sheet";
import { DiscardChangesDialog, UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";

const path = "/api/account/photo";
const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const photoTooLarge = "This photo is too large. Choose one under 8 MB.";
const notAPhoto = "This file is not a photo. Choose a JPEG, PNG, or WebP image.";
const saveFailed = "We couldn’t save this photo. Your previous photo is unchanged. Try again.";

export function loadAccountPhoto(signal?: AbortSignal) {
  return api(path, accountPhotoSchema, { cache: "no-store", signal: signal ?? null });
}

function preferenceLabel(preference: AccountPhoto["preference"]) {
  return preference === "community" ? "Offer to copy · Members can see it" : "Leave out";
}

function Portrait({ version }: { version: string | null }) {
  return <span className="account-portrait">
    {version
      ? <img src={urls.api(path + "/image?v=" + version)} alt="Your private photo" />
      : <span role="img" aria-label="No photo"><Icon name="user" size={26} /></span>}
  </span>;
}

/** The Photo row of Your Details and its sheet. */
export function AccountPhotoDetail({ initial }: { initial: AccountPhoto }) {
  const [saved, setSaved] = useState(initial);
  const [editing, setEditing] = useState(false);
  return <li>
    <button type="button" className="account-detail" aria-haspopup="dialog" onClick={() => setEditing(true)}>
      <span className="account-photo-row">
        <Portrait version={saved.photoVersion} />
        <span className="stack-tight">
          <span className="item-title">Photo</span>
          <span className="meta details-privacy"><Icon size={16} name={saved.preference === "community" ? "users" : "block"} />
            {preferenceLabel(saved.preference)}</span>
        </span>
      </span>
      <ChevronIcon />
    </button>
    {editing && <PhotoEditor saved={saved} onClose={() => setEditing(false)}
      onSaved={(next) => { setSaved(next); setEditing(false); }} />}
  </li>;
}

function PhotoEditor({ saved, onClose, onSaved }: {
  saved: AccountPhoto; onClose: () => void; onSaved: (result: AccountPhoto) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const attempt = useRef<{ query: string; file: File; key: string }>();
  const [file, setFile] = useState<File>();
  const [preference, setPreference] = useState(saved.preference);
  const [confirm, setConfirm] = useState<"remove" | "discard">();
  const [invalid, setInvalid] = useState<string>();
  const [conflict, setConflict] = useState(false);
  const { run, pending, status } = useAction();
  const notify = useContext(NoticeContext);
  const router = useRouter();
  const crop = usePhotoCrop(file, { disabled: pending || conflict, onEdit: () => setInvalid(undefined), onInvalid: () => setInvalid(notAPhoto) });
  const has = saved.photoVersion !== null;
  const dirty = file !== undefined || preference !== saved.preference;
  const disabled = pending || conflict;

  function close() {
    if (pending) return;
    if (dirty) setConfirm("discard");
    else onClose();
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    if (!photoTypes.has(chosen.type)) return setInvalid(notAPhoto);
    if (chosen.size > profilePhotoMaxBytes) return setInvalid(photoTooLarge);
    setInvalid(undefined);
    setFile(chosen);
  }

  function send(request: () => Promise<AccountPhoto>, success: string, failure: string) {
    void run(async (current) => {
      try {
        const next = await request();
        if (!current()) return;
        onSaved(next);
        notify(success);
      } catch (error) {
        if (!current()) return;
        if (error instanceof ApiError && error.status === 401) {
          await router.invalidate();
        } else if (error instanceof ApiError && error.code === "ACCOUNT_PHOTO_CHANGED") {
          setConflict(true);
        } else if (error instanceof ApiError && error.status === 413) {
          setInvalid(photoTooLarge);
        } else if (error instanceof ApiError && error.code === "INVALID_PROFILE_PHOTO") {
          setInvalid(notAPhoto);
        } else throw error;
      }
    }, failure);
  }

  function save() {
    if (disabled) return;
    setInvalid(undefined);
    if (file) {
      if (!crop.query) return;
      const query = crop.query + "&preference=" + preference + "&expectedRevision=" + saved.revision;
      // A retry of the same upload repeats it under the same key; any change makes it a different request.
      if (attempt.current?.query !== query || attempt.current.file !== file) attempt.current = { query, file, key: crypto.randomUUID() };
      const headers = { "Content-Type": file.type, [createOperationHeader]: attempt.current.key };
      send(() => api(path + "?" + query, accountPhotoSchema, { method: "PUT", headers, body: file }), "Private photo saved.", saveFailed);
    } else if (preference !== saved.preference) {
      send(() => api(path, accountPhotoSchema, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevision: saved.revision, preference }),
      }), "Private details saved.", "We couldn’t confirm the save. Please try again.");
    } else onClose();
  }

  const option = (choice: AccountPhoto["preference"], text: string) => <label className="check check-row">
    <input type="radio" name="photo-preference" value={choice} checked={choice === preference} onChange={() => setPreference(choice)} />
    {text}
  </label>;
  return <>
    {/* Close the confirmation first on discard, so the sheet can restore focus to the field row. */}
    <DiscardChangesDialog open={confirm === "discard"} onKeep={() => setConfirm(undefined)} onDiscard={onClose} />
    <Sheet title={has ? "Change Photo" : "Add Photo"} onClose={close}>
      <form className="form-stack" data-release-editing={dirty || pending || undefined} noValidate
        onSubmit={(event) => { event.preventDefault(); save(); }}>
        <p className="meta details-privacy"><Icon name="shield" size={16} />Private · Only you</p>
        {file ? crop.controls : <div className="account-photo-preview"><Portrait version={saved.photoVersion} /></div>}
        <Button type="button" variant="secondary" disabled={disabled} onClick={() => input.current?.click()}>
          {has || file ? "Choose another photo" : "Choose photo"}
        </Button>
        <input ref={input} type="file" className="sr-only" tabIndex={-1} accept="image/jpeg,image/png,image/webp"
          aria-label="Choose a private photo" onChange={choose} />
        <InlineError>{invalid}</InlineError>
        <fieldset disabled={disabled || (!has && !file)}>
          <legend className="item-title">For future profiles</legend>
          {option("community", "Offer to copy this photo")}
          {option("skip", "Leave out")}
          <p className="hint">A photo you copy is visible to every member there. Your original stays private.</p>
        </fieldset>
        <div className="stack-tight">
          <InlineError>{status.message}</InlineError>
          {conflict ? <>
            <InlineError>Your photo changed elsewhere. Reload to see the latest version.</InlineError>
            <Button type="button" pending={pending} onClick={() => void run(async (current) => {
              const next = await loadAccountPhoto();
              if (current()) onSaved(next);
            })}>Discard draft and reload</Button>
          </> : <>
            <Button type="submit" pending={pending} disabled={file ? !crop.query : !has}>Save private photo</Button>
            {has && <Button type="button" variant="danger" disabled={pending} onClick={() => setConfirm("remove")}>Remove photo</Button>}
          </>}
          <Button type="button" variant="quiet" disabled={pending} onClick={close}>Cancel</Button>
        </div>
      </form>
    </Sheet>
    {confirm === "remove" && <Sheet title="Remove photo?" onClose={() => setConfirm(undefined)}>
      <p>Existing community profiles stay the same.</p>
      <div className="dialog-actions stack-tight">
        <Button type="button" variant="danger" onClick={() => {
          setConfirm(undefined);
          send(() => api(path + "?expectedRevision=" + saved.revision, accountPhotoSchema, { method: "DELETE" }), "Photo removed.", "We couldn’t remove your photo. Please try again.");
        }}>Remove photo</Button>
        <Button type="button" variant="quiet" onClick={() => setConfirm(undefined)}>Cancel</Button>
      </div>
    </Sheet>}
    <UnsavedChangesGuard when={dirty || pending} />
  </>;
}
