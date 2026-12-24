import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { SelfUsualTimes } from "#usual-times/contracts";
import { Button, InlineError, PageHeader } from "@folkstead/ui/controls";
import { SaveBar, UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";
import { sameUsualTimes, UsualTimesGrid } from "./usual-times-grid";
import { usualTimesCopy, useSaveUsualTimes } from "./use-usual-times-save";

export function UsualTimesPage({ initial, onSignedOut }: { initial: SelfUsualTimes; onSignedOut: () => void | Promise<void> }) {
  const gridHeadingId = useId();
  const gridGuidanceId = useId();
  const [saved, setSaved] = useState(initial.slots);
  const [draft, setDraft] = useState(initial.slots);
  const writes = useSaveUsualTimes(onSignedOut);
  const changed = !sameUsualTimes(draft, saved);
  return (
    <>
      <PageHeader plain title={usualTimesCopy.title} back={{ label: "Your Communities", link: <Link to="/communities" /> }} />
      <form className="form-stack" aria-busy={writes.pending} data-release-editing={changed || writes.pending || undefined} noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (writes.pending) return;
          writes.save(draft, (result) => { setSaved(result.slots); setDraft(result.slots); });
        }}>
        <section className="stack-tight" aria-labelledby={gridHeadingId} aria-describedby={gridGuidanceId}>
          <h2 id={gridHeadingId}>When are you available for group meetups?</h2>
          <p id={gridGuidanceId}>Include times you already keep for other groups. These are times you could meet, not a promise to come.</p>
          <UsualTimesGrid value={draft} onChange={setDraft} disabled={writes.pending} />
        </section>
        <div className="stack-tight">
          <p>{usualTimesCopy.scope} {usualTimesCopy.privacy}</p>
          <p className="hint">{usualTimesCopy.carriedYes}</p>
          <p className="hint">{usualTimesCopy.availableToCall}</p>
        </div>
        {!changed && <div className="stack-tight">
          <InlineError>{writes.error}</InlineError>
          <Button type="submit" pending={writes.pending}>{saved.length ? "Confirm times" : "Save times"}</Button>
        </div>}
        <SaveBar dirty={changed} pending={changed && writes.pending}
          saveLabel={changed || !saved.length ? "Save times" : "Confirm times"}
          onDiscard={() => { setDraft(saved); writes.clearError(); }}>
          {changed && writes.error && <InlineError>{writes.error}</InlineError>}
        </SaveBar>
      </form>
      <UnsavedChangesGuard when={changed || writes.pending} />
    </>
  );
}
