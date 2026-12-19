# Open your last community on launch

**Status:** complete

Approved on Dec 11, 2026; shipped in #99.

[Planning index](../plans.md) · [Community switcher](community-switcher.md) ·
[Communities Dashboard](communities-dashboard.md) ·
[Engineering principles](../engineering-principles.md)

## Goal

Opening Folkstead returns a member to the community they last opened, instead
of **Your Communities**. Members of one active community stop paying a tap on
every launch, and members of several keep one-tap access to the rest through
the [community switcher](community-switcher.md).

## Decisions

Approved by the user on Dec 11, 2026:

- Remember the last community the member opened, per account, on this device.
  A browser-stored value is enough; the server stores nothing new.
- A launch opens that community's Home. A launch is opening `/` (the installed
  app's start URL, and the Android app's first page) or signing in without a
  `next` destination. With nothing remembered, a launch opens **Your
  Communities** as before.
- Explicit `next` destinations, invitation links, and other deep links always
  win.
- If the remembered community is no longer available, because the membership
  ended, the community is gone, or the value belongs to another account, the
  launch opens **Your Communities** without an error and forgets the value.
- The header brand links to **Your Communities** (`/communities`) directly.
  Only a launch opens the last community, so the brand keeps its meaning.
  Since the [mobile redesign](mobile-redesign.md#slice-3-phone-bars-and-masthead),
  phones show no brand inside a community; the switcher opens Your Communities.

Design decisions made with the slice:

- The device keeps one record: the account's normalized email and the
  community's ID. The ID, not the slug, so the record identifies the community
  itself; the launch looks it up in the member's active memberships
  (`GET /api/me/communities`) and opens the slug it finds there.
- Opening any page inside a community records it once the community itself
  loads, even if the page within it is unavailable. A community that fails to
  load or is unavailable records nothing.
- Signing out forgets the record. A record for a different account is never
  applied and is forgotten when another account's launch reads it. An expired
  session keeps the record, which only the same account can use after signing
  in again.
- A signed-out launch opens **Sign in** without a `next` destination, so
  signing in completes the launch.
- If the membership list cannot load, the launch opens **Your Communities**,
  which shows its own retry, and keeps the record.
- Storage that is unavailable or holds an unreadable value behaves as if
  nothing were remembered.
- Entering the local demo as a persona counts as a sign-in without `next`.

## Reference

Virtue Crew has one crew and always opens it, so it has no equivalent choice.
Checked `client/src/main.tsx` at
[`59f08a4`](https://github.com/octadecimal/virtue-crew/tree/59f08a4f1139973cdc8a1db63acb170598594282)
for the community switcher; see
[Platform Header and Wayfinding](reference-findings.md#platform-header-and-wayfinding).

## Verification

- Unit: the launch destination for no record, a matching record, a record for
  another account, a community missing from the active memberships, and
  unreadable or unavailable storage; signing out forgets the record.
- Browser: a member opens a community, relaunches at `/`, and lands on its
  Home. After the membership is removed, the next launch lands on **Your
  Communities** without an unavailable page. After signing out and signing in
  as another member without `next`, that member lands on **Your
  Communities**, not the first member's community.
- If the membership list fails to load, the launch opens **Your Communities**
  and keeps the record.
- The header brand opens **Your Communities** from inside a community on wider
  screens. On phones the switcher does.
- A sign-in with `next` and an invitation link still open their destinations.

## Out of scope

Syncing the last community across devices, a setting to turn the behavior off,
and remembering a section inside the community.
