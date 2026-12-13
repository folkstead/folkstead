import { useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import type { ProfileDateSettings, SelfProfileDates, SharedMemberProfile } from "#profile-dates/contracts";
import { Segmented } from "@folkstead/ui/controls";
import { PageSampleContext } from "@folkstead/ui/page-title";
import { ProfileDateEditor } from "./profile-date-editor";
import type { SettingsField } from "./profile-date-layout";
import { SharedProfile } from "./shared-profile";

type PreviewMode = "profile" | "form";
type SharedField = SharedMemberProfile["fields"][number];
type SelfField = SelfProfileDates["fields"][number];

const sampleMembershipId = "sample-member";
const captions: Record<PreviewMode, string> = {
  profile: "This is how members see a sample profile.",
  form: "This is the form members use to edit their own profile. It is a sample, so nothing here can be changed.",
};

const fieldName = (field: SettingsField) => field.name.trim() || `Untitled ${field.type}`;
const optionLabels = (field: Extract<SettingsField, { type: "choice" }>) => field.options.map(({ id, label }) => ({ id, label: label.trim() || "Untitled option" }));

/** What a member who shared every field would show, with example values of each field's type. */
function sharedSample(field: SettingsField): SharedField {
  const base = { id: field.id, name: fieldName(field) };
  const audience = "community-members";
  switch (field.type) {
    case "date": return { ...base, type: "date", format: field.format, audience, value: field.format === "month-day" ? "03-14" : "1990-03-14" };
    case "text": return {
      ...base, type: "text", format: field.format, audience: "community-members",
      value: field.format === "short" ? "A short sample answer" : "A longer sample answer.\nIt can run over several lines.",
    };
    case "link": return { ...base, type: "link", audience: "community-members", value: "https://example.com/" };
    case "choice": {
      const labels = optionLabels(field).map(({ label }) => label);
      return { ...base, type: "choice", audience: "community-members", choices: field.selection === "single" ? labels.slice(0, 1) : labels.slice(0, 2) };
    }
    case "phone": return { ...base, type: "phone", audience, value: "+12025550100" };
    case "email": return { ...base, type: "email", audience, value: "member@example.com" };
  }
}

/** The same field as a member who has not filled it in yet sees it on their own Edit Profile page. */
function selfSample(field: SettingsField): SelfField {
  const base = { id: field.id, name: fieldName(field), helpText: field.helpText.trim(), required: field.required, version: 0, shared: false };
  switch (field.type) {
    case "date": return { ...base, type: "date", format: field.format, sharing: field.sharing, value: null, recipients: [] };
    case "text": return { ...base, type: "text", format: field.format, sharing: field.sharing, value: null };
    case "link": return { ...base, type: "link", sharing: field.sharing, value: null };
    case "choice": return {
      ...base, type: "choice", sharing: field.sharing, selection: field.selection, options: optionLabels(field), selectedOptionIds: [],
    };
    case "phone":
    case "email": return { ...base, type: field.type, sharing: field.sharing, value: null, recipients: [] };
  }
}

/**
 * Previews the draft with the pages members use: their profile as others see it, and their Edit Profile form. Both are the
 * real components fed sample data, so they cannot drift from the real pages.
 */
export function SettingsPreview({ community, draft }: { community: Community; draft: ProfileDateSettings }) {
  const [mode, setMode] = useState<PreviewMode>("profile");
  const placed = new Set(draft.layout.sections.flatMap((section) => [section.fieldIds, ...section.subsections.map(({ fieldIds }) => fieldIds)].flat()));
  const active = draft.fields.filter(({ id, archived }) => !archived && placed.has(id));
  const layout = {
    sections: draft.layout.sections.map((section) => ({
      ...section, name: section.name.trim() || "Untitled section",
      subsections: section.subsections.map((subsection) => ({ ...subsection, name: subsection.name.trim() || "Untitled subsection" })),
    })),
  };
  const profile: SharedMemberProfile = {
    displayName: "Sample Member", photoVersion: null, isViewer: false, owner: false, badges: [], fields: active.map(sharedSample), layout,
  };
  const form: SelfProfileDates = {
    revision: 0, membershipId: sampleMembershipId, displayName: "Sample Member", photoVersion: null,
    fields: active.map(selfSample), layout, inactiveEntries: [], celebration: null,
  };
  return <section className="date-preview" aria-label="Member preview">
    <div className="date-preview-bar">
      <p className="hint">{captions[mode]}</p>
      <Segmented label="Preview" value={mode} onChange={setMode} options={[{ value: "profile", label: "Profile" }, { value: "form", label: "Edit form" }]} />
    </div>
    <PageSampleContext.Provider value>
      {mode === "profile"
        ? <div className="date-sample" onClickCapture={(event) => event.preventDefault()}>
          {active.length > 0
            ? <SharedProfile profile={profile} communityId={community.id} membershipId={sampleMembershipId} communityName={community.name} />
            : <p className="hint">Add a field to see it here.</p>}
        </div>
        : <fieldset className="date-sample min-w-0" disabled>
          <ProfileDateEditor community={community} initial={form} />
        </fieldset>}
    </PageSampleContext.Provider>
  </section>;
}
