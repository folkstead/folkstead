import { Link } from "@tanstack/react-router";
import type { Community } from "../../../../libs/contracts/src/community";
import type { MemberDirectory } from "../../../../libs/contracts/src/members";
import { CommunityMark } from "./communities";
import { PageHeader } from "../../../../libs/ui/src/controls";

export function MembersPage({ community, directory }: { community: Community; directory: MemberDirectory }) {
  return <>
    <PageHeader title="Members">{directory.members.length} {directory.members.length === 1 ? "member" : "members"} in {community.name}. Shared profile details are visible only when a member chooses to share them.</PageHeader>
    <section className="panel">
      <ul className="community-list" aria-label="Members">
        {directory.members.map((member) => <li className="row community-card" key={member.membershipId}>
          <CommunityMark name={member.displayName} />
          <Link to="/c/$slug/members/$membershipId" params={{ slug: community.slug, membershipId: member.membershipId }}>
            {member.displayName}{member.membershipId === directory.viewerMembershipId ? " (You)" : ""}
          </Link>
        </li>)}
      </ul>
    </section>
  </>;
}
