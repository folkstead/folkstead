import { useContext, useState } from "react";
import type { ReactNode } from "react";
import type { CountryCode } from "libphonenumber-js/min";
import type { Community } from "@folkstead/contracts/community";
import {
  allowsSelectedMembers, formatProfilePhone, isProfileDateValue, normalizeProfileEmail, normalizeProfilePhone,
  profileEmailMessage, profileLinkDomain, profilePhoneMessage, selfProfileDatesSchema,
} from "#profile-dates/contracts";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { Button, Field, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { accessDenied, api, apiAction, ApiError, communityPath, jsonPost, NoticeContext, PageUnavailable, urls, useAction } from "#platform/web";
import { Icon } from "@folkstead/ui/icons";
import { usePhone } from "@folkstead/ui/media-query";
import { Sheet } from "@folkstead/ui/sheet";
import { PageSampleContext } from "@folkstead/ui/page-title";
import { ProfilePhotoEditor } from "./profile-photo-editor";
import { ProfileDisplayName } from "./profile-display-name";
import { ProfileDateLayout, ProfileDateValue } from "./member-profile-layout";
import { ProfileChoiceField, sameChoices, savedChoice } from "./profile-choice-field";
import type { ChoiceDraft, ChoiceEntry } from "./profile-choice-field";
import { CelebrationConsent } from "./profile-celebration-consent";
import { PhoneInput, phoneInputFor } from "./profile-phone-input";
import { missingRequired, RequiredPrompt, requiredHint } from "./required-profile";
import { ProfileValueField, savedValue } from "./profile-text-field";
import type { ValueDraft, ValueEntry } from "./profile-text-field";
import { ProfileFieldRow } from "./profile-field-row";
import type { Audience, RowState } from "./profile-field-row";
import { RecipientPicker, useMemberDirectory } from "./recipient-picker";
import type { Recipient } from "./recipient-picker";

type ProfileDateEditorProps = {
  community: Community;
  initial: SelfProfileDates;
  onAccessDenied?: () => void | Promise<void>;
  /** Reloads routes that show the member's name or photo. */
  onIdentityChanged?: () => void | Promise<void>;
  setupActions?: (state: { pending: boolean; dirty: boolean; blocked: boolean; requiredProfileFields: boolean }) => ReactNode;
  /** Another feature's settings panel, shown after the profile fields. */
  settings?: ReactNode;
  navigation?: (dirty: boolean) => ReactNode;
};

type ActiveField = Extract<SelfProfileDates["fields"][number], { type: "date" | "phone" | "email" }>;
type SavedDetail = SelfProfileDates["inactiveEntries"][number];
type DateDraft = {
  revision: number; version: number; baseValue: string; value: string; audience: Audience; recipients: Recipient[];
  /** Phone only: the country the number is typed in. */
  country: CountryCode | undefined;
  baseCountry: CountryCode | undefined;
};

type WriteBody = { expectedRevision: number; expectedVersion: number } & (
  | { shared: boolean; optionIds: string[] }
  | { shared: boolean; value: string; recipientIds?: string[] }
  | { shared?: never }
);
type SaveResult = {
  id: string;
  message: string;
  draft: DateDraft | ChoiceDraft | ValueDraft | undefined;
  unconfirmed?: WriteBody;
};

// A lost response is only resolved by the intended result at the next version, never by replaying the write.
function matchesWrite(data: SelfProfileDates, id: string, body: WriteBody) {
  if (data.revision !== body.expectedRevision) return false;
  const field = data.fields.find((item) => item.id === id);
  if (!field) return body.shared === undefined && !data.inactiveEntries.some((item) => item.id === id);
  if (field.version !== body.expectedVersion + 1 || field.shared !== (body.shared ?? false)) return false;
  if (field.type === "choice") {
    return body.shared === undefined ? field.selectedOptionIds.length === 0
      : "optionIds" in body && sameChoices(field.selectedOptionIds, body.optionIds);
  }
  if ("optionIds" in body || field.value !== ("value" in body ? body.value : null)) return false;
  const recipients = "recipients" in field ? field.recipients.map(({ membershipId }) => membershipId) : [];
  return sameChoices(recipients, "recipientIds" in body ? body.recipientIds : []);
}

function SavedValue({ field }: { field: Extract<SavedDetail, { type: "date" | "phone" | "email" }> }) {
  return field.type === "date" ? <ProfileDateValue format={field.format} value={field.value} />
    : field.type === "phone" ? <>{formatProfilePhone(field.value)}</> : <>{field.value}</>;
}

function savedAudience(field: ActiveField): Audience {
  return field.shared ? "community" : field.recipients.length > 0 ? "selected" : "only-me";
}
const sameIds = (a: Recipient[], b: Recipient[]) => a.length === b.length && a.every(({ membershipId }) => b.some((other) => other.membershipId === membershipId));

const months = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const days = Array.from({ length: 31 }, (_, index) => index + 1);
const twoDigits = (value: number) => String(value).padStart(2, "0");

export function ProfileDateEditor(props: ProfileDateEditorProps) {
  return <MemberDateEditor key={props.community.id + "/" + props.initial.membershipId} {...props} />;
}

function MemberDateEditor({ community, initial, onAccessDenied, onIdentityChanged, settings, navigation, setupActions }: ProfileDateEditorProps) {
  const sample = useContext(PageSampleContext);
  const phone = usePhone();
  const [actionsOpen, setActionsOpen] = useState(false);
  const [nameDirty, setNameDirty] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const path = communityPath(community.id) + "/profile-dates/me";
  const [snapshot, setSnapshot] = useState<{ base: SelfProfileDates; data: SelfProfileDates }>();
  const profile = snapshot?.base === initial ? snapshot.data : initial;
  const [drafts, setDrafts] = useState<Record<string, DateDraft>>({});
  const [choiceDrafts, setChoiceDrafts] = useState<Record<string, ChoiceDraft>>({});
  const [valueDrafts, setValueDrafts] = useState<Record<string, ValueDraft>>({});
  const [mutation, setMutation] = useState<{ id: string; method: "PUT" | "DELETE" }>();
  const [result, setResult] = useState<SaveResult>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [recipientsMessage, setRecipientsMessage] = useState<{ id: string; message: string }>();
  const [copyFallback, setCopyFallback] = useState("");
  const { directory, load: loadDirectory } = useMemberDirectory(community.id, initial.membershipId);
  const [open, setOpen] = useState<string[]>([]);
  const [savingConsent, setSavingConsent] = useState(false);
  const [checkConsent, setCheckConsent] = useState(false);
  const action = useAction();
  const notice = useContext(NoticeContext);
  const fields = new Map(profile.fields.map((field) => [field.id, field]));

  function expand(id: string, expanded: boolean, focus = false) {
    setOpen((ids) => expanded ? [...ids.filter((key) => key !== id), id] : ids.filter((key) => key !== id));
    if (focus) document.getElementById("toggle-" + id)?.focus();
  }

  function removeDraft(id: string) {
    const without = <T,>(current: Record<string, T>) => {
      const next = { ...current };
      delete next[id];
      return next;
    };
    setDrafts(without);
    setChoiceDrafts(without);
    setValueDrafts(without);
  }

  async function loseAccess() {
    setUnavailable(true);
    setResult(undefined);
    setDrafts({});
    setChoiceDrafts({});
    setValueDrafts({});
    setCopyFallback("");
    await onAccessDenied?.();
  }

  async function handleAccessDenied(error: unknown) {
    if (accessDenied(error)) {
      await loseAccess();
      return true;
    }
    return false;
  }

  function draftFor(id: string) {
    return drafts[id] ?? choiceDrafts[id] ?? valueDrafts[id];
  }

  async function refresh(isCurrent: () => boolean, attempt = result) {
    try {
      const data = await api(path, selfProfileDatesSchema, { cache: "no-store" });
      if (!isCurrent()) return;
      if (data.membershipId !== initial.membershipId) {
        await loseAccess();
        return;
      }
      setSnapshot({ base: initial, data });
      setNeedsRefresh(false);
      setCheckConsent(false);
      setMutation(undefined);
      setResult(undefined);
      if (attempt && (!attempt.unconfirmed || matchesWrite(data, attempt.id, attempt.unconfirmed))) {
        if (draftFor(attempt.id) === attempt.draft) {
          removeDraft(attempt.id);
          expand(attempt.id, false, true);
        }
        notice(attempt.message);
      }
    } catch (error) {
      if (!isCurrent() || await handleAccessDenied(error)) return;
      setNeedsRefresh(true);
      action.setStatus({
        message: attempt && !attempt.unconfirmed ? "Your change was saved. Refresh to see the latest details."
          : "We couldn’t refresh your profile. Please try again.",
        fields: {},
      });
    }
  }

  function write(id: string, method: "PUT" | "DELETE", body: WriteBody, message: string) {
    if (needsRefresh || action.pending || savingConsent) return;
    const attempt = { id, message, draft: draftFor(id) };
    setMutation({ id, method });
    void action.run(async (isCurrent) => {
      try {
        await apiAction(path + "/" + encodeURIComponent(id), { ...jsonPost(body), method });
      } catch (error) {
        if (!isCurrent() || await handleAccessDenied(error)) return;
        if (error instanceof ApiError && error.code === "PROFILE_DATE_RECIPIENTS_UNAVAILABLE") {
          const members = await loadDirectory();
          if (!isCurrent()) return;
          const available = new Set(members?.map(({ membershipId }) => membershipId));
          setDrafts((current) => {
            const draft = current[id];
            if (!draft) return current;
            return { ...current, [id]: { ...draft, recipients: members ? draft.recipients.filter((r) => available.has(r.membershipId)) : draft.recipients } };
          });
          setRecipientsMessage({ id, message: "Some selected members are no longer available. Review who can see " + (fields.get(id)?.name ?? "this field") + " and save again." });
          return;
        }
        if (error instanceof ApiError && (error.code === "PROFILE_DATE_ENTRY_STALE"
          || error.code === "PROFILE_DATE_ENTRY_UNAVAILABLE" || error.code === "PROFILE_DATE_SHARING_UNAVAILABLE")) {
          setNeedsRefresh(true);
          action.setStatus({ message: "Your profile changed. Refresh and review the latest details before saving again.", fields: {} });
          return;
        }
        if (!(error instanceof ApiError) || error.status >= 500) {
          setNeedsRefresh(true);
          setResult({ ...attempt, unconfirmed: body });
          action.setStatus({ message: "We couldn’t confirm the change. Refresh before trying again.", fields: {} });
          return;
        }
        if (Object.keys(error.fieldErrors).length === 0) {
          action.setStatus({ message: "This change was rejected. Nothing was saved. Review your edits and try again.", fields: {} });
          return;
        }
        throw error;
      }
      if (isCurrent()) {
        setResult(attempt);
        await refresh(isCurrent, attempt);
      }
    });
  }

  async function copyLink() {
    setCopyFallback("");
    const url = new URL(urls.share("/c/" + encodeURIComponent(community.slug) + "/members/" + encodeURIComponent(profile.membershipId)));
    try {
      await navigator.clipboard.writeText(url.href);
      notice("Profile link copied.");
    } catch {
      setCopyFallback(url.href);
    }
  }

  function refreshProfile() {
    if (action.pending || savingConsent) return;
    if (directory.status !== "idle") void loadDirectory();
    if (!needsRefresh) setMutation(undefined);
    setRefreshing(true);
    void action.run((isCurrent) => refresh(isCurrent)).finally(() => setRefreshing(false));
  }

  function rowState(field: SelfProfileDates["fields"][number], draft: { version: number; revision: number }): RowState {
    const current = mutation?.id === field.id;
    const policyChanged = draft.revision !== profile.revision;
    const busy = action.pending || savingConsent;
    return {
      expanded: sample || open.includes(field.id), busy, needsRefresh, policyChanged, stale: policyChanged || draft.version !== field.version,
      pending: current && action.pending && !refreshing ? mutation.method : undefined,
      error: current ? action.status.fields.optionIds?.[0] ?? (action.status.message || undefined) : undefined,
      refreshing, onRefresh: needsRefresh && current ? refreshProfile : undefined,
      onToggle: () => expand(field.id, !open.includes(field.id)),
      onDiscard: () => {
        removeDraft(field.id);
        if (current) {
          setMutation(undefined);
          if (!needsRefresh) action.setStatus({ message: "", fields: {} });
        }
        if (recipientsMessage?.id === field.id) setRecipientsMessage(undefined);
        expand(field.id, false, true);
        notice("Edits discarded.");
      },
      onClear: () => write(field.id, "DELETE", { expectedRevision: profile.revision, expectedVersion: field.version }, field.name + " cleared."),
    };
  }

  function showChoice(field: ChoiceEntry) {
    const base = savedChoice(field, profile.revision);
    const draft = choiceDrafts[field.id] ?? base;
    const isCurrentField = mutation?.id === field.id;
    const change = (next: ChoiceDraft) => {
      if (next.revision === base.revision && next.version === base.version && sameChoices(next.optionIds, base.optionIds)
        && next.confirmed === base.confirmed) {
        removeDraft(field.id);
      } else {
        setChoiceDrafts((current) => ({ ...current, [field.id]: next }));
      }
      if (isCurrentField && action.status.message && !needsRefresh) action.setStatus({ message: "", fields: {} });
    };
    const optionIds = field.options.map(({ id }) => id).filter((id) => draft.optionIds.includes(id));
    return <ProfileChoiceField key={field.id} field={field} draft={draft} base={base} row={rowState(field, draft)}
      onChange={change}
      onSave={() => write(field.id, "PUT", {
        expectedRevision: draft.revision, expectedVersion: draft.version, optionIds, shared: draft.confirmed,
      }, field.name + (draft.confirmed ? " saved and shown on your profile." : " saved as a draft."))} />;
  }

  function showValue(field: ValueEntry) {
    const base = savedValue(field, profile.revision);
    const draft = valueDrafts[field.id] ?? base;
    const isCurrentField = mutation?.id === field.id;
    const error = isCurrentField ? action.status.fields.value?.[0] : undefined;
    const change = (next: ValueDraft) => {
      if (next.revision === base.revision && next.version === base.version && next.value === base.value && next.confirmed === base.confirmed) {
        removeDraft(field.id);
      } else {
        setValueDrafts((current) => ({ ...current, [field.id]: next }));
      }
      if (isCurrentField && (error || action.status.message) && !needsRefresh) action.setStatus({ message: "", fields: {} });
    };
    return <ProfileValueField key={field.id} field={field} draft={draft} base={base} row={rowState(field, draft)} error={error}
      onChange={change}
      onInvalid={(message) => {
        setMutation({ id: field.id, method: "PUT" });
        action.setStatus({ message: "", fields: { value: [message] } });
      }}
      onSave={(value) => write(field.id, "PUT", {
        expectedRevision: draft.revision, expectedVersion: draft.version, value, shared: draft.confirmed,
      }, field.name + (draft.confirmed ? " saved and shown on your profile." : " saved as a draft."))} />;
  }

  function showField(field: ActiveField) {
    const phoneBase = field.type === "phone" ? phoneInputFor(field.value) : undefined;
    const baseValue = phoneBase?.text ?? field.value ?? "";
    const baseAudience = savedAudience(field);
    const base: DateDraft = {
      revision: profile.revision, version: field.version, baseValue, value: baseValue, audience: baseAudience,
      recipients: field.recipients, baseCountry: phoneBase?.country, country: phoneBase?.country,
    };
    const draft = drafts[field.id] ?? base;
    const row = rowState(field, draft);
    const audience = draft.audience;
    const dirty = draft.value !== baseValue || draft.country !== base.country || audience !== baseAudience
      || (audience === "selected" && !sameIds(draft.recipients, field.recipients));
    const inputsDisabled = row.busy;
    const isCurrentField = mutation?.id === field.id;
    const error = isCurrentField ? action.status.fields.value?.[0] : undefined;
    const [month = "", day = ""] = draft.value.split("-");
    const monthDay = field.type === "date" && field.format === "month-day";
    const complete = monthDay ? Boolean(month && day) : Boolean(draft.value.trim());
    const change = (next: DateDraft) => {
      if (next.revision === base.revision && next.version === base.version && next.value === base.value
        && next.country === base.country && next.audience === base.audience && sameIds(next.recipients, base.recipients)) {
        removeDraft(field.id);
      } else {
        setDrafts((current) => ({ ...current, [field.id]: next }));
      }
      if (recipientsMessage?.id === field.id) setRecipientsMessage(undefined);
      if (isCurrentField && (error || action.status.message) && !needsRefresh) {
        action.setStatus({ message: "", fields: {} });
      }
    };
    const changeDate = (value: string) => change({ ...draft, value: value === "-" ? "" : value, audience: "only-me" });
    const changeText = (value: string, country = draft.country) => change({ ...draft, value, country, audience: "only-me" });
    const helpId = "date-help-" + field.id;
    const errorId = "date-error-" + field.id;
    const dateError = { "aria-invalid": error ? true : undefined, "aria-describedby": error ? errorId : undefined };
    return <ProfileFieldRow key={field.id} field={field} row={row} dirty={dirty} complete={complete}
      invalid={!!error || recipientsMessage?.id === field.id}
      chat={profile.celebration?.fieldId === field.id ? profile.celebration.consent : undefined}
      audience={audience} recipients={draft.recipients} onAudience={(next) => change({ ...draft, audience: next })}
      picker={<RecipientPicker fieldName={field.name} communitySlug={community.slug}
        selected={draft.recipients} directory={directory} onLoad={() => void loadDirectory()}
        disabled={row.busy || !complete} onChange={(recipients) => change({ ...draft, recipients })} />}
      onKeep={() => {
        const edited = draft.value !== draft.baseValue || draft.country !== draft.baseCountry;
        // A refreshed grant is retained only if neither device removed it. Always reconfirm sharing.
        const recipients = base.recipients.filter(({ membershipId }) => draft.recipients.some((r) => r.membershipId === membershipId));
        change({ ...base, value: edited ? draft.value : base.value, country: edited ? draft.country : base.country,
          audience: "only-me", recipients });
      }}
      onSave={() => {
        const value = field.type === "phone" ? normalizeProfilePhone(draft.value, draft.country)
          : field.type === "email" ? normalizeProfileEmail(draft.value)
            : isProfileDateValue(field.format, draft.value) ? draft.value : null;
        if (value === null) {
          setMutation({ id: field.id, method: "PUT" });
          action.setStatus({
            message: "",
            fields: { value: [field.type === "phone" ? profilePhoneMessage : field.type === "email" ? profileEmailMessage : "Enter a valid calendar date."] },
          });
          return;
        }
        write(field.id, "PUT", {
          expectedRevision: draft.revision, expectedVersion: draft.version, value,
          shared: audience === "community", recipientIds: audience === "selected" ? draft.recipients.map(({ membershipId }) => membershipId) : [],
        }, field.name + " saved.");
      }}>
      {monthDay ? <fieldset className="stack-tight profile-date-value" aria-describedby={field.helpText ? helpId : undefined}>
        <legend className="profile-label">{field.name}</legend>
        {field.helpText && <p className="hint reading-text" id={helpId}>{field.helpText}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <Field as="select" label={field.name + " month"} controlProps={{
            value: month, disabled: inputsDisabled, ...dateError,
            onChange: (event) => changeDate(event.target.value + "-" + day),
            children: <><option value="">Choose a month</option>{months.map((name, index) => (
              <option key={name} value={twoDigits(index + 1)}>{name}</option>
            ))}</>,
          }} />
          <Field as="select" label={field.name + " day"} controlProps={{
            value: day, disabled: inputsDisabled, ...dateError,
            onChange: (event) => changeDate(month + "-" + event.target.value),
            children: <><option value="">Choose a day</option>{days.map((number) => (
              <option key={number} value={twoDigits(number)}>{number}</option>
            ))}</>,
          }} />
        </div>
        <InlineError id={errorId}>{error}</InlineError>
      </fieldset> : field.type === "phone" ? <PhoneInput name={field.name} helpText={field.helpText} error={error} disabled={inputsDisabled}
        country={draft.country ?? base.country ?? "US"} text={draft.value} onChange={(country, text) => changeText(text, country)} />
        : <Field label={field.name} hint={field.helpText} error={error} controlProps={field.type === "email" ? {
          type: "email", autoComplete: "email", value: draft.value, disabled: inputsDisabled,
          onChange: (event) => changeText(event.target.value),
        } : {
          type: "date", value: draft.value, disabled: inputsDisabled,
          onChange: (event) => changeDate(event.target.value),
        }} />}
      {recipientsMessage?.id === field.id && <InlineError>{recipientsMessage.message}</InlineError>}
    </ProfileFieldRow>;
  }

  const required = missingRequired(profile);
  function showGroup(ids: string[]) {
    const entries = ids.flatMap((id) => fields.get(id) ?? []);
    if (!entries.length) return null;
    const celebration = profile.celebration;
    const milestone = entries.find((field) => field.id === celebration?.fieldId);
    return <div className="stack-tight profile-group">
      <p className="hint">
        {entries.some(({ type }) => type === "date") && "Dates start private. "}
        {entries.some(({ sharing }) => sharing === "community-visible") && "Save a private draft or share with active members. "}
        {entries.some(({ sharing }) => allowsSelectedMembers(sharing)) && "Only you can see the list of members you choose. "}
        Editing a value resets its audience to Only me.
      </p>
      <div className="panel profile-rows">{entries.map((field) => {
        switch (field.type) {
          case "choice": return showChoice({ ...field, helpText: requiredHint(field) });
          case "text":
          case "link": return showValue({ ...field, helpText: requiredHint(field) });
          default: return showField({ ...field, helpText: requiredHint(field) });
        }
      })}</div>
      {celebration && milestone && milestone.type === "date" && <CelebrationConsent key={celebration.fieldId}
        communityId={community.id} celebration={celebration} hasDate={!!milestone.value}
        disabled={action.pending || needsRefresh} onPending={setSavingConsent}
        onUnconfirmed={() => { setNeedsRefresh(true); setCheckConsent(true); setMutation(undefined); }}
        onRefresh={checkConsent ? refreshProfile : undefined}
        onSaved={(consent) => setSnapshot({ base: initial, data: { ...profile, celebration: { ...celebration, consent } } })}
        onAccessDenied={handleAccessDenied} />}
    </div>;
  }

  if (unavailable) return <PageUnavailable />;
  const dirty = profile.fields.some(({ id }) => !!draftFor(id));
  return <>
    {!setupActions && <div className="profile-heading">
      <PageHeader eyebrow={community.name} title="Edit Profile" plain actions={phone ? undefined : [
        { label: "Copy profile link", icon: "link", onSelect: () => void copyLink() },
        {
          label: "Refresh", icon: "refresh", variant: "quiet", disabled: action.pending || savingConsent,
          pending: refreshing, onSelect: refreshProfile,
        },
      ]} />
      {phone && <Button type="button" variant="quiet" aria-label="More actions" aria-haspopup="dialog"
        onClick={() => setActionsOpen(true)}><Icon name="more" /></Button>}
    </div>}
    {phone && actionsOpen && <Sheet title="Profile Actions" onClose={() => setActionsOpen(false)}>
      <p className="hint">Active members of {community.name} can open your link. Each sees only what you share with them.</p>
      <div className="sheet-rows">
        <Button type="button" variant="quiet" onClick={() => { setActionsOpen(false); void copyLink(); }}>Copy profile link</Button>
        <Button type="button" variant="quiet" pending={refreshing} disabled={action.pending || savingConsent}
          onClick={() => { setActionsOpen(false); refreshProfile(); }}>Refresh</Button>
      </div>
    </Sheet>}
    <div className="stack">
      <p className="hint">Changes here apply to your profile in {community.name}.</p>
      {!setupActions && <ProfilePhotoEditor navigation={navigation?.(nameDirty || profile.fields.some(({ id }) => !!draftFor(id)))}
        communityId={community.id} membershipId={profile.membershipId} displayName={profile.displayName}
        photoVersion={profile.photoVersion} onChanged={onIdentityChanged} onAccessDenied={() => void loseAccess()} />}
      {!sample && <ProfileDisplayName communityId={community.id} displayName={profile.displayName} onDirty={setNameDirty}
        onAccessDenied={() => void loseAccess()} onSaved={onIdentityChanged}
        onNameObserved={(displayName) =>
          setSnapshot((current) => ({ base: initial, data: { ...(current?.base === initial ? current.data : initial), displayName } }))
        } />}
      <RequiredPrompt names={required.map(({ name }) => name)}>
        <p>You can keep these details private.</p>
        <div className="row">{required.map(({ id, name }) => <Button key={id} type="button" variant="quiet"
          onClick={() => expand(id, true, true)}>Add {name}</Button>)}</div>
      </RequiredPrompt>
      {copyFallback && <div className="stack-tight">
        <InlineError>We couldn’t copy your profile link. Select and copy it below.</InlineError>
        <Field label="Your shared profile link" controlProps={{ value: copyFallback, readOnly: true,
          onFocus: (event) => event.currentTarget.select() }} />
      </div>}
      {!mutation && action.status.message && <>
        <InlineError>{action.status.message}</InlineError>
        {needsRefresh && !checkConsent && <Button type="button" variant="secondary" onClick={refreshProfile}>Refresh</Button>}
      </>}
      {fields.size ? <ProfileDateLayout layout={profile.layout} renderFields={showGroup} />
        : <p className="hint">There are no profile fields to edit yet.</p>}
      {settings}
      {!setupActions && profile.inactiveEntries.length > 0 && <section className="panel stack">
        <SectionHeading><h2>Manage Saved Details</h2></SectionHeading>
        <p className="hint">Only you can see these. Their fields are no longer active.</p>
        <ul className="item-rows">
          {profile.inactiveEntries.map((field) => <li className="stack-tight inactive-date" key={field.id}>
            <p className="profile-label reading-text">{field.name}</p>
            {field.type === "choice" ? <p>{field.choices.join(", ")}</p>
              : field.type === "text" ? <p className="profile-text">{field.value}</p>
                : field.type === "link" ? <p className="profile-text">{profileLinkDomain(field.value)} · {field.value}</p>
                  : <p><SavedValue field={field} /></p>}
            {mutation?.id === field.id && action.status.message && <InlineError>{action.status.message}</InlineError>}
            <div><Button type="button" variant="danger" disabled={needsRefresh || action.pending || savingConsent}
              pending={action.pending && mutation?.id === field.id}
              onClick={() => write(field.id, "DELETE", { expectedRevision: profile.revision, expectedVersion: field.version },
                field.name + " deleted.")}>Delete {field.name}</Button></div>
          </li>)}
        </ul>
      </section>}
    </div>
    {setupActions?.({
      dirty: dirty || nameDirty,
      pending: action.pending || savingConsent || refreshing,
      blocked: needsRefresh,
      requiredProfileFields: profile.fields.some(({ required }) => required),
    })}
  </>;
}
