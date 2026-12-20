import { Link, useRouter } from "@tanstack/react-router";
import { useCallback, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { areaOn } from "@folkstead/contracts/areas";
import type { Community } from "@folkstead/contracts/community";
import type { PageAction } from "@folkstead/ui/page-title";
import { Button, InlineError, Notice } from "@folkstead/ui/controls";
import { PageAncestorsContext } from "@folkstead/ui/page-title";
import { memberBlockStatusSchema } from "#members/contracts";
import { ownProfileViewSchema, sharedMemberProfileSchema } from "#profile-dates/contracts";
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

export function loadOwnProfileView(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/profile-view", ownProfileViewSchema, { signal, cache: "no-store" })
    .catch(routeResourceError);
}

/** Another member's profile offers the action `withMessage` gives it; the viewer's own offers Edit Profile instead. */
export function MemberProfilePage({ community, membershipId, profile, profileTab = false, withMessage }: {
  community: Community;
  membershipId: string;
  profile: SharedMemberProfile;
  /** The Profile tab is a main destination, so it keeps the place bar. */
  profileTab?: boolean;
  withMessage?: ((children: (action: PageAction | undefined, error: string | undefined) => ReactNode) => ReactNode) | undefined;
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

  const ancestors = !profileTab && areaOn(community.features, "members")
    ? [{ label: "Members", link: <Link to="/c/$slug/members" params={{ slug: community.slug }} /> }]
    : undefined;
  // Without the directory there is no Members page to go back to.
  const back = profileTab || ancestors ? undefined : { label: "Home", link: <Link to="/c/$slug/home" params={{ slug: community.slug }} /> };
  const blockAction: PageAction = blockedByMe
    ? { label: "Unblock", icon: "block", inMenu: true, pending, onSelect: () => applyBlock(false) }
    : {
      label: "Block", icon: "block", variant: "quiet", inMenu: true, disabled: pending, expanded: confirmingBlock, controlRef: blockTrigger,
      onSelect: () => {
        setConfirmingBlock((open) => !open);
        setStatus({ message: "", fields: {} });
      },
    };
  const editAction: PageAction = { label: "Edit Profile", icon: "pencil", link: <Link to="/c/$slug/profile" params={{ slug: community.slug }} /> };

  const page = (message?: PageAction, messageError?: string) => <PageAncestorsContext.Provider value={ancestors}>
    <SharedProfile profile={profile} communityId={community.id} membershipId={membershipId} communityName={community.name} back={back}
      profileAction={profile.isViewer ? editAction : message} actions={profile.isViewer ? undefined : [blockAction]}>
      <div className="stack profile-notices">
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
        <InlineError>{messageError}</InlineError>
        {status.message && <InlineError>{status.message}</InlineError>}
      </div>
    </SharedProfile>
  </PageAncestorsContext.Provider>;

  return withMessage && !profile.isViewer ? withMessage(page) : page();
}
