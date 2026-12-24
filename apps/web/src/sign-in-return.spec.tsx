import { describe, expect, it, vi } from "vitest";
import { container, visitAnother } from "./journey-harness";
import { router } from "./router";

/*
 * Characterises where the sign-in page may send a member back to, and which query survives when a session expires on
 * a page. The tables were written against the hand-kept lists, and must keep passing unchanged when those lists come
 * from the areas.
 */

const id = "0922a235-86a7-4b9f-8b69-bbd81dc6b17d";
const other = "6f1e9d5c-3b7a-4c8e-9a2d-1b4f7c0e8a35";
const c = "/c/sunday-table";

function validated(value: unknown) {
  const { validateSearch } = router.routesById["/sign-in"].options;
  return typeof validateSearch === "function" ? validateSearch({ next: value }) : undefined;
}

const accepted: readonly string[] = [
  // Core
  "/communities", "/communities/new", "/communities/dashboard", "/invitations/abc-DEF_123",
  c + "/home", c + "/welcome", c + "/invitations", "/account/setup", "/account/notifications", c + "/setup",
  // Staff and admin reports
  "/staff/reports", "/staff/reports/" + id, "/staff/communities", "/staff/communities/" + id, c + "/admin/reports", c + "/admin/reports/" + id, c + "/chat/reports/mine",
  // Admin
  c + "/admin", c + "/admin/community-details", c + "/admin/appearance", c + "/admin/features", c + "/admin/features/members-directory", c + "/admin/navigation",
  c + "/admin/automatic-posts", c + "/admin/privacy-and-access", c + "/admin/members-and-invitations", c + "/admin/profile-fields",
  // Profile, members, discussions
  c + "/profile", c + "/profile/view", c + "/settings/profile-dates", c + "/members", c + "/members/" + id, c + "/conversations", c + "/conversations/" + id,
  c + "/conversations/not-an-id",
  // Chat
  c + "/chat", c + "/chat/announcements", c + "/chat?message=" + id, c + "/chat/announcements?message=" + id,
  c + "/chat?message=" + id.toUpperCase(),
  c + "/chat/messages", c + "/chat/messages/new", c + "/chat/messages/" + id, c + "/chat/messages/" + id + "?message=" + other,
  c + "/chat/search", c + "/chat/search?q=hello", c + "/chat/search?q=hello%20world", c + "/chat/search?q=hello+world", c + "/chat/search?q=" + "a".repeat(200),
  // Meetups
  c + "/meetups", c + "/meetups?view=upcoming", c + "/meetups?view=past", c + "/meetups/new", c + "/meetups/new?from=" + id,
  c + "/meetups/" + id, c + "/meetups/" + id + "/edit", c + "/meetups/find-a-time", c + "/meetups/ballots", c + "/meetups/new/edit",
  c + "/meetups/ballots/" + id,
  // Other slugs
  "/c/a-b_c1/home",
];

const rejected: readonly string[] = [
  // Not a destination
  "", "/", "home", "https://example.test/c/sunday-table/home", "//example.test/c/sunday-table/home", "javascript:alert(1)", "/sign-in", "/dev/inbox",
  // Core near-misses
  "/communities/", "/communities/other", "/communities/new/", "/communities?x=1", "/invitations", "/invitations/", "/invitations/a/b", "/invitations/a?x=1",
  c, c + "/", c + "/unknown", c + "/home/", c + "/home?x=1", c + "/home#top", c + "/welcome/", c + "/invitations/x", "/account/setup/", "/account/setup?x=1", c + "/setup/", c + "/setup/x",
  "/c/bad.slug/home", "/c/bad slug/home", "/c//home", "/c/home",
  // Reports
  "/staff", "/staff/communities/", "/staff/communities/not-an-id", "/staff/communities/" + id + "/x", "/staff/communities/" + id + "/", "/staff/communities?x=1", "/staff/reports/", "/staff/reports/not-an-id", "/staff/reports/" + id + "/x", "/staff/other",
  c + "/admin/reports/", c + "/admin/reports/not-an-id", c + "/admin/reports/" + id + "/x",
  c + "/chat/reports", c + "/chat/reports/", c + "/chat/reports/mine/x", c + "/chat/reports/other",
  // Admin near-misses
  c + "/admin/", c + "/admin/other", c + "/admin/appearance/", c + "/admin/appearance/x", c + "/admin/features/", c + "/admin/features/a/b",
  c + "/admin/features?x=1", c + "/admin/navigation/", c + "/admin/navigation/x", c + "/admin?x=1",
  // Profile, members, discussions near-misses
  c + "/profile/", c + "/profile/x", c + "/settings", c + "/settings/", c + "/settings/profile-dates/", c + "/settings/other",
  c + "/profile/view/", c + "/profile/view/" + id, c + "/profile/view?membershipId=" + id,
  c + "/members/", c + "/members/a/b", c + "/conversations/", c + "/conversations/a/b", c + "/conversations?x=1",
  // Chat near-misses
  c + "/chat/", c + "/chat/announcements/", c + "/chat/announcements/x", c + "/chat?x=1", c + "/chat?message=", c + "/chat?message=nope",
  c + "/chat?message=deadbeef", c + "/chat?message=" + id + "&x=1", c + "/chat/announcements?message=nope",
  c + "/chat/messages/", c + "/chat/messages?message=" + id, c + "/chat/messages/not-an-id", c + "/chat/messages/new?message=" + id,
  c + "/chat/messages/" + id + "/x", c + "/chat/messages/" + id + "?message=nope", c + "/chat/messages/" + id + "?message=" + other + "&x=1",
  c + "/chat/search/", c + "/chat/search?q=", c + "/chat/search?q=%20", c + "/chat/search?q=a&b=1", c + "/chat/search?x=1",
  c + "/chat/search?q=" + "a".repeat(201), c + "/chat/search?q=a#b", c + "/chat/search/x",
  // Meetups near-misses
  c + "/meetups/", c + "/meetups?view=other", c + "/meetups?view=", c + "/meetups?view=past&x=1", c + "/meetups?x=1",
  c + "/meetups/new?from=", c + "/meetups/new?from=not-an-id", c + "/meetups/new?from=" + id + "&x=1", c + "/meetups/new/",
  c + "/meetups/" + id + "/", c + "/meetups/" + id + "/edit/x", c + "/meetups/a/b", c + "/meetups/" + id + "?view=past",
  c + "/meetups/ballots/", c + "/meetups/ballots/not-an-id", c + "/meetups/ballots/edit", c + "/meetups/ballots/new", c + "/meetups/ballots/" + id + "/x", c + "/meetups/ballots/" + id + "?x=1",
];

describe("the sign-in return destination", () => {
  it.each(accepted)("keeps %s", (next) => {
    expect(validated(next)).toEqual({ next });
  });

  it.each(rejected)("drops %s", (next) => {
    expect(validated(next)).toEqual({});
  });

  it.each([undefined, null, 5, ["/communities"], { next: "/communities" }])("drops a value that is not a string: %j", (next) => {
    expect(validated(next)).toEqual({});
  });
});

describe("the query kept when a session expires on a page", () => {
  const destination = () => new URL(container.querySelector('a[href^="/sign-up"]')?.getAttribute("href") ?? "", location.origin).searchParams.get("next");

  // Each row is the address visited signed out and the destination the sign-in page is given.
  const rows: readonly (readonly [visited: string, kept: string | null])[] = [
    ["/account/notifications", "/account/notifications"],
    [c + "/meetups", c + "/meetups"],
    [c + "/meetups?view=past", c + "/meetups?view=past"],
    [c + "/meetups?view=upcoming", c + "/meetups?view=upcoming"],
    [c + "/meetups?view=other", c + "/meetups"],
    [c + "/meetups?view=past&x=1", c + "/meetups?view=past"],
    [c + "/meetups/new", c + "/meetups/new"],
    [c + "/meetups/new?from=" + id, c + "/meetups/new?from=" + id],
    [c + "/meetups/new?from=not-an-id", c + "/meetups/new"],
    [c + "/meetups/new?view=past", c + "/meetups/new"],
    [c + "/meetups/" + id + "?view=past", c + "/meetups/" + id],
    [c + "/chat", c + "/chat"],
    [c + "/chat?message=" + id, c + "/chat?message=" + id],
    [c + "/chat?message=nope", c + "/chat"],
    [c + "/chat/announcements?message=" + id, c + "/chat/announcements?message=" + id],
    [c + "/chat/messages/" + id + "?message=" + other, c + "/chat/messages/" + id + "?message=" + other],
    [c + "/chat/messages/" + id + "?message=nope", c + "/chat/messages/" + id],
    [c + "/chat/messages/new?message=" + id, null],
    [c + "/chat/messages?message=" + id, c + "/chat/messages"],
    [c + "/chat/search", c + "/chat/search"],
    [c + "/chat/search?q=hello%20world", c + "/chat/search?q=hello%20world"],
    [c + "/chat/search?q=a+b", c + "/chat/search?q=a%20b"],
    [c + "/chat/search?q=%20", c + "/chat/search"],
    [c + "/chat/search?q=hello&cursor=x", c + "/chat/search?q=hello"],
    [c + "/home?message=" + id, c + "/home"],
    [c + "/conversations?view=past", c + "/conversations"],
    [c + "/profile/view?membershipId=" + id, c + "/profile/view"],
    [c + "/admin/reports/" + id, c + "/admin/reports/" + id],
    [c + "/chat/reports/mine", c + "/chat/reports/mine"],
  ];

  it.each(rows)("sends %s to sign-in as %s", async (visited, kept) => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))));
    await visitAnother(visited);
    expect(destination()).toBe(kept);
  });
});
