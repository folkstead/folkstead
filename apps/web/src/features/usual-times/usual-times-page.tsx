import { useState } from "react";
import type { SelfUsualTimes } from "../../../../../libs/contracts/src/usual-times";
import { Button, PageHeader } from "../../../../../libs/ui/src/controls";
import { sameUsualTimes, UsualTimesGrid } from "./usual-times-grid";
import { usualTimesCopy, useSaveUsualTimes } from "./use-usual-times-save";

export function UsualTimesPage({ initial, onSignedOut }: { initial: SelfUsualTimes; onSignedOut: () => void | Promise<void> }) {
  const [saved, setSaved] = useState(initial.slots);
  const [draft, setDraft] = useState(initial.slots);
  const writes = useSaveUsualTimes(onSignedOut);
  const changed = !sameUsualTimes(draft, saved);
  return (
    <>
      <PageHeader title={usualTimesCopy.title}>{usualTimesCopy.summary}</PageHeader>
      <form className="panel form-stack" aria-busy={writes.pending} data-release-editing={changed || writes.pending || undefined} noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (writes.pending) return;
          writes.save(draft, (result) => { setSaved(result.slots); setDraft(result.slots); });
        }}>
        <UsualTimesGrid value={draft} onChange={setDraft} disabled={writes.pending} />
        <p className="hint">{usualTimesCopy.scope}</p>
        <p className="hint">{usualTimesCopy.privacy}</p>
        {writes.error && <p role="alert" className="error">{writes.error}</p>}
        <div className="row"><Button type="submit" disabled={writes.pending}>Save times</Button></div>
      </form>
    </>
  );
}
