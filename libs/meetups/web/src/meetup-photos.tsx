import { useContext, useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { z } from "zod";
import { chatMessageSchema, chatPhotoUploadSchema } from "@folkstead/contracts/chat";
import { hasFeature } from "@folkstead/contracts/features";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupDetail } from "@folkstead/contracts/meetup";
import { meetupPhotoConsentHeader, meetupPhotoContentPath, meetupPhotosPath, meetupPhotosSchema } from "@folkstead/contracts/meetup-photo";
import type { MeetupPhoto } from "@folkstead/contracts/meetup-photo";
import { Button, Chip, EmptyState, InlineError, Notice, SectionHeading, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { photoFileProblem, photoRefusal, PhotoViewer } from "#messaging/web";
import { accessDenied, api, apiAction, ApiError, formatNearPosted, formatPostedAt, NearTime, NoticeContext, urls, useCommunityLiveTopic, useCreateOperation, useLoad, useUnsaved } from "#platform/web";
import { MeetupPhotoReport } from "./meetup-photo-report";

const openSchema = z.strictObject({ open: z.boolean() });
type Selection = { id: string; trigger: HTMLButtonElement };
type PhotoAction = "share" | "remove" | "report";

export function MeetupPhotosPanel({ community, meetup, upcoming, refreshRevision }: {
  community: Community; meetup: MeetupDetail; upcoming: boolean; refreshRevision: number;
}) {
  const path = meetupPhotosPath(community.id, meetup.id);
  const gallery = useLoad((signal) => api(path, meetupPhotosSchema, { signal, cache: "no-store" }), {
    key: path, revision: [meetup.version, upcoming, refreshRevision].join("/"), refreshOnFocus: true,
  });
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Selection>();
  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState<string>();
  const notice = useContext(NoticeContext);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const album = gallery.data;
  const accessLost = gallery.state.status === "error" && accessDenied(gallery.state.error);
  // A photo being added or looked at stays as it is; the album catches up once the member is done.
  const working = adding || selected !== undefined || confirmClose;
  const occupied = working || busy || gallery.reloading;
  const missed = useRef(false);
  const { follow } = gallery;
  useUnsaved(working, busy);
  useCommunityLiveTopic("meetups", () => {
    missed.current = occupied;
    if (!occupied) follow();
  });
  useEffect(() => {
    if (occupied || !missed.current) return;
    missed.current = false;
    follow();
  }, [follow, occupied]);

  async function toggle(open: boolean) {
    if (!album || busy || gallery.reloading) return;
    setBusy(true);
    setError("");
    try {
      await api(path + "/uploads", openSchema, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ open, expectedOpen: album.uploadsOpen }),
      });
      notice(open ? "Uploads reopened." : "Uploads closed.");
      setConfirmClose(false);
    } catch (caught) {
      if (!accessDenied(caught)) setError("We couldn’t change uploads. Try again.");
    } finally {
      gallery.reload();
      setBusy(false);
    }
  }

  if (accessLost) return null;
  const items = album?.items.filter((item) => item.id !== removed) ?? [];
  const photo = selected && items.find(({ id }) => selected.id === id);
  function closeViewer(focusGallery = false) {
    setSelected(undefined);
    requestAnimationFrame(() => {
      if (focusGallery) heading.current?.focus();
      else selected?.trigger.focus({ preventScroll: true });
    });
  }
  return <section className="panel stack meetup-photo-gallery" id="meetup-photos" aria-labelledby={headingId} aria-busy={gallery.reloading || busy}>
    <div className="row meetup-photo-heading">
      <SectionHeading count={album?.started ? { value: items.length, label: `${items.length} ${items.length === 1 ? "photo" : "photos"}` } : undefined}>
        <h2 id={headingId} ref={heading} tabIndex={-1}>Meetup Photos</h2>
      </SectionHeading>
      {album?.started && (album.uploadsOpen
        ? !adding && <Button type="button" ref={addButton} disabled={busy || gallery.reloading} onClick={() => setAdding(true)}>Add photo</Button>
        : <Chip>Uploads closed</Chip>)}
    </div>
    {gallery.state.status === "loading" && <SkeletonRegion label="Meetup photos"><Skeleton className="meetup-photo-skeleton" /></SkeletonRegion>}
    {gallery.state.status === "error" && <div className="stack-tight">
      <InlineError>We couldn’t load photos. Try again.</InlineError>
      <div><Button type="button" variant="secondary" pending={gallery.reloading} onClick={gallery.reload}>Retry</Button></div>
    </div>}
    {album && !album.started && <p className="hint">You can add photos once this meetup starts.</p>}
    {album?.started && <>
      <p className="hint">Only members invited to this meetup can see these photos. Ask before saving or sharing them.</p>
      {adding && album.uploadsOpen && <AddMeetupPhoto path={path} disabled={gallery.reloading || busy}
        cancel={() => { setAdding(false); requestAnimationFrame(() => addButton.current?.focus()); }}
        saved={() => { setAdding(false); gallery.reload(); heading.current?.focus(); }}
        unavailable={gallery.reload} />}
      {items.length === 0 ? <EmptyState title="No photos yet">Share a moment from this meetup.</EmptyState>
        : <ul className="meetup-photo-grid">
          {items.map((item) => <li key={item.id}>
            <figure>
              <button type="button" className="chat-photo meetup-photo-thumb" aria-haspopup="dialog"
                aria-label={`View photo from ${item.isOwn ? "you" : item.displayName} at ${formatPostedAt(item.createdAt)}`}
                onClick={(event) => setSelected({ id: item.id, trigger: event.currentTarget })}>
                <img src={urls.api(meetupPhotoContentPath(community.id, meetup.id, item.id))} alt="" width={item.width} height={item.height} loading="lazy" />
              </button>
              <figcaption>{item.isOwn ? "You" : item.displayName} <span className="meta">· <NearTime at={item.createdAt} format={formatNearPosted} /></span></figcaption>
            </figure>
          </li>)}
        </ul>}
      {album.canManageUploads && <div className="stack-tight meetup-section">
        <p className="hint">Closing uploads keeps existing photos visible.</p>
        {confirmClose && album.uploadsOpen ? <Notice label="Please confirm">
          <p>Close uploads for this meetup? Existing photos will stay visible.</p>
          <div className="row">
            <Button type="button" variant="secondary" pending={busy} disabled={gallery.reloading} onClick={() => void toggle(false)}>Close uploads</Button>
            <Button type="button" variant="quiet" disabled={busy} onClick={() => setConfirmClose(false)}>Keep open</Button>
          </div>
        </Notice> : <div><Button type="button" variant="secondary" pending={busy} disabled={gallery.reloading}
          onClick={() => album.uploadsOpen ? setConfirmClose(true) : void toggle(true)}>{album.uploadsOpen ? "Close uploads" : "Reopen uploads"}</Button></div>}
        <InlineError>{error}</InlineError>
      </div>}
    </>}
    {photo && <MeetupPhotoDialog key={photo.id} community={community} meetup={meetup} photo={photo} path={path}
      close={() => closeViewer()} removed={() => { setRemoved(photo.id); closeViewer(true); gallery.reload(); }} />}
  </section>;
}

function AddMeetupPhoto({ path, disabled, cancel, saved, unavailable }: {
  path: string; disabled: boolean; cancel: () => void; saved: () => void; unavailable: () => void;
}) {
  const [draft, setDraft] = useState<{ file: File; key: string }>();
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(false);
  const inFlight = useRef(false);
  const id = useId();
  const notice = useContext(NoticeContext);

  useEffect(() => {
    if (!draft) {
      setPreview(undefined);
      return;
    }
    const previewUrl = URL.createObjectURL(draft.file);
    setPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [draft]);

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setConsent(false);
    setRetry(false);
    const problem = file && photoFileProblem(file);
    setError(problem ?? "");
    setDraft(file && !problem ? { file, key: crypto.randomUUID() } : undefined);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || !consent || disabled || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      await api(path, chatPhotoUploadSchema, {
        method: "POST", headers: { "Content-Type": draft.file.type, "idempotency-key": draft.key, [meetupPhotoConsentHeader]: "true" },
        body: draft.file,
      });
      notice("Photo added.");
      saved();
    } catch (caught) {
      if (accessDenied(caught) || (caught instanceof ApiError && caught.code === "MEETUP_PHOTOS_UPLOADS_CLOSED")) {
        unavailable();
      }
      if (caught instanceof ApiError && caught.code === "MEETUP_PHOTO_LIMIT") {
        setError("Each meetup can hold up to 100 photos, with up to 10 per member.");
      } else {
        setError(photoRefusal(caught, "meetup") ?? "The upload didn’t finish. Retry with the same photo.");
      }
      setRetry(true);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <form className="stack meetup-section" onSubmit={(event) => void submit(event)} aria-busy={pending}>
    <h3>Add a Photo</h3>
    <p className="hint" id={id + "-hint"}>JPEG, PNG or WebP, up to 8 MB. Location metadata is removed. Your name in this community appears with the photo.</p>
    <div className="stack-tight">
      <label htmlFor={id}>Choose a photo</label>
      <input id={id} type="file" accept="image/jpeg,image/png,image/webp" aria-describedby={id + "-hint"} disabled={pending || disabled} onChange={choose} />
    </div>
    {draft && preview && <img className="meetup-photo-upload-preview" src={preview} alt="Selected photo" />}
    <label className="check check-row"><input type="checkbox" checked={consent} disabled={!draft || pending || disabled}
      onChange={(event) => setConsent(event.target.checked)} />
      Everyone recognizable in this photo gave me permission to share it with members invited to this meetup.
    </label>
    <InlineError>{error}</InlineError>
    <div className="row">
      <Button type="submit" pending={pending} disabled={!draft || !consent || disabled}>{retry ? "Retry upload" : "Share photo"}</Button>
      <Button type="button" variant="quiet" disabled={pending} onClick={cancel}>Cancel</Button>
    </div>
  </form>;
}

function MeetupPhotoDialog({ community, meetup, photo, path, close, removed }: {
  community: Community; meetup: MeetupDetail; photo: MeetupPhoto; path: string; close: () => void; removed: () => void;
}) {
  const [action, setAction] = useState<PhotoAction>();
  const [reported, setReported] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const share = useCreateOperation();
  const notice = useContext(NoticeContext);
  const photoPath = path + "/" + photo.id;
  const src = urls.api(meetupPhotoContentPath(community.id, meetup.id, photo.id));

  async function run(request: "share" | "remove") {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      if (request === "share") {
        const path = `/api/communities/${community.id}/chat/community/messages`;
        await api(path, chatMessageSchema, share.request({ meetupPhotoId: photo.id }, "POST", path));
        share.complete();
        notice("Photo shared.");
        close();
      } else {
        await apiAction(photoPath, { method: "DELETE" });
        notice("Photo removed.");
        removed();
      }
    } catch (caught) {
      setError(accessDenied(caught) ? "This photo is unavailable." : "We couldn’t finish. Try again.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <PhotoViewer message={{ body: null, createdAt: photo.createdAt }} name={photo.isOwn ? "you" : photo.displayName} src={src} photo={photo}
    onClose={close}>
    <div className="meetup-photo-actions stack-tight">
      {action === "report" ? <MeetupPhotoReport community={community} photoPath={photoPath}
        back={() => setAction(undefined)} sent={() => { setReported(true); setAction(undefined); }} />
        : action === "share" ? <>
          <h3>Community Chat</h3>
          <p>{meetup.title}</p>
          <p>Only invited members can see the photo and meetup details. Other members see that the photo is unavailable.</p>
          <div className="row">
            <Button type="button" variant="secondary" pending={pending} onClick={() => void run("share")}>Send to Community Chat</Button>
            <Button type="button" variant="quiet" disabled={pending} onClick={() => setAction(undefined)}>Cancel</Button>
          </div>
        </> : action === "remove" ? <>
          <p>Remove this photo from the meetup and its Chat cards? Reviewers can still see reported photos for 30 days after a report.</p>
          <div className="row">
            <Button type="button" variant="quiet" pending={pending} onClick={() => void run("remove")}>Remove photo</Button>
            <Button type="button" variant="quiet" disabled={pending} onClick={() => setAction(undefined)}>Keep photo</Button>
          </div>
        </> : <div className="row">
          {hasFeature(community, "chat") && <Button type="button" variant="quiet" onClick={() => setAction("share")}>Share in Community Chat</Button>}
          {!photo.isOwn && (reported ? <span>Report sent</span> : <Button type="button" variant="quiet" onClick={() => setAction("report")}>Report photo</Button>)}
          {photo.canRemove && <Button type="button" variant="quiet" onClick={() => setAction("remove")}>Remove photo</Button>}
        </div>}
      <InlineError>{error}</InlineError>
    </div>
  </PhotoViewer>;
}
