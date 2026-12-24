import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { createOperationHeader } from "@folkstead/contracts/create-operation";
import { profilePhotoMaxBytes, profilePhotoSchema } from "@folkstead/contracts/profile-photo";
import { Avatar, Button, InlineError } from "@folkstead/ui/controls";
import { usePhotoCrop } from "@folkstead/ui/photo-crop";
import { accessDenied, api, apiAction, ApiError, communityPath, memberPhoto, NoticeContext } from "#platform/web";

const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const photoTooLarge = "This photo is too large. Choose one under 8 MB.";
const notAPhoto = "This file is not a photo. Choose a JPEG, PNG, or WebP image.";

/** What to tell the member when the server refuses their photo or the upload fails. */
function uploadMessage(error: unknown) {
  if (error instanceof ApiError && error.status === 413) return photoTooLarge;
  if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 409 && error.status !== 429) return notAPhoto;
  return "We couldn’t save your photo. Please try again.";
}

function CropDialog({ communityId, file, onSaved, onCancel, onAccessDenied }: {
  communityId: string;
  file: File;
  onSaved: (photoVersion: string) => void;
  onCancel: () => void;
  onAccessDenied: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<{ query: string; key: string }>();
  const headingId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const crop = usePhotoCrop(file, { disabled: pending, onEdit: () => setError(""), onInvalid: () => setError(notAPhoto) });

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);
  // Closing the dialog some other way must leave the page usable.
  useEffect(() => () => { if (dialog.current?.open) dialog.current.close(); }, []);

  async function save() {
    const { query } = crop;
    if (!query || pending) return;
    // A retry of the same crop repeats the upload under the same key; a different crop is a different request.
    if (attempt.current?.query !== query) attempt.current = { query, key: crypto.randomUUID() };
    const key = attempt.current.key;
    setPending(true);
    setError("");
    try {
      const saved = await api(communityPath(communityId) + "/members/me/photo?" + query, profilePhotoSchema, {
        method: "PUT", headers: { "Content-Type": file.type, [createOperationHeader]: key }, body: file,
      });
      attempt.current = undefined;
      onSaved(saved.photoVersion);
    } catch (caught) {
      if (accessDenied(caught)) return onAccessDenied();
      setError(uploadMessage(caught));
      setPending(false);
    }
  }

  return <dialog ref={dialog} className="photo-dialog" aria-labelledby={headingId}
    onCancel={(event) => { event.preventDefault(); if (!pending) onCancel(); }}>
    <h2 id={headingId}>Profile photo</h2>
    {crop.controls}
    <InlineError>{error}</InlineError>
    <div className="row">
      <Button type="button" pending={pending} disabled={!crop.query} onClick={() => void save()}>Save photo</Button>
      <Button type="button" variant="quiet" disabled={pending} onClick={onCancel}>Cancel</Button>
    </div>
  </dialog>;
}

/** The member's own photo with Add, Change, and Remove. A change saves on its own and shows the shared confirmation. */
export function ProfilePhotoEditor({ navigation, communityId, membershipId, displayName, photoVersion, onChanged, onAccessDenied }: {
  communityId: string;
  navigation?: ReactNode;
  membershipId: string;
  displayName: string;
  photoVersion: string | null;
  onChanged?: (() => void | Promise<void>) | undefined;
  onAccessDenied: () => void;
}) {
  const notice = useContext(NoticeContext);
  const input = useRef<HTMLInputElement>(null);
  const [change, setChange] = useState<{ base: string | null; version: string | null }>();
  const [file, setFile] = useState<File>();
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const version = change?.base === photoVersion ? change.version : photoVersion;

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    if (!photoTypes.has(chosen.type)) return setError(notAPhoto);
    if (chosen.size > profilePhotoMaxBytes) return setError(photoTooLarge);
    setError("");
    setFile(chosen);
  }
  function changed(next: string | null, message: string) {
    setChange({ base: photoVersion, version: next });
    notice(message);
    void onChanged?.();
  }
  async function remove() {
    if (removing) return;
    setRemoving(true);
    setError("");
    try {
      await apiAction(communityPath(communityId) + "/members/me/photo", { method: "DELETE" });
      changed(null, "Profile photo removed.");
    } catch (caught) {
      if (accessDenied(caught)) return onAccessDenied();
      setError("We couldn’t remove your photo. Please try again.");
    } finally {
      setRemoving(false);
    }
  }

  return <section className="profile-photo" role="group" aria-labelledby="profile-photo-heading">
    <Avatar name={displayName} size="lg" photo={memberPhoto(communityId, membershipId, version)} />
    <div className="profile-identity">
      <span className="sr-only" id="profile-photo-heading">Profile Photo</span>
      <strong>{displayName}</strong>
      {navigation}
    </div>
    <div className="stack-tight">
      <p className="hint">Community members can see your profile photo.</p>
      <div className="row">
        <Button type="button" variant="secondary" disabled={removing} onClick={() => input.current?.click()}>
          {version ? "Change photo" : "Add photo"}
        </Button>
        {version && <Button type="button" variant="quiet" pending={removing} onClick={() => void remove()}>Remove photo</Button>}
      </div>
      <InlineError>{error}</InlineError>
    </div>
    <input ref={input} type="file" className="sr-only" tabIndex={-1} accept="image/jpeg,image/png,image/webp"
      aria-label="Choose a profile photo" onChange={choose} />
    {file && <CropDialog communityId={communityId} file={file} onAccessDenied={() => { setFile(undefined); onAccessDenied(); }}
      onCancel={() => setFile(undefined)}
      onSaved={(next) => { setFile(undefined); changed(next, "Profile photo saved."); }} />}
  </section>;
}
