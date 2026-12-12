# Communities Dashboard

Status: Slice 1 merged in PR #24. Slice 2 merged in PR #27. Slice 3 merged in PR #31.

[Planning index](../plans.md) · [Engineering principles](../engineering-principles.md) ·
[First community journey](first-community-journey.md) ·
[Meetup follow-ups](meetup-follow-ups.md) · [Community Chat](community-chat.md)

## Goal

Give signed-in members one place to see what is coming up and what needs their
attention across their communities. **Your Communities** remains the list for
browsing and opening communities. Add **Communities Dashboard** as a separate
signed-in destination, linked from **Your Communities**. The community list was
the default landing page until
[Open your last community on launch](last-community-on-launch.md), which opens
the member's last community instead when one is remembered.

Use the caller's active memberships as the initial meaning of “subscribed.”
Include communities where the caller is a member or owner under the same
eligibility rules. The first slice needs no additional follow settings.

## Slice order

| Slice | Member outcome | Prerequisites |
| --- | --- | --- |
| [1. Meetup overview](#slice-1--meetup-overview) | See upcoming Meetups and proposals that need a reply across communities | Existing community memberships and Meetup priorities |
| [2. Unread Announcements](#slice-2--unread-announcements) | See which communities have new Announcements and open the relevant feed | Dashboard Slice 1 and Community Chat Slice 1 |
| [3. Unread Community Chat](#slice-3--unread-community-chat) | See which communities have unread Chat activity and pick up where you left off | Dashboard Slice 2 and Community Chat Slice 1 |

Deliver and review one slice at a time. Meetups shipped first, followed by
Announcements. Slice 3 was approved for implementation after Slice 2 merged.

## Slice 1 — Meetup overview

**Upcoming Meetups** shows the next five confirmed Meetups across eligible
communities, ordered by soonest start, regardless of the member's RSVP.
**Needs Your Reply** shows the next five future proposals the member can still
answer. Use the same eligibility as the community's Meetup priorities, including
current proposal revision and the organizer exclusion. Use a stable tie-breaker
for equal start times.

Each item shows its title, community name, and start time in the member's local
time zone. Open the existing Meetup detail for the source community, where the
member can see joining details or reply. Keep full browsing in each community's
Meetups view. Keep results from different communities together in start order,
with up to five in each section.

Show a distinct empty state for a member with no communities, with a link to
**Your Communities**. For members with communities, show when a section has
nothing to display. Show a loading state while the dashboard is fetching.
If loading fails, show an inline retry and keep navigation to **Your
Communities** available.

### Data and access

- Add a dedicated signed-in route and a small dashboard read endpoint. Reuse
  the current session and active-membership rules. Derive the scope on the
  server from the caller's account and match each result to its source community.
- Keep Meetup eligibility in the Meetups feature. Select the bounded results
  across eligible communities before applying display limits. Fetch the overview
  in one request, with no request fan-out from the browser or dependency on
  individual Meetup pages being loaded.
- Return a typed summary with the title, start time, community label, and route
  identifiers. Keep joining URLs, addresses, attendance lists, and profile or
  milestone data out of the projection. Existing authorization checks apply
  when opening each destination.
- Revalidate on entry, return to the page, and explicit refresh. Remove content
  when fresh data shows access has changed. Clear dashboard data on sign-out
  and prevent an earlier session's pending response from populating the next
  session. Private dashboard responses must never enter a shared cache.

### Implementation and verification

Use the existing React router, NestJS feature boundaries, and shared Zod
contracts. Read the Meetup priorities slice before implementation. Establish
the endpoint and its authorization coverage first, then wire the authenticated
route, states, and source links.

- Verify a member of two communities sees authorized items together in start
  order, including items beyond the first page of a community's Meetup list.
  Verify the global limit, equal start times, and correct source links.
- Verify an eligible proposal disappears after the member replies and returns
  when a schedule revision requires a fresh reply. Verify the organizer's own
  proposals and past or cancelled Meetups stay out of both sections.
- Verify nonmembers, pending invitations, revoked memberships, and suspended
  accounts yield no dashboard content from unauthorized communities. Verify
  revocation after loading, direct-link authorization, and sign-out followed by
  signing in as a different member.
- Verify the distinction between no memberships, no items, and a failed load.
  Exercise retry, signed-out deep-link return, keyboard navigation, and a
  narrow viewport in the browser. Run the repository's lint, type check, test,
  build, and browser CI checks for implementation.

## Slice 2 — Unread Announcements

Add **Unread Announcements** to the dashboard after
[Community Chat Slice 1](community-chat.md#slice-1--community-chat-and-announcements)
ships. List communities with unread Announcements and link each one to its
Announcements feed. Show when the member is caught up and offer an inline
retry if the summary is unavailable.

Reuse the feed's membership-scoped read position and unread rules. Opening
or refreshing the dashboard leaves read positions alone. The destination
feed handles catch-up and rechecks membership access.

Verify that unread Announcements in two communities appear under their
respective names. Reading one feed updates only its entry on the next
dashboard refresh. Verify that opening the dashboard does not mark anything
read and that revoking membership removes that community's entry on refresh.

Virtue Crew's [unread summary](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L519-L554)
uses the member's read cursor and excludes their own posts and removed messages.
Its [Announcements link](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L443-L449)
opens normal feed catch-up. Folkstead carries those behaviors across active
memberships, showing only community names and feed links so the dashboard stays
scannable and message content remains in the authorized feed.

## Slice 3 — Unread Community Chat

Add **Unread Community Chat** as a separate section after reviewing the
Announcements slice. List communities with unread Community Chat and link
each one to its existing unread-resume flow. Reuse Slice 2's summary
presentation and failure states alongside Chat's own read positions and
access checks.

Verify that Chat and Announcements reflect their own unread state when a
member catches up in either feed. Verify that opening a community from the
dashboard resumes the correct feed, that dashboard visits leave Chat unread
state alone, and that revoked memberships and account changes clear affected
results.

Virtue Crew's [Chat summary](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L544-L552)
uses separate feed read positions and excludes the member's own posts and
removed messages. Its [Crew Chat link](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L444-L449)
opens the normal route and the [feed restores the unread divider](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L898-L908).
Folkstead checks active memberships across communities and displays only
community names and links to keep messages inside the authorized feed. On a
phone-width viewport, open a Chat link and check that the feed resumes at the
unread divider. Return to the dashboard and check that only the feed you read
has cleared.

## Out of scope

Direct messages, message previews, notifications, dashboard customization,
and a combined activity feed are outside these slices.
