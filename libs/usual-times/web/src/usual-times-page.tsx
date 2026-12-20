import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { SelfUsualTimes } from "#usual-times/contracts";
import { Button, InlineError, PageHeader } from "@folkstead/ui/controls";
import { Tray } from "@folkstead/ui/tray";
import { sameUsualTimes, UsualTimesGrid } from "./usual-times-grid";
import { usualTimesCopy, useSaveUsualTimes } from "./use-usual-times-save";

export function UsualTimesPage({ initial, onSignedOut }: { initial: SelfUsualTimes; onSignedOut: () => void | Promise<void> }) {
  const [saved, setSaved] = useState(initial.slots);
  const [draft, setDraft] = useState(initial.slots);
  const writes = useSaveUsualTimes(onSignedOut);
  const changed = !sameUsualTimes(draft, saved);
  return (
    <>
      <PageHeader plain title={usualTimesCopy.title} back={{ label: "Your Communities", link: <Link to="/communities" /> }}>{usualTimesCopy.summary}</PageHeader>
      <form className="form-stack" aria-busy={writes.pending} data-release-editing={changed || writes.pending || undefined} noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (writes.pending) return;
          writes.save(draft, (result) => { setSaved(result.slots); setDraft(result.slots); });
        }}>
        <div className="stack-tight">
          <p>{usualTimesCopy.scope}</p>
          <p>{usualTimesCopy.privacy}</p>
          <p className="hint">{usualTimesCopy.carriedYes}</p>
          <p className="hint">{usualTimesCopy.availableToCall}</p>
        </div>
        <UsualTimesGrid value={draft} onChange={setDraft} disabled={writes.pending} />
        <InlineError>{writes.error}</InlineError>
        <Tray label="Save times" className="save-bar"><div className="row justify-end"><Button type="submit" disabled={writes.pending}>Save times</Button></div></Tray>
      </form>
    </>
  );
}
