# Reference findings

**Status:** active

Confirmed product-reference direction and read-only observations; reference
architecture is not a Folkstead decision.

[Planning index](../plans.md)

## Meetups and Chat source inspection

Inspected clean Virtue Crew revision `ef20a8280720ab9c09b17b38593e82c41a4b7033`
for the [Meetups/Chat proposal](meetups-and-chat.md). These are client/server flow
and test-source observations, not a running-app or test-execution claim.

| Reference behavior and evidence | Folkstead treatment |
| --- | --- |
| `client/src/meetups.tsx:221`, `server/src/meetups.ts:772`: next confirmed meetup, unanswered proposals, upcoming/history; member-organized creation and availability suggestions | Retain member-organized propose/reply/confirm and clear list states; manual time selection first, availability matching later |
| `server/src/meetups.ts:260`, `:1361`, `:1499`: organizer/admin management; organizer-only confirmation; yes/maybe/no/clear against proposal revision; organizer does not RSVP | Use community membership roles; retain version checks and organizer ownership; no minimum response tally to confirm |
| `server/src/meetups.ts:1151`: current responses and sanitized attendee names respect attendance-sharing preference | Keep attendance names opt-in, scoped to the community; no platform profile disclosure |
| `server/src/meetup-series.ts:6`, `:36`, `:52`: weekly series, eight-week horizon, one/future changes, DST rules | Defer recurrence and series changes; explicit timezone validation still belongs in the first slice |
| `server/src/meetup-limits.ts:6`, `server/src/meetups.ts:1374`, `:1406`: in-person or virtual; Daily rooms and timed join credentials | Add confirmed hybrid requirement; use external URLs without provider integration, credentials or implied URL revocation |
| `server/src/meetups.ts:1200`, `:1233`, `:1271`: photos, welcome support, private feedback | Later individually scoped features; do not bundle with basic scheduling |
| `client/src/chat.tsx:362`, `server/src/chat.ts:41`, `:669`: Crew Chat, announcements, 1:1 DMs, chronological cursor-paged history; quoted replies rather than nested topics | Dedicated Chat feature; preserve existing titled Conversations and data separately |
| `client/src/chat.tsx:1575`, `server/src/chat.ts:751`: HTTP writes, stable send IDs, Socket.IO change notices and refetch | Retain retry safety and reconciliation; choose transport for Folkstead, not because reference uses it |
| `server/src/chat.ts:518`, `:641`, `client/src/chat.tsx:1155`: monotonic read position and visible/focused read marking | Community/membership-scoped unread tracking; do not claim recipient delivery/read receipts |
| `server/src/chat.ts:250`, `:254`, `:978`: own edits, soft-delete placeholders, admin public moderation, DM participants and blocking | Separate public community moderation from private DM access; preserve removed-message and quote behavior |
| `server/src/chat.ts:229`, `:730`, `:849`, `server/src/chat-polls.ts:15`: mentions, protected photos and referenced Meetup cards, polls | Defer until base Chat; every target and protected read needs community and conversation authorization |

No capacity/waitlist, arbitrary channel system, or group DM contract was found in
the inspected paths. Do not silently add them as reference requirements.

The reference session resolves one global member/admin; meetup queries and invitee
lists are global, public chat uses null participant IDs, and socket broadcasts are
not tenant-scoped (`server/src/auth.ts:194`, `meetups.ts:745`, `chat.ts:41`, `:417`).
Folkstead must scope queries, foreign keys, permissions, handles, attachments,
read positions, subscriptions and notices to the community and its memberships.
Copying those reference assumptions into shared SQLite would leak content or power.

Relevant tests inspected, not run: `server/test/api.test.cts` around lines 1934
(series), 5044 (virtual rooms), 5617 (RSVP), 5839 (management), 7647 (Chat retry/DM
privacy), 7714 (unread), 8137 (socket authorization), 8272 (polls), 8601 (moderation);
`server/test/meetup-series.test.cts` (DST/refill/rollback).

## Reference findings

The user confirmed that [Virtue Crew](https://github.com/octadecimal/virtue-crew)
is the reference for what a Folkstead community is, including **Meetups and Chat**,
alongside its UI and code patterns. This is a product direction, not only visual
inspiration. Inspect the relevant reference flows and implementation before
planning or building those features; document intentional differences required by
Folkstead's community isolation, independent profiles, and confirmed scope.
The first journey's conversation threads and replies are an initial slice, not
completion of the intended Chat experience. Meetups remain to be implemented.

Virtue Crew is one example community, not the application to modify or migrate.
Selective source inspection at reference revision `ab93078` found:

- `client/src/ui.tsx`: shared transient save confirmations with accessible status
  output and dismissal, including a timer paused on hover/focus.
- `client/src/profile.tsx`: separate date-visibility and celebration choices,
  with a preview explaining disclosures and persistence of past posts.
- `server/src/auth.ts`: single-community accounts and sessions, including
  purpose-specific profile fields and root-administration assumptions.
- `server/src/database.ts`: a shared SQLite connection with serialized work and
  application timers; this is not proof of a multi-community architecture.

Preserve the interaction principles: inline errors/retries/instructions, pending
indicators in stable controls, preserved labels/dimensions/content, and disabled
actions when fresh data is required. Do not copy the whole app, its data, secrets,
credentials, provider integrations, or purpose-specific assumptions.

## Approved first-journey visual direction

The user approved the Folkstead R1 mockup after reference inspection at Virtue Crew
revision `16c8215`. That inspection covered `client/src/styles.css`, `ui.tsx`,
`setup.tsx`, `home.tsx`, and the navigation in `main.tsx`. Carry forward the compact
system-font layout, labeled shared fields, restrained panels, and guided onboarding.
R1 adds community creation and a separate per-community display-name step; it is
not a reproduction of Virtue Crew's identity model. See the
[first journey plan](first-community-journey.md) for the approved flow and scope.

## Mobile Community Navigation

Virtue Crew places labeled primary destinations in a fixed bottom bar on phones,
marks the current destination, and reserves space for the bar and device safe
area. Folkstead carries those interaction patterns into its community shell.
[Navigation implementation](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L416)
· [Responsive styles](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/styles.css#L2067)

Home, Meetups, Chat, and [Discussions](discussions.md) fill the phone bar in
the default order. The first four eligible tabs get those slots, with the
rest under More. See [mobile follow-ups decision 2](mobile-follow-ups.md#decisions).
Owner invitations
are reached through Admin > Members & Invitations or the owner action on Home.
The legacy invitations route remains supported for existing links and redirects.
Links stay scoped to the current community. Desktop keeps its full community
navigation. The popover that More first opened is superseded by the
[mobile redesign](mobile-redesign.md#slice-4-sheets-tray-and-tab-bar): More now
opens a sheet.

Verify at phone width that the bar stays visible while scrolling, the last
content can scroll clear of it, and selecting a destination updates the current
state. Open More as an owner and as a member to check destination visibility.
Check that the bar clears the home indicator on an iPhone.

## Platform Header and Wayfinding

Pinned commit: `59f08a4f1139973cdc8a1db63acb170598594282`. Line ranges were
checked against that commit.

| Behavior | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| Skip link "Skip to content" | [`client/src/main.tsx#L404`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L404), [`client/src/styles.css#L137-L139`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/styles.css#L137-L139) | Same label, first focus stop, hidden until focused | Moves focus without changing the URL hash, because the router owns the URL |
| Focus `main` and scroll to top on every path change | [`client/src/main.tsx#L365-L368`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L365-L368) | The new page is always made known to assistive technology | Announce the title in a status region and move focus only when it was lost after a navigation the member started. Folkstead's tabs and More menu keep or return focus on purpose, and a journey covers it |
| One-row header of brand and navigation; Sign out lives on Profile | [`client/src/main.tsx#L405-L412`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L405-L412), [`client/src/profile.tsx#L254-L264`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L254-L264) | One row at every width | Folkstead has a platform level above communities, so account actions sit in an account menu in the header, not on a community Profile |
| Back link with an arrow, and a toolbar holding it | [`client/src/main.tsx#L545`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L545), [`client/src/styles.css#L172-L190`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/styles.css#L172-L190), [`client/src/meetups.tsx#L1067-L1068`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L1067-L1068) | Arrow, "Back to" plus destination | Chevron and a 44px target, drawn by `PageHeader`, with the refresh among the page's actions |
| `theme-color` meta | [`client/index.html#L6`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/index.html#L6) | Present | Follows the viewer's display mode at runtime |
| Save toast with a dismiss button, pause on hover and focus, 5 seconds | [`client/src/ui.tsx#L173-L195`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/ui.tsx#L173-L195) | A brief shared confirmation | No dismiss control and no interaction: Folkstead's toast sits above the phone bottom bar and must never take a tap |
| Document titles per page | Checked `client/src/main.tsx` and `client/index.html`; not found | None | New in Folkstead |
| Account menu | Checked `client/src/main.tsx` and `client/src/ui.tsx`; not found | None | New in Folkstead; follows the existing More and Debug disclosure pattern |
| Multi-community list and dashboard | Not applicable; Virtue Crew has one crew | None | Folkstead design |
| Community switcher | Not applicable; Virtue Crew has one crew. Checked `client/src/main.tsx` and `client/src/ui.tsx`; not found | None | New in Folkstead; follows the account and More disclosure pattern. See the [community switcher](community-switcher.md) |

Verify with the browser journeys for the account menu, skip link, page titles,
navigation announcement, and back links, and with the phone-width preview steps
in the pull request.

## Visual Foundation

Virtue Crew revision `129cfe1` informed the shared tokens, shell, navigation,
buttons, panels, and save toast. The commit-pinned line references, what was
carried forward, and the intentional differences are recorded in the
[visual foundation plan](visual-foundation.md#reference-record).

## Shared Visual Language

Checked the shared controls in Virtue Crew's
[`client/src/ui.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe1/client/src/ui.tsx)
at `129cfe1` for the [mobile redesign](mobile-redesign.md), Slice 1.

- **Carried forward:** up to two capital initials on an avatar without a photo, and a
  field's hint directly below its control.
- **Different on purpose:** initials come from the first and last words rather
  than the first two, and skip emoji and punctuation, so a middle name or a
  decoration never hides the surname. Folkstead's `Field` owns the error, with
  an icon and a thicker edge.
- **No equivalent found** in that file for section labels with a count and link,
  date tiles, or notices with a status label. These are Folkstead's own design.

## Community Home

[Virtue Crew Home](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/home.tsx#L195-L313)
puts the next meetup, pending replies, reminders, unread counts, and community
activity on the same page. Folkstead keeps those entry points within the active
community. The first invitation takes priority and can be answered in place.
Changes and recent activity expand on Home, and unread rows only show the feed
and its count. Activity lists announcement authors, bounded public excerpts,
and links to the feed.

At phone width, answer the first invitation, check that it stays through a
live update, then leave Home and return to see the next invitation. Expand
changes and Recent Activity and check that focus follows the revealed rows.
In a quiet community, check Next Meetup, Start Something, and About.

## Phone Bars and Masthead

Checked Virtue Crew's phone styles for its
[top bar and bottom tabs](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L2031-L2099)
at `129cfe1` for the [mobile redesign](mobile-redesign.md), Slice 3.

- **Carried forward:** a bar pinned to the top, a labeled bottom bar on phones, and
  scroll padding so anchors and focus land below the bar.
- **Different on purpose:** two bars instead of one. Folkstead has many
  communities, so main pages keep the switcher and account in reach, and it has
  deeper pages, so those give the bar to the way back, the title, and the
  page's actions. The bar shares the masthead's tint until the page scrolls.
- **No equivalent found** in those lines for a masthead, a title that appears in
  the bar, or a menu of page actions. These are Folkstead's own design.

Verify with the `sticky-header` journey and at 390px: open Meetups, then a
Meetup, scroll it, and go back.

## Quick Invites, Find a Time, Activity Ideas, and Series Dates

- [Virtue Crew’s Quick Invites](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/spontaneous.tsx#L136-L267) groups active invites and keeps the start separate from the location. Folkstead uses its dedicated Active and History views and puts creation in the tray. Post an invite, register interest as another member, then cancel it and open it from History.
- [Virtue Crew’s Activity Ideas](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/activity-ideas.tsx#L47-L120) separates open and closed ideas and puts the suggestion on a dedicated form. Folkstead uses its community masthead, one create tray, and an inline interest count. Suggest an idea, mark interest, and close it from the author’s view.
- [Virtue Crew’s Meetups and series](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L222-L353) links each series date separately. Folkstead groups its dates under agenda day headings and shows the viewer’s reply on the corresponding row. Review before and after times with full dates. The Meetups list, series pages, and [Help](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/help-content.tsx#L67-L95) have no equivalent to Folkstead’s time ballot. Compare full dates in the ballot, choose multiple rows, and save them together.

## Agenda Across Communities

Checked Virtue Crew's
[Meetups list](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L347-L365)
and its [day dividers on Home](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L226-L238)
for the [mobile redesign](mobile-redesign.md), Slice 9.

- **Carried forward:** a day label that says "Today" before a date, the time and the
  member's own reply on each row, and the whole row opening the Meetup.
- **Different on purpose:** confirmed Meetups and proposals share one list in time
  order instead of a group for each status, under real headings, with a switch for the
  ones that need a reply. The reply is in words rather than an icon.
- **No equivalent found:** Virtue Crew has one crew, so it has no list across
  communities, no community marks on rows, and no totals for a list that was cut
  short. These are Folkstead's own design.

Verify with the `communities-dashboard` journey and at 390px: open the dashboard, choose
Needs reply, and check that only Reply rows remain and the count matches.

## Admin, account, sign-in, and Help

Compared the Folkstead preview with the flows at `129cfe1` for [Mobile redesign, Slice 16](mobile-redesign.md#slice-16-admin-account-sign-in-and-help).

- [Admin](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/admin.tsx#L45-L76)
  groups invitation, member, activity, and report work behind an admin access check. Folkstead groups these in full-row links
  and keeps community admin and platform staff routes distinct because authority is scoped separately.
- [Sign-in and invitation enrollment](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/auth.tsx#L92-L110)
  put the account identifier before the password and use native autocomplete. Folkstead keeps its email-or-username field,
  passkey and reset paths, and separate community consent because an account can join several communities.
- [Help](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/help.tsx#L45-L71)
  uses topics, expandable answers, and stable answer links. Folkstead keeps account and community Help routes,
  with authorized community questions first and direct links that open and focus the answer.
- The reference admin and account flows have no equivalent of the two-mode community palette sample.
  Folkstead shows its masthead, calendar tile, and titles in the draft palette within the sample.

At 320px, open Admin, then Appearance, and change the preview palette and mode. The sample changes while the page retains
its saved palette and mode. Open account Help and community Help with enlarged text and follow an answer link. The answer
opens and receives focus within the viewport. The browser journeys also exercise staff access and the sign-in and invitation paths.

## Chat Band and Bubbles

Checked Virtue Crew's
[bubble styles](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L457-L800)
and [jump button](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L1791)
at `129cfe1` for the [mobile redesign](mobile-redesign.md), Slice 11.

- **Carried forward:** bubbles with the member's own on the right in a tint, a
  tight corner that points at the sender, a line above the first unread message,
  a reader who keeps their place when they scroll up, and a button that says how
  many messages are new.
- **Different on purpose:** messages sent close together share one name, time,
  and avatar, with the avatar beside the last bubble. Polls and shared items are
  cards outside the bubble. Days are small pills in near time, so only the unread
  line crosses the timeline. The button is a round arrow with a count, and its
  words are for assistive technology. The feeds are short tabs in the place bar's
  band instead of a strip of conversations with previews.
- **No equivalent found** in Virtue Crew's `chat.tsx` for grouped messages or
  pins.

Verify with the `chat-conversation` journey and at 390px: scroll up in Community
Chat, receive a message from a second account, then use the round button.

## Members, profiles, Discussions, and About

Virtue Crew's directory opens a full profile from the member's avatar and name
row. Its profile places identity and actions together before shared details, and
its About page leads with the community's purpose and rules. Folkstead carries
these patterns into a single directory card, a community-scoped profile and
separate community page links. Owners supply the headings and content that
belong to their community. Folkstead displays dates only in the authorized
profile facts, and keeps its member-level visibility and consent controls.
[Directory and profile](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L491-L568)
· [About](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L452-L489)

The Virtue Crew route list and Chat have no separate Discussions list or topic
route. Folkstead keeps its independent topics, near-time activity and labeled
outcomes. At phone width, open a member row and a topic row, check the profile
facts and post cards, and follow a community page from About. Switch communities
and confirm that only the new community's content is present.
[Route list](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L104-L146)

## Sheets and Trays

Checked Virtue Crew's phone styles for its
[bottom tabs and the space around them](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L2031-L2099)
at `129cfe1` for the [mobile redesign](mobile-redesign.md), Slice 4.

- **Carried forward:** an opaque bar fixed to the bottom with muted labels and an
  accent current item, and page content, focus, and the toast kept clear of the
  bar and the home indicator.
- **Different on purpose:** the page measures the bar instead of using a fixed
  height, because enlarged text makes it taller, and a tray can float above it.
- **No equivalent found** in those lines for a bottom sheet or a floating
  decision. These are Folkstead's own design.

Verify with the `mobile-nav`, `community-switcher`, and `profile-dates` journeys.
At 390px, open More and close it, then move a field in Admin > Profile Fields and
scroll to the end of the page.

## Meetups Agenda

The [Virtue Crew Meetups list](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/client/src/meetups.tsx#L223-L353)
keeps one current date per series, puts unanswered proposals together, and
lets members reply without leaving the list. It retains the focused proposal
while an answer is saved. Folkstead carries those behaviors into the shared
reply card and an agenda grouped by the viewer's day. Upcoming and Past have
separate addresses so each can be bookmarked. The first reply takes the feature
surface, and the next confirmed time contributes to the masthead summary.

Virtue Crew's list has no equivalent to Folkstead's time-ballot section.
Folkstead keeps it beside the agenda with a separate retry, and gives the
planning destinations their own links. Changes show on the affected Meetup
when it is in the list. The series dates and Home keep a cancelled occurrence
reachable when the next active date takes its place in Upcoming. Home keeps
the time comparison and dismissal.

Open Meetups at phone width, answer the featured proposal, then switch to Past
and back. Verify that the reply remains on its own Meetup and its row appears
once. Open a series date to find the link to its other occurrences. Check a
reschedule and a cancellation on the list, then dismiss the notice on Home.

## Meetup Page and One-Tap Reply

Checked Virtue Crew's
[RSVP controls](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L1509-L1597)
at `129cfe1` for the [mobile redesign](mobile-redesign.md), Slice 5.

- **Carried forward:** three answers in one row that save when tapped, an icon
  with each word, and every answer unavailable while one is on its way.
- **Different on purpose:** the answers give way to the saved reply and a Change
  button, so a second tap cannot alter it. A hybrid Meetup asks how the member
  will join before it saves. Each reply belongs to one version of the proposal,
  so a Meetup that changed first asks again, and a reply with an unknown result
  says so and offers Try again. No offers reasons that only the organizer and
  owners see as totals.
- **No equivalent found** in those lines for a decision that floats above the
  phone's bar, or for the line that says whether other members see your name.

Verify with the `meetups`, `meetup-decline-reasons`, and `attendance-privacy`
journeys. At 390px, open a proposed Meetup, tap Yes, and check that the tray
becomes one row with Change and that your own row leads Who's Coming.

## Propose and Edit Forms

Checked Virtue Crew's
[date and duration fields](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L941-L951)
at `129cfe1` for the [mobile redesign](mobile-redesign.md), Slice 8.

- **Carried forward:** a native date input of its own, and a length in minutes
  from 1 to 1,440.
- **Different on purpose:** the start time is a second native input, because
  Virtue Crew picks the time from a list of shared free times after the date.
  Common lengths are buttons and Other takes any number of minutes. The time zone
  can be chosen by city, where Virtue Crew uses the member's home zone. The submit
  says when and how the Meetup will happen.
- **No equivalent found** in those lines for a time zone picker or a summary
  beside the submit. These are Folkstead's own design.

Verify with the `meetups`, `suggested-times`, and `meetup-series` journeys. At
390px, propose a Meetup from a suggested time, change its time zone, and check
that the line beside Propose meetup follows each change.

## Your Communities

Checked Virtue Crew's
[pages](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L122-L145)
and the **For you** section of its
[Home](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/home.tsx#L200-L224)
at `129cfe1` for the [mobile redesign](mobile-redesign.md), Slice 10.

- **Carried forward:** the first page says what waits for the member: replies
  first, then what is coming up, and unread messages.
- **Different on purpose:** it says so for each community, because Virtue Crew
  has one crew. Each row adds up only that community, with its count in its own
  color, and no row says anything about another.
- **No equivalent found** for a list of communities, a switcher, or totals
  across them.

Verify with the `community-switcher` and `isolation` journeys. At 390px, open
Your Communities, then the switcher and the dashboard, and compare the replies
needed.

## Meetup Replies in Chat

Virtue Crew's Meetup card shows a linked title, local time, status, and reply
controls in the feed. Folkstead carries those decisions into Community Chat and
uses a calendar tile, near time, and the viewer's answer in words. Change opens
the current reply and allows clearing it. Hybrid participation and optional No
reasons use the Meetup's own reply control in sheets, leaving adjacent messages
in place. The shared card projects the current viewer's answer and an aggregate
count. Joining mode, decline reason, and name visibility are read privately
from the Meetup detail endpoint.
[Virtue Crew Meetup card](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L1828-L1871)

At phone width, share a Meetup into Community Chat, open it as a second member,
reply Yes, then use Change to answer No and give a reason. Check that the card
and adjacent messages stay put, that the Meetup page shows the same answer,
and that the organizer's card has no reply from the second member.

## Announcements, Conversation Rows, and Message Actions

Checked Virtue Crew's
[conversation row](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L484-L500),
[who may post](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L1090),
and [action sheet](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L2115-L2420)
at `129cfe1` for the [mobile redesign](mobile-redesign.md), Slice 12.

- **Carried forward:** a conversation's row shows its last message and when it
  came, only some members can post an announcement, and holding a message opens a
  sheet with the reactions first.
- **Different on purpose:** Announcements are cards with the newest first, where
  Virtue Crew uses the same bubbles and order as its crew chat. Unread posts keep
  a dot until the member leaves. A conversation's last line says whose it is, or
  that it was a photo, a poll, or removed. The sheet repeats the message and lists
  its actions as rows instead of tiles.
- **No equivalent found** in Virtue Crew's `chat.tsx` for copying a message's text.

Verify with the `chat-conversation` and `direct-messages` journeys and at 390px:
open Announcements with two unread posts, scroll, then leave and come back.

## Cross-Screen Shell Review

[Mobile redesign, Slice 17](mobile-redesign.md#slice-17-retire-the-old-patterns)
compares the phone shell with Virtue Crew at `129cfe1`. Virtue Crew keeps
the route labels and selected destination visible in a pinned bottom bar.
Folkstead carries that forward and reserves room above the bottom bar for the
page's action tray. The place bar includes a community switcher for members
who belong to several communities. Detail pages use the available width for
their parent link and actions. The More sheet follows community navigation
and access rules for the remaining destinations.

- [Virtue Crew phone header and tab bar](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L2065-L2099)
- [Folkstead route and target journey](../../apps/web-e2e/src/page-bars.spec.ts)
