import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { ZodType } from "zod";
import { chatHistoryAccessSchema, chatHistorySettingSchema, communityDetailsSchema, communityEmailPolicySchema, communitySchema, emailPolicySettingSchema, noCommunityLogoVersion } from "@folkstead/contracts/community";
import type { ChatHistoryAccess, Community, CommunityDetails } from "@folkstead/contracts/community";
import { celebrationSettingsSchema } from "#profile-dates/contracts";
import type { CelebrationSettings } from "#profile-dates/contracts";
import { Button, Field, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { SaveBar, UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";
import { api, ApiError, communityLogo, CommunityMark, communityPath, jsonPost, NoticeContext, sameTimeZone, timeZoneCity, TimeZoneSheet, useAction, usableTimeZone } from "#platform/web";
import { AppearancePreview } from "./appearance-preview";
import { invalidLogo, logoHint, logoTypes, ThemePicker, uploadCommunityLogo, validLogo } from "#communities/web";

export function useSettingsSave(path: string, savedMessage: string, discard: () => void, response: ZodType = communitySchema, method: "PATCH" | "PUT" = "PATCH") {
  const router = useRouter();
  const notice = useContext(NoticeContext);
  const action = useAction();
  const [conflict, setConflict] = useState(false);

  // A save that can go two ways names which one in its own message.
  function save(body: object, message = savedMessage) {
    if (conflict) return;
    void action.run(async (isCurrent) => {
      try {
        await api(path, response, { ...jsonPost(body), method });
      } catch (error) {
        if (error instanceof ApiError && error.code === "VERIFIED_EMAIL_REQUIRED") {
          if (isCurrent()) action.setStatus({ message: "Verify your account email before requiring email from new members.", fields: {} });
          return;
        }
        if (!(error instanceof ApiError) || error.code !== "COMMUNITY_SETTINGS_CONFLICT") throw error;
        if (isCurrent()) setConflict(true);
        return;
      }
      if (!isCurrent()) return;
      notice(message);
      await router.invalidate();
      if (isCurrent()) discard();
    });
  }

  function reload() {
    void action.run(async (isCurrent) => {
      await router.invalidate();
      if (!isCurrent()) return;
      discard();
      setConflict(false);
    });
  }

  function discardDraft() {
    discard();
    action.setStatus({ message: "", fields: {} });
  }

  return { ...action, save, reload, conflict, discardDraft };
}

export function SettingsSaveFeedback({ pending, conflict, reload, status, reloadLabel = "Discard draft and reload" }: Pick<
  ReturnType<typeof useSettingsSave>, "pending" | "conflict" | "reload" | "status"
> & { reloadLabel?: string }) {
  return <>
    <InlineError>{status.message}</InlineError>
    {conflict && <div className="stack-tight">
      <InlineError>These settings changed while you were editing. Reload to review the latest settings.</InlineError>
      <div><Button type="button" variant="secondary" disabled={pending} onClick={reload}>{reloadLabel}</Button></div>
    </div>}
  </>;
}

export function SettingsSave({ changed, label = "Save changes", ...action }: ReturnType<typeof useSettingsSave> & { changed: boolean; label?: string }) {
  return <>
    <SettingsSaveFeedback {...action} />
    <div><Button type="submit" pending={action.pending} disabled={action.conflict || !changed}>{label}</Button></div>
  </>;
}

export function SettingsSaveBar({ changed, action }: { changed: boolean; action: ReturnType<typeof useSettingsSave> }) {
  return <>
    <SaveBar dirty={changed} pending={action.pending} saveDisabled={action.conflict || !changed} onDiscard={action.discardDraft}>
      {(action.conflict || action.status.message) && <SettingsSaveFeedback {...action} />}
    </SaveBar>
    <UnsavedChangesGuard when={changed || action.pending} />
  </>;
}

export function AppearancePage({ community }: { community: Community }) {
  const [draft, setDraft] = useState<{ expectedTheme: Community["theme"]; theme: Community["theme"] }>();
  const theme = draft?.theme ?? community.theme;
  const action = useSettingsSave(communityPath(community.id) + "/settings/appearance", "Community appearance saved.", () => setDraft(undefined));
  return <>
    <PageHeader plain eyebrow={community.name} title="Appearance">Choose your community’s theme.</PageHeader>
    <div className="layout">
      <form className="form-stack appearance-settings" aria-busy={action.pending} data-release-editing={(!!draft && draft.theme !== draft.expectedTheme) || action.pending || undefined} onSubmit={(event) => {
        event.preventDefault();
        if (draft) action.save(draft);
      }}>
        <ThemePicker value={theme} disabled={action.pending} onChange={(selected) => {
          setDraft({ expectedTheme: draft?.expectedTheme ?? community.theme, theme: selected });
        }} />
        <p className="hint">Each theme has a light and a dark version. Members see the one that matches their own display mode.</p>
        <SettingsSaveBar action={action} changed={!!draft && draft.theme !== draft.expectedTheme} />
      </form>
      <AppearancePreview community={community} theme={theme} />
    </div>
  </>;
}

const chatHistoryOptions: Record<ChatHistoryAccess, string> = { all: "All messages", "after-join": "Only messages sent after they join" };

export function ChatHistoryForm({ community, chatHistory }: { community: Community; chatHistory: ChatHistoryAccess }) {
  const [draft, setDraft] = useState<{ expected: ChatHistoryAccess; value: ChatHistoryAccess }>();
  const value = draft?.value ?? chatHistory;
  const action = useSettingsSave(communityPath(community.id) + "/settings/chat-history", "Chat history setting saved.", () => setDraft(undefined), chatHistorySettingSchema);
  const changed = !!draft && draft.value !== draft.expected;
  return <form className="form-stack border-t border-border pt-4" aria-labelledby="chat-history-heading" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
    event.preventDefault();
    if (draft && changed) action.save({ chatHistory: draft.value, expectedChatHistory: draft.expected });
  }}>
    <SectionHeading><h2 id="chat-history-heading">Chat History</h2></SectionHeading>
    <fieldset className="theme-field" disabled={action.pending}>
      <legend>Chat history for new members</legend>
      <div className="stack-tight">
        {chatHistoryAccessSchema.options.map((option) => <label key={option} className="check check-row">
          <input type="radio" name="chatHistory" value={option} checked={value === option}
            onChange={() => setDraft({ expected: draft?.expected ?? chatHistory, value: option })} />
          <span>{chatHistoryOptions[option]}</span>
        </label>)}
      </div>
    </fieldset>
    <p>Changing this applies to people who join from now on. Current members keep the history they can already read.</p>
    <SettingsSave {...action} changed={changed} />
  </form>;
}

type EmailPolicy = z.infer<typeof communityEmailPolicySchema>;
const emailPolicyLabels: Record<EmailPolicy, string> = {
  "verified-email-required": "Verified email required",
  "no-email-required": "No email required",
};

export function EmailPolicyForm({ community, emailPolicy }: { community: Community; emailPolicy: EmailPolicy }) {
  const [draft, setDraft] = useState<{ expected: EmailPolicy; value: EmailPolicy }>();
  const action = useSettingsSave(communityPath(community.id) + "/settings/email-policy", "Joining requirements saved.",
    () => setDraft(undefined), emailPolicySettingSchema);
  const changed = !!draft && draft.value !== draft.expected;
  return <form className="form-stack" aria-label="Email requirements" aria-busy={action.pending}
    data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
      event.preventDefault();
      if (draft && changed) action.save({ emailPolicy: draft.value, expectedPolicy: draft.expected });
    }}>
    <fieldset className="theme-field" disabled={action.pending}>
      <legend>Email for new members</legend>
      <div className="stack-tight">
        {communityEmailPolicySchema.options.map((option) => <label key={option} className="check check-row">
          <input type="radio" name="emailPolicy" value={option} checked={(draft?.value ?? emailPolicy) === option}
            onChange={() => setDraft({ expected: draft?.expected ?? emailPolicy, value: option })} />
          <span>{emailPolicyLabels[option]}</span>
        </label>)}
      </div>
    </fieldset>
    <p>Changes apply to future joins, including outstanding links. Invitations for an email address always require a verified match.</p>
    {draft?.value === "verified-email-required" && <p><Link to="/account/sign-in">Manage your sign-in email</Link></p>}
    <SettingsSave {...action} changed={changed} label="Save joining requirements" />
  </form>;
}

const celebrationHint = "Posts a celebration in Community Chat on a member’s milestones in this date: weeks one to four, each month, and each year. Only members who turn it on for themselves are celebrated.";

/** The owner's choice of which Profile Date Community Chat celebrates. Whether it celebrates at all is the Celebrations feature. */
export function MilestoneCelebrationsForm({ community, settings }: { community: Community; settings: CelebrationSettings }) {
  const [draft, setDraft] = useState<{ expected: string | null; value: string | null }>();
  const value = draft ? draft.value : settings.fieldId;
  const action = useSettingsSave(communityPath(community.id) + "/profile-dates/celebrations", "Milestone celebrations saved.", () => setDraft(undefined), celebrationSettingsSchema, "PUT");
  const changed = !!draft && draft.value !== draft.expected;
  const noFields = settings.fields.length === 0;
  return <form className="form-stack max-w-xl" aria-label="Milestone Celebrations" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
    event.preventDefault();
    if (draft && changed) action.save({ fieldId: draft.value, expected: { fieldId: draft.expected } });
  }}>
    <Field as="select" label="Celebrated date" hint={celebrationHint} error={action.status.fields.fieldId?.[0]} controlProps={{
      name: "fieldId", value: value ?? "", disabled: action.pending || noFields,
      onChange: (event) => {
        setDraft({ expected: draft ? draft.expected : settings.fieldId, value: event.target.value || null });
        action.setStatus({ message: "", fields: {} });
      },
      children: <>
        <option value="">No date</option>
        {settings.fields.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </>,
    }} />
    {noFields && <p className="hint">Add a full date under Profile Fields to celebrate it.</p>}
    <p>Changing the date clears members’ choices for the old one.</p>
    <SettingsSaveBar action={action} changed={changed} />
  </form>;
}

export function TimeZoneForm({ community }: { community: Community }) {
  const [draft, setDraft] = useState<{ expected: string; value: string }>();
  const [open, setOpen] = useState(false);
  const sheetId = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const saved = usableTimeZone(community.timeZone);
  const value = draft?.value ?? saved;
  const action = useSettingsSave(communityPath(community.id) + "/settings/time-zone", "Community time zone saved.", () => setDraft(undefined));
  const changed = !!draft && !sameTimeZone(draft.value, draft.expected);
  return <>
    <form className="form-stack border-t border-border pt-4" aria-labelledby="time-zone-heading" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
      event.preventDefault();
      if (draft && changed) action.save({ timeZone: draft.value, expectedTimeZone: draft.expected });
    }}>
      <SectionHeading><h2 id="time-zone-heading">Time Zone</h2></SectionHeading>
      <div><Button ref={opener} type="button" variant="secondary" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? sheetId : undefined}
        aria-describedby="community-time-zone-hint" disabled={action.pending || action.conflict} onClick={() => setOpen(true)}>Community time zone: {timeZoneCity(value)}</Button></div>
      <p id="community-time-zone-hint" className="hint">Decides when a day starts for Chat’s scheduled posts, and is the starting zone for new Meetups.</p>
      <InlineError>{action.status.fields.timeZone?.[0]}</InlineError>
      <SettingsSave {...action} changed={changed} />
    </form>
    {open && <TimeZoneSheet id={sheetId} opener={opener} communityZone={saved} savedZone={saved} value={value}
      onClose={() => setOpen(false)} onChoose={(zone) => {
        const expected = draft?.expected ?? community.timeZone;
        setDraft(sameTimeZone(zone, expected) ? undefined : { expected, value: zone });
        setOpen(false);
      }} />}
  </>;
}

export function CommunityDetailsPage({ community }: { community: Community }) {
  const [draft, setDraft] = useState<{ expected: CommunityDetails; values: CommunityDetails }>();
  const current = { name: community.name, purpose: community.purpose, guidelines: community.guidelines };
  const details = draft?.values ?? current;
  const action = useSettingsSave(communityPath(community.id) + "/settings/details", "Community details saved.", () => setDraft(undefined));

  function update(field: keyof CommunityDetails, value: string) {
    setDraft({ expected: draft?.expected ?? current, values: { ...details, [field]: value } });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const parsed = communityDetailsSchema.safeParse(details);
    if (!parsed.success) {
      action.setStatus({ message: "Complete the highlighted fields.", fields: z.flattenError(parsed.error).fieldErrors });
      return;
    }
    action.save({ ...parsed.data, expected: draft.expected });
  }

  const changed = !!draft && (details.name !== draft.expected.name || details.purpose !== draft.expected.purpose || details.guidelines !== draft.expected.guidelines);
  return <>
    <PageHeader plain eyebrow={community.name} title="Community Details" />
    <div className="layout">
      <form className="form-stack" aria-label="Community Details" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={save}>
        <SectionHeading><h2>Name and Guidelines</h2></SectionHeading>
        <Field label="Community name" hint="Changing the name keeps your existing community link." error={action.status.fields.name?.[0]}
          controlProps={{ name: "name", value: details.name, disabled: action.pending, required: true, maxLength: 70, onChange: (event) => update("name", event.target.value) }} />
        <Field as="textarea" label="Community purpose" error={action.status.fields.purpose?.[0]}
          controlProps={{ name: "purpose", value: details.purpose, disabled: action.pending, required: true, maxLength: 300, onChange: (event) => update("purpose", event.target.value) }} />
        <Field as="textarea" label="Community guidelines" hint="New members will read and accept these before joining." error={action.status.fields.guidelines?.[0]}
          controlProps={{ name: "guidelines", value: details.guidelines, disabled: action.pending, required: true, maxLength: 1_000, onChange: (event) => update("guidelines", event.target.value) }} />
        <SettingsSave {...action} changed={changed} />
      </form>
      <div className="stack max-[620px]:border-t max-[620px]:border-border max-[620px]:pt-4">
        <CommunityLogoForm community={community} />
        <TimeZoneForm community={community} />
      </div>
    </div>
  </>;
}

function CommunityLogoForm({ community }: { community: Community }) {
  const router = useRouter();
  const notice = useContext(NoticeContext);
  const [selection, setSelection] = useState<{ file: File; expectedVersion: string }>();
  const [fileError, setFileError] = useState("");
  const [conflict, setConflict] = useState(false);
  const { pending, run, status, setStatus } = useAction();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection || conflict) return;
    const form = event.currentTarget;
    void run(async (isCurrent) => {
      try {
        await uploadCommunityLogo(community.id, selection.file, selection.expectedVersion);
      } catch (error) {
        if (error instanceof ApiError && error.code === "COMMUNITY_LOGO_CONFLICT") {
          if (isCurrent()) setConflict(true);
          return;
        }
        if (error instanceof ApiError && (error.code === "INVALID_LOGO" || error.code === "LOGO_TOO_LARGE")) {
          setFileError(error.code === "INVALID_LOGO" ? "Choose a valid still image up to 2048 × 2048 pixels." : invalidLogo);
          setSelection(undefined);
          return;
        }
        throw error;
      }
      if (!isCurrent()) return;
      setSelection(undefined);
      form.reset();
      notice("Community logo saved.");
      await router.invalidate();
    });
  }

  function reload(form: HTMLFormElement | null) {
    void run(async (isCurrent) => {
      await router.invalidate();
      if (!isCurrent()) return;
      setSelection(undefined);
      setConflict(false);
      form?.reset();
    });
  }

  return <form className="form-stack" aria-label="Community Logo" aria-busy={pending} data-release-editing={!!selection || pending || undefined} onSubmit={save}>
    <SectionHeading><h2>Community Logo</h2></SectionHeading>
    <div className="logo-current">
      <CommunityMark name={community.name} logo={communityLogo(community)} />
      <p className="hint">{community.hasLogo ? "Current logo" : "No logo has been added."}</p>
    </div>
    <Field label="Community logo" hint={logoHint} error={fileError || undefined} controlProps={{
      type: "file", accept: logoTypes.join(","), disabled: pending || conflict, onChange: (event) => {
        const selected = event.target.files?.[0];
        const invalid = !!selected && !validLogo(selected);
        setFileError(invalid ? invalidLogo : "");
        setSelection(selected && !invalid ? { file: selected, expectedVersion: community.logoVersion ?? noCommunityLogoVersion } : undefined);
        setStatus({ message: "", fields: {} });
      },
    }} />
    <InlineError>{status.message}</InlineError>
    {conflict && <div className="stack-tight">
      <InlineError>The community logo changed while you were editing. Reload to review the latest logo.</InlineError>
      <div><Button type="button" variant="secondary" disabled={pending} onClick={(event) => reload(event.currentTarget.form)}>Discard file and reload</Button></div>
    </div>}
    <div><Button type="submit" pending={pending} disabled={conflict || !selection}>Save logo</Button></div>
  </form>;
}
