import { Link } from "@tanstack/react-router";
import { canAdminister } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import type { MemberDirectory } from "#members/contracts";
import { Avatar, Chip, PageHeader } from "@folkstead/ui/controls";
import { MemberBadges, memberPhoto } from "#platform/web";

export function MembersPage({ community, directory }: { community: Community; directory: MemberDirectory }) {
  const count = directory.members.length;
  return <>
    <PageHeader eyebrow={community.name} title="Members">
      {count} {count === 1 ? "member" : "members"}. Shared profile details are visible only when a member chooses to share them.
    </PageHeader>
    <section className="panel">
      <ul className="member-list" aria-label="Members">
        {directory.members.map((member) => <li key={member.membershipId}>
          <Link to="/c/$slug/members/$membershipId" params={{ slug: community.slug, membershipId: member.membershipId }}>
            <Avatar name={member.displayName} photo={memberPhoto(community.id, member.membershipId, member.photoVersion)} />
            <span className="member-name">{member.displayName}{member.membershipId === directory.viewerMembershipId
              ? <span className="member-you"> (You)</span> : null}<MemberBadges badges={member.badges} /></span>
            {(member.owner || member.admin) && <Chip tone="accent">{member.owner ? "Owner" : "Admin"}</Chip>}
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
          </Link>
        </li>)}
      </ul>
      {count === 1 && <p className="hint">You’re the only member so far.{canAdminister(community.membership.role) && <> <Link
        to="/c/$slug/admin/members-and-invitations" params={{ slug: community.slug }}>Members &amp; Invitations</Link></>}</p>}
    </section>
  </>;
}
