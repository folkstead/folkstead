import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useState } from "react";
import { accountDetailFieldsSchema, accountDetailsSchema } from "#members/contracts";
import type { AccountDetails, AccountPhoto } from "#members/contracts";
import { AccountPhotoDetail } from "./account-photo";
import { api, ApiError, jsonPost, NoticeContext, useAction } from "#platform/web";
import { profileLinkLimit, profileTextLimits } from "#profile-dates/contracts";
import { Button, ChevronIcon, Field, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { Sheet } from "@folkstead/ui/sheet";
import { DiscardChangesDialog, UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";

const path = "/api/account/details";
type Details = AccountDetails["details"];
type Key = keyof Details;
type Preference = NonNullable<Details[Key]>["preference"];
const labels = {
  displayName: "Preferred display name", aboutMe: "About Me", interests: "Interests",
  town: "Town or Region", website: "Website", birthday: "Birthday",
} satisfies Record<Key, string>;
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function loadAccountDetails(signal?: AbortSignal) {
  return api(path, accountDetailsSchema, { cache: "no-store", signal: signal ?? null });
}

function preview(key: Key, value: string | undefined) {
  if (!value) return "Not added";
  if (key !== "birthday") return value;
  const [month, day] = value.split("-");
  return months[Number(month) - 1] + " " + Number(day);
}

function preferenceLabel(key: Key, preference: Preference) {
  if (key === "displayName") return preference === "suggest" ? "Suggest my name" : "Leave blank";
  if (preference === "skip") return "Leave out";
  if (key === "birthday") return "Only me · No celebrations";
  return preference === "community" ? "Community members · Ask first" : "Only me";
}

function defaultPreference(key: Key) {
  return key === "displayName" ? "skip" : "private";
}

export { loadAccountPhoto } from "./account-photo";

export function AccountDetailsPage({ initial, initialPhoto }: { initial: AccountDetails; initialPhoto: AccountPhoto }) {
  const [saved, setSaved] = useState(initial);
  const [editing, setEditing] = useState<Key>();
  return <>
    <PageHeader plain title="Your Details" back={{ label: "Your Communities", link: <Link to="/communities" /> }}>
      <span className="details-privacy"><Icon name="shield" />Only you can see this. Each community sees only the profile you make there.</span>
    </PageHeader>
    <section className="stack">
      <div className="stack-tight">
        <SectionHeading><h2>For Future Profiles</h2></SectionHeading>
        <p className="hint">All fields are optional. Choose what to suggest next time you join or create a community. You’ll review each copy first.</p>
      </div>
      <div className="panel settings-list">
        <ul className="item-rows">
          {accountDetailFieldsSchema.keyof().options.flatMap((key) => {
            const entry = saved.details[key];
            const preference = entry?.preference ?? defaultPreference(key);
            const row = <li key={key}>
              <button type="button" className="account-detail" aria-haspopup="dialog" onClick={() => setEditing(key)}>
                <span className="stack-tight">
                  <span className="item-title">{labels[key]}</span>
                  <span className={entry ? "details-value" : "hint"}>{preview(key, entry?.value)}</span>
                  <span className="meta details-privacy"><Icon size={16} name={preference === "skip" ? "block" : preference === "private" ? "shield" : "users"} />
                    {preferenceLabel(key, preference)}</span>
                </span>
                <ChevronIcon />
              </button>
            </li>;
            // The photo sits under the name it goes with.
            return key === "displayName" ? [row, <AccountPhotoDetail key="photo" initial={initialPhoto} />] : row;
          })}
        </ul>
      </div>
      <p className="hint">Changing these details leaves existing community profiles alone.</p>
    </section>
    {editing && <DetailEditor field={editing} saved={saved} onClose={() => setEditing(undefined)}
      onSaved={(next) => { setSaved(next); setEditing(undefined); }} />}
  </>;
}

function DetailEditor({ field, saved, onClose, onSaved }: {
  field: Key; saved: AccountDetails; onClose: () => void; onSaved: (result: AccountDetails) => void;
}) {
  const entry = saved.details[field];
  const originalPreference = entry?.preference ?? defaultPreference(field);
  const [value, setValue] = useState(entry?.value ?? "");
  const [preference, setPreference] = useState<Preference>(originalPreference);
  const [confirm, setConfirm] = useState<"clear" | "discard">();
  const [invalid, setInvalid] = useState<string>();
  const [conflict, setConflict] = useState(false);
  const { run, pending, status } = useAction();
  const notify = useContext(NoticeContext);
  const router = useRouter();
  const dirty = value !== (entry?.value ?? "") || preference !== originalPreference;
  const name = field === "displayName";
  const birthday = field === "birthday";
  const [month = "", day = ""] = value.split("-");
  const label = labels[field];

  function close() {
    if (pending) return;
    if (dirty) setConfirm("discard");
    else onClose();
  }

  function save(clear: boolean) {
    if (pending || conflict) return;
    const result = accountDetailFieldsSchema.safeParse({ ...saved.details, [field]: clear ? null : { value, preference } });
    if (!result.success) {
      setInvalid(result.error.issues[0]?.message ?? "Check this value.");
      return;
    }
    setConfirm(undefined);
    setInvalid(undefined);
    void run(async (current) => {
      try {
        const next = await api(path, accountDetailsSchema, {
          ...jsonPost({ expectedRevision: saved.revision, details: result.data }), method: "PUT",
        });
        if (!current()) return;
        onSaved(next);
        notify(clear ? "Value cleared." : "Private details saved.");
      } catch (error) {
        if (!current()) return;
        if (error instanceof ApiError && error.status === 401) {
          await router.invalidate();
        } else if (error instanceof ApiError && error.code === "ACCOUNT_DETAILS_CHANGED") {
          setConflict(true);
        } else throw error;
      }
    }, "We couldn’t confirm the save. Please try again.");
  }

  function change(next: string) {
    setValue(birthday && next === "-" ? "" : next);
    setInvalid(undefined);
  }

  const option = (choice: Preference, text: string) => <label className="check check-row">
    <input type="radio" name="preference" value={choice} checked={choice === preference} onChange={() => setPreference(choice)} />
    {text}
  </label>;
  const disabled = pending || conflict;
  return <>
    {/* Close the confirmation first on discard, so the sheet can restore focus to the field row. */}
    <DiscardChangesDialog open={confirm === "discard"} onKeep={() => setConfirm(undefined)} onDiscard={onClose} />
    <Sheet title={label} onClose={close}>
      <form className="form-stack" data-release-editing={dirty || pending || undefined} noValidate autoComplete="off"
        onSubmit={(event) => { event.preventDefault(); save(false); }}>
        <p className="meta details-privacy"><Icon name="shield" size={16} />Private · Only you</p>
        {birthday ? <div className="stack">
          <Field as="select" label="Month" controlProps={{ value: month, disabled, onChange: (event) => change(event.target.value + "-" + day),
            children: <><option value="">Choose</option>{months.map((text, index) =>
              <option value={String(index + 1).padStart(2, "0")} key={text}>{text}</option>)}</> }} />
          <Field as="select" label="Day" error={invalid} controlProps={{ value: day, disabled, onChange: (event) => change(month + "-" + event.target.value),
            children: <><option value="">Choose</option>{Array.from({ length: 31 }, (_, index) =>
              <option value={String(index + 1).padStart(2, "0")} key={index}>{index + 1}</option>)}</> }} />
        </div> : field === "aboutMe"
          ? <Field as="textarea" label={label} error={invalid} controlProps={{ value, disabled, rows: 4, maxLength: profileTextLimits.multiline, onChange: (event) => change(event.target.value) }} />
          : <Field label={label} error={invalid} controlProps={{ value, disabled, type: field === "website" ? "url" : "text",
            maxLength: name ? 60 : field === "website" ? profileLinkLimit : profileTextLimits.short, onChange: (event) => change(event.target.value) }} />}
        <fieldset disabled={disabled}>
          <legend className="item-title">For future profiles</legend>
          {name ? option("suggest", "Suggest this name") : option("private", "Only me")}
          {!name && !birthday && option("community", "Community members")}
          {option("skip", name ? "Leave the name blank" : "Leave out")}
          <p className="hint">{name ? "Members always see the name you confirm when you join or create."
            : birthday ? "Birthday copies privately. Sharing and celebrations need their own choices in each community."
            : "Community sharing always needs your confirmation."}</p>
        </fieldset>
        <div className="stack-tight">
          <InlineError>{status.message}</InlineError>
          {conflict ? <>
            <InlineError>Your details changed elsewhere. Reload to see the latest version.</InlineError>
            <Button type="button" pending={pending} onClick={() => void run(async (current) => {
              const next = await loadAccountDetails();
              if (current()) onSaved(next);
            })}>Discard draft and reload</Button>
          </> : <>
            <Button type="submit" pending={pending}>Save changes</Button>
            {entry && <Button type="button" variant="danger" disabled={pending} onClick={() => setConfirm("clear")}>Clear value</Button>}
          </>}
          <Button type="button" variant="quiet" disabled={pending} onClick={close}>Cancel</Button>
        </div>
      </form>
    </Sheet>
    {confirm === "clear" && <Sheet title={"Clear " + label + "?"} onClose={() => setConfirm(undefined)}>
      <p>Existing community profiles stay the same.</p>
      <div className="dialog-actions stack-tight">
        <Button type="button" variant="danger" onClick={() => save(true)}>Clear value</Button>
        <Button type="button" variant="quiet" onClick={() => setConfirm(undefined)}>Cancel</Button>
      </div>
    </Sheet>}
    <UnsavedChangesGuard when={dirty || pending} />
  </>;
}
