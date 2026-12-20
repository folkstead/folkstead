# Community switcher

**Status:** complete

Approved on Dec 11, 2026; shipped in #90.

[Planning index](../plans.md) · [Engineering principles](../engineering-principles.md) ·
[Communities Dashboard](communities-dashboard.md) · [Visual foundation](visual-foundation.md) ·
[Reference findings](reference-findings.md)

## Goal

Let a member move between their communities from any signed-in page in two
taps, on desktop and phone, without first returning to **Your Communities**.

Before this slice, switching meant opening **Your Communities** and choosing a
card. On a phone the link sat inside the account menu, so a switch took three
taps and a page load.

## Decisions

Confirmed by the user on Dec 11, 2026:

- A switcher in the header. Inside a community, the community's mark and name
  are the button. On platform pages the button reads **Communities**.
- The same control at every width: a menu under the header on desktop and a
  bottom sheet on a phone. The sheet's first form, which closed like the menu, is
  superseded by the [mobile redesign](mobile-redesign.md#slice-4-sheets-tray-and-tab-bar):
  it is now the shared `Sheet`, with a Close button and the page behind it inert.
- Switching keeps the member in the same section (Chat to Chat). It opens the
  top of that section, never a specific Meetup, discussion, or member, because
  those belong to one community. Home is the fallback when the section has no
  equivalent, such as Admin in a community the member does not own.
- Unread counts per community are part of the first version.

Design decisions made with the slice:

- The switcher lists the member's own active memberships, then **Communities
  Dashboard**, **Your Communities**, and **Create a community**. It replaces
  the header's **Your Communities** link, and those links leave the account
  menu, which keeps identity, Staff Reports, and Sign out.
- The count is unread Announcements plus unread Community Chat, using the same
  rules as each community's Home. It shows as a number, capped at 99+.
  [Mobile redesign Slice 10](mobile-redesign.md#slice-10-your-communities-and-switcher-details)
  supersedes the rows: each also says how many replies it needs, and
  **Communities Dashboard** gives their sum.
- The list, counts, and community logos preload once after sign-in, so the
  first open on a phone shows the finished sheet instead of skeleton rows,
  late badges, and logos popping in. Each open refreshes them in the background
  while showing the previous list. A failed load offers an inline retry and
  keeps the links below the list usable.
- **Your Communities** remained the default landing page in this slice.
  [Open your last community on launch](last-community-on-launch.md) later
  changed launches to open the last community.
- The three platform links carry bare 20px muted line icons with no tile, at
  every width, so they do not compete with the community marks. The icon sits in
  a 28px slot so labels line up with the community names and icons with the marks.

## Data and access

- The list reuses `GET /api/me/communities`.
- The counts now come from `GET /api/me/communities/overview`, added by
  [Mobile redesign Slice 10](mobile-redesign.md#slice-10-your-communities-and-switcher-details)
  under the same access rules. It supersedes the route below, which stays for
  tabs that are still open.
- Add `GET /api/me/communities/unread`, which returns the slug and unread total
  for each of the caller's active memberships that has unread messages. The
  server derives the scope from the session. Counts reuse Chat's read
  positions, history floors, and the exclusion of the member's own and removed
  messages. Reading the counts leaves read positions alone.
- The response carries no message content, names, or other members' data. It
  is private and must not enter a shared cache.
- The switcher's data belongs to the signed-in account. Clear it when the
  account changes or signs out, and ignore a response from an earlier session.

## Reference

Virtue Crew has one crew, so it has no community switcher. Checked
`client/src/main.tsx` and `client/src/ui.tsx` at
[`59f08a4`](https://github.com/octadecimal/virtue-crew/tree/59f08a4f1139973cdc8a1db63acb170598594282);
see [Platform Header and Wayfinding](reference-findings.md#platform-header-and-wayfinding).
The switcher follows Folkstead's existing disclosure pattern used by the
account menu: a trigger button and a popover of ordinary links that closes on
navigation, an outside press, focus leaving, and Escape. On phones it uses the
shared `Sheet` instead, as More does.

Icons on the three links: Virtue Crew has no menu with icons. Its only icon and
label navigation is the phone tab bar
([`main.tsx#L436-L439`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L436-L439),
lucide-react, decorative `aria-hidden` icons beside visible text). Carried
forward: decorative line icons beside text. Intentional differences: Folkstead's
own hand-drawn icon set with no dependency, and icons at every width because
this is a menu, not a tab bar.

## Verification

- A member of several communities opens the switcher from Chat, chooses another
  community, and lands on that community's Chat. From Admin, choosing a
  community they do not own lands on its Home.
- Counts match each community's Home totals, exclude the member's own and
  removed messages, and respect history floors. A community with nothing unread
  shows no count.
- Nonmembers, revoked memberships, and other accounts' communities never appear
  in the list or the counts.
- Signing out and signing in as another member shows only the new member's
  communities.
- Keyboard: the button opens and closes the list, Escape returns focus to the
  button, and the current community is marked for assistive technology.
- Phone width: the button fits the one-row header with a long community name,
  the sheet opens above the bottom bar, and every row is at least 44px tall.

## Out of scope

A keyboard quick-switch shortcut, a
persistent rail of community icons, reordering or pinning communities, and
push notifications. Opening the last-used community on launch followed in
[its own slice](last-community-on-launch.md).

## Changelog on phones

The switcher takes the header space the version button used on phones, so the
account menu's version line opens the changelog at every width. The header
version button has since been removed at every width; the account menu is the
only way to open the changelog.
