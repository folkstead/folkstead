import { useContext, useState } from "react";
import type { FormEvent } from "react";
import { profileDateSettingsSchema, updateProfileDateSettingsSchema } from "#profile-dates/contracts";
import type { ProfileDateSettings } from "#profile-dates/contracts";
import { accessDenied, api, ApiError, communityPath, jsonPost, NoticeContext, useAction } from "#platform/web";
import { optionsError } from "./choice-options-editor";
import { withDefaultSection } from "./profile-date-layout";

export type SettingsTarget = { kind: "field" | "group"; id: string };
type SaveOptions = { onInvalid: (target: SettingsTarget) => void; focus: (id: string) => void; onSaved?: (() => void) | undefined };

// Owns the saved/draft settings, the save and reload requests, and their conflict and availability state.
export function useSettingsDraft(communityId: string, initial: ProfileDateSettings) {
  const [seeded] = useState(() => withDefaultSection(initial));
  const [draft, setDraft] = useState(seeded);
  const [lastSaved, setLastSaved] = useState(seeded);
  const [validateNames, setValidateNames] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const action = useAction();
  const notice = useContext(NoticeContext);
  const path = communityPath(communityId) + "/profile-dates/settings";

  function resetSettings(latest: ProfileDateSettings) {
    const settings = withDefaultSection(latest);
    setDraft(settings);
    setLastSaved(settings);
    setValidateNames(false);
    setConflict(false);
  }

  function discard() {
    setDraft(lastSaved);
    setValidateNames(false);
    action.setStatus({ message: "", fields: {} });
  }

  function reload(onLoaded: () => void) {
    void action.run(async (isCurrent) => {
      try {
        const latest = await api(path, profileDateSettingsSchema);
        if (isCurrent()) {
          resetSettings(latest);
          onLoaded();
        }
      } catch (error) {
        if (isCurrent() && accessDenied(error)) setUnavailable(true);
        else throw error;
      }
    });
  }

  /** The page's Save changes button: saves the draft unless a new field is still being added. */
  function save(event: FormEvent<HTMLFormElement>, options: SaveOptions & { blocked: boolean }) {
    event.preventDefault();
    if (!options.blocked) persist(draft, options);
  }

  /**
   * Validates and saves `next` as the whole settings document. The draft changes only when the server accepts it, so a
   * popup that fails to save keeps its own edits. `onSaved` runs once the server has accepted the change.
   */
  function persist(next: ProfileDateSettings, { onInvalid, focus, onSaved }: SaveOptions) {
    if (action.pending || conflict) return;
    const { revision, ...settings } = next;
    const parsed = updateProfileDateSettingsSchema.safeParse({ ...settings, expectedRevision: revision });
    if (!parsed.success) {
      setValidateNames(true);
      const unnamed = next.fields.find(({ name }) => !name.trim());
      const unlabeled = next.fields.find((field) => field.type === "choice" && !field.archived && optionsError(field.options));
      const optionProblem = unlabeled?.type === "choice" ? optionsError(unlabeled.options) : undefined;
      action.setStatus({ message: !unnamed && optionProblem ? optionProblem : "Enter a name for each field, section, and subsection.", fields: {} });
      if (unnamed) {
        onInvalid({ kind: "field", id: unnamed.id });
      } else if (unlabeled) {
        onInvalid({ kind: "field", id: unlabeled.id });
      } else {
        const unnamedGroup = next.layout.sections.flatMap((section) => [section, ...section.subsections])
          .find(({ name }) => !name.trim());
        if (unnamedGroup) onInvalid({ kind: "group", id: unnamedGroup.id });
      }
      return;
    }
    void action.run(async (isCurrent) => {
      try {
        const saved = await api(path, profileDateSettingsSchema, { ...jsonPost(parsed.data), method: "PUT" });
        if (!isCurrent()) return;
        setDraft(saved);
        setLastSaved(saved);
        setValidateNames(false);
        notice("Profile fields saved.");
        onSaved?.();
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          if (isCurrent()) {
            setConflict(true);
            focus("conflict");
          }
        } else if (accessDenied(error)) {
          if (isCurrent()) setUnavailable(true);
        } else throw error;
        return;
      }
      try {
        const latest = await api(path, profileDateSettingsSchema);
        if (isCurrent()) {
          setDraft(latest);
          setLastSaved(latest);
        }
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) setUnavailable(true);
        else action.setStatus({ message: "Settings were saved. The latest settings couldn't be loaded.", fields: {} });
      }
    });
  }

  function markUnavailable() {
    setUnavailable(true);
  }

  return { draft, setDraft, lastSaved, validateNames, conflict, unavailable, markUnavailable, action, path, save, persist, reload, discard };
}
