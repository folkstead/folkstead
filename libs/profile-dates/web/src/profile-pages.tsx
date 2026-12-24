import type { ReactNode } from "react";
import { memberSharingSchema } from "@folkstead/contracts/community";
import type { Community, MemberSharing } from "@folkstead/contracts/community";
import { SectionHeading } from "@folkstead/ui/controls";
import { selfProfileDatesSchema } from "#profile-dates/contracts";
import { api, communityPath, PrivacySetting } from "#platform/web";

/*
 * The member's own Profile page and what its route loads, downloaded when a member first opens Profile. The route in
 * `routes.tsx` stays in the app's first download and reaches these only through `profilePages`.
 */

export { ProfileDateEditor } from "./profile-date-editor";
export { ProfilePhotoEditor } from "./profile-photo-editor";

const sharingPath = (communityId: string) => communityPath(communityId) + "/member-since-sharing/me";

export function ProfilePrivacy({ community, initial, onAccessDenied, children }: {
  community: Community;
  initial: MemberSharing;
  onAccessDenied: () => void | Promise<void>;
  children: ReactNode;
}) {
  return <section id="privacy" className="panel stack">
    <SectionHeading><h2>Privacy</h2></SectionHeading>
    <p className="hint">Each setting saves immediately in {community.name}.</p>
    <PrivacySetting path={sharingPath(community.id)} name="showMemberSince" initial={initial} onAccessDenied={onAccessDenied}
      label="Show when I joined this community"
      hint={`Members of ${community.name} can see the month and year you joined on your profile.`}
      confirmation={(shown) => shown ? "Your profile shows when you joined." : "Your join date is hidden on your profile."} />
    {children}
  </section>;
}

/** The member's own profile. */
export function loadOwnProfileDetails(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/profile-dates/me", selfProfileDatesSchema, { signal, cache: "no-store" });
}

export function loadOwnProfile(communityId: string, signal: AbortSignal) {
  return Promise.all([
    loadOwnProfileDetails(communityId, signal),
    api(sharingPath(communityId), memberSharingSchema, { signal, cache: "no-store" }),
  ]);
}
