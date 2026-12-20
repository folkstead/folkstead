import type { ReactNode } from "react";
import { profileLinkDomain, profileLinkSchema } from "#profile-dates/contracts";
import type { SharedMemberProfile } from "#profile-dates/contracts";
import { MemberBadges, memberPhoto } from "#platform/web";
import { Avatar, Chip, EmptyState, PageActionButton, PageHeader } from "@folkstead/ui/controls";
import type { PageAction, PageBack } from "@folkstead/ui/page-title";
import { ProfileContactValue, ProfileDateLayout, ProfileDateValue } from "./member-profile-layout";

/** A stored link is shown only when it is still an acceptable `https` link, like a stored date. */
function ProfileLinkValue({ value }: { value: string }) {
  const link = profileLinkSchema.safeParse(value);
  if (!link.success || link.data !== value) return <span className="hint">Link unavailable</span>;
  return <a className="profile-link" href={value} target="_blank" rel="noopener noreferrer nofollow">{profileLinkDomain(value)}</a>;
}

/** One shared field's value, as the full profile and the Chat sender card both show it. */
export function ProfileFieldValue({ field }: { field: SharedMemberProfile["fields"][number] }) {
  return field.type === "choice"
    ? <ul className="choice-list">{field.choices.map((label) => <li key={label}><Chip>{label}</Chip></li>)}</ul>
    : field.type === "text" ? <span className="profile-text">{field.value}</span>
      : field.type === "link" ? <ProfileLinkValue value={field.value} />
        : <>
          {field.type === "date" ? <ProfileDateValue format={field.format} value={field.value} />
            : <ProfileContactValue type={field.type} value={field.value} />}
          {field.audience === "selected-members" && <> <Chip tone="accent">Shared with selected members</Chip></>}
        </>;
}

const monthYear = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export function SharedProfile({ profile, communityId, membershipId, communityName, back, actions, profileAction, children }: {
  profile: SharedMemberProfile;
  communityId: string;
  membershipId: string;
  communityName?: string;
  back?: PageBack | undefined;
  actions?: readonly PageAction[] | undefined;
  profileAction?: PageAction | undefined;
  /** Notices about this member, under their name. */
  children?: ReactNode;
}) {
  const dates = new Map(profile.fields.map((field) => [field.id, field]));
  const hasContent = profile.fields.length > 0 || !!profile.memberSince;
  const ownEmptyProfile = profile.isViewer && !hasContent;
  const preview = profile.isViewer && hasContent
    ? "This is what other members see." + (profile.fields.length ? " Dates you share with Selected Members appear only for the people you chose." : "")
    : undefined;
  const selective = profile.fields.some(({ audience }) => audience === "selected-members");
  return <>
    <PageHeader eyebrow={communityName} title={profile.displayName} back={back} actions={actions}
      lead={<span className="profile-portrait"><Avatar name={profile.displayName} size="lg" photo={memberPhoto(communityId, membershipId, profile.photoVersion)} /></span>}
      details={(profile.owner || profile.admin || profile.badges.length > 0) && <div className="row profile-badges">
        {(profile.owner || profile.admin) && <Chip tone="accent">{profile.owner ? "Owner" : "Admin"}</Chip>}
        <MemberBadges badges={profile.badges} />
      </div>}>
      {profile.memberSince ? <>
        <span className="meta block">Member since <time dateTime={profile.memberSince}>{monthYear.format(new Date(profile.memberSince))}</time></span>
        {preview}
      </> : preview}
    </PageHeader>
    {profileAction && !ownEmptyProfile && <div className="profile-actions row"><PageActionButton action={profileAction} /></div>}
    {children}
    {profile.fields.length > 0 ? <div className="profile-details stack">
      <div className="panel stack">
        <ProfileDateLayout layout={profile.layout} renderFields={(ids) => ids.length > 0 && (
          <dl className="profile-facts">
            {ids.map((id) => {
              const field = dates.get(id);
              return field && <div key={id}>
                <dt>{field.name}</dt>
                <dd><ProfileFieldValue field={field} /></dd>
              </div>;
            })}
          </dl>
        )} />
      </div>
      {selective && <p className="hint">{profile.displayName} chose who can see dates marked “Shared with selected members.”</p>}
    </div> : hasContent ? null : profile.isViewer
      ? <EmptyState title="Nothing shared with the community yet" action={profileAction && <PageActionButton action={profileAction} />}>
        Details you share with Community Members appear here. Dates you share with Selected Members appear only for the people you chose.
      </EmptyState>
      : <EmptyState title="Nothing shared with you yet">{profile.displayName} hasn’t shared any profile details with you.</EmptyState>}
  </>;
}
