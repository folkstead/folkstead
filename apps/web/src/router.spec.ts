import { expect, it } from "vitest";
import { router } from "./router";

it("registers every route under its id and path", () => {
  const routes = Object.values(router.routesById).map((route) => route.id + " " + route.fullPath).sort();
  // Each entry is "<route id> <full path>". The id records the parent chain, so a route moved under another parent fails here.
  expect(routes).toEqual([
    "/account-deletion /account-deletion",
    "/dev/inbox /dev/inbox",
    "/forgot-password /forgot-password",
    "/invitations/$token /invitations/$token",
    "/privacy /privacy",
    "/reset-password /reset-password",
    "/secure /",
    "/secure/ /",
    "/secure/account/details /account/details",
    "/secure/account/notifications /account/notifications",
    "/secure/account/setup /account/setup",
    "/secure/account/sign-in /account/sign-in",
    "/secure/account/usual-times /account/usual-times",
    "/secure/c/$slug /c/$slug",
    "/secure/c/$slug/about /c/$slug/about",
    "/secure/c/$slug/about/$pageId /c/$slug/about/$pageId",
    "/secure/c/$slug/admin /c/$slug/admin",
    "/secure/c/$slug/admin/ /c/$slug/admin/",
    "/secure/c/$slug/admin/activity-log /c/$slug/admin/activity-log",
    "/secure/c/$slug/admin/appearance /c/$slug/admin/appearance",
    "/secure/c/$slug/admin/automatic-posts /c/$slug/admin/automatic-posts",
    "/secure/c/$slug/admin/celebrations /c/$slug/admin/celebrations",
    "/secure/c/$slug/admin/community-details /c/$slug/admin/community-details",
    "/secure/c/$slug/admin/community-pages /c/$slug/admin/community-pages",
    "/secure/c/$slug/admin/features /c/$slug/admin/features",
    "/secure/c/$slug/admin/features/$featureId /c/$slug/admin/features/$featureId",
    "/secure/c/$slug/admin/help-questions /c/$slug/admin/help-questions",
    "/secure/c/$slug/admin/members-and-invitations /c/$slug/admin/members-and-invitations",
    "/secure/c/$slug/admin/navigation /c/$slug/admin/navigation",
    "/secure/c/$slug/admin/privacy-and-access /c/$slug/admin/privacy-and-access",
    "/secure/c/$slug/admin/profile-fields /c/$slug/admin/profile-fields",
    "/secure/c/$slug/admin/reports /c/$slug/admin/reports",
    "/secure/c/$slug/admin/reports/$reportId /c/$slug/admin/reports/$reportId",
    "/secure/c/$slug/chat /c/$slug/chat",
    "/secure/c/$slug/chat/announcements /c/$slug/chat/announcements",
    "/secure/c/$slug/chat/daily-tips /c/$slug/chat/daily-tips",
    "/secure/c/$slug/chat/messages /c/$slug/chat/messages",
    "/secure/c/$slug/chat/messages/$conversationId /c/$slug/chat/messages/$conversationId",
    "/secure/c/$slug/chat/messages/new /c/$slug/chat/messages/new",
    "/secure/c/$slug/chat/reports/mine /c/$slug/chat/reports/mine",
    "/secure/c/$slug/chat/search /c/$slug/chat/search",
    "/secure/c/$slug/conversations /c/$slug/conversations",
    "/secure/c/$slug/conversations/$threadId /c/$slug/conversations/$threadId",
    "/secure/c/$slug/help /c/$slug/help",
    "/secure/c/$slug/home /c/$slug/home",
    "/secure/c/$slug/invitations /c/$slug/invitations",
    "/secure/c/$slug/meetups /c/$slug/meetups",
    "/secure/c/$slug/meetups/$meetupId /c/$slug/meetups/$meetupId",
    "/secure/c/$slug/meetups/$meetupId/edit /c/$slug/meetups/$meetupId/edit",
    "/secure/c/$slug/meetups/ballots/$ballotId /c/$slug/meetups/ballots/$ballotId",
    "/secure/c/$slug/meetups/find-a-time /c/$slug/meetups/find-a-time",
    "/secure/c/$slug/meetups/ideas /c/$slug/meetups/ideas",
    "/secure/c/$slug/meetups/ideas/$ideaId /c/$slug/meetups/ideas/$ideaId",
    "/secure/c/$slug/meetups/ideas/new /c/$slug/meetups/ideas/new",
    "/secure/c/$slug/meetups/new /c/$slug/meetups/new",
    "/secure/c/$slug/meetups/quick-invites /c/$slug/meetups/quick-invites",
    "/secure/c/$slug/meetups/quick-invites/$inviteId /c/$slug/meetups/quick-invites/$inviteId",
    "/secure/c/$slug/meetups/quick-invites/$inviteId/edit /c/$slug/meetups/quick-invites/$inviteId/edit",
    "/secure/c/$slug/meetups/quick-invites/new /c/$slug/meetups/quick-invites/new",
    "/secure/c/$slug/meetups/series/$seriesId /c/$slug/meetups/series/$seriesId",
    "/secure/c/$slug/members /c/$slug/members",
    "/secure/c/$slug/members/$membershipId /c/$slug/members/$membershipId",
    "/secure/c/$slug/profile /c/$slug/profile",
    "/secure/c/$slug/profile/view /c/$slug/profile/view",
    "/secure/c/$slug/settings/profile-dates /c/$slug/settings/profile-dates",
    "/secure/c/$slug/setup /c/$slug/setup",
    "/secure/c/$slug/start /c/$slug/start",
    "/secure/c/$slug/welcome /c/$slug/welcome",
    "/secure/communities /communities",
    "/secure/communities/dashboard /communities/dashboard",
    "/secure/communities/new /communities/new",
    "/secure/help /help",
    "/secure/staff /staff",
    "/secure/staff/communities /staff/communities",
    "/secure/staff/communities/$communityId /staff/communities/$communityId",
    "/secure/staff/reports /staff/reports",
    "/secure/staff/reports/$reportId /staff/reports/$reportId",
    "/sign-in /sign-in",
    "/sign-up /sign-up",
    "/terms /terms",
    "__root__ /",
  ]);
});

it("keeps Help answer fragments in local sign-in destinations", () => {
  const { validateSearch } = router.routesById["/sign-in"].options;
  const next = (value: string) => typeof validateSearch === "function" ? validateSearch({ next: value }) : undefined;
  for (const path of ["/help", "/c/sunday-table/help"]) {
    const answer = path + "#how-do-i-change-my-profile";
    expect(next(path)).toEqual({ next: path });
    expect(next(answer)).toEqual({ next: answer });
    expect(next(path + "?redirect=//example.test")).toEqual({});
  }
  expect(next("//example.test/help#how-do-i-change-my-profile")).toEqual({});
});

it("retains a local About page address for sign-in", () => {
  const { validateSearch } = router.routesById["/sign-in"].options;
  const next = (value: string) => typeof validateSearch === "function" ? validateSearch({ next: value }) : undefined;
  const about = "/c/sunday-table/about";
  const page = about + "/9bb6996d-4b33-4b10-9b23-c3c068671240";
  expect(next(about)).toEqual({ next: about });
  expect(next(page)).toEqual({ next: page });
  expect(next(page + "?redirect=//example.test")).toEqual({});
  expect(next(about + "/bad-id")).toEqual({});
  expect(next("//example.test" + page)).toEqual({});
});

it("keeps a sign-in redirect to the Features pages, and drops one that is not a feature path", () => {
  const { validateSearch } = router.routesById["/sign-in"].options;
  const next = (value: string) => typeof validateSearch === "function" ? validateSearch({ next: value }) : undefined;
  expect(next("/c/sunday-table/admin/features")).toEqual({ next: "/c/sunday-table/admin/features" });
  expect(next("/c/sunday-table/admin/features/members-directory")).toEqual({ next: "/c/sunday-table/admin/features/members-directory" });
  expect(next("/c/sunday-table/admin/features/members-directory/extra")).toEqual({});
  expect(next("/c/sunday-table/admin/features/")).toEqual({});
});

it("keeps a sign-in redirect to the Staff Communities pages, and drops one that is not a community page", () => {
  const { validateSearch } = router.routesById["/sign-in"].options;
  const next = (value: string) => typeof validateSearch === "function" ? validateSearch({ next: value }) : undefined;
  const id = "635e6d96-edfa-417a-976d-5e7df718e19f";
  expect(next("/staff/communities")).toEqual({ next: "/staff/communities" });
  expect(next("/staff/communities/" + id)).toEqual({ next: "/staff/communities/" + id });
  expect(next("/staff/communities/not-an-id")).toEqual({});
  expect(next("/staff/communities/" + id + "/extra")).toEqual({});
});
