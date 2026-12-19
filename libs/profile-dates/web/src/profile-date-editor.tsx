import { Fragment, useContext, useState } from "react";
import type { ReactNode } from "react";
import type { CountryCode } from "libphonenumber-js/min";
import type { Community } from "@folkstead/contracts/community";
import {
  allowsCommunityMembers, allowsSelectedMembers, formatProfilePhone, isProfileDateValue, normalizeProfileEmail, normalizeProfilePhone,
  profileEmailMessage, profileLinkDomain, profilePhoneMessage, selfProfileDatesSchema,
} from "#profile-dates/contracts";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { Button, Field, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { accessDenied, api, apiAction, ApiError, communityPath, jsonPost, NoticeContext, urls, useAction } from "#platform/web";
import { ProfilePhotoEditor } from "./profile-photo-editor";
import { ProfileDateLayout, ProfileDateValue } from "./member-profile-layout";
import { ProfileChoiceField, sameChoices, savedChoice } from "./profile-choice-field";
import type { ChoiceDraft, ChoiceEntry } from "./profile-choice-field";
import { CelebrationConsent } from "./profile-celebration-consent";
import { PhoneInput, phoneInputFor } from "./profile-phone-input";
import { missingRequired, RequiredPrompt, requiredHint } from "./required-profile";
import { ProfileValueField, savedValue } from "./profile-text-field";
import type { ValueDraft, ValueEntry } from "./profile-text-field";
import { describeRecipients, RecipientPicker, useMemberDirectory } from "./recipient-picker";
import type { Recipient } from "./recipient-picker";

type ProfileDateEditorProps = {
  community: Community;
  initial: SelfProfileDates;
  onAccessDenied?: () => void | Promise<void>;
  /** Runs after the photo changes, so the pages that show it can reload. */
  onPhotoChanged?: () => void | Promise<void>;
  /** Another feature's settings panel, shown after the profile fields. */
  settings?: ReactNode;
};

type ActiveField = Extract<SelfProfileDates["fields"][number], { type: "date" | "phone" | "email" }>;
type SavedDetail = SelfProfileDates["inactiveEntries"][number];
type Audience = "only-me" | "selected" | "community";
type DateDraft = {
  revision: number; version: number; baseValue: string; value: string; audience: Audience; recipients: Recipient[];
  /** Phone only: the country the number is typed in. */
  country: CountryCode | undefined;
};
const valueNouns = { date: "date", phone: "phone number", email: "email address" } as const;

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

function MemberDateEditor({ community, initial, onAccessDenied, onPhotoChanged, settings }: ProfileDateEditorProps) {
  const path = communityPath(community.id) + "/profile-dates/me";
  const [snapshot, setSnapshot] = useState<{ base: SelfProfileDates; data: SelfProfileDates }>();
  const profile = snapshot?.base === initial ? snapshot.data : initial;
  const [drafts, setDrafts] = useState<Record<string, DateDraft>>({});
  const [choiceDrafts, setChoiceDrafts] = useState<Record<string, ChoiceDraft>>({});
  const [valueDrafts, setValueDrafts] = useState<Record<string, ValueDraft>>({});
  const [mutation, setMutation] = useState<{ id: string; method: "PUT" | "DELETE" }>();
  const [saved, setSaved] = useState<{ id: string; message: string }>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [recipientsMessage, setRecipientsMessage] = useState<{ id: string; message: string }>();
  const [copyFallback, setCopyFallback] = useState("");
  const { directory, load: loadDirectory } = useMemberDirectory(community.id);
  const action = useAction();
  const notice = useContext(NoticeContext);
  const fields = new Map(profile.fields.map((field) => [field.id, field]));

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

  async function refresh(isCurrent: () => boolean, committed = saved) {
    try {
      const data = await api(path, selfProfileDatesSchema);
      if (!isCurrent()) return;
      if (data.membershipId !== initial.membershipId) {
        await loseAccess();
        return;
      }
      setSnapshot({ base: initial, data });
      setNeedsRefresh(false);
      if (committed) {
        removeDraft(committed.id);
        setSaved(undefined);
        notice(committed.message);
      }
    } catch (error) {
      if (!isCurrent() || await handleAccessDenied(error)) return;
      setNeedsRefresh(true);
      action.setStatus({
        message: committed ? "Your change was saved. Refresh to see the latest details."
          : "We couldn’t refresh your profile. Please try again.",
        fields: {},
      });
    }
  }

  function write(id: string, method: "PUT" | "DELETE", body: object, message: string) {
    if (needsRefresh || action.pending) return;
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
          action.setStatus({ message: "We couldn’t confirm the change. Refresh before trying again.", fields: {} });
          return;
        }
        throw error;
      }
      if (isCurrent()) {
        const committed = { id, message };
        setSaved(committed);
        await refresh(isCurrent, committed);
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

  function showChoice(field: ChoiceEntry) {
    const base = savedChoice(field, profile.revision);
    const draft = choiceDrafts[field.id] ?? base;
    const stale = draft.revision !== base.revision || draft.version !== base.version;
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
    return <ProfileChoiceField key={field.id} field={field} communityName={community.name} draft={draft} base={base} stale={stale}
      blocked={needsRefresh || action.pending || stale} busy={needsRefresh || action.pending}
      pending={action.pending && isCurrentField ? mutation.method : undefined}
      error={isCurrentField && action.status.fields.optionIds?.[0] ? <InlineError>{action.status.fields.optionIds[0]}</InlineError>
        : isCurrentField && action.status.message ? <InlineError>{action.status.message}</InlineError> : null}
      onChange={change}
      onSave={() => write(field.id, "PUT", {
        expectedRevision: draft.revision, expectedVersion: draft.version, optionIds, shared: draft.confirmed,
      }, field.name + (draft.confirmed ? " saved and shown on your profile." : " saved as a draft."))}
      onClear={() => write(field.id, "DELETE", { expectedRevision: profile.revision, expectedVersion: field.version }, field.name + " cleared.")} />;
  }

  function showValue(field: ValueEntry) {
    const base = savedValue(field, profile.revision);
    const draft = valueDrafts[field.id] ?? base;
    const stale = draft.revision !== base.revision || draft.version !== base.version;
    const isCurrentField = mutation?.id === field.id;
    const error = isCurrentField ? action.status.fields.value?.[0] ?? (action.status.message || undefined) : undefined;
    const change = (next: ValueDraft) => {
      if (next.revision === base.revision && next.version === base.version && next.value === base.value && next.confirmed === base.confirmed) {
        removeDraft(field.id);
      } else {
        setValueDrafts((current) => ({ ...current, [field.id]: next }));
      }
      if (isCurrentField && error && !needsRefresh) action.setStatus({ message: "", fields: {} });
    };
    return <ProfileValueField key={field.id} field={field} communityName={community.name} draft={draft} base={base} stale={stale}
      blocked={needsRefresh || action.pending || stale} busy={needsRefresh || action.pending}
      pending={action.pending && isCurrentField ? mutation.method : undefined} error={error}
      onChange={change}
      onInvalid={(message) => {
        setMutation({ id: field.id, method: "PUT" });
        action.setStatus({ message: "", fields: { value: [message] } });
      }}
      onSave={(value) => write(field.id, "PUT", {
        expectedRevision: draft.revision, expectedVersion: draft.version, value, shared: draft.confirmed,
      }, field.name + (draft.confirmed ? " saved and shown on your profile." : " saved as a draft."))}
      onClear={() => write(field.id, "DELETE", { expectedRevision: profile.revision, expectedVersion: field.version }, field.name + " cleared.")} />;
  }

  function showField(field: ActiveField) {
    const phoneBase = field.type === "phone" ? phoneInputFor(field.value) : undefined;
    const baseValue = phoneBase?.text ?? field.value ?? "";
    const baseAudience = savedAudience(field);
    const noun = valueNouns[field.type];
    const base: DateDraft = {
      revision: profile.revision, version: field.version, baseValue, value: baseValue, audience: baseAudience,
      recipients: field.recipients, country: phoneBase?.country,
    };
    const draft = drafts[field.id] ?? base;
    const canCommunity = allowsCommunityMembers(field.sharing);
    const canSelect = allowsSelectedMembers(field.sharing);
    const stale = draft.revision !== base.revision || draft.version !== base.version;
    const audience: Audience = stale ? baseAudience : draft.audience;
    const dirty = draft.value !== baseValue || draft.country !== base.country || audience !== baseAudience
      || (audience === "selected" && !sameIds(draft.recipients, field.recipients));
    const blocked = needsRefresh || action.pending || stale;
    const inputsDisabled = action.pending || saved?.id === field.id;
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
    const summary = audience === "community"
      ? "Every signed-in, active member of " + community.name + " can see this " + noun + "."
      : audience === "selected" ? describeRecipients(draft.recipients) : "Only you can see this " + noun + ".";
    const unsavedAudience = !stale && Boolean(field.value)
      && (audience !== baseAudience || (audience === "selected" && !sameIds(draft.recipients, field.recipients)));

    return <form key={field.id} aria-label={field.name} className="form-stack profile-field" noValidate data-release-editing={dirty || (action.pending && isCurrentField) || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (blocked || !dirty || !complete) return;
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
      <div className="profile-visibility">
        {canCommunity || canSelect ? <Field as="select" label={`Who can see ${field.name}?`} hint={summary} controlProps={{
          value: audience, disabled: blocked || !complete,
          onChange: (event) => {
            const next = event.target.value;
            change({ ...draft, audience: next === "community" ? "community" : next === "selected" ? "selected" : "only-me" });
          },
          children: <>
            <option value="only-me">Only Me</option>
            {canSelect && <option value="selected">Selected Members</option>}
            {canCommunity && <option value="community">Community Members</option>}
          </>,
        }} /> : <div className="stack-tight">
          <p className="profile-label">Who can see {field.name}?</p>
          <p className="hint">Only Me</p>
          <p className="hint">{summary}</p>
        </div>}
        {audience === "selected" && <RecipientPicker fieldName={field.name} communitySlug={community.slug}
          selected={draft.recipients} directory={directory} onLoad={() => void loadDirectory()}
          disabled={blocked || !complete}
          onChange={(recipients) => change({ ...draft, recipients })} />}
        {unsavedAudience && <p className="hint">Save {field.name} to apply this change.</p>}
        {recipientsMessage?.id === field.id && <InlineError>{recipientsMessage.message}</InlineError>}
      </div>
      {stale && <div className="stack-tight">
        <p className="hint">
          {field.value ? <>Latest saved {noun} · <SavedValue field={{ ...field, value: field.value }} />
            {" · "}{baseAudience === "community" ? "Community Members" : baseAudience === "selected" ? "Selected Members" : "Only Me"}</> : `There is no saved ${noun}.`}
        </p>
        <div><Button type="button" variant="secondary" disabled={needsRefresh || action.pending}
          onClick={() => {
            const value = draft.value === draft.baseValue ? base.value : draft.value;
            const keep = value === base.value && base.audience !== "only-me" && draft.audience === base.audience;
            const latest = new Set(base.recipients.map(({ membershipId }) => membershipId));
            change({
              ...base, value, audience: keep ? base.audience : "only-me",
              recipients: keep && base.audience === "selected"
                ? draft.recipients.filter(({ membershipId }) => latest.has(membershipId)) : base.recipients,
            });
          }}>Use latest version with my draft</Button></div>
      </div>}
      {isCurrentField && action.status.message && <InlineError>{action.status.message}</InlineError>}
      <div className="row">
        <Button type="submit" disabled={blocked || !dirty || !complete}
          pending={action.pending && isCurrentField && mutation.method === "PUT"}>Save {field.name}</Button>
        {field.value && <Button type="button" variant="quiet" disabled={blocked}
          pending={action.pending && isCurrentField && mutation.method === "DELETE"}
          onClick={() => write(field.id, "DELETE", { expectedRevision: profile.revision, expectedVersion: field.version },
            field.name + " cleared.")}>Clear {field.name}</Button>}
      </div>
    </form>;
  }

  if (unavailable) return <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>;
  return <>
    <PageHeader eyebrow={community.name} title="Edit Profile" actions={<>
      <Button type="button" variant="secondary" onClick={() => void copyLink()}>Copy profile link</Button>
      <Button type="button" variant="quiet" disabled={action.pending}
        pending={action.pending && !mutation} onClick={() => {
          setMutation(undefined);
          if (directory.status !== "idle") void loadDirectory();
          void action.run((isCurrent) => refresh(isCurrent));
        }}>Refresh</Button>
    </>}>Your name here is {profile.displayName}. Choose what other members can see on your profile.</PageHeader>
    <div className="stack">
      <ProfilePhotoEditor communityId={community.id} membershipId={profile.membershipId} displayName={profile.displayName}
        photoVersion={profile.photoVersion} onChanged={onPhotoChanged} onAccessDenied={() => void loseAccess()} />
      <RequiredPrompt names={missingRequired(profile).map(({ name }) => name)} />
      <p className="hint">Other members of {community.name} can open your profile link. They see only what you share with them.</p>
      {copyFallback && <div className="stack-tight">
        <InlineError>We couldn’t copy your profile link. Select and copy it below.</InlineError>
        <Field label="Your shared profile link" controlProps={{ value: copyFallback, readOnly: true,
          onFocus: (event) => event.currentTarget.select() }} />
      </div>}
      {!mutation && action.status.message && <InlineError>{action.status.message}</InlineError>}
      {fields.size ? <>
        <details className="profile-help">
          <summary>Who can see what</summary>
          <dl>
            <div><dt>Only Me</dt><dd>Only you can see the {profile.fields.some(({ type }) => type === "phone" || type === "email") ? "value" : "date"}.</dd></div>
            {profile.fields.some(({ sharing }) => sharing === "community-visible") && <div>
              <dt>Community Visible</dt>
              <dd>Shown to Community Members once you confirm. You can save a draft first, and hide or clear what you saved at any time.</dd>
            </div>}
            {profile.fields.some((field) => field.sharing !== "community-visible" && allowsCommunityMembers(field.sharing)) && <div>
              <dt>Community Members</dt>
              <dd>Community Members are people who are signed in and have an active membership in {community.name}.</dd>
            </div>}
            {profile.fields.some((field) => field.sharing !== "community-visible" && allowsSelectedMembers(field.sharing)) && <div>
              <dt>Selected Members</dt>
              <dd>Selected Members are the people you choose. Only you can see your list, and you can change it at any time.</dd>
            </div>}
          </dl>
        </details>
        <ProfileDateLayout layout={profile.layout} renderFields={(ids) => ids.map((id) => {
          const field = fields.get(id);
          if (!field) return null;
          switch (field.type) {
            case "choice": return showChoice({ ...field, helpText: requiredHint(field) });
            case "text":
            case "link": return showValue({ ...field, helpText: requiredHint(field) });
            case "date": return <Fragment key={field.id}>
              {showField({ ...field, helpText: requiredHint(field) })}
              {profile.celebration?.fieldId === field.id && <CelebrationConsent key={profile.celebration.consent ? "on" : "off"}
                communityId={community.id} celebration={profile.celebration} onAccessDenied={handleAccessDenied} />}
            </Fragment>;
            case "phone":
            case "email": return showField({ ...field, helpText: requiredHint(field) });
          }
        })} />
      </> : <p className="hint">There are no profile fields to edit yet.</p>}
      {settings}
      {profile.inactiveEntries.length > 0 && <section className="panel stack">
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
            <div><Button type="button" variant="danger" disabled={needsRefresh || action.pending}
              pending={action.pending && mutation?.id === field.id}
              onClick={() => write(field.id, "DELETE", { expectedRevision: profile.revision, expectedVersion: field.version },
                field.name + " deleted.")}>Delete {field.name}</Button></div>
          </li>)}
        </ul>
      </section>}
    </div>
  </>;
}
