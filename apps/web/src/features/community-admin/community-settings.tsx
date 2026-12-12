import { useRouter } from "@tanstack/react-router";
import { useContext, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { ZodType } from "zod";
import { chatHistoryAccessSchema, chatHistorySettingSchema, chatPhotosModeSchema, chatPhotosSettingSchema, communityDetailsSchema, communitySchema, directMessagesModeSchema, directMessagesSettingSchema, noCommunityLogoVersion } from "@folkstead/contracts/community";
import type { ChatHistoryAccess, ChatPhotosMode, Community, CommunityDetails, DirectMessagesMode } from "@folkstead/contracts/community";
import { Button, Field, PageHeader } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { ApiError, api, communityPath, jsonPost } from "../../api";
import { CommunityMark, communityLogo } from "../../routes/communities";
import { NoticeContext, useAction } from "../../state";
import { AppearancePreview } from "./appearance-preview";
import { invalidLogo, logoHint, logoTypes, ThemePicker, uploadCommunityLogo, validLogo } from "./community-appearance-controls";

function useSettingsSave(path: string, savedMessage: string, discard: () => void, response: ZodType = communitySchema) {
  const router = useRouter();
  const notice = useContext(NoticeContext);
  const action = useAction();
  const [conflict, setConflict] = useState(false);

  function save(body: object) {
    if (conflict) return;
    void action.run(async (isCurrent) => {
      try {
        await api(path, response, { ...jsonPost(body), method: "PATCH" });
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "COMMUNITY_SETTINGS_CONFLICT") throw error;
        if (isCurrent()) setConflict(true);
        return;
      }
      if (!isCurrent()) return;
      notice(savedMessage);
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

function SettingsSave({ pending, conflict, reload, status, changed }: ReturnType<typeof useSettingsSave> & { changed: boolean }) {
  return <>
    {status.message && <p className="error" role="alert">{status.message}</p>}
    {conflict && <div className="stack-tight">
      <p className="error" role="alert">These settings changed while you were editing. Reload to review the latest settings.</p>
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

const chatPhotosOptions: Record<ChatPhotosMode, string> = { on: "On", off: "Off" };

export function ChatPhotosForm({ community, chatPhotos }: { community: Community; chatPhotos: ChatPhotosMode }) {
  const [draft, setDraft] = useState<{ expected: ChatPhotosMode; value: ChatPhotosMode }>();
  const value = draft?.value ?? chatPhotos;
  const action = useSettingsSave(communityPath(community.id) + "/settings/chat-photos", "Photos setting saved.", () => setDraft(undefined), chatPhotosSettingSchema);
  const changed = !!draft && draft.value !== draft.expected;
  return <form className="panel form-stack" aria-labelledby="chat-photos-heading" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
    event.preventDefault();
    if (draft && changed) action.save({ chatPhotos: draft.value, expectedChatPhotos: draft.expected });
  }}>
    <PanelHeading icon="chat"><h2 id="chat-photos-heading">Photos in Community Chat</h2></PanelHeading>
    <fieldset className="theme-field" disabled={action.pending}>
      <legend>Photos in Community Chat</legend>
      <div className="stack-tight">
        {chatPhotosModeSchema.options.map((option) => <label key={option} className="check check-row">
          <input type="radio" name="chatPhotos" value={option} checked={value === option}
            onChange={() => setDraft({ expected: draft?.expected ?? chatPhotos, value: option })} />
          <span>{chatPhotosOptions[option]}</span>
        </label>)}
      </div>
    </fieldset>
    <p className="hint">When off, members can’t send new photos. Photos already in Community Chat stay visible, and removing a message removes its photo.</p>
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
      <CommunityLogoForm community={community} />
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
    {status.message && <p className="error" role="alert">{status.message}</p>}
    {conflict && <div className="stack-tight">
      <p className="error" role="alert">The community logo changed while you were editing. Reload to review the latest logo.</p>
      <div><Button type="button" variant="secondary" disabled={pending} onClick={(event) => reload(event.currentTarget.form)}>Discard file and reload</Button></div>
    </div>}
    <div><Button type="submit" pending={pending} disabled={conflict || !selection}>Save logo</Button></div>
  </form>;
}
