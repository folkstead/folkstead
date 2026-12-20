import { Link } from "@tanstack/react-router";
import { canAdminister } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import type { MemberDirectory } from "#members/contracts";
import { Avatar, ChevronIcon, Chip, PageHeader } from "@folkstead/ui/controls";
import { MemberBadges, memberPhoto } from "#platform/web";

export function MembersPage({ community, directory }: { community: Community; directory: MemberDirectory }) {
  const count = directory.members.length;
  return <>
    <PageHeader eyebrow={community.name} title="Members">
      {count} {count === 1 ? "member" : "members"}. Shared profile details are visible only when a member chooses to share them.
    </PageHeader>
    <section className="stack">
      <ul className="panel member-list" aria-label="Members">
        {directory.members.map((member) => <li key={member.membershipId}>
          <Link to="/c/$slug/members/$membershipId" params={{ slug: community.slug, membershipId: member.membershipId }}>
            <Avatar name={member.displayName} photo={memberPhoto(community.id, member.membershipId, member.photoVersion)} />
            <span className="member-name">{member.displayName}{member.membershipId === directory.viewerMembershipId
              ? <span className="hint"> (You)</span> : null}
              {(member.owner || member.admin || member.badges.length > 0) && <span className="member-row-badges">
                {(member.owner || member.admin) && <Chip tone="accent">{member.owner ? "Owner" : "Admin"}</Chip>}
                <MemberBadges badges={member.badges} />
              </span>}
            </span>
            <ChevronIcon />
          </Link>
        </li>)}
      </ul>
      {count === 1 && <p className="hint">You’re the only member so far.{canAdminister(community.membership.role) && <> <Link
        to="/c/$slug/admin/members-and-invitations" params={{ slug: community.slug }}>Members &amp; Invitations</Link></>}</p>}
    </section>
  </>;
}
