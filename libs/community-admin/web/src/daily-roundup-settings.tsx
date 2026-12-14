import { useId, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { dailyRoundupSettingsSchema } from "@folkstead/contracts/daily-roundup";
import type { DailyRoundupSettings } from "@folkstead/contracts/daily-roundup";
import { Field } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { communityPath } from "#platform/web";
import { SettingsSave, useSettingsSave } from "./community-settings";

const clock = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", timeStyle: "short" });
const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, label: clock.format(Date.UTC(2000, 0, 1, hour)) }));

export function DailyRoundupSettingsForm({ community, settings }: { community: Community; settings: DailyRoundupSettings }) {
  const heading = useId();
  const [draft, setDraft] = useState<{ hour: number; expectedRevision: number }>();
  const changed = !!draft && draft.hour !== settings.hour;
  const action = useSettingsSave(communityPath(community.id) + "/chat/daily-roundup/settings", "Posting hour saved.",
    () => setDraft(undefined), dailyRoundupSettingsSchema, "PUT");
  return <form className="panel form-stack" aria-labelledby={heading} aria-busy={action.pending}
    data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
      event.preventDefault();
      if (draft && changed) action.save(draft);
    }}>
    <PanelHeading icon="clock"><h2 id={heading}>Schedule</h2></PanelHeading>
    <Field as="select" label="Posting hour" hint="Uses your community’s time zone." controlProps={{
      name: "hour", value: draft?.hour ?? settings.hour, disabled: action.pending,
      onChange: (event) => setDraft({ hour: Number(event.target.value), expectedRevision: draft?.expectedRevision ?? settings.revision }),
      children: hours.map(({ hour, label }) => <option key={hour} value={hour}>{label}</option>),
    }} />
    <SettingsSave {...action} changed={changed} label="Save posting hour" />
  </form>;
}
