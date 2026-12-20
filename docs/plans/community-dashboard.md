# Community Dashboard

**Status:** active

All four slices have shipped.

[Planning index](../plans.md) · [Communities Dashboard](communities-dashboard.md) ·
[First community journey](first-community-journey.md) ·
[Meetup follow-ups](meetup-follow-ups.md) · [Community Chat](community-chat.md) ·
[UI Style Guide](../ui-style-guide.md)

## Goal

Give members a **Home** inside each community. It should answer what is coming
up here, what needs a reply, and where to go next. **Your Communities** is the
platform landing page. **Communities Dashboard** remains the cross-community
overview for active memberships. Community Home uses the selected community and
the member's identity in that community.

## Slices

Start with Slice 1 and use a separate implementation thread for each slice.
Slices 2 and 3 can ship independently after Slice 1. Review Home in use before
choosing whether to build Slice 4.

## Virtue Crew reference

- Virtue Crew opens Home as its signed-in index and puts a featured Meetup and
  quick links near the top. It highlights an event the viewer plans to attend,
  with an invitation as a fallback. Folkstead would open Home within the
  selected community and feature that community's next confirmed Meetup
  regardless of RSVP. This reuses Folkstead's Upcoming rules and gives members
  who have yet to RSVP the same view of what's next.
  [Index route](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L115-L128) ·
  [Featured Meetup and quick links](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L185-L217) ·
  [Server selection](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/home.ts#L113-L144)
- Its Home puts items awaiting a reply near the member's plans, links unread
  Chat to the feed, and shows a separate section for personal Meetup updates.
  Folkstead can carry forward the links to source views and keep Announcement
  and Chat unread state distinct because each has its own read position.
  [For you](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L140-L168) ·
  [Meetup updates](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L218-L223)
- Its recent activity links to the original item and offers next steps when
  quiet. It puts personal priorities above recent activity on phones.
  Folkstead would preserve that reading order and start with fewer activity
  types because membership, attendance, and milestone visibility each need
  their own policy.
  [Activity view](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L224-L253) ·
  [Activity selection](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/home.ts#L24-L88)

[Mobile redesign, Slice 6](mobile-redesign.md#slice-6-community-home) supersedes
the order, Home's unread and change labels, the link to all changes in Meetups,
and the announcement excerpts in this plan. Home lets members answer the first
invitation and expand Meetup changes and Recent Activity in place.

## Slice 1 — Home and Meetup Priorities

- **Status:** merged in #34
- **Depends on:** existing Welcome, community shell, and Upcoming Meetup
  priorities

**Approved entry behavior.** Evolve Welcome into Home at `/c/:slug/home`.
Use Home in the existing desktop and phone navigation slot and open it from
community cards and after accepting an invitation. Redirect saved
`/c/:slug/welcome` links to Home through the same access check. Support returning
to Home after sign-in. Community creation continues to open Invitations for
the owner.

Carry forward the community name, purpose, guidelines, and the greeting with
the member's community display name. Keep Discussions and the owner-only
invitation action reachable. Show **Next Meetup** for the earliest future
confirmed Meetup and **Needs Your Reply** for up to three proposals the viewer
can still answer. Show title and local start time and open the same community's
Meetup detail to RSVP or get joining information. Keep a link to the full
Meetups view and a useful next step for a community with no upcoming Meetups.
Use the existing community navigation to reach Chat.

Reuse the Meetups service's priority rules, including current proposal revision
and organizer exclusion. Select from the full community scope before applying
limits and use stable ordering for equal start times. Use a member-scoped
summary with only the fields Home displays or needs to link to details. Keep
meeting URLs, addresses, attendance lists, and member profile data out of that
summary. Have the server resolve access from the signed-in account and target
community. Use the existing community shell and shared request feedback.

Home can render its community orientation and links while Meetup priorities
load or show an inline retry. Revalidate on entry and return from Meetup
details. A lost membership should take the user through the existing
unavailable-community flow. Clear private state on community or account
changes, ignore superseded responses, and keep private data out of shared caches.

### Design review

The approved desktop and phone design puts the community identity and greeting
first, followed by Next Meetup and Needs Your Reply. Purpose, guidelines, and
community actions sit alongside the Meetup sections on desktop and below them
on phones. In a quiet community, Home offers a direct link to propose a Meetup.
Use Folkstead's typography, theme tokens, and shared controls. In the browser,
check the reading order, touch targets, and that the last action scrolls clear of
the bottom navigation.

### Verification for Slice 1

- Open communities from Your Communities, invitation acceptance, and a saved
  Welcome URL. Check sign-in return, owner invitation access, and that the
  platform dashboard stays independently reachable. Verify that creating a
  community still opens Invitations.
- Seed two communities with distinct names, profiles, and Meetups. Check that
  switching communities during a slow request never renders the first
  community's content in the second. Check direct access for a nonmember,
  revoked membership, a suspended account, and sign-out followed by a
  different account.
- Check confirmed Meetup ordering and reply eligibility against Upcoming,
  including events beyond its first page, own proposals, cancellations, and
  revised proposals. Open a detail, reply, and return to see the proposal
  disappear. Clear the reply or revise the schedule and verify that the
  proposal returns when eligible. Check empty, loading, and retry states.
- At phone width, verify Home is labeled and current, links are keyboard
  reachable, the bottom bar clears the device safe area, and guidelines and
  the last action scroll clear of the bar. Check desktop navigation and owner
  versus member actions. Run lint, type checking, tests, build, and the
  browser journey and isolation suite for implementation.

## Slice 2 — Unread Announcements and Chat

- **Status:** merged in #48
- **Depends on:** Slice 1, the existing Announcements and Chat read positions

Home shows **Announcements & Chat** under Needs Your Reply: one row for
Announcements and one for Community Chat. Each row links to its feed in the
current community and shows a count with text such as "3 unread messages", or
"You’re caught up." Opening a feed uses its normal unread resume.

Home reads one member-scoped summary,
`GET /api/communities/:id/chat/unread`, which returns a count per feed and
nothing else. It uses each feed's membership-scoped read position and the
feed's own unread rule, so the member's posts and removed messages do not
count, and the number matches the feed. The request never changes a read
position. Message text stays in the feeds.

The summary loads on entry, on return to Home, and when the tab regains
focus, alongside the Meetup priorities. Each has its own inline retry, and
retrying one leaves the other in place. Both feed links stay available when
the summary fails. A denied summary rechecks community access through the
existing unavailable-community flow.

### Virtue Crew reference for Slice 2

Commit `59f08a4f1139973cdc8a1db63acb170598594282`.

- [For you](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L140-L168)
  groups the member's priorities in one panel, replies first, with an unread
  row that links to Chat. Home [refreshes on focus](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L118-L128).
- The [unread summary](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L519-L555)
  counts messages after the member's read cursor and leaves out their own
  posts and removed messages.
- The [unread badge](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L480-L504)
  shows 99+ above 99 and gives assistive technology a text label. The
  [feed opens at the unread divider](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L898-L908).

Folkstead carries forward the read-cursor rule, the link to the feed and its
unread resume, the capped count with a text label, the place under replies,
and the refresh on focus. It differs on purpose:

- Two rows, one per feed. Virtue Crew shows [one total](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L360-L362)
  for all conversations. Each Folkstead feed has its own read position, and
  reading one must clear only its own indicator.
- Both rows stay visible when caught up, so the feed links and the layout
  hold still.
- The summary returns counts only. Virtue Crew's also carries the last
  message text.
- Home reads a snapshot. Virtue Crew's Home listens to the chat stream.
- The summary is scoped to one community and the caller's membership there.

### Verification for Slice 2

- API: counts per feed; own posts and removed messages excluded; the feed's
  `unreadCount` agrees; read positions are identical before and after the
  request; one login in two communities gets independent results; suspended
  and revoked memberships, a foreign community, and an unknown community all
  return the same not-found response; signed-out and suspended accounts are
  rejected.
- Browser, at phone width: visiting and reloading Home leaves both read
  positions unchanged; reading one feed clears only its row on return;
  activity in another community changes neither row; a failed summary shows
  its retry while Next Meetup and Needs Your Reply keep working, and the
  retry does not reload them; a suspended membership loses Home while the
  other community's Home still works.
- Check the reading order on a phone (Next Meetup, Needs Your Reply,
  Announcements & Chat, then purpose and guidelines), 44px rows, no
  horizontal scrolling at 320px, and that the last action clears the bottom
  navigation. Review light and dark, and each community palette.

## Slice 3 — Updates to Your Meetups

- **Status:** merged in #49
- **Depends on:** Slice 1, [Meetup change
  notices](meetup-follow-ups.md#3-meetup-change-notices)

Home shows **Updates to Your Meetups** under Next Meetup when the member has
[Meetup change notices](meetup-follow-ups.md#3-meetup-change-notices). Each
update is the same card Upcoming Meetups shows: the kind of change, the title
as a link to the Meetup, the previous and current time with zone and length,
whether a new RSVP is needed, and a dismiss control. Home shows the newest
three and links to Meetups for the rest.

Home has no notice rules of its own. The Meetup summary Home already loads,
`GET /api/communities/:id/meetups/priorities`, returns the notices from the
query Upcoming uses, so the audience, the 30-day expiry, and dismissal are the
same on both. Dismissing on either surface sends the same request and removes
the update from both. After a dismissal Home re-reads its summary without
hiding the page. The summary's existing loading state and retry cover updates.

A cancelled Meetup leaves Next Meetup and Needs Your Reply at once and leaves
Upcoming when its time passes. Its update stays on Home and on Upcoming until
the member dismisses it or it expires, and its link opens the cancelled
Meetup.

The slice also gives the Meetups screens their aesthetics pass: a header
with the community eyebrow and the primary action, title-first cards with a
status chip, one featured Next Confirmed Meetup, grouped sections, detail
actions in rows with a `danger` Cancel, equal response cells, an RSVP selected
state, and a form grouped into When and Where. `Chip` gains tones and `Notice`
is new in `libs/ui`.

### Virtue Crew reference for Slice 3

Commit `59f08a4f1139973cdc8a1db63acb170598594282`.

- [Updates to your meetups](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L219-L223)
  appears on Home only when there is something to show, under the featured
  Meetup. Each [row](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L50-L67)
  names the kind of change and links to the Meetup.
- The server lists the [newest three changes the member is a recipient of](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/home.ts#L140-L142)
  and keeps a [cancellation's title](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/home.ts#L16-L22)
  after the Meetup is gone.
- [Recipients are recorded with the change](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/home-meetup-changes.ts#L5-L25),
  before a reschedule clears replies, and changes are kept for 30 days.
- Meetups screens: the [list header](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L306-L317),
  the [featured next Meetup](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L387-L411),
  [title-first rows](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L496-L545),
  [detail facts](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L1076-L1081),
  [response cells](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L1128-L1150),
  [grouped manage actions](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L1170-L1212), and
  [RSVP options](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L1509-L1584).

Folkstead carries forward the section that appears only when needed, its place
under the featured Meetup, the newest three, the link to the source, recipients
fixed at the time of the change, the 30-day window, a cancellation that
outlives the Meetup's place in the member's plans, and the Meetups screen
patterns above. It differs on purpose:

- Home and Meetups read one set of notices. Virtue Crew keeps a separate
  Home change log.
- Recipients are members who replied Yes or Maybe. Virtue Crew uses the
  organizer and Yes replies.
- Only schedule, place, participation, and cancellation changes produce an
  update. Virtue Crew also lists confirmations.
- A member can dismiss an update. Virtue Crew's only age out.
- The update shows the previous and current time and whether to RSVP again.
  Virtue Crew shows one generic line.
- A cancellation links to the cancelled Meetup, which Folkstead keeps.
- Updates are scoped to one community and the caller's membership there, and
  Home reads a snapshot instead of listening to events.
- RSVP first kept a radio group with an explicit save. The
  [mobile redesign](mobile-redesign.md) Slice 5 replaced it with answers that
  save in one tap, as Virtue Crew's do, and a hybrid Meetup asks how the member
  will join. Cancel keeps the Meetup as a cancelled
  record instead of deleting it.

### Verification for Slice 3

- API: after every step, the summary's notices equal Upcoming's for the same
  member. A reschedule reaches Yes and Maybe replies only; a second change
  collapses into one notice; a dismissal with the current version removes it
  from both surfaces for that member only; a notice older than 30 days is gone
  from both; a cancellation remains after the Meetup's time has passed; one
  login in two communities gets independent results; suspended and revoked
  memberships, a foreign community, and an unknown community return the same
  not-found response; signed-out and suspended accounts are rejected.
- Browser, at phone width: a reschedule appears on Home for the member who
  replied and not for a member who declined, the organizer, or the same member
  in another community; replying again updates the card on both surfaces;
  dismissing on Home clears Meetups and dismissing on Meetups clears Home; a
  cancellation leaves Next Meetup, stays under Updates to Your Meetups, and
  opens the cancelled Meetup; a failed dismissal keeps the card with a retry.
- Check the reading order on a phone (Next Meetup, Updates to Your Meetups,
  Needs Your Reply, Announcements & Chat, then purpose and guidelines), 44px
  targets, no horizontal scrolling at 320px, and that the last action clears
  the bottom navigation. Review light and dark, and each community palette.

## Slice 4 — Recent Community Activity

- **Status:** merged in #381
- **Depends on:** Slice 1, Slice 2, community-admin/17
- **Merge:** on green
- **Parity:** H4

Home shows **Recent Activity** below the member's own priorities: up to 30
events from the last 30 days, newest first, each linking to its source. Chat
and Meetups each contribute through the optional `AreaSource.activity`, and
Core merges, sorts, and trims the list into Home's one response.

Rules:

- Chat adds announcements, with up to 160 characters of plain text, join
  notices, and Profile Date celebrations the member still consents to. Nothing
  from before the viewer's history floor shows, and removed posts disappear.
- Meetups adds new Meetups, open Quick Invites, open Activity Ideas, and one
  row per Meetup for members who said Yes to the current proposal and share
  their attendance. A hidden name is neither shown nor counted.
- A standing series shows once, at its first remaining date's creation, so
  dates added by the automatic refill are never news.
- Every type follows its feature switch. Blocks in either direction and
  inactive members remove a row for that viewer. A reply also needs no block
  between its member and the organizer.
- Quick Invites and replies store no creation time. They take the time of their
  post in Chat. Without one, an invite counts from 24 hours before it starts
  and a reply from the Meetup's creation, so a new reply to a Meetup created
  more than 30 days ago is left out while Attendance Notices is off. Both rows
  show the Meetup's or invite's start time.
- A quiet community shows links to the areas that are on. The section is
  absent when Meetups and Chat are both off.

Differs from Virtue Crew's [selection](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/server/src/home.ts#L24-L110)
and [view](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/client/src/home.tsx#L224-L253)
by leaving out generic "Meetup updated" rows, which
[Updates to Your Meetups](#slice-3--updates-to-your-meetups) covers for the
members affected, and by applying the community's switches and history setting
(decision 56).

## Confirmed Slice 1 decisions

- Home takes the Welcome slot, and saved Welcome links redirect to it.
- Next Meetup shows the earliest confirmed event in the community regardless of
  the viewer's RSVP. Needs Your Reply is specific to the viewing member.

## Confirmed Slice 2 decisions

- Home uses its own community-scoped summary with a count per feed. It does
  not call the Communities Dashboard endpoints, which list other communities.
- Announcements and Community Chat are separate rows with separate counts.
  Counts above 99 show as 99+.
- Unread indicators sit below Needs Your Reply, in the same panel.
- Home does not show an unread badge on the Chat navigation item.

## Confirmed Slice 3 decisions

- Home reads change notices through its Meetup summary, from the same query
  as Upcoming Meetups. There is no Home-specific audience, expiry, or
  dismissal.
- Updates sit under Next Meetup and above Needs Your Reply. Home shows three
  and links to Meetups for more.
- The organizer does not receive an update, including when an owner cancels
  the organizer's Meetup. Changing that is a Meetup notice decision.
- The section is called Updates to Your Meetups on Home and Meetup Changes on
  Meetups. Proposed status chips are neutral, and no success notice tone exists
  until something needs one.
