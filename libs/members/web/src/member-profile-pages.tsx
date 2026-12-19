import { Link, useRouter } from "@tanstack/react-router";
import { useCallback, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { areaOn } from "@folkstead/contracts/areas";
import type { Community } from "@folkstead/contracts/community";
import { Button, InlineError, Notice } from "@folkstead/ui/controls";
import { PageAncestorsContext } from "@folkstead/ui/page-title";
import { memberBlockStatusSchema } from "#members/contracts";
import { sharedMemberProfileSchema } from "#profile-dates/contracts";
import type { SharedMemberProfile } from "#profile-dates/contracts";
import { OwnProfileRequiredPrompt, SharedProfile } from "#profile-dates/web";
import { accessDenied, api, communityPath, NoticeContext, routeResourceError, useAction } from "#platform/web";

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
  const router = useRouter();
  const setNotice = useContext(NoticeContext);
  const { pending, status, setStatus, run } = useAction();
  const [confirmingBlock, setConfirmingBlock] = useState(false);
  const blockTrigger = useRef<HTMLButtonElement>(null);
  const focusConfirm = useCallback((heading: HTMLHeadingElement | null) => heading?.focus(), []);
  const blockedByMe = profile.blockedByMe === true;
  const blockPath = communityPath(community.id) + "/members/" + encodeURIComponent(membershipId) + "/block";

  function applyBlock(blocked: boolean) {
    void run(async (isCurrent) => {
      try {
        await api(blockPath, memberBlockStatusSchema, { method: blocked ? "PUT" : "DELETE" });
        if (!isCurrent()) return;
        setConfirmingBlock(false);
        setNotice(blocked ? `Blocked ${profile.displayName}.` : `Unblocked ${profile.displayName}.`);
        await router.invalidate();
      } catch (error) {
        if (accessDenied(error)) await router.invalidate();
        throw error;
      }
    }, blocked ? "We couldn’t block this member. Please try again." : "We couldn’t unblock this member. Please try again.");
  }

  function cancelBlock() {
    setConfirmingBlock(false);
    setStatus({ message: "", fields: {} });
    blockTrigger.current?.focus();
  }

  const ancestors = areaOn(community.features, "members")
    ? [{ label: "Members", link: <Link to="/c/$slug/members" params={{ slug: community.slug }} /> }]
    : undefined;
  const memberActions = <div className="row">
    {action}
    {blockedByMe
      ? <Button type="button" variant="secondary" pending={pending} onClick={() => applyBlock(false)}>Unblock</Button>
      : <Button ref={blockTrigger} type="button" variant="quiet" disabled={pending} aria-expanded={confirmingBlock}
        onClick={() => { setConfirmingBlock((open) => !open); setStatus({ message: "", fields: {} }); }}>
        Block
      </Button>}
  </div>;

  return <PageAncestorsContext.Provider value={ancestors}>
    <OwnProfileRequiredPrompt community={community} isViewer={profile.isViewer} />
    {!profile.isViewer && blockedByMe && <Notice label="Blocked">
      <p>You blocked {profile.displayName} in {community.name}. Phone numbers, email addresses, and call availability stay hidden while blocked.</p>
    </Notice>}
    {!profile.isViewer && confirmingBlock && !blockedByMe && <Notice tone="danger">
      <div className="stack-tight">
        <h2 ref={focusConfirm} tabIndex={-1}>Block {profile.displayName} in {community.name}?</h2>
        <p>This stops direct messages between you, hides phone numbers and email addresses both ways, permanently withdraws Selected Members sharing between you, hides call availability, and ends any Meetup greeting. It applies only to {community.name}.</p>
        <div className="row">
          <Button type="button" variant="danger" pending={pending} onClick={() => applyBlock(true)}>Confirm block</Button>
          <Button type="button" variant="quiet" disabled={pending} onClick={cancelBlock}>Cancel</Button>
        </div>
      </div>
    </Notice>}
    {status.message && <InlineError>{status.message}</InlineError>}
    <SharedProfile profile={profile} communityId={community.id} membershipId={membershipId} communityName={community.name} actions={profile.isViewer
      ? <Button asChild variant="secondary"><Link to="/c/$slug/profile" params={{ slug: community.slug }}>Edit Profile</Link></Button>
      : memberActions} />
  </PageAncestorsContext.Provider>;
}
