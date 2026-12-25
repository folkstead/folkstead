import { createRoute, notFound, useRouter } from "@tanstack/react-router";
import type { ComponentType, ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import { areaOn } from "@folkstead/contracts/areas";
import type { PageAction } from "@folkstead/ui/page-title";
import { areaPages, onDemand } from "#platform/web";
import type { CommunityParent, OnDemand, OwnRouter, SecureParent } from "#platform/web";

const accountPages = onDemand(() => import("./account-details"));

/**
 * The name to prefill at Join or Create: only the preferred name the member asked to have suggested in Your Details.
 * A failed read leaves the name blank rather than holding up either page.
 */
export async function loadSuggestedName(signal: AbortSignal): Promise<string | undefined> {
  try {
    const { details } = await (await accountPages.load()).loadAccountDetails(signal);
    return details.displayName?.preference === "suggest" ? details.displayName.value : undefined;
  } catch {
    return undefined;
  }
}

export function accountDetailsRoute(secure: SecureParent) {
  const details = createRoute({
    getParentRoute: () => secure,
    path: "/account/details",
    loader: async ({ abortController }) => {
      const pages = await accountPages.load();
      const [fields, photo] = await Promise.all([pages.loadAccountDetails(abortController.signal), pages.loadAccountPhoto(abortController.signal)]);
      return { fields, photo };
    },
    component: function YourDetails() {
      const { AccountDetailsPage } = accountPages.loaded();
      const { session } = details.useRouteContext<OwnRouter<typeof details>>();
      const { fields, photo } = details.useLoaderData<OwnRouter<typeof details>>();
      return <AccountDetailsPage key={session.id} initial={fields} initialPhoto={photo} />;
    },
  });
  return details;
}

/** Draws the profile with an action for another member: the app passes Direct Messages' Message action, which Members does not know. */
export type MemberAction = ComponentType<{
  community: Community; membershipId: string; navigate(url: string): void;
  children: (action: PageAction | undefined, error: string | undefined) => ReactNode;
}>;

/** The directory, downloaded when a member first opens it. A community with the directory off never downloads it. */
export const membersPages = onDemand(() => import("./members-pages"));

/** A member's profile, downloaded when a member first opens one. It opens with the directory off too. */
export const memberProfilePages = onDemand(() => import("./member-profile-pages"));

/**
 * The community's Members directory and each member's profile, with the profile's action for another member passed in.
 * The action belongs to another feature: it is downloaded, and shown, only while `on` answers true for the community.
 */
export function membersRoutes(community: CommunityParent, { messageAction }: { messageAction: { on: (community: Community) => boolean; part: OnDemand<MemberAction> } }) {
  const members = createRoute({
    getParentRoute: () => community,
    path: "/members",
    // Off answers like a missing page, before any request for the list.
    beforeLoad: ({ context }) => {
      if (!areaOn(context.community.features, "members")) notFound({ throw: true });
    },
    loader: async ({ context, abortController }) =>
      (await areaPages(context.community, "members", membersPages)).loadMembers(context.community.id, abortController.signal),
    component: function Members() {
      const { MembersPage } = membersPages.loaded();
      const current = members.useRouteContext<OwnRouter<typeof members>>().community;
      return <MembersPage community={current} directory={members.useLoaderData<OwnRouter<typeof members>>()} />;
    },
  });

  const memberProfile = createRoute({
    getParentRoute: () => community,
    path: "/members/$membershipId",
    loader: async ({ context, params, abortController }) => {
      const [profile] = await Promise.all([
        memberProfilePages.load().then((pages) => pages.loadMemberProfile(context.community.id, params.membershipId, abortController.signal)),
        // The profile shows without the action when it cannot download.
        messageAction.on(context.community) ? messageAction.part.load().catch(() => undefined) : undefined,
      ]);
      return profile;
    },
    component: function MemberProfile() {
      const { MemberProfilePage } = memberProfilePages.loaded();
      const appRouter = useRouter<OwnRouter<typeof memberProfile>>();
      const current = memberProfile.useRouteContext<OwnRouter<typeof memberProfile>>().community;
      const { membershipId } = memberProfile.useParams<OwnRouter<typeof memberProfile>>();
      const profile = memberProfile.useLoaderData<OwnRouter<typeof memberProfile>>();
      const MessageAction = messageAction.on(current) ? messageAction.part.peek() : undefined;
      return <MemberProfilePage key={membershipId} community={current} membershipId={membershipId} profile={profile}
        withMessage={MessageAction && ((children) => <MessageAction community={current} membershipId={membershipId}
          navigate={(url) => appRouter.history.push(url)}>{children}</MessageAction>)} />;
    },
  });

  const ownProfileView = createRoute({
    getParentRoute: () => community,
    path: "/profile/view",
    loader: async ({ context, abortController }) =>
      (await memberProfilePages.load()).loadOwnProfileView(context.community.id, abortController.signal),
    component: function OwnProfileView() {
      const { MemberProfilePage } = memberProfilePages.loaded();
      const current = ownProfileView.useRouteContext<OwnRouter<typeof ownProfileView>>().community;
      const { membershipId, profile } = ownProfileView.useLoaderData<OwnRouter<typeof ownProfileView>>();
      return <MemberProfilePage key={membershipId} community={current} membershipId={membershipId} profile={profile} profileTab />;
    },
  });

  return [members, memberProfile, ownProfileView] as const;
}
