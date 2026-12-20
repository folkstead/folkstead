import { useId, useLayoutEffect, useRef, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import {
  communityPageLimit, communityPageSchema, communityPageTextLength, communityPageTitleLength, communityPagesSettingsSchema,
} from "@folkstead/contracts/community-pages";
import type { CommunityPage, CommunityPagesSettings } from "@folkstead/contracts/community-pages";
import { Button, Field, MoveControls, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { ModalDialog } from "@folkstead/ui/modal-dialog";
import { DiscardChangesDialog, SaveBar, UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";
import { communityPath, formatDay } from "#platform/web";
import { SettingsSaveFeedback, useSettingsSave } from "./community-settings";

type PageEdit = { base: CommunityPagesSettings; page: CommunityPage };
type Move = { id: string; offset: -1 | 1; destination: number; revision: number };
const titleInputId = "community-page-title";
const editButtonId = (id: string) => "edit-community-page-" + id;
const pageRowId = (id: string) => "community-page-row-" + id;

function LastChanged({ at }: { at: string }) {
  return <>Last changed <time dateTime={at}>{formatDay(at)}</time></>;
}

function pageContent({ id, title, body }: CommunityPage): CommunityPage {
  return { id, title, body };
}

export function CommunityPagesPage({ community, initial }: { community: Community; initial: CommunityPagesSettings }) {
  const [edit, setEdit] = useState<PageEdit>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [move, setMove] = useState<Move>();
  const [focus, setFocus] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const deleteHeadingId = useId();
  const addButton = useRef<HTMLButtonElement | null>(null);
  const deleteFeedback = useRef<HTMLDivElement>(null);
  const prior = edit?.base.pages.find(({ id }) => id === edit.page.id);
  const changed = edit !== undefined && (edit.page.title !== (prior?.title ?? "") || edit.page.body !== (prior?.body ?? ""));
  const action = useSettingsSave(communityPath(community.id) + "/settings/pages", "Community page saved.", finishEditing, communityPagesSettingsSchema, "PUT");
  const locked = action.pending || action.conflict;
  const deletingPage = deleting && action.pending;
  const showDeleteFeedback = deleting && !!(action.conflict || action.status.message);

  useLayoutEffect(() => {
    if (showDeleteFeedback && !action.pending) {
      deleteFeedback.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [action.pending, showDeleteFeedback]);

  useLayoutEffect(() => {
    if (action.pending || !focus) return;
    (document.getElementById(focus) ?? addButton.current)?.focus();
    setFocus(undefined);
  }, [action.pending, focus]);

  useLayoutEffect(() => {
    if (action.pending || !move) return;
    // Invalidation can finish before this render receives the new loader data.
    if (initial.revision === move.revision && !action.conflict && !action.status.message) return;
    const row = document.getElementById(pageRowId(move.id));
    const [up, down] = row?.querySelectorAll<HTMLButtonElement>(".move-controls button") ?? [];
    const [preferred, other] = move.offset === -1 ? [up, down] : [down, up];
    const moveButton = [preferred, other].find((button) => button && !button.disabled);
    (moveButton ?? document.getElementById("community-page-order"))?.focus();
    const moved = initial.pages[move.destination];
    if (!action.conflict && !action.status.message && moved?.id === move.id) {
      const message = `${moved.title} moved. Position ${move.destination + 1} of ${initial.pages.length}.`;
      setAnnouncement((previous) => previous === message ? message + "\u200b" : message);
    }
    setMove(undefined);
  }, [action.pending, action.conflict, action.status.message, initial.pages, initial.revision, move]);

  function finishEditing() {
    if (!edit) return;
    setConfirmDelete(false);
    setConfirmDiscard(false);
    setDeleting(false);
    setFocus(editButtonId(edit.page.id));
    setEdit(undefined);
  }

  function startEditing(page: CommunityPage = { id: crypto.randomUUID(), title: "", body: "" }) {
    if (locked) return;
    action.setStatus({ message: "", fields: {} });
    setEdit({ base: initial, page: pageContent(page) });
    setFocus(titleInputId);
  }

  function leaveEditor() {
    if (locked) return;
    if (changed) setConfirmDiscard(true);
    else finishEditing();
  }

  function movePage(index: number, offset: -1 | 1) {
    const entry = initial.pages[index];
    const destination = index + offset;
    if (!entry || locked || destination < 0 || destination >= initial.pages.length) return;
    const next = initial.pages.filter(({ id }) => id !== entry.id);
    next.splice(destination, 0, entry);
    setMove({ id: entry.id, offset, destination, revision: initial.revision });
    action.save({ pages: next.map(pageContent), revision: initial.revision }, "Page order saved.");
  }

  function submit(page: CommunityPage, base: CommunityPagesSettings) {
    const checked = communityPageSchema.safeParse(page);
    if (!checked.success) {
      const fields = checked.error.flatten().fieldErrors;
      action.setStatus({ message: "", fields });
      return;
    }
    const pages = base.pages.map(pageContent);
    const index = pages.findIndex(({ id }) => id === page.id);
    if (index === -1) pages.push(checked.data);
    else pages[index] = checked.data;
    setDeleting(false);
    action.save({ pages, revision: base.revision });
  }

  if (edit) {
    const { page, base } = edit;
    const update = (field: "title" | "body", value: string) => setEdit({ base, page: { ...page, [field]: value } });
    return <>
      <PageHeader plain eyebrow={community.name} title={prior ? "Edit Page" : "Add Page"}
        back={{ label: "Community Pages", onSelect: leaveEditor, disabled: locked }}>{prior && <LastChanged at={prior.updatedAt} />}</PageHeader>
      <form className="form-stack max-w-xl" aria-label={prior ? "Edit page" : "Add page"} aria-busy={action.pending}
        data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
          event.preventDefault();
          if (changed && !locked) submit(page, base);
        }}>
        <Field label="Title" hint="Up to 80 characters." error={action.status.fields.title?.[0]}
          controlProps={{ id: titleInputId, value: page.title, maxLength: communityPageTitleLength, required: true, readOnly: locked,
            onChange: (event) => update("title", event.currentTarget.value) }} />
        <Field as="textarea" label="Page text" hint="Up to 10,000 characters." error={action.status.fields.body?.[0]}
          controlProps={{ value: page.body, maxLength: communityPageTextLength, rows: 9, required: true, readOnly: locked,
            onChange: (event) => update("body", event.currentTarget.value) }} />
        <p className="hint">Only members of {community.name} can read this page.</p>
        <div className="row">
          <Button type="button" variant="secondary" disabled={locked} onClick={leaveEditor}>Cancel</Button>
          {prior && <Button type="button" variant="danger" disabled={locked} pending={deletingPage} onClick={() => setConfirmDelete(true)}>Delete page</Button>}
        </div>
        {showDeleteFeedback && <div ref={deleteFeedback}><SettingsSaveFeedback {...action} /></div>}
        <SaveBar dirty={changed && !deletingPage} pending={action.pending && !deleting} saveLabel={prior ? "Save changes" : "Add page"}
          saveDisabled={!changed || locked} onDiscard={() => {
            setEdit({ base, page: prior ? pageContent(prior) : { id: page.id, title: "", body: "" } });
            action.setStatus({ message: "", fields: {} });
            setFocus(titleInputId);
          }}>
          {!deleting && (action.conflict || action.status.message) && <SettingsSaveFeedback {...action} />}
        </SaveBar>
      </form>
      <UnsavedChangesGuard when={changed || action.pending} />
      <DiscardChangesDialog open={confirmDiscard} onKeep={() => setConfirmDiscard(false)} onDiscard={finishEditing} />
      {prior && confirmDelete && <ModalDialog labelledBy={deleteHeadingId} onClose={() => setConfirmDelete(false)}>
        <h2 id={deleteHeadingId}>Delete this page?</h2>
        <p className="reading-text">“{prior.title}” will be removed from About. Its link will stop working.</p>
        <div className="row dialog-actions">
          <Button type="button" variant="secondary" autoFocus onClick={() => setConfirmDelete(false)}>Cancel</Button>
          <Button type="button" variant="danger" onClick={() => {
            setConfirmDelete(false);
            setDeleting(true);
            action.save({ pages: base.pages.filter(({ id }) => id !== page.id).map(pageContent), revision: base.revision }, "Community page deleted.");
          }}>Delete page</Button>
        </div>
      </ModalDialog>}
    </>;
  }

  return <>
    <PageHeader plain eyebrow={community.name} title="Community Pages" actions={[{
      label: "Add page", icon: "plus", variant: "primary", disabled: locked || initial.pages.length >= communityPageLimit,
      onSelect: () => startEditing(), controlRef: addButton,
    }]}>Only members can read these pages in About. They won’t appear on invitations.</PageHeader>
    <section className="panel stack" aria-labelledby="community-page-order" aria-busy={action.pending}>
      <div className="row spread">
        <SectionHeading><h2 id="community-page-order" className="mb-0" tabIndex={-1}>Page Order</h2></SectionHeading>
        <p className="meta">{initial.pages.length} of {communityPageLimit} pages</p>
      </div>
      {initial.pages.length === 0 ? <p className="hint">No community pages yet.</p> : (
        <ol className="divide-y divide-border" aria-label="Community pages in display order">
          {initial.pages.map((page, index) => <li className="row spread py-3 first:pt-0 last:pb-0" key={page.id} id={pageRowId(page.id)}>
            <div className="min-w-0">
              <h3 className="reading-text">{index + 1}. {page.title}</h3>
              <p className="meta"><LastChanged at={page.updatedAt} /></p>
            </div>
            <div className="row">
              <MoveControls name={page.title} index={index} count={initial.pages.length} disabled={locked} onMove={(offset) => movePage(index, offset)} />
              <Button id={editButtonId(page.id)} type="button" variant="secondary" aria-label={`Edit ${page.title}`} disabled={locked}
                onClick={() => startEditing(page)}>Edit</Button>
            </div>
          </li>)}
        </ol>
      )}
      <SettingsSaveFeedback {...action} reloadLabel="Reload pages" />
    </section>
    <p className="sr-only" role="status">{announcement}</p>
  </>;
}
