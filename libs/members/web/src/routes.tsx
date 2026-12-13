import { Link, createRoute, notFound, useRouter } from "@tanstack/react-router";
import type { ComponentType } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { BackLink, Button } from "@folkstead/ui/controls";
import { memberDirectorySchema } from "#members/contracts";
import { OwnProfileRequiredPrompt, SharedProfile } from "#profile-dates/web";
import { sharedMemberProfileSchema } from "#profile-dates/contracts";
import { api, communityPath, routeResourceError } from "#platform/web";
import type { CommunityParent, OwnRouter } from "#platform/web";
import { MembersPage } from "./members-page";

/** What a member's profile shows beside another member's name: the app passes Chat's Message action, which Members does not know. */
export type MemberAction = ComponentType<{ community: Community; membershipId: string; navigate(url: string): void }>;

/** The community's Members directory and each member's profile, with the profile's action for another member passed in. */
export function membersRoutes(community: CommunityParent, { MessageAction }: { MessageAction: MemberAction }) {
  const members = createRoute({
    getParentRoute: () => community,
    path: "/members",
    // Off answers like a missing page, before any request for the list.
    beforeLoad: ({ context }) => {
      if (!hasFeature(context.community, "members-directory")) notFound({ throw: true });
    },
    loader: ({ context, abortController }) => api(
      communityPath(context.community.id) + "/members", memberDirectorySchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Members() {
      const current = members.useRouteContext<OwnRouter<typeof members>>().community;
      return <MembersPage community={current} directory={members.useLoaderData<OwnRouter<typeof members>>()} />;
    },
  });

  const memberProfile = createRoute({
    getParentRoute: () => community,
    path: "/members/$membershipId",
    loader: ({ context, params, abortController }) => api(
      communityPath(context.community.id) + "/members/" + encodeURIComponent(params.membershipId) + "/profile",
      sharedMemberProfileSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function MemberProfile() {
      const appRouter = useRouter<OwnRouter<typeof memberProfile>>();
      const current = memberProfile.useRouteContext<OwnRouter<typeof memberProfile>>().community;
      const { membershipId } = memberProfile.useParams<OwnRouter<typeof memberProfile>>();
      const profile = memberProfile.useLoaderData<OwnRouter<typeof memberProfile>>();
      return <>{hasFeature(current, "members-directory") && <BackLink><Link to="/c/$slug/members" params={{ slug: current.slug }}>Back to Members</Link></BackLink>}
        <OwnProfileRequiredPrompt community={current} isViewer={profile.isViewer} />
        <SharedProfile profile={profile} communityId={current.id} membershipId={membershipId} communityName={current.name} actions={profile.isViewer
          ? <Button asChild variant="secondary"><Link to="/c/$slug/profile" params={{ slug: current.slug }}>Edit Profile</Link></Button>
          : <MessageAction community={current} membershipId={membershipId} navigate={(url) => appRouter.history.push(url)} />} /></>;
    },
  });

  return [members, memberProfile] as const;
}
