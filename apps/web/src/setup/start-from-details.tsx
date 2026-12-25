import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useContext, useEffect, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties } from "react";
import type { Community } from "@folkstead/contracts/community";
import { createOperationHeader } from "@folkstead/contracts/create-operation";
import { profilePhotoMaxBytes, profilePhotoSchema } from "@folkstead/contracts/profile-photo";
import { Button, Field, InlineError, PageHeader } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { usePhotoCrop } from "@folkstead/ui/photo-crop";
import { Sheet } from "@folkstead/ui/sheet";
import { DiscardChangesDialog } from "@folkstead/ui/unsaved-changes";
import { accountDetailFieldsSchema } from "#members/contracts";
import type { AccountDetails, AccountPhoto } from "#members/contracts";
import { loadAccountDetails, loadAccountPhoto } from "#members/web";
import {
  accessDenied, api, ApiError, apiAction, apiBlob, communityPath, detailsReuseWarning, jsonPost, NoticeContext, routeResourceError, urls,
  useAction,
} from "#platform/web";
import { profileDefaultsSchema, profileLinkLimit, profileTextLimits } from "#profile-dates/contracts";
import type { ProfileDefaultKey, ProfileDefaults } from "#profile-dates/contracts";
import "./start-from-details.css";

type Details = AccountDetails["details"];
type DetailKey = Exclude<keyof Details, "displayName">;
const destinationKeys = {
  aboutMe: "about-me", interests: "interests", town: "town", website: "website", birthday: "birthday",
} as const satisfies Record<DetailKey, ProfileDefaultKey>;
const detailKeys = ["aboutMe", "interests", "town", "website", "birthday"] as const;
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

interface Row {
  key: DetailKey;
  field: ProfileDefaults["fields"][number];
  value: string;
  use: boolean;
  shared: boolean;
  /** Your Details asks to offer this to community members. It is still off until confirmed here. */
  preferShared: boolean;
}

/** The private account photo, or another chosen for this community alone. */
type Picture = { use: boolean } & ({ version: string; file?: undefined } | { file: File; query: string; style: CSSProperties | undefined });

export interface StartReview {
  details: AccountDetails;
  photo: AccountPhoto;
  destination: ProfileDefaults;
}

const defaultsPath = (communityId: string) => communityPath(communityId) + "/profile-defaults";
const loadDestination = (communityId: string, signal?: AbortSignal) =>
  api(defaultsPath(communityId), profileDefaultsSchema, { cache: "no-store", signal: signal ?? null });

/** Null when Your Details holds nothing to copy. Only the account's own private reads happen then. */
export async function loadStartFromDetails(communityId: string, signal: AbortSignal): Promise<StartReview | null> {
  const [details, photo] = await Promise.all([loadAccountDetails(signal), loadAccountPhoto(signal)]);
  if (!photo.photoVersion && detailKeys.every((key) => !details.details[key])) return null;
  return { details, photo, destination: await loadDestination(communityId, signal).catch(routeResourceError) };
}

function startingRows({ details, destination }: StartReview): Row[] {
  return detailKeys.flatMap((key) => {
    const entry = details.details[key];
    const field = destination.fields.find((candidate) => candidate.key === destinationKeys[key]);
    if (!entry || !field) return [];
    return [{ key, field, value: entry.value, use: entry.preference !== "skip", shared: false, preferShared: entry.preference === "community" }];
  });
}

function display(key: DetailKey, value: string) {
  if (key !== "birthday") return value;
  const [month, day] = value.split("-");
  return months[Number(month) - 1] + " " + Number(day);
}

const list = new Intl.ListFormat("en-US");
const unconfirmed = "We couldn’t confirm the copy. You’re already in and your choices are here. Try again.";

export function StartFromDetailsPage({ community, initial }: { community: Community; initial: StartReview }) {
  const [rows, setRows] = useState(() => startingRows(initial));
  const [picture, setPicture] = useState<Picture | undefined>(() =>
    initial.photo.photoVersion && !initial.destination.photoVersion
      ? { version: initial.photo.photoVersion, use: initial.photo.preference === "community" } : undefined);
  const [revision, setRevision] = useState(initial.destination.revision);
  const [editing, setEditing] = useState<DetailKey | "photo">();
  const [fresh, setFresh] = useState(false);
  const [problem, setProblem] = useState("");
  // Something from this review is already on the profile.
  const [copied, setCopied] = useState(false);
  // An attempt failed without saying what it saved, so look before trying again.
  const [attempted, setAttempted] = useState(false);
  const message = useRef<HTMLDivElement>(null);
  const upload = useRef<{ picture: Picture; key: string }>();
  const state = useRouterState({ select: (router) => router.location.state });
  // Held so that leaving the page cannot drop them from the state passed on.
  const [{ warned, createdCommunity }] = useState(() => ({
    warned: state.detailsReview === "warned", createdCommunity: state.createdCommunity,
  }));
  const navigate = useNavigate();
  const router = useRouter();
  const notify = useContext(NoticeContext);
  const action = useAction();
  const { pending } = action;
  // The button that was pressed is disabled while it works, and may be gone afterwards.
  useEffect(() => {
    if (!pending && problem && document.activeElement === document.body) message.current?.focus();
  }, [pending, problem]);
  const offered = rows.length > 0 || picture !== undefined;
  const included = rows.filter((row) => row.use);
  const count = included.length + (picture?.use ? 1 : 0);
  const visible = included.filter((row) => row.shared).length + (picture?.use ? 1 : 0);

  function proceed() {
    return navigate({ to: "/c/$slug/setup", params: { slug: community.slug }, replace: true,
      state: createdCommunity ? { createdCommunity } : {} });
  }

  function change(key: DetailKey, next: Partial<Row>) {
    setRows((now) => now.map((row) => row.key === key ? { ...row, ...next } : row));
  }

  /**
   * Brings the review up to what the community holds now. Rows already saved there are reported as saved, and only rows
   * whose field still reads as reviewed stay.
   */
  function reconcile(latest: ProfileDefaults) {
    const saved = rows.filter((row) => latest.filled.includes(row.field.id));
    const photoSaved = picture !== undefined && latest.photoVersion !== null;
    const open = rows.filter((row) => !saved.includes(row));
    const kept = open.filter((row) => latest.fields.some((field) =>
      field.id === row.field.id && field.name === row.field.name && field.helpText === row.field.helpText));
    const changed = open.filter((row) => !kept.includes(row)).map((row) => row.field.name);
    const here = [...(photoSaved ? ["Photo"] : []), ...saved.map((row) => row.field.name)];
    setRows(kept);
    setRevision(latest.revision);
    if (photoSaved) setPicture(undefined);
    if (here.length) setCopied(true);
    const left = kept.length > 0 || (picture !== undefined && !photoSaved);
    const sentences = [
      here.length ? "Already on your profile: " + list.format(here) + ". You can change " + (here.length === 1 ? "it" : "them") + " in Edit Profile." : "",
      changed.length ? "The owner changed " + list.format(changed) + ". We left " + (changed.length === 1 ? "it" : "them") + " out." : "",
    ].filter(Boolean);
    if (!sentences.length) sentences.push("This community’s profile fields changed.");
    if (left) sentences.push("Check the remaining details before you copy.");
    setProblem(sentences.join(" "));
  }

  /** False when the account photo under review is gone: a replacement is never uploaded without being seen. */
  async function copyPhoto(chosen: Picture) {
    let body: Blob;
    try {
      // Read the bytes only now, and send them as a new upload: the community's copy keeps no tie to the account's photo.
      body = chosen.file ?? await apiBlob("/api/account/photo/image?v=" + chosen.version, { cache: "no-store" });
    } catch (error) {
      if (error instanceof ApiError && error.code === "PROFILE_PHOTO_NOT_FOUND") return false;
      throw error;
    }
    const query = chosen.file ? chosen.query : "x=0&y=0&size=1";
    // A retry of the same picture repeats the upload under the same key.
    if (upload.current?.picture !== chosen) upload.current = { picture: chosen, key: crypto.randomUUID() };
    await api(communityPath(community.id) + "/members/me/photo?" + query, profilePhotoSchema, {
      method: "PUT", headers: { "Content-Type": body.type, [createOperationHeader]: upload.current.key }, body,
    });
    return true;
  }

  async function reviewPhotoAgain(saved: boolean, isCurrent: () => boolean) {
    const latest = await loadAccountPhoto(new AbortController().signal);
    if (!isCurrent()) return;
    setPicture(latest.photoVersion ? { version: latest.photoVersion, use: false } : undefined);
    setProblem((saved ? "Your other details were copied. " : "Nothing was copied. ") + (latest.photoVersion
      ? "Your photo changed in Your Details. Tick Photo to copy the new one."
      : "Your photo was removed from Your Details, so we left it out."));
  }

  function copy() {
    if (pending || !count) return;
    setProblem("");
    void action.run(async (isCurrent) => {
      let saved = copied;
      // The request a failure belongs to: only it says what a failure can claim.
      let step: "check" | "fields" | "photo" = "check";
      try {
        if (attempted) {
          const latest = await loadDestination(community.id);
          if (!isCurrent()) return;
          setAttempted(false);
          if (rows.some((row) => latest.filled.includes(row.field.id)) || (picture && latest.photoVersion)) return reconcile(latest);
        }
        if (included.length) {
          step = "fields";
          await apiAction(defaultsPath(community.id), jsonPost({
            expectedRevision: revision,
            entries: included.map((row) => ({ fieldId: row.field.id, value: row.value, shared: row.shared })),
          }));
          saved = true;
          if (!isCurrent()) return;
          setCopied(true);
          setRows([]);
        }
        if (picture?.use) {
          step = "photo";
          if (!await copyPhoto(picture)) return await reviewPhotoAgain(saved, isCurrent);
        }
        if (!isCurrent()) return;
        notify("Details copied.");
        await proceed();
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) return await router.invalidate();
        if (error instanceof ApiError && error.code === "PROFILE_DEFAULTS_CHANGED") {
          try {
            const latest = await loadDestination(community.id);
            if (isCurrent()) reconcile(latest);
          } catch (failure) {
            if (!isCurrent()) return;
            if (accessDenied(failure)) return await router.invalidate();
            setAttempted(true);
            setProblem(unconfirmed);
          }
          return;
        }
        setAttempted(true);
        // A lost or gateway answer (above 500) says nothing about what was saved, and neither does a failed recheck.
        const refused = step !== "check" && error instanceof ApiError && error.status <= 500;
        if (step === "photo" && saved) {
          setProblem(refused ? "Your details were copied, but your photo wasn’t. Try again."
            : "Your details were copied. We couldn’t confirm your photo. Try again.");
        } else if (refused) {
          setProblem("We couldn’t copy your details. You’re already in. Your choices are here and nothing else was shared.");
        } else {
          setProblem(unconfirmed);
        }
      }
    }, unconfirmed);
  }

  const startFresh = !copied ? "Start fresh with just my name" : rows.length ? "Finish without copying more" : "Finish without the photo";
  // With rows already saved there is nothing to confirm: only the photo is left behind.
  const skip = () => { if (copied) void proceed(); else setFresh(true); };
  return <div className="account-page wrap-anywhere">
    <PageHeader plain eyebrow={community.name} title="Start from your details" />
    <div className="stack" data-release-editing={offered || undefined}>
      <p>You’re in as <strong>{community.membership.displayName}</strong>.{!copied && !attempted && " Nothing from your details is here yet."}</p>
      {offered ? <>
        <div className="stack-tight">
          <p>Choose what to copy. Changes here apply only to this profile.</p>
          {!warned && <p className="reuse-note">{detailsReuseWarning}</p>}
          <div><Button type="button" variant="secondary" disabled={pending} onClick={skip}>{startFresh}</Button></div>
        </div>
        <div className="panel settings-list">
          <ul className="item-rows details-review">
            {picture && <li>
              <Include label="Photo" checked={picture.use} disabled={pending} onChange={(use) => setPicture({ ...picture, use })} />
              <div className="details-review-value">
                <PhotoPreview picture={picture} />
                <Button type="button" variant="quiet" disabled={pending} onClick={() => setEditing("photo")}>Change photo</Button>
              </div>
              <Audience icon={picture.use ? "users" : "block"}>{picture.use ? "Community members · Fixed" : "Left out"}</Audience>
              <p className="hint">Members here can see a copy of this photo.</p>
            </li>}
            {rows.map((row) => <li key={row.key}>
              <Include label={row.field.name} checked={row.use} disabled={pending}
                onChange={(use) => change(row.key, { use, shared: use && row.shared })} />
              {row.field.helpText && <p className="hint">{row.field.helpText}</p>}
              <div className="details-review-value">
                <span className="details-value">{display(row.key, row.value)}</span>
                <Button type="button" variant="quiet" aria-label={"Edit " + row.field.name} disabled={pending} onClick={() => setEditing(row.key)}>Edit</Button>
              </div>
              <Audience icon={!row.use ? "block" : row.shared ? "users" : "shield"}>
                {!row.use ? "Left out" : row.key === "birthday" ? "Only me · No celebrations" : row.shared ? "Community members" : "Only me"}
              </Audience>
              {row.key === "birthday" ? <p className="hint">You can choose who sees this later in Edit Profile.</p> : row.use && <>
                {row.preferShared && !row.shared && <p className="hint">You prefer to share this. Confirm below or keep a private draft.</p>}
                <label className="check check-row">
                  <input type="checkbox" checked={row.shared} disabled={pending} aria-label={"Share with community members: " + row.field.name}
                    onChange={(event) => change(row.key, { shared: event.target.checked })} />
                  <span>Share with community members</span>
                </label>
              </>}
            </li>)}
          </ul>
        </div>
        <div className="stack-tight">
          <p className="item-title">{count} to copy · {visible} visible to members</p>
          <p className="hint">You can edit this profile later. Changes to Your Details won’t update it.</p>
        </div>
      </> : !copied && !problem && <p>No saved details match this profile.</p>}
      <div className="stack-tight">
        <div ref={message} tabIndex={-1}><InlineError>{problem || action.status.message}</InlineError></div>
        {offered ? <>
          <Button type="button" pending={pending} disabled={!count} onClick={copy}>{problem || action.status.message ? "Try again" : "Copy selected details"}</Button>
          <Button type="button" variant="quiet" disabled={pending} onClick={skip}>{startFresh}</Button>
        </> : <Button type="button" disabled={pending} onClick={() => void proceed()}>{copied ? "Continue" : "Continue with just my name"}</Button>}
      </div>
    </div>
    {fresh && <Sheet title="Start fresh?" onClose={() => setFresh(false)}>
      <p>Your name stays. Nothing else will be copied to {community.name}.</p>
      {attempted && <p>The last copy wasn’t confirmed. Check Edit Profile for anything already saved.</p>}
      <div className="dialog-actions stack-tight">
        <Button type="button" onClick={() => { setFresh(false); void proceed(); }}>Start fresh</Button>
        <Button type="button" variant="quiet" onClick={() => setFresh(false)}>Keep reviewing</Button>
      </div>
    </Sheet>}
    {editing === "photo" && picture && <PhotoChoice picture={picture} communityName={community.name} onClose={() => setEditing(undefined)}
      onUse={(next) => { setPicture(next); setEditing(undefined); }} />}
    {rows.map((row) => row.key === editing && <RowEditor key={row.key} row={row} communityName={community.name} onClose={() => setEditing(undefined)}
      // A changed value has not been confirmed for anyone else to see.
      onUse={(value) => { change(row.key, value === row.value ? { use: true } : { value, use: true, shared: false }); setEditing(undefined); }} />)}
  </div>;
}

function Include({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (use: boolean) => void }) {
  return <label className="check check-row">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    <span>{label}</span>
  </label>;
}

function Audience({ icon, children }: { icon: "users" | "shield" | "block"; children: string }) {
  return <p className="meta details-privacy"><Icon size={16} name={icon} />{children}</p>;
}

function PhotoPreview({ picture }: { picture: Picture }) {
  const [url, setUrl] = useState<string>();
  const { file } = picture;
  useEffect(() => {
    if (!file) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return <span className={file ? "account-portrait cropped" : "account-portrait"}>
    {picture.file
      ? url && <img src={url} style={picture.style} alt="The photo to copy" />
      : <img src={urls.api("/api/account/photo/image?v=" + picture.version)} alt="The photo to copy" />}
  </span>;
}

const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const notAPhoto = "This file is not a photo. Choose a JPEG, PNG, or WebP image.";

/** Another picture for this community only. Your Details keeps its own. */
function PhotoChoice({ picture, communityName, onClose, onUse }: {
  picture: Picture; communityName: string; onClose: () => void; onUse: (picture: Picture) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [invalid, setInvalid] = useState<string>();
  const [discard, setDiscard] = useState(false);
  const crop = usePhotoCrop(file, { disabled: false, onEdit: () => setInvalid(undefined), onInvalid: () => setInvalid(notAPhoto) });

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    if (!photoTypes.has(chosen.type)) return setInvalid(notAPhoto);
    if (chosen.size > profilePhotoMaxBytes) return setInvalid("This photo is too large. Choose one under 8 MB.");
    setInvalid(undefined);
    setFile(chosen);
  }

  return <>
    <DiscardChangesDialog open={discard} onKeep={() => setDiscard(false)} onDiscard={onClose} />
    <Sheet title="Change Photo" onClose={() => file ? setDiscard(true) : onClose()}>
      <form className="form-stack" noValidate onSubmit={(event) => {
        event.preventDefault();
        if (file && crop.query) onUse({ file, query: crop.query, style: crop.style, use: true });
      }}>
        <p className="meta">{communityName}</p>
        {file ? crop.controls : <div className="account-photo-preview"><PhotoPreview picture={picture} /></div>}
        <Button type="button" variant="secondary" onClick={() => input.current?.click()}>Choose another photo</Button>
        <input ref={input} type="file" className="sr-only" tabIndex={-1} accept="image/jpeg,image/png,image/webp"
          aria-label="Choose a photo for this community" onChange={choose} />
        <InlineError>{invalid}</InlineError>
        <p className="reuse-note">Community members will see this photo if you copy it.</p>
        <div className="stack-tight">
          <Button type="submit" disabled={!crop.query}>Use in review</Button>
          <Button type="button" variant="quiet" onClick={() => file ? setDiscard(true) : onClose()}>Cancel</Button>
        </div>
      </form>
    </Sheet>
  </>;
}

function RowEditor({ row, communityName, onClose, onUse }: {
  row: Row; communityName: string; onClose: () => void; onUse: (value: string) => void;
}) {
  const [value, setValue] = useState(row.value);
  const [invalid, setInvalid] = useState<string>();
  const [discard, setDiscard] = useState(false);
  const [month = "", day = ""] = value.split("-");
  const label = row.field.name;

  function change(next: string) {
    setValue(next);
    setInvalid(undefined);
  }

  function close() {
    if (value !== row.value) setDiscard(true);
    else onClose();
  }

  function use() {
    // The same limits Your Details holds the value to, which are the destination's.
    const parsed = accountDetailFieldsSchema.shape[row.key].unwrap().shape.value.safeParse(value);
    if (parsed.success) onUse(parsed.data);
    else setInvalid(value.trim() ? parsed.error.issues[0]?.message ?? "Check this value." : "Enter a value or cancel to go back.");
  }

  return <>
    <DiscardChangesDialog open={discard} onKeep={() => setDiscard(false)} onDiscard={onClose} />
    <Sheet title={label} onClose={close}>
      <form className="form-stack" noValidate autoComplete="off" onSubmit={(event) => { event.preventDefault(); use(); }}>
        <p className="meta">{communityName}</p>
        {row.key === "birthday" ? <div className="stack">
          <Field as="select" label="Month" controlProps={{ value: month, onChange: (event) => change(event.target.value + "-" + day),
            children: <><option value="">Choose</option>{months.map((text, index) =>
              <option value={String(index + 1).padStart(2, "0")} key={text}>{text}</option>)}</> }} />
          <Field as="select" label="Day" error={invalid} controlProps={{ value: day, onChange: (event) => change(month + "-" + event.target.value),
            children: <><option value="">Choose</option>{Array.from({ length: 31 }, (_, index) =>
              <option value={String(index + 1).padStart(2, "0")} key={index}>{index + 1}</option>)}</> }} />
        </div> : row.key === "aboutMe"
          ? <Field as="textarea" label={label} hint={row.field.helpText || undefined} error={invalid}
            controlProps={{ value, rows: 4, maxLength: profileTextLimits.multiline, onChange: (event) => change(event.target.value) }} />
          : <Field label={label} hint={row.field.helpText || undefined} error={invalid}
            controlProps={{ value, type: row.key === "website" ? "url" : "text",
              maxLength: row.key === "website" ? profileLinkLimit : profileTextLimits.short, onChange: (event) => change(event.target.value) }} />}
        <p className="reuse-note">{row.key === "birthday" ? "Only me. Sharing and celebrations stay off."
          : "Editing resets sharing to Only me. Confirm sharing in the review."}</p>
        <div className="stack-tight">
          <Button type="submit">Use in review</Button>
          <Button type="button" variant="quiet" onClick={close}>Cancel</Button>
        </div>
      </form>
    </Sheet>
  </>;
}
