import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, PointerEvent, ReactNode } from "react";
import { createOperationHeader } from "@folkstead/contracts/create-operation";
import { profilePhotoMaxBytes, profilePhotoSchema } from "@folkstead/contracts/profile-photo";
import { Avatar, Button, InlineError } from "@folkstead/ui/controls";
import { accessDenied, api, apiAction, ApiError, communityPath, memberPhoto, NoticeContext } from "#platform/web";

const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const photoTooLarge = "This photo is too large. Choose one under 8 MB.";
const notAPhoto = "This file is not a photo. Choose a JPEG, PNG, or WebP image.";
const maxZoom = 4;

/** What to tell the member when the server refuses their photo or the upload fails. */
function uploadMessage(error: unknown) {
  if (error instanceof ApiError && error.status === 413) return photoTooLarge;
  if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 409 && error.status !== 429) return notAPhoto;
  return "We couldn’t save your photo. Please try again.";
}

/** The crop square for a zoom and a position, as fractions of the upright image. `h` and `v` are percentages of the available travel. */
function cropFor(natural: { width: number; height: number }, zoom: number, h: number, v: number) {
  const shorter = Math.min(natural.width, natural.height);
  const size = 1 / zoom;
  const travelX = Math.max(0, 1 - (size * shorter) / natural.width);
  const travelY = Math.max(0, 1 - (size * shorter) / natural.height);
  return { x: (travelX * h) / 100, y: (travelY * v) / 100, size, travelX, travelY };
}

const fixed = (value: number) => value.toFixed(5);
const clamp = (value: number) => Math.min(100, Math.max(0, value));

function CropDialog({ communityId, file, onSaved, onCancel, onAccessDenied }: {
  communityId: string;
  file: File;
  onSaved: (photoVersion: string) => void;
  onCancel: () => void;
  onAccessDenied: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; h: number; v: number }>();
  const attempt = useRef<{ query: string; key: string }>();
  const headingId = useId();
  const [url, setUrl] = useState<string>();
  const [natural, setNatural] = useState<{ width: number; height: number }>();
  const [zoom, setZoom] = useState(1);
  const [h, setH] = useState(50);
  const [v, setV] = useState(50);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);
  // Closing the dialog some other way must leave the page usable.
  useEffect(() => () => { if (dialog.current?.open) dialog.current.close(); }, []);

  const crop = natural ? cropFor(natural, zoom, h, v) : undefined;
  const shorter = natural ? Math.min(natural.width, natural.height) : 1;

  async function save() {
    if (!crop || pending) return;
    const query = "x=" + fixed(crop.x) + "&y=" + fixed(crop.y) + "&size=" + fixed(crop.size);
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

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!crop || pending) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, h, v };
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    const side = frame.current?.getBoundingClientRect().width;
    if (!start || !natural || !crop || !side) return;
    // Dragging the photo one way moves the crop square the other way.
    const dx = -((event.clientX - start.x) / side) * crop.size * shorter / natural.width;
    const dy = -((event.clientY - start.y) / side) * crop.size * shorter / natural.height;
    if (crop.travelX > 0) setH(clamp(start.h + (dx / crop.travelX) * 100));
    if (crop.travelY > 0) setV(clamp(start.v + (dy / crop.travelY) * 100));
  }
  const endDrag = () => { drag.current = undefined; };
  const edit = (set: (value: number) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    set(Number(event.target.value));
    setError("");
  };

  const image = natural && crop ? {
    width: ((natural.width * zoom) / shorter) * 100 + "%",
    height: ((natural.height * zoom) / shorter) * 100 + "%",
    left: -((crop.x * natural.width * zoom) / shorter) * 100 + "%",
    top: -((crop.y * natural.height * zoom) / shorter) * 100 + "%",
  } : undefined;

  return <dialog ref={dialog} className="photo-dialog" aria-labelledby={headingId}
    onCancel={(event) => { event.preventDefault(); if (!pending) onCancel(); }}>
    <h2 id={headingId}>Profile photo</h2>
    <div ref={frame} className="photo-crop-frame" role="img" aria-label="Photo preview. Drag to move it, or use the sliders."
      onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
      {url && <img src={url} alt="" draggable={false} style={image}
        onLoad={(event) => {
          const { naturalWidth, naturalHeight } = event.currentTarget;
          if (naturalWidth > 0 && naturalHeight > 0) setNatural({ width: naturalWidth, height: naturalHeight });
          else setError(notAPhoto);
        }}
        onError={() => setError(notAPhoto)} />}
    </div>
    <label className="photo-slider">Zoom
      <input type="range" min={1} max={maxZoom} step={0.05} value={zoom} disabled={!crop || pending} onChange={edit(setZoom)} />
    </label>
    <label className="photo-slider">Horizontal position
      <input type="range" min={0} max={100} step={1} value={h} disabled={!crop || pending || crop.travelX === 0} onChange={edit(setH)} />
    </label>
    <label className="photo-slider">Vertical position
      <input type="range" min={0} max={100} step={1} value={v} disabled={!crop || pending || crop.travelY === 0} onChange={edit(setV)} />
    </label>
    <InlineError>{error}</InlineError>
    <div className="row">
      <Button type="button" pending={pending} disabled={!crop} onClick={() => void save()}>Save photo</Button>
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
