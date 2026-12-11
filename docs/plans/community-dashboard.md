# Community Dashboard

Status: Slice 1 merged in PR #34. Slice 2 merged in PR #TBD. Slices 3–4 remain proposed.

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

| Slice | Member outcome | Prerequisites |
| --- | --- | --- |
| [1. Home and Meetup Priorities](#slice-1--home-and-meetup-priorities) | Open a community, get oriented, see its next Meetup and proposals awaiting a reply, and jump to the full view | Existing Welcome, community shell, and Upcoming Meetup priorities |
| [2. Unread Announcements and Chat](#slice-2--unread-announcements-and-chat) | See which feeds have unread activity and resume the right feed | Slice 1 and the existing Announcements and Chat read positions |
| [3. Updates to Your Meetups](#slice-3--updates-to-your-meetups) | See relevant schedule changes and cancellations when opening Home | Slice 1 and [Meetup change notices](meetup-follow-ups.md#3-meetup-change-notices) |
| [4. Recent Community Activity](#slice-4--recent-community-activity) | Catch up on a short list of community updates with links back to the source | Slices 1–2 and a decision that the feed adds value beyond those summaries |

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

## Slice 1 — Home and Meetup Priorities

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

Surface the recipient-scoped change notices already available in Upcoming
Meetups. Link to the existing Meetup experience and use its audience, expiry,
and dismissal rules. Verify that a reschedule or cancellation appears only
for eligible recipients, and that dismissal and expiry agree across Home and
Meetups. Verify that a cancellation remains discoverable after the Meetup
leaves the upcoming list. Use a single source of truth for notices.

## Slice 4 — Recent Community Activity

Consider a bounded, newest-first list of recent Announcements and Meetup
posts, with each entry linking to an authorized source. Decide the event
types, time window, and whether to include an Announcement excerpt during
slice review. Verify that removed items disappear, ordering is stable, and
members in a quiet community can still reach the source views. Attendance,
new-member activity, and Profile Date celebrations require separate product
and privacy decisions. Virtual joining controls, personal reminders, activity
ideas, and dashboard customization are outside this draft.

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
