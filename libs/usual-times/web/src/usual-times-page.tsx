import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import type { SelfUsualTimes } from "#usual-times/contracts";
import { Button, InlineError, PageHeader } from "@folkstead/ui/controls";
import { SaveBar, UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";
import { sameUsualTimes, UsualTimesGrid } from "./usual-times-grid";
import { usualTimesCopy, useSaveUsualTimes } from "./use-usual-times-save";

interface UsualTimesSetup {
  onSaved: () => void;
  actions: (state: { pending: boolean; dirty: boolean }) => ReactNode;
}

export function UsualTimesPage(props: { initial: SelfUsualTimes; onSignedOut: () => void | Promise<void> }) {
  return <>
    <PageHeader plain title={usualTimesCopy.title} back={{ label: "Your Communities", link: <Link to="/communities" /> }} />
    <UsualTimesEditor {...props} />
  </>;
}

export function UsualTimesEditor({ initial, onSignedOut, setup }: {
  initial: SelfUsualTimes;
  onSignedOut: () => void | Promise<void>;
  setup?: UsualTimesSetup;
}) {
  const gridHeadingId = useId();
  const gridGuidanceId = useId();
  const [saved, setSaved] = useState(initial.slots);
  const [draft, setDraft] = useState(initial.slots);
  const writes = useSaveUsualTimes(onSignedOut);
  const changed = !sameUsualTimes(draft, saved);
  const [confirmed, setConfirmed] = useState(false);
  const [empty, setEmpty] = useState(false);
  return (
    <>
      <form className="form-stack" aria-busy={writes.pending} data-release-editing={changed || writes.pending || undefined} noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (writes.pending) return;
          if (setup && draft.length === 0) {
            setEmpty(true);
            return;
          }
          if (setup && confirmed && !changed) {
            setup.onSaved();
            return;
          }
          writes.save(draft, (result) => {
            setSaved(result.slots);
            setDraft(result.slots);
            setConfirmed(true);
            setup?.onSaved();
          });
        }}>
        <section className="stack-tight" aria-labelledby={gridHeadingId} aria-describedby={gridGuidanceId}>
          <h2 id={gridHeadingId}>When are you available for group meetups?</h2>
          <p id={gridGuidanceId}>Include times you already keep for other groups. These are times you could meet, not a promise to come.</p>
          <UsualTimesGrid value={draft} onChange={(slots) => { setDraft(slots); setEmpty(false); }} disabled={writes.pending} />
        </section>
        <div className="stack-tight">
          <p>{usualTimesCopy.scope} {usualTimesCopy.privacy}</p>
          <p className="hint">{usualTimesCopy.carriedYes}</p>
          <p className="hint">{usualTimesCopy.availableToCall}</p>
        </div>
        {setup ? <>
          <InlineError>{empty ? "Choose at least one time, or skip this step." : writes.error}</InlineError>
          {setup.actions({ pending: writes.pending, dirty: changed })}
        </> : !changed && <div className="stack-tight">
          <InlineError>{writes.error}</InlineError>
          <Button type="submit" pending={writes.pending}>{saved.length ? "Confirm times" : "Save times"}</Button>
        </div>}
        {!setup && <SaveBar dirty={changed} pending={changed && writes.pending}
          saveLabel={changed || !saved.length ? "Save times" : "Confirm times"}
          onDiscard={() => { setDraft(saved); writes.clearError(); }}>
          {changed && writes.error && <InlineError>{writes.error}</InlineError>}
        </SaveBar>}
      </form>
      <UnsavedChangesGuard when={changed || writes.pending} />
    </>
  );
}
