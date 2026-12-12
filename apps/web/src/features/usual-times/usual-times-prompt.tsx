import { useEffect, useRef, useState } from "react";
import type { UsualTimeSlot } from "../../../../../libs/contracts/src/usual-times";
import { selfUsualTimesSchema } from "../../../../../libs/contracts/src/usual-times";
import { Button } from "../../../../../libs/ui/src/controls";
import { api } from "../../api";
import { UsualTimesGrid } from "./usual-times-grid";
import { usualTimesCopy, usualTimesPath, useUsualTimesWrites } from "./use-usual-times-save";

/**
 * Asks a member once, after they answer an RSVP, when they are usually free. `check` counts answered RSVPs; the
 * server decides whether the question is still due, so nothing is fetched until the first check.
 */
export function UsualTimesPrompt({ communityId, check }: { communityId: string; check: number }) {
  const [due, setDue] = useState(false);
  const [draft, setDraft] = useState<UsualTimeSlot[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const writes = useUsualTimesWrites(communityId, () => setDue(false));

  useEffect(() => {
    if (check === 0) return;
    let current = true;
    api(usualTimesPath(communityId), selfUsualTimesSchema).then(({ promptDue }) => {
      if (current) setDue(promptDue);
    }, () => undefined);
    return () => { current = false; };
  }, [communityId, check]);

  useEffect(() => {
    if (due) heading.current?.focus();
  }, [due]);

  if (!due) return null;
  return (
    <form className="panel stack usual-prompt" aria-labelledby="usual-times-prompt-heading" aria-busy={writes.pending}
      data-release-editing={draft.length > 0 || writes.pending || undefined} noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!writes.pending) writes.save(draft, () => setDue(false));
      }}>
      <div className="stack-tight">
        <h2 id="usual-times-prompt-heading" ref={heading} tabIndex={-1}>{usualTimesCopy.title}</h2>
        <p>{usualTimesCopy.summary}</p>
      </div>
      <UsualTimesGrid value={draft} onChange={setDraft} disabled={writes.pending} />
      <p className="hint">{usualTimesCopy.privacy}</p>
      {writes.error && <p role="alert" className="error">{writes.error}</p>}
      <div className="row">
        <Button type="submit" disabled={writes.pending}>Save times</Button>
        <Button type="button" variant="quiet" disabled={writes.pending} onClick={() => writes.dismiss(() => setDue(false))}>Not now</Button>
      </div>
    </form>
  );
}
