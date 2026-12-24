import { useContext, useId, useRef, useState } from "react";
import { displayNameSchema, memberDisplayNameSchema } from "@folkstead/contracts/community";
import { Button, Field, InlineError } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { Sheet } from "@folkstead/ui/sheet";
import { accessDenied, api, ApiError, communityPath, jsonPost, NoticeContext, useAction } from "#platform/web";
import { selfProfileDatesSchema } from "#profile-dates/contracts";

export function ProfileDisplayName({ communityId, displayName, onDirty, onNameObserved, onSaved, onAccessDenied }: {
  communityId: string;
  displayName: string;
  onDirty: (dirty: boolean) => void;
  onNameObserved: (name: string) => void;
  onSaved: (() => void | Promise<void>) | undefined;
  onAccessDenied: () => void;
}) {
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const notice = useContext(NoticeContext);
  const action = useAction();
  const [draft, setDraft] = useState<{ value: string; base: string; review?: string }>();
  const path = communityPath(communityId);
  const fieldError = action.status.fields.displayName?.[0];

  function close() {
    setDraft(undefined);
    onDirty(false);
  }

  function save() {
    if (!draft || draft.review !== undefined || action.pending) return;
    const input = displayNameSchema.safeParse(draft.value);
    if (!input.success) {
      action.setStatus({ message: "", fields: { displayName: [input.error.issues[0]?.message ?? "Enter a name."] } });
      return;
    }
    void action.run(async (isCurrent) => {
      let name: string;
      try {
        ({ displayName: name } = await api(path + "/display-name/me", memberDisplayNameSchema, {
          ...jsonPost({ displayName: input.data, expectedDisplayName: draft.base }), method: "PUT",
        }));
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) return onAccessDenied();
        if (!(error instanceof ApiError) || error.status >= 500) {
          action.setStatus({ message: "We couldn’t confirm your display name was saved. Try saving again.", fields: {} });
          return;
        }
        if (error.code !== "DISPLAY_NAME_CHANGED") throw error;
        try {
          const current = await api(path + "/profile-dates/me", selfProfileDatesSchema, { cache: "no-store" });
          if (isCurrent()) {
            onNameObserved(current.displayName);
            setDraft({ ...draft, review: current.displayName });
          }
        } catch (refreshError) {
          if (isCurrent() && accessDenied(refreshError)) return onAccessDenied();
          throw refreshError;
        }
        return;
      }
      if (!isCurrent()) return;
      onNameObserved(name);
      void onSaved?.();
      close();
      notice("Display name saved.");
    });
  }

  return <>
    <div className="panel sheet-rows">
      <button ref={toggle} type="button" aria-haspopup="dialog" aria-controls={draft ? id : undefined}
        onClick={() => {
          action.setStatus({ message: "", fields: {} });
          setDraft({ value: displayName, base: displayName });
        }}>
        <span className="stack-tight">
          <span>Display name</span>
          <span className="profile-preview">{displayName}</span>
          <span className="profile-audience"><Icon name="users" size={16} />Community members</span>
        </span>
      </button>
    </div>
    {draft && <Sheet id={id} title="Display Name" opener={toggle} onClose={() => { if (!action.pending) close(); }}>
      <form className="form-stack" noValidate onSubmit={(event) => { event.preventDefault(); save(); }}>
        <Field label="Display name" hint="Everyone in this community can see this name." error={fieldError}
          controlProps={{
            autoComplete: "nickname", required: true, maxLength: 60, value: draft.value,
            disabled: action.pending || draft.review !== undefined,
            onChange: (event) => {
              const value = event.target.value;
              setDraft({ ...draft, value });
              onDirty(value !== draft.base);
              action.setStatus({ message: "", fields: {} });
            },
          }} />
        {draft.review !== undefined && <>
          <InlineError>Your saved display name changed to {draft.review}.</InlineError>
          <div><Button type="button" variant="secondary" onClick={() => {
            if (draft.review === undefined) return;
            setDraft({ value: draft.value, base: draft.review });
            onDirty(draft.value !== draft.review);
          }}>Keep my edit</Button></div>
        </>}
        {!fieldError && <InlineError>{action.status.message}</InlineError>}
        <div className="dialog-actions">
          <Button type="submit" pending={action.pending} disabled={draft.value.trim() === draft.base || draft.review !== undefined}>Save display name</Button>
          <Button type="button" variant="quiet" disabled={action.pending} onClick={close}>Cancel</Button>
        </div>
      </form>
    </Sheet>}
  </>;
}
