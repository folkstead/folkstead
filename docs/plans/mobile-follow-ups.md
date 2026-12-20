# Mobile follow-ups

**Status:** proposed

Proposed Dec 20, 2026, after the [phone critique](mobile-critique-findings.md).
The [mobile redesign](mobile-redesign.md) shipped Slices 1–17. Its proposals
18–22 stay there. The plan PR contains no implementation. A separate build
after it merges picks the proposed slices and honors the two mockup gates.

[Planning index](../plans.md) · [UI style guide](../ui-style-guide.md) · [Engineering principles](../engineering-principles.md)

**Goal** Let members see what changed, answer several invitations and reach
their community profile on a phone without losing their place. Make it easy
to check exactly what others can see and what appears on a lock screen.

## Why

The Dec 20 demo review at `4d971984` found small layout faults on busy
pages and longer trips through the app. At 390px a member had to open seven
Meetups to give seven replies. Nine communities took about 4,400px of
notification settings. The linked screenshots show the starting point.
One answer changed during capture, so compare equivalent states.

## Decisions

1. **Dec 20, 2026.** Use a full-width create button in the phone tray,
   including Propose. This replaces the floating pill in
   [redesign decision 17](mobile-redesign.md#decisions).
2. **Dec 20, 2026.** Add Discussions to the default phone bar alongside
   Home, Meetups, Chat and More. Keep the change reversible. This revises
   the three destinations before More in [Community features](community-features.md).
3. **Dec 20, 2026.** Profile opens the member view with an Edit action.
4. **Dec 20, 2026.** Keep direct links for Propose, Quick Invites, Find a
   Time and Activity Ideas. Use consistent names. No combined creation sheet.

Keep the Dec 19 [reply wording and undo rules](mobile-redesign.md#proposed-defaults),
including Reply, Going, Maybe, Can’t go and Organizing on chips and “You’re going”,
“You said maybe” and “You can’t go” after saving. Keep the [attendee
initials and organizer-only unanswered count](mobile-redesign.md#where-the-build-differs-from-the-study).

## How the work fits together

The user chose merge on green for all 15 slices on Dec 20, 2026.
Start with 1 and 2 together once picked. Both fix visible faults without
changing flows. Slices 3–13 can also start against the shipped app. For
example, the new dashboard actions can use today's agenda and reply control.
Slice 7 owns shared agenda layout, 9 owns reply presentation and 10 owns their
composition on Your Week. Slices 14 and 15 each need their own approved
interactive mockup. Those reviews can happen independently. Record each
approved mockup with its slice and remove its gate in a reviewed plan update.

For each slice, reproduce the issue in the demo, add a focused regression
check, run the affected journeys and compare at 320px, 390px and desktop.
Check light and dark, a second palette, doubled text, 44px targets, visible
keyboard focus, safe areas and no sideways page scroll. Check fixed actions
with the software keyboard open on a phone. Preserve stable pending controls,
inline recovery, transient success feedback and drafts. Update conflicting
style guide rules and link replaced plan rules when the change ships.

## Reference

These are read-only source comparisons with Virtue Crew at `129cfe1`.
Use the checks in the indicated slices to verify the adaptations.

| Flow | Carry forward and adapt |
| --- | --- |
| [Home updates](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/home.tsx#L245-L304) and [Meetup links](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L302-L350) | Keep changes together and give invitations a direct route. Folkstead adds per-member dismissal and switchable planning links in 1–3 and 8. |
| [Routes](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L120-L155) and [navigation](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L410-L447) | Retain labelled tabs, active state, role checks and unread badges. No equivalent cross-community agenda or switcher here. Respect each community’s order and membership in 2 and 4–7. |
| [Meetup replies](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L1509-L1586) | Keep revision checks, immediate saves and conflict refresh. Use explicit Clear, hybrid joining and optional decline reasons in 8–10. |
| [Message entry](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L418-L457) and [composer](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L1787-L1807) | Keep writing and starting a message within reach. The routes and Chat have no equivalent titled Discussions flow. Preserve Folkstead’s topics and outcomes in 11 and private message boundaries in 13. |
| [Quick invite](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/spontaneous.tsx#L180-L216) and [free time](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/free-time.tsx#L35-L58) | Keep the 24-hour limit and private schedule. Explain the account-wide grid and keep ballots separate in 12. |
| [Member view](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/crew-profile.tsx#L63-L109) and [sharing controls](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/profile.tsx#L423-L466) | Keep the visible profile distinct from editing and separate date decisions. Folkstead’s fields and audiences belong to one membership in 5 and 14. |
| [Notification settings](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/notifications.tsx#L390-L507) | Preserve device permission, timing and recovery. These settings have no equivalent multi-community privacy limits. Apply Folkstead’s stricter limit in 15. |

## Slices

### Slice 1: Space the changes on Home

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Give each notice inside `.home-change-list` vertical padding in
`community-home.css`. Keep the dividers and the existing card inset. Leave
the shared Notice and other cards alone.

**Changes for members** In [Changes to Your Meetups](../assets/mobile-critique/home.png),
each label and title sits clear of the card edge and the next change.

**Verify** Extend the community-home journey. Measure space before and after
the first, middle and last notices, including a cancellation and a comparison.
Expand, dismiss and retry. Keep the dismiss target and focus reachable.

### Slice 2: Wrap short summaries at natural breaks

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Let Home, Meetups and the shared `WeekSummary` break between
phrases. Keep a count with its noun, “next” with its day and separators off
line ends. Shorten a phrase or let it reflow before it can cause overflow.

**Changes for members** The [community summary](../assets/mobile-critique/your-communities.png)
and the next Meetup read cleanly across lines.

**Verify** Exercise zero, one, several and large totals, long weekdays and
missing sections on Home, Meetups, Your Communities and Your Week. Compare
rendered lines at both phone widths and enlarged text. Counts stay identical.

### Slice 3: Keep create actions clear of the list

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Apply decisions 1 and 4 in `MeetupsFrame` and Home. Remove the
special pill styling from the existing Propose tray. Use the same full-width
pattern as Quick Invites, Activity Ideas and Discussions. Reserve the measured
tray space and scroll focused rows into view. Keep Past free of Propose and
the desktop action in the masthead.

**Changes for members** [Propose](../assets/mobile-critique/meetups-320.png)
has a place below the list. The [planning links](../assets/mobile-critique/meetups.png)
can wrap without clipping Activity Ideas. Home’s “Anyone free?” becomes
“New quick invite” and still opens the form. Quick Invites opens the list.

**Verify** In page-bars and Meetups journeys, reach Reply, Choose and
Organizing rows, the last item and retry controls. Check all four destinations
with Find a Time on and off, and Home with Meetups off. Check a short screen,
keyboard focus and the home indicator on all four create trays.

### Slice 4: Give Discussions a place in the phone bar

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Apply decision 2 by taking up to four eligible destinations from
`communityTabs` before More. Change the shared `phoneBarTabs` limit, the
community frame grid and the Admin navigation preview together. Preserve
stored orders, pinned ends, role checks, unread counts and Help in More.

**Changes for members** Discussions is one tap away by default. If disabled
or reordered, the next eligible destination fills its place.

**Verify** Extend community-areas, mobile-nav and community-navigation.
Compare owner preview with a member’s bar, reorder, toggle features, switch
communities and check secondary active states. At 320px with enlarged text,
let labels wrap and the measured bar grow. Keep every target, badge, tray
and final row reachable. Check fewer than four destinations and desktop.

### Slice 5: Open my community profile before editing

- **Status:** in progress
- **Merge:** on green
- **Parity:** D1

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Apply decision 3 to Profile in the community navigation and add
it first among the avatar menu links inside a community. Use a slug-only
`/c/$slug/profile/view` destination in the tab, menu and sign-in return
paths. Keep Edit Profile, setup, required field prompts and privacy deep
links going straight to the editor at `/c/$slug/profile`.

The shell lacks a membership ID. Add `GET /api/communities/:id/profile-view`
to the guarded profile controller. Resolve the signed-in account’s active
membership in that community on the server and return its ID with the
existing `ProfileDatesService.shared` projection for that same member.
Validate the response and reuse the member page. No directory lookup,
private editor fetch or client-supplied subject is needed.

**Changes for members** Profile opens the shared view with Edit Profile,
including when the directory is off. The account menu outside a community
offers no profile from a guessed membership.

**Verify** Extend member-profile and required-profile unit tests and the
profile-required, selected-members and community-switcher journeys. Check
two memberships, directory on and off, a direct editor link and a signed-out
return. Test the API with a suspended member and an unrelated community.
Compare the self view with another member’s permitted view. Never expose drafts or
promise everyone sees a value shared with selected people. Check tab state,
Back, sign-out and lost access.

### Slice 6: Keep account navigation in context

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Use Your Week consistently for the dashboard link, switcher,
page title, phone bar, accessible names and Help. Keep its URL and the
separate Your Communities page. Give Usual Times its menu name on the page.

**Changes for members** Opening Notifications or Usual Times from a community
gives a way back to that place. A direct visit still leads to Your Communities.

**Verify** Test both pages from two communities and from the platform.
Use a valid in-app origin for the same session, never an arbitrary return URL.
Fall back safely for missing state, sign-out or lost membership. Verify Back
with an unsaved grid, and check dashboard navigation in community-switcher.

### Slice 7: Fit more of the agenda on a phone

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Tighten the shared `Agenda` and `AgendaSkeleton`. Give the title
room by moving the chip beside supporting text or below it. Keep time with
AM or PM where it fits, align times and hold “New time” together. Retain day
headings, one card per day, the viewer’s zone and the existing year rule.

**Changes for members** [Your Week](../assets/mobile-critique/your-week.png)
shows more events at once, with fewer split titles and readable cancellations.

**Verify** Compare the same 20 rows before and after at 390px. Check a lower
total height, long labels at 320px, midnight, year boundaries, full series
dates, day grouping, one link per event and accurate cutoff notes. Exercise
communities-dashboard, Meetups and series journeys, including direct visits.

### Slice 8: Explain when a changed Meetup needs another reply

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Distinguish two questions. `upcomingNeedsReply` counts unanswered
future proposals. A member’s change notice can invite another reply even
after confirmation. The demo seeds Gallery visit and Bowling night as
confirmed. Adding notices to totals would double-count some proposals and
make dismissal affect the count.

**Changes for members** Make clear that the Needs reply total counts proposals.
Keep Reply again on applicable changes. When opening the Meetup, show what
changed and whether a reply still stands. Show “New time” only for a changed
start. Use the viewer’s current, undismissed notice, including on direct
visits. Do not infer a change from a revision number.

**Verify** Test the two demo cases and a real reschedule through proposal,
confirmation, carried Yes, fresh answer, dismissal, expiry and cancellation.
Check Home, Meetups, Your Week, Your Communities and switcher totals against
their existing filtered queries. Test repeated series, block exclusions and
another member without a notice. If detail needs new data, project only the
viewer’s authorized change from the existing service and test older responses.

### Slice 9: Distinguish an open question from a saved answer

- **Status:** in progress
- **Merge:** on green
- **Parity:** M1

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** In `ReplyControl`, leave all answers neutral until saved. Keep
“Can you make it?” and remove redundant waiting text where it repeats the
question. [Change](../assets/mobile-critique/reply-change.png) already sets
`aria-pressed`. Make the saved choice clear without relying on color.

**Changes for members** An unanswered invitation no longer looks like Yes.
Keep the saved words, Change, explicit Clear and the shared confirmation.
In [Who’s Coming](../assets/mobile-critique/meetup-confirmed.png), explain
why fewer names can appear than the Going and Maybe counts. Only those two
answers can show names, and only with Attendee Names on and sharing enabled.
Omit the ratio bar for a single reply when the total invited is unknown.

**Verify** Exercise Home, Meetups, detail and shared Chat cards. Change each
answer, tap twice, cancel hybrid joining and skip a No reason. Check retry,
stale answers, and no false success. In meetup-details check visible and
hidden names, Attendee Names off and organizer versus ordinary member.
Never list a No by name, fetch hidden people or reveal individual reasons.

### Slice 10: Reply from Your Week

- **Status:** in progress
- **Merge:** on green
- **Parity:** M1

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Add inline answers only to [Needs reply](../assets/mobile-critique/your-week-needs-reply.png).
Keep each title and community in one detail link. Put the controls beside
that link in the document, outside its hit area. The ordinary agenda and
preview stay links.

**Changes for members** Answer several proposals across communities without
opening each page. Keep the saved answer and Change reachable for the visit
while eligible. Keep answered rows distinct from outstanding totals.

The dashboard summary lacks the proposal and reply versions needed to write.
Have Meetups supply mode, eligibility, both versions and the community’s
Attendee Names switch through its dashboard contribution. For saved Yes
or Maybe, pair that switch with the viewer’s `ownAttendanceShown` from the
fresh detail read. Omit the visibility hint when the feature is off or the
setting is unknown. Let the app supply the lazy Meetups control to the
core page. Keep private reply details out of
summaries and show the link alone if reply data or the control is unavailable.
Use one `ReplyControl` per community and stable occurrence, feed back its
latest read and protect pending work, open sheets and uncertain retries
during ordinary refresh.

Preserve the [hidden-tab privacy rule](react-reuse-cleanup.md). On hide,
clear all dashboard rows, including kept answers, close sheets, suppress
late results and leave unsent choices unsent. Keep only identifiers for
answered rows and the minimum state needed to reconcile pending or uncertain
writes, in memory for this session, community and occurrence. On return, recheck the
session, active membership, feature and dashboard eligibility including
blocks before restoring anything. Read back the current reply even when
the proposal has left Needs reply. Restore a kept answer only from fresh,
authorized data. Never auto-resend. Offer retry of the same operation only
if still valid. Clear retained state on sign-out, account change or access
loss. On a failed recheck keep rows hidden and offer inline recovery.

**Verify** Extend communities-dashboard, community-switcher and meetup-reply
with two communities, hybrid joining, No reasons, Change, Clear, double tap,
interrupted writes, conflict, feature off, block, suspension and sign-out.
Verify the right membership and proposal, one write per tap and no replay
over an edit. Refresh totals and refill the limited list after saving. Check
more than 20 proposals, focus after removal and consistency on revisiting.
In the dashboard journey hide mid-write, during uncertain retry, after saving
and with the hybrid sheet open. Return as the same member, another account
and after suspension. Check no stale content flashes, no duplicate write,
correct name visibility and no reopened sheet.

### Slice 11: Give Discussions one place to write

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Under decision 1, the phone [list](../assets/mobile-critique/discussions.png)
opens its existing form in a sheet. Keep the desktop entry and an obvious
empty-list action. In a [thread](../assets/mobile-critique/discussion.png),
keep one reply composer within reach above the phone bar. Use lighter divided
replies, keep outcomes distinct and make Share secondary where Chat is on.

**Changes for members** Starting a topic shows one submit button. Members
can reply without scrolling past every post.

**Verify** Cover empty and populated lists, dismissal and focus return,
draft recovery, photos, mentions, upload failure, retry and live arrivals.
Use discussion-outcome and discussion-share to check deep links, paging,
marking and replacing outcomes, and Chat off. With the keyboard open, keep
the last reply, errors and submit reachable. Clear drafts on loss of access.

### Slice 12: Make scheduling forms easier to check

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Include the selected start in the [Quick Invite tray](../assets/mobile-critique/quick-invite-new.png).
Align the mode label in Find a Time with Propose. Keep the ballot’s full
dates, enlarge each
selectable row and show the count of choices to be sent only once. Shorten
the introduction to [Usual Times](../assets/mobile-critique/usual-times.png)
while preserving scope, privacy, carried replies and call availability.
Its edited grid already has a `SaveBar`. Reword the suggested-time summary
so the number of members who shared their hours is easy to find.

**Changes for members** Check when an invite starts, which times will be
sent and who can see availability without reading repeated instructions.

**Verify** In quick-invites, meetup-ballots, suggested-times and usual-times,
check the 24-hour boundary, in-person and online fields, several choices,
invalid input, retry and reload. Confirm an unchanged grid, edit and discard,
then save across communities. Keep individual schedules private.

### Slice 13: Make the first direct message easy to start

- **Status:** in progress
- **Merge:** on green

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/431 (8ed25d3d7a550e73805b2a0b8f9de2cd78a77cc7) on 2026-12-20.

**Outcome** Give [empty Messages](../assets/mobile-critique/messages-and-search.png)
a labelled New message action using the same recipient picker as the pencil.
Keep the existing search scope and access to My Reports.

**Changes for members** Members can start a conversation from the empty state
without recognizing the pencil icon.

**Verify** In direct-messages, try keyboard and touch, cancel, return focus,
then send. Check the nonempty inbox, blocked contacts and Direct Messages
off. Switch communities and verify no recipients or previews carry over.

### Slice 14: Shorten Edit Profile without changing consent

- **Status:** proposed
- **Merge:** on green
- **Gates:** Await user approval of an interactive Edit Profile mockup covering visibility, saving and recovery.
- **Parity:** D2

**Outcome** Compare the [current editor](../assets/mobile-critique/edit-profile.png)
with a working phone mockup that explains visibility once per group and
shows the saved audience and pending choice at each field. Demonstrate
draft, publish, hide, clear, discard and stale-save recovery before building.

**Changes for members** Less repeated guidance, with a clear answer beside
each value to “Who can see this?” Editing a shared value still requires
fresh confirmation. Keep field saves and their version checks. A single
form-wide save would need a separate decision on partial failures.

Retain owner policy, required fields, community and selected-member audiences,
recipient review, photo controls and independent privacy settings. Milestone
dates start private. Sharing a date and consenting to celebrations in Chat
remain separate explicit choices. Keep the warning that a post can reveal
the date and that existing posts remain.

**Verify** With profile-widgets, profile-contacts, profile-dates and required
fields, compare two memberships, a selected recipient and another viewer.
Change one field while another is dirty, lose a recipient, race a policy
change, retry and reload. Verify no other publication, no lost draft and no
implicit consent in either direction. Check success, error and disabled states.

### Slice 15: Review notification settings by community

- **Status:** proposed
- **Merge:** on green
- **Gates:** Await user approval of an interactive Notifications mockup covering device state, community controls and lock-screen privacy.

**Outcome** Mock up [Notifications](../assets/mobile-critique/notifications.png)
with nine collapsed rows, aligned marks, names, alert summaries and effective
detail. Expand a row to edit and show a synthetic sample. Demonstrate positive
alert switches, a muted community, blocked device permission, an owner limit
and a failed save. No writes on expand or collapse.

**Changes for members** Scan current settings before choosing a community to
edit. An on switch allows alerts at that level. Explain when a device setting
still prevents delivery.

Keep device permissions, categories and timing separate from all-device
community and feed mutes. Map switches to the existing inverse mute flags.
Preserve feed choices while muted. Keep [detail per community](notifications.md#privacy-levels)
and apply the stricter of owner and member limits to summaries, samples and
delivery. No new global default or bulk override.

**Verify** Extend notifications tests for Full, Names and Private, including
a stricter owner setting mid-save. Private samples reveal no community, sender
or content. Check two devices and communities, rapid taps, collapse during a
save, inline retry, access loss and reload. Confirm only the intended preference
changed and existing push delivery rules still pass.

## Considered and set aside

- The critique did not cover Admin, a direct message thread, the hybrid
  joining sheet, message actions or the open keyboard. Check affected flows
  during the slices above, including message actions and a thread after
  changing bar height. Record newly reproduced issues separately.
- Keep the existing refresh and retry paths until every affected screen can
  recover without losing a draft. Leave calendar download wording and its
  copy warning, the photo gallery, legal links and sign-in flows alone.
- **Navigation and Home.** Defer taller switcher sheets and pairing a badge
  with a chevron until small-screen checks show room. Leave Unread padding,
  second invitation spacing and Recent Activity headings, repeated titles
  and meta lines for a separate Home pass. Attendance activity can have a
  Meetup start but no reliable reply timestamp. Never label it as reply time.
- **Meetups.** Keep the full date beside the decorative tile for clarity.
  Defer shorter durations, agenda locations, dimmer cancellations, removing
  the Past heading and grouping attendees. A group of named declines would
  breach the current privacy rule. Keep the shared save toast and verify
  it leaves the controls usable. Keep the current Quick Invite Cancel action.
- **Other polish.** Defer Help, About, search, announcement spacing and
  dots, segmented controls, the Chat hint and feed tabs, new photos, demo
  titles and global disabled styles. Check any new clipping from the fifth
  tab in Slice 4.
- No new Quick Invite presets, location schema, date policy, membership
  denominator or expanded notification defaults. Each would change behavior
  beyond the demonstrated layout problem.

## Retiring the evidence

Keep each linked capture while a proposed or active slice still needs it.
When the last consumer ships or is set aside, remove the image and replace
links here and in the critique with the durable outcome or a pinned historical
link. Once the last finding is resolved or deferred, retire the temporary
critique and its index entry, fix inbound links and run the plan and link
checks. Keep this plan and its slice history.
