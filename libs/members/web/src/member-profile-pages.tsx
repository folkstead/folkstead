import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { areaOn } from "@folkstead/contracts/areas";
import type { Community } from "@folkstead/contracts/community";
import { Button } from "@folkstead/ui/controls";
import { PageAncestorsContext } from "@folkstead/ui/page-title";
import { sharedMemberProfileSchema } from "#profile-dates/contracts";
import type { SharedMemberProfile } from "#profile-dates/contracts";
import { OwnProfileRequiredPrompt, SharedProfile } from "#profile-dates/web";
import { api, communityPath, routeResourceError } from "#platform/web";

/*
 * A member's profile page and what its route loads, downloaded when a member first opens a profile. It opens from the
 * directory, Chat, and Meetups, so it is downloaded apart from the directory, which may be off.
 */

export function loadMemberProfile(communityId: string, membershipId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/members/" + encodeURIComponent(membershipId) + "/profile", sharedMemberProfileSchema, { signal })
    .catch(routeResourceError);
}

/** Another member's profile shows `action` beside their name; the viewer's own shows Edit Profile instead. */
export function MemberProfilePage({ community, membershipId, profile, action }: {
  community: Community;
  membershipId: string;
  profile: SharedMemberProfile;
  action: ReactNode;
}) {
  const ancestors = areaOn(community.features, "members")
    ? [{ label: "Members", link: <Link to="/c/$slug/members" params={{ slug: community.slug }} /> }]
    : undefined;
  return <PageAncestorsContext.Provider value={ancestors}>
    <OwnProfileRequiredPrompt community={community} isViewer={profile.isViewer} />
    <SharedProfile profile={profile} communityId={community.id} membershipId={membershipId} communityName={community.name} actions={profile.isViewer
      ? <Button asChild variant="secondary"><Link to="/c/$slug/profile" params={{ slug: community.slug }}>Edit Profile</Link></Button>
      : action} />
  </PageAncestorsContext.Provider>;
}
