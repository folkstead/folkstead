import { useContext, useId, useState } from "react";
import { dailyCheckInMessageLimit, dailyCheckInSchema, dailyCheckInTitleLimit } from "@folkstead/contracts/notifications";
import type { DailyCheckIn } from "@folkstead/contracts/notifications";
import { Button, Field, InlineError, Spinner } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { api, communityPath, jsonPost, NoticeContext, useAction, useLoad } from "#platform/web";

export function DailyCheckInSettings({ communityId }: { communityId: string }) {
  const path = communityPath(communityId) + "/notifications/check-ins";
  const settings = useLoad((signal) => api(path, dailyCheckInSchema, { signal }), { key: communityId });
  const heading = useId();

  return <section className="panel form-stack" aria-labelledby={heading}>
    <PanelHeading icon="phone"><h2 id={heading}>Daily Check-ins</h2></PanelHeading>
    <p className="hint">Members can choose to receive this check-in twice a day at their own times.</p>
    {settings.data && <CheckInForm path={path} initial={settings.data} />}
    {settings.state.status === "loading" && <Spinner label="Loading daily check-ins" />}
    {settings.state.status === "error" && <InlineError>We couldn’t load daily check-ins. <Button variant="quiet"
      pending={settings.reloading} onClick={settings.reload}>Try again</Button></InlineError>}
  </section>;
}

function CheckInForm({ path, initial }: { path: string; initial: DailyCheckIn }) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const action = useAction();
  const setNotice = useContext(NoticeContext);
  const checked = dailyCheckInSchema.safeParse(draft);
  const changed = checked.success && (checked.data.enabled !== saved.enabled || checked.data.title !== saved.title || checked.data.message !== saved.message);

  function save() {
    if (!checked.success || !changed) return;
    void action.run(async (isCurrent) => {
      const updated = await api(path, dailyCheckInSchema, { ...jsonPost(checked.data), method: "PUT" });
      if (!isCurrent()) return;
      setSaved(updated);
      setDraft(updated);
      setNotice("Daily check-ins saved.");
    }, "We couldn’t save daily check-ins. Try again.");
  }

  return <form className="form-stack" onSubmit={(event) => { event.preventDefault(); save(); }}>
    <label className="check check-row notification-check">
      <input type="checkbox" role="switch" checked={draft.enabled} disabled={action.pending}
        onChange={(event) => setDraft({ ...draft, enabled: event.currentTarget.checked })} />
      <span>Enable daily check-ins</span>
    </label>
    {draft.enabled && <>
      <Field label="Check-in title" controlProps={{ required: true, maxLength: dailyCheckInTitleLimit, value: draft.title, disabled: action.pending,
        onChange: (event) => setDraft({ ...draft, title: event.currentTarget.value }) }} />
      <Field as="textarea" label="Check-in message" controlProps={{ required: true, maxLength: dailyCheckInMessageLimit, rows: 3,
        value: draft.message, disabled: action.pending, onChange: (event) => setDraft({ ...draft, message: event.currentTarget.value }) }} />
    </>}
    {draft.enabled && !checked.success && <InlineError>Enter a title and a message for the check-in.</InlineError>}
    {action.status.message && <InlineError>{action.status.message}</InlineError>}
    <div><Button type="submit" pending={action.pending} disabled={!changed}>Save daily check-ins</Button></div>
  </form>;
}
