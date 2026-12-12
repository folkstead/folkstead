import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { Community } from "../../../../../libs/contracts/src/community";
import type { SelfUsualTimes } from "../../../../../libs/contracts/src/usual-times";
import { BackLink, Button, PageHeader } from "../../../../../libs/ui/src/controls";
import { sameUsualTimes, UsualTimesGrid } from "./usual-times-grid";
import { usualTimesCopy, useUsualTimesWrites } from "./use-usual-times-save";

type Props = { community: Community; initial: SelfUsualTimes; onAccessDenied?: () => void | Promise<void> };

export function UsualTimesPage(props: Props) {
  return <UsualTimesEditor key={props.community.id} {...props} />;
}

function UsualTimesEditor({ community, initial, onAccessDenied }: Props) {
  const [saved, setSaved] = useState(initial.slots);
  const [draft, setDraft] = useState(initial.slots);
  const [unavailable, setUnavailable] = useState(false);
  const writes = useUsualTimesWrites(community.id, async () => {
    setUnavailable(true);
    await onAccessDenied?.();
  });
  const changed = !sameUsualTimes(draft, saved);

  if (unavailable) return <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>;
  return (
    <>
      <BackLink><Link to="/c/$slug/profile" params={{ slug: community.slug }}>Back to Profile</Link></BackLink>
      <PageHeader eyebrow={community.name} title={usualTimesCopy.title}>{usualTimesCopy.summary}</PageHeader>
      <form className="panel form-stack" aria-busy={writes.pending} data-release-editing={changed || writes.pending || undefined} noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (writes.pending) return;
          writes.save(draft, (result) => { setSaved(result.slots); setDraft(result.slots); });
        }}>
        <UsualTimesGrid value={draft} onChange={setDraft} disabled={writes.pending} />
        <p className="hint">{usualTimesCopy.privacy}</p>
        {writes.error && <p role="alert" className="error">{writes.error}</p>}
        <div className="row"><Button type="submit" disabled={writes.pending}>Save times</Button></div>
      </form>
    </>
  );
}
