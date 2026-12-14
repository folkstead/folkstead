import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import { createPortal } from "react-dom";
import { sharedMemberProfileSchema } from "#profile-dates/contracts";
import type { SharedMemberProfile } from "#profile-dates/contracts";
import { Avatar, Button, Chip, InlineError, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { api, ApiError, communityPath, memberPhoto, useLoad } from "#platform/web";
import { ProfileFieldValue } from "#profile-dates/web";
import { clientLink } from "./chat-links";

const summaryFields = 3;
// A press this long on the trigger opened the message actions, so the release is not a request for the card.
const holdDelay = 500;

/** The first shared fields in the community's field order: the layout's sections, then their subsections. */
function summarize({ fields, layout }: SharedMemberProfile) {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const ordered = layout.sections.flatMap((section) => [section.fieldIds, ...section.subsections.map(({ fieldIds }) => fieldIds)].flat());
  return ordered.flatMap((id) => byId.get(id) ?? []).slice(0, summaryFields);
}

function isBackdrop({ currentTarget, target, clientX, clientY }: MouseEvent<HTMLDialogElement>) {
  if (target !== currentTarget) return false;
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX > right || clientY < top || clientY > bottom;
}

/** Keeps a press inside the card from starting the message's long-press gesture beneath it. */
const stop = (event: PointerEvent<HTMLElement>) => event.stopPropagation();

function SenderCardDialog({ community, membershipId, name, slug, navigate, close }: {
  community: string;
  membershipId: string;
  name: string;
  slug: string;
  navigate: ((url: string) => void) | undefined;
  close: (restoreFocus: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const backdropPressed = useRef(false);
  const headingId = useId();
  const path = communityPath(community) + "/members/" + encodeURIComponent(membershipId) + "/profile";
  const { state, data: profile, reload } = useLoad(
    (signal) => api(path, sharedMemberProfileSchema, { signal, cache: "no-store" }), { key: community + ":" + membershipId },
  );
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    closeButton.current?.focus({ preventScroll: true });
  }, []);
  // Closing the dialog from the keyboard or the platform must leave the same state as the Close button.
  useEffect(() => () => dialog.current?.close(), []);

  const unavailable = state.status === "error" && state.error instanceof ApiError && state.error.status === 404;
  const failed = state.status === "error" && !unavailable;
  const fields = profile ? summarize(profile) : [];
  const href = "/c/" + encodeURIComponent(slug) + "/members/" + encodeURIComponent(membershipId);
  return <dialog ref={dialog} className="chat-dialog chat-sender-card" aria-labelledby={headingId}
    onPointerDown={(event) => { stop(event); backdropPressed.current = isBackdrop(event); }}
    onPointerMove={stop} onPointerUp={stop} onPointerCancel={(event) => { stop(event); backdropPressed.current = false; }}
    onCancel={(event) => { event.preventDefault(); close(true); }}
    onClick={(event) => {
      const clicked = backdropPressed.current && isBackdrop(event);
      backdropPressed.current = false;
      if (clicked) close(true);
    }}>
    <div className="chat-sender-card-header">
      <Avatar name={name} size="lg" photo={memberPhoto(community, membershipId, profile?.photoVersion)} />
      <h2 id={headingId}>{profile?.displayName ?? name}</h2>
      {(profile?.owner || profile?.admin) && <Chip tone="accent">{profile.owner ? "Owner" : "Admin"}</Chip>}
      <Button ref={closeButton} variant="quiet" className="chat-action-sheet-close" aria-label="Close" title="Close" onClick={() => close(true)}><Icon name="x" /></Button>
    </div>
    {state.status === "loading" && <SkeletonRegion label="Loading profile" className="stack">
      <Skeleton shape="line" width="60%" /><Skeleton shape="line" width="80%" /><Skeleton shape="line" width="40%" />
    </SkeletonRegion>}
    {unavailable && <p className="hint">This profile isn’t available.</p>}
    {failed && <div className="row">
      <InlineError>We couldn’t load this profile.</InlineError>
      <Button variant="secondary" onClick={reload}>Retry</Button>
    </div>}
    {profile && <>
      {fields.length > 0
        ? <dl className="profile-facts">{fields.map((field) => <div key={field.id}>
          <dt className="hint">{field.name}</dt>
          <dd><ProfileFieldValue field={field} /></dd>
        </div>)}</dl>
        : <p className="hint">{profile.displayName} hasn’t shared any profile details with you.</p>}
      <a href={href} onClick={(event) => { clientLink(navigate)(event); close(false); }}>View full profile</a>
    </>}
  </dialog>;
}

/** The sender's avatar and name as one button that opens a short profile summary over Chat. */
export function SenderCard({ community, slug, membershipId, name, photoVersion, navigate }: {
  community: string;
  slug: string;
  membershipId: string;
  name: string;
  photoVersion?: string | null | undefined;
  navigate: ((url: string) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const pressedAt = useRef<number>();
  const restoreFocus = useRef(false);
  // The modal dialog keeps the page inert until it is gone, so focus returns once it has unmounted.
  useLayoutEffect(() => {
    if (!open && restoreFocus.current) trigger.current?.focus({ preventScroll: true });
    restoreFocus.current = false;
  }, [open]);
  return <>
    <button ref={trigger} type="button" className="chat-sender" aria-haspopup="dialog" aria-label={"View profile for " + name}
      data-hold-through
      onPointerDown={(event) => { pressedAt.current = event.pointerType === "mouse" ? undefined : Date.now(); }}
      onClick={(event) => {
        const held = pressedAt.current !== undefined && event.detail > 0 && Date.now() - pressedAt.current >= holdDelay;
        pressedAt.current = undefined;
        if (!held) setOpen(true);
      }}>
      <Avatar name={name} photo={memberPhoto(community, membershipId, photoVersion)} />
      <span className="author">{name}</span>
    </button>
    {open && createPortal(<SenderCardDialog community={community} membershipId={membershipId} name={name} slug={slug} navigate={navigate}
      close={(restore) => {
        restoreFocus.current = restore;
        setOpen(false);
      }} />, document.body)}
  </>;
}
