import { useState } from "react";
import { dailyTipLength, dailyTipLimit, dailyTipSettingsSchema } from "@folkstead/contracts/daily-tips";
import type { DailyTipSettings } from "@folkstead/contracts/daily-tips";
import { communityPath } from "#platform/web";
import { Field } from "@folkstead/ui/controls";
import { SettingsSave, useSettingsSave } from "./community-settings";

export function DailyTipSettingsForm({ communityId, settings }: { communityId: string; settings: DailyTipSettings }) {
  const [draft, setDraft] = useState<{ value: string; expectedRevision: number }>();
  const saved = settings.tips.join("\n");
  const text = draft?.value ?? saved;
  const tips = text.split("\n").map((tip) => tip.trim()).filter(Boolean);
  const changed = tips.join("\n") !== saved;
  const action = useSettingsSave(communityPath(communityId) + "/chat/daily-tips/settings", "Daily tips saved.", () => setDraft(undefined), dailyTipSettingsSchema, "PUT");
  const error = tips.length > dailyTipLimit ? `Enter up to ${dailyTipLimit} tips.`
    : tips.some((tip) => tip.length > dailyTipLength) ? `Keep each tip to ${dailyTipLength} characters.` : undefined;
  return <form className="form-stack border-t border-border pt-4" aria-label="Daily tip library" aria-busy={action.pending}
    data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
      event.preventDefault();
      if (changed && draft && !error) action.save({ tips, expectedRevision: draft.expectedRevision });
    }}>
    <Field as="textarea" label="Replacement tips" hint="Enter one tip per line to use in future posts. Leave this blank to use Folkstead’s tips." error={error} controlProps={{
      name: "tips", value: text, rows: 6, disabled: action.pending,
      onChange: (event) => setDraft({ value: event.target.value, expectedRevision: draft?.expectedRevision ?? settings.revision }),
    }} />
    <SettingsSave {...action} changed={changed && !error} label="Save tips" />
  </form>;
}
