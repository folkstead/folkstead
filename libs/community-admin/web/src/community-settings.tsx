import { useRouter } from "@tanstack/react-router";
import { useContext, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { ZodType } from "zod";
import { chatHistoryAccessSchema, chatHistorySettingSchema, chatNoticesSettingSchema, chatPhotosModeSchema, chatPhotosSettingSchema, communityDetailsSchema, communitySchema, directMessagePhotosSettingSchema, directMessagesModeSchema, directMessagesSettingSchema, discussionPhotosSettingSchema, noCommunityLogoVersion, noticeModeSchema } from "@folkstead/contracts/community";
import type { ChatHistoryAccess, ChatNoticesSetting, ChatPhotosMode, Community, CommunityDetails, DirectMessagesMode, NoticeMode } from "@folkstead/contracts/community";
import { celebrationModeSchema, celebrationSettingsSchema } from "#profile-dates/contracts";
import type { CelebrationMode, CelebrationSettings } from "#profile-dates/contracts";
import { Button, Field, InlineError, PageHeader } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { api, ApiError, communityLogo, CommunityMark, communityPath, jsonPost, NoticeContext, useAction } from "#platform/web";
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

  return { ...action, save, reload, conflict };
}

export function SettingsSave({ pending, conflict, reload, status, changed }: ReturnType<typeof useSettingsSave> & { changed: boolean }) {
  return <>
    <InlineError>{status.message}</InlineError>
    {conflict && <div className="stack-tight">
      <InlineError>These settings changed while you were editing. Reload to review the latest settings.</InlineError>
      <div><Button type="button" variant="secondary" disabled={pending} onClick={reload}>Discard draft and reload</Button></div>
    </div>}
    <div><Button type="submit" pending={pending} disabled={conflict || !changed}>Save changes</Button></div>
  </>;
}

export function AppearancePage({ community }: { community: Community }) {
  const [draft, setDraft] = useState<{ expectedTheme: Community["theme"]; theme: Community["theme"] }>();
  const theme = draft?.theme ?? community.theme;
  const action = useSettingsSave(communityPath(community.id) + "/settings/appearance", "Community appearance saved.", () => setDraft(undefined));
  return <>
    <PageHeader eyebrow={community.name} title="Appearance">Choose your community’s theme.</PageHeader>
    <div className="layout">
      <form className="panel form-stack" aria-busy={action.pending} data-release-editing={(!!draft && draft.theme !== draft.expectedTheme) || action.pending || undefined} onSubmit={(event) => {
        event.preventDefault();
        if (draft) action.save(draft);
      }}>
        <ThemePicker value={theme} disabled={action.pending} onChange={(selected) => {
          setDraft({ expectedTheme: draft?.expectedTheme ?? community.theme, theme: selected });
        }} />
        <p className="hint">Each theme has a light and a dark version. Members see the one that matches their own display mode.</p>
        <SettingsSave {...action} changed={!!draft && draft.theme !== draft.expectedTheme} />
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
  return <form className="panel form-stack" aria-labelledby="chat-history-heading" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
    event.preventDefault();
    if (draft && changed) action.save({ chatHistory: draft.value, expectedChatHistory: draft.expected });
  }}>
    <PanelHeading icon="chat"><h2 id="chat-history-heading">Chat History</h2></PanelHeading>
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
    <p className="hint">Changing this applies to people who join from now on. Current members keep the history they can already read.</p>
    <SettingsSave {...action} changed={changed} />
  </form>;
}

const photosOptions: Record<ChatPhotosMode, string> = { on: "On", off: "Off" };

/** The owner's On and Off switch for photos in one place: its heading, settings route, saved field, and what Off means. */
const photoSwitches = {
  chat: {
    title: "Photos in Community Chat", headingId: "chat-photos-heading", route: "chat-photos", field: "chatPhotos", expected: "expectedChatPhotos",
    schema: chatPhotosSettingSchema,
    hint: "When off, members can’t send new photos. Photos already in Community Chat stay visible, and removing a message removes its photo.",
  },
  direct: {
    title: "Photos in Direct Messages", headingId: "direct-message-photos-heading", route: "direct-message-photos", field: "directMessagePhotos",
    expected: "expectedDirectMessagePhotos", schema: directMessagePhotosSettingSchema,
    hint: "When off, members can’t send new photos in direct messages. Photos already sent stay visible, and removing a message removes its photo.",
  },
  discussion: {
    title: "Photos in Discussions", headingId: "discussion-photos-heading", route: "discussion-photos", field: "discussionPhotos",
    expected: "expectedDiscussionPhotos", schema: discussionPhotosSettingSchema,
    hint: "When off, members can’t add new photos to Discussions. Photos already posted stay visible.",
  },
} as const;

export type PhotoSwitch = keyof typeof photoSwitches;

export function PhotosForm({ community, place, photos }: { community: Community; place: PhotoSwitch; photos: ChatPhotosMode }) {
  const config = photoSwitches[place];
  const [draft, setDraft] = useState<{ expected: ChatPhotosMode; value: ChatPhotosMode }>();
  const value = draft?.value ?? photos;
  const action = useSettingsSave(communityPath(community.id) + "/settings/" + config.route, "Photos setting saved.", () => setDraft(undefined), config.schema);
  const changed = !!draft && draft.value !== draft.expected;
  return <form className="panel form-stack" aria-labelledby={config.headingId} aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
    event.preventDefault();
    if (draft && changed) action.save({ [config.field]: draft.value, [config.expected]: draft.expected });
  }}>
    <PanelHeading icon="chat"><h2 id={config.headingId}>{config.title}</h2></PanelHeading>
    <fieldset className="theme-field" disabled={action.pending}>
      <legend>{config.title}</legend>
      <div className="stack-tight">
        {chatPhotosModeSchema.options.map((option) => <label key={option} className="check check-row">
          <input type="radio" name={config.field} value={option} checked={value === option}
            onChange={() => setDraft({ expected: draft?.expected ?? photos, value: option })} />
          <span>{photosOptions[option]}</span>
        </label>)}
      </div>
    </fieldset>
    <p className="hint">{config.hint}</p>
    <SettingsSave {...action} changed={changed} />
  </form>;
}

const directMessagesOptions: Record<DirectMessagesMode, string> = { on: "On", off: "Off" };

export function DirectMessagesForm({ community, directMessages }: { community: Community; directMessages: DirectMessagesMode }) {
  const [draft, setDraft] = useState<{ expected: DirectMessagesMode; value: DirectMessagesMode }>();
  const value = draft?.value ?? directMessages;
  const action = useSettingsSave(communityPath(community.id) + "/settings/direct-messages", "Direct messages setting saved.", () => setDraft(undefined), directMessagesSettingSchema);
  const changed = !!draft && draft.value !== draft.expected;
  return <form className="panel form-stack" aria-labelledby="direct-messages-heading" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
    event.preventDefault();
    if (draft && changed) action.save({ directMessages: draft.value, expectedDirectMessages: draft.expected });
  }}>
    <PanelHeading icon="chat"><h2 id="direct-messages-heading">Direct Messages</h2></PanelHeading>
    <fieldset className="theme-field" disabled={action.pending}>
      <legend>Direct messages</legend>
      <div className="stack-tight">
        {directMessagesModeSchema.options.map((option) => <label key={option} className="check check-row">
          <input type="radio" name="directMessages" value={option} checked={value === option}
            onChange={() => setDraft({ expected: draft?.expected ?? directMessages, value: option })} />
          <span>{directMessagesOptions[option]}</span>
        </label>)}
      </div>
    </fieldset>
    <p className="hint">When off, members can’t start conversations or send direct messages. Existing conversations stay readable. You can’t see who messages whom.</p>
    <SettingsSave {...action} changed={changed} />
  </form>;
}

const noticeOptions: Record<NoticeMode, string> = { on: "On", off: "Off" };
const noticeKinds = [
  { key: "joinNotices", legend: "Join notices", hint: "Posts a notice in Community Chat when someone joins." },
  { key: "attendanceNotices", legend: "Attendance notices", hint: "Posts a notice when someone says Yes to a Meetup. It names them only if they chose to share their attendance." },
] as const;

export function AutomaticPostsForm({ community, notices }: { community: Community; notices: ChatNoticesSetting }) {
  const [draft, setDraft] = useState<{ expected: ChatNoticesSetting; values: ChatNoticesSetting }>();
  const values = draft?.values ?? notices;
  const action = useSettingsSave(communityPath(community.id) + "/settings/chat-notices", "Automatic posts saved.", () => setDraft(undefined), chatNoticesSettingSchema);
  const changed = !!draft && noticeKinds.some(({ key }) => draft.values[key] !== draft.expected[key]);
  return <form className="panel form-stack" aria-label="Automatic Posts" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
    event.preventDefault();
    if (draft && changed) action.save({ ...draft.values, expected: draft.expected });
  }}>
    {noticeKinds.map(({ key, legend, hint }) => <fieldset key={key} className="theme-field" disabled={action.pending}>
      <legend>{legend}</legend>
      <div className="stack-tight">
        {noticeModeSchema.options.map((option) => <label key={option} className="check check-row">
          <input type="radio" name={key} value={option} checked={values[key] === option}
            onChange={() => setDraft({ expected: draft?.expected ?? notices, values: { ...values, [key]: option } })} />
          <span>{noticeOptions[option]}</span>
        </label>)}
      </div>
      <p className="hint">{hint}</p>
    </fieldset>)}
    <p className="hint">Turning a notice off stops new ones. Notices already posted stay.</p>
    <SettingsSave {...action} changed={changed} />
  </form>;
}

const celebrationHint = "Posts a celebration in Community Chat on a member’s milestones in this date: weeks one to four, each month, and each year. Only members who turn it on for themselves are celebrated.";
type CelebrationChoice = { celebrations: CelebrationMode; fieldId: string | null };
const celebrationChoice = ({ celebrations, fieldId }: CelebrationSettings): CelebrationChoice => ({ celebrations, fieldId });

/** The owner's choice of which Profile Date Community Chat celebrates, kept apart from the notice switches above it. */
export function MilestoneCelebrationsForm({ community, settings }: { community: Community; settings: CelebrationSettings }) {
  const saved = celebrationChoice(settings);
  const [draft, setDraft] = useState<{ expected: CelebrationChoice; values: CelebrationChoice }>();
  const values = draft?.values ?? saved;
  const action = useSettingsSave(communityPath(community.id) + "/profile-dates/celebrations", "Milestone celebrations saved.", () => setDraft(undefined), celebrationSettingsSchema, "PUT");
  const changed = !!draft && (draft.values.celebrations !== draft.expected.celebrations || draft.values.fieldId !== draft.expected.fieldId);
  const noFields = settings.fields.length === 0;
  const fieldError = action.status.fields.fieldId?.[0];
  const edit = (next: Partial<CelebrationChoice>) => {
    setDraft({ expected: draft?.expected ?? saved, values: { ...values, ...next } });
    action.setStatus({ message: "", fields: {} });
  };
  return <form className="panel form-stack" aria-label="Milestone Celebrations" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
    event.preventDefault();
    if (!draft || !changed) return;
    if (draft.values.celebrations === "on" && !draft.values.fieldId) {
      action.setStatus({ message: "", fields: { fieldId: ["Choose a date to celebrate."] } });
      return;
    }
    action.save({ ...draft.values, expected: draft.expected });
  }}>
    <fieldset className="theme-field" disabled={action.pending}>
      <legend>Milestone celebrations</legend>
      <div className="stack-tight">
        {celebrationModeSchema.options.map((option) => <label key={option} className="check check-row">
          <input type="radio" name="celebrations" value={option} checked={values.celebrations === option}
            disabled={option === "on" && noFields} onChange={() => edit({ celebrations: option })} />
          <span>{noticeOptions[option]}</span>
        </label>)}
      </div>
    </fieldset>
    <Field as="select" label="Celebrated date" hint={celebrationHint} error={fieldError} controlProps={{
      name: "fieldId", value: values.fieldId ?? "", disabled: action.pending || noFields,
      onChange: (event) => edit({ fieldId: event.target.value || null }),
      children: <>
        {values.fieldId === null && <option value="">Choose a date</option>}
        {settings.fields.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </>,
    }} />
    {noFields && <p className="hint">Add a full date under Profile Fields to celebrate it.</p>}
    <p className="hint">Changing the date clears members’ choices for the old one.</p>
    <SettingsSave {...action} changed={changed} />
  </form>;
}

/** Every IANA zone the browser knows, plus UTC and the saved value when the list lacks them. */
function zoneChoices(current: string) {
  const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set([...known, "UTC", current])].sort((left, right) => left.localeCompare(right));
}

export function TimeZoneForm({ community }: { community: Community }) {
  const [draft, setDraft] = useState<{ expected: string; value: string }>();
  const value = draft?.value ?? community.timeZone;
  const action = useSettingsSave(communityPath(community.id) + "/settings/time-zone", "Community time zone saved.", () => setDraft(undefined));
  const changed = !!draft && draft.value !== draft.expected;
  return <form className="panel form-stack" aria-labelledby="time-zone-heading" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
    event.preventDefault();
    if (draft && changed) action.save({ timeZone: draft.value, expectedTimeZone: draft.expected });
  }}>
    <PanelHeading icon="clock"><h2 id="time-zone-heading">Time Zone</h2></PanelHeading>
    <Field as="select" label="Community time zone" hint="Decides when a day starts for Chat’s scheduled posts, and is the starting zone for new Meetups."
      error={action.status.fields.timeZone?.[0]} controlProps={{
        name: "timeZone", value, disabled: action.pending,
        onChange: (event) => setDraft({ expected: draft?.expected ?? community.timeZone, value: event.target.value }),
        children: zoneChoices(community.timeZone).map((zone) => <option key={zone} value={zone}>{zone}</option>),
      }} />
    <SettingsSave {...action} changed={changed} />
  </form>;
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
    <PageHeader eyebrow={community.name} title="Community Details" />
    <div className="layout">
      <form className="panel form-stack" aria-label="Community Details" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={save}>
        <Field label="Community name" hint="Changing the name keeps your existing community link." error={action.status.fields.name?.[0]}
          controlProps={{ name: "name", value: details.name, disabled: action.pending, required: true, maxLength: 70, onChange: (event) => update("name", event.target.value) }} />
        <Field as="textarea" label="Community purpose" error={action.status.fields.purpose?.[0]}
          controlProps={{ name: "purpose", value: details.purpose, disabled: action.pending, required: true, maxLength: 300, onChange: (event) => update("purpose", event.target.value) }} />
        <Field as="textarea" label="Community guidelines" hint="New members will read and accept these before joining." error={action.status.fields.guidelines?.[0]}
          controlProps={{ name: "guidelines", value: details.guidelines, disabled: action.pending, required: true, maxLength: 1_000, onChange: (event) => update("guidelines", event.target.value) }} />
        <SettingsSave {...action} changed={changed} />
      </form>
      <div className="stack">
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

  return <form className="panel form-stack" aria-label="Community Logo" aria-busy={pending} data-release-editing={!!selection || pending || undefined} onSubmit={save}>
    <h2>Community Logo</h2>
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
