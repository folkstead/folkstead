import type { SharedMemberProfile } from "../../../../../libs/contracts/src/profile-dates";

import { ProfileDateLayout, ProfileDateValue } from "./member-profile-layout";
import { PageHeader } from "../../../../../libs/ui/src/controls";

export function SharedProfile({ profile }: { profile: SharedMemberProfile }) {
  const dates = new Map(profile.fields.map((field) => [field.id, field]));
  return <>
    <PageHeader title={profile.displayName} />
    {profile.fields.length > 0 ? <div className="stack">
      <ProfileDateLayout layout={profile.layout} renderFields={(ids) => ids.length > 0 && (
        <dl className="stack">
          {ids.map((id) => {
            const field = dates.get(id);
            return field && <div className="stack-tight" key={id}>
              <dt className="reading-text font-semibold">{field.name}</dt>
              <dd><ProfileDateValue format={field.format} value={field.value} /></dd>
            </div>;
          })}
        </dl>
      )} />
    </div> : <p className="hint">No Profile Dates are shared with this community.</p>}
  </>;
}
