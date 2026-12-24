# Meetup Follow-ups Implementation Plan

**Status:** active

Slices 1 to 6, 8, and 10 have shipped; Slice 7 was not kept. Slices 9 and 11 to
15, carried from Virtue Crew on Dec 12, 2026, are proposed. Slices 16 and 17,
requested on Dec 12, 2026, have shipped.

> **Execution**  Use `upshot:upshot-tasks` for coupled tasks within a slice.
> Implementation workers own focused red/green cycles. The coordinator owns Git,
> integration, PRs, and CI.

**Goal** Help members notice, schedule, and attend community Meetups.

**Architecture** Extend the existing Meetups feature and its community-scoped
API. Keep the time ballot separate from proposal revisions and RSVP records.

**Tech stack** Existing Nx, TypeScript, React, NestJS, Zod, Drizzle, and SQLite.

**Spec** This document defines the proposed slice boundaries and acceptance
criteria. [Meetups and Chat](meetups-and-chat.md) records the shipped baseline.

**Mode and delivery** This PR publishes the plan. Each implementation thread
starts with the named slice, verifies it in a local preview, and targets a green
PR. Hands-on testing and explicit merge approval apply separately to each PR.

## Decisions

1. **Meet again** suggests one editable date to the organizer of a completed
   Meetup, at the same local time one week after the original start. Leave
   the date blank for other members and when the suggested start has passed.
   Standing schedules, edits to one or all following dates, and series
   migration remain open under M9 ([PR #284](https://github.com/folkstead/folkstead/pull/284)).

## Order

Each slice's `Depends on:` field lists what it needs. The order is a priority
recommendation. Slice 2 can run alongside Slice 1. Coordinate details-page edits
in Slice 4 with Slice 2, and proposal-form changes in Slice 5 with Slice 4.
Avoid concurrent editing of the same
Meetup files. Each section below defines a complete user outcome and the tests
for it. The implementation thread can refine file-level tasks against its base.

## 1. Upcoming Meetup priorities

- **Status:** merged in #15
- **Depends on:** shipped Meetups

[Mobile redesign, Slice 7](mobile-redesign.md#slice-7-meetups-page) supersedes
the featured confirmed card and the detail-only reply rule below. The next
confirmed time appears in the summary and the first proposal accepts a reply
on the list.

In Upcoming, show the next future confirmed Meetup and a **Needs Your Reply**
section with up to three future proposals the viewer can answer. Show the viewer’s
own current answer on list cards where applicable. Keep chronological Upcoming
and Past browsing available and keep RSVP submission on the detail page for
participation mode and attendance-sharing choices.

- Extend the list projection in `libs/contracts/src/meetup.ts` and
  `apps/api/src/meetups/meetups.service.ts`. Query priorities on the server across
  the full community list, independently of the current page cursor.
- Render the sections in `apps/web/src/features/meetups/meetup-list.tsx`. Avoid
  showing the same card twice on screen. Keep further unanswered proposals
  reachable through ordinary Upcoming browsing.
- Verify the next confirmed event can be outside the first page. Verify that
  RSVPing removes a proposal from the section, clearing the reply restores it,
  and a schedule revision brings it back. Exclude own, cancelled, and past
  proposals. Verify community switching clears the viewer-specific results.

## 2. Calendar download

- **Status:** merged in #19
- **Depends on:** shipped Meetups

Add an `.ics` download to the detail page for an upcoming confirmed Meetup. Use
the event title, start and end instants, a stable event identifier, and the
authenticated Folkstead Meetup URL. Keep addresses, meeting URLs, descriptions,
and attendee data out of the file by default. Explain that a download is a copy
and members need to update or remove it if the plan changes.

- Add a feature-local calendar formatter and download action to
  `apps/web/src/features/meetups/meetup-details.tsx`. Build from the detail data
  already loaded for the active community. Disable export when that data is stale
  or being refreshed.
- Verify time and duration across time zones, stable identity across exports,
  properly escaped Unicode and multiline titles, and exclusion of sensitive
  fields. Verify the action is unavailable on proposed, cancelled, and past
  Meetups and the file links back to the correct community.

## 3. Meetup change notices

- **Status:** merged in #23
- **Depends on:** Slice 1 for placement in Upcoming

[Mobile redesign, Slice 7](mobile-redesign.md#slice-7-meetups-page) supersedes
the separate Upcoming change block below. The Meetups list shows the change on
the affected item when it is shown. Upcoming keeps one active date per series,
so a cancelled occurrence can be found on its series dates or from Home.
Home keeps the comparison and dismissal.
[Mobile follow-ups, Slice 8](mobile-follow-ups.md#slice-8-explain-when-a-changed-meetup-needs-another-reply)
shows the viewer's current notice on the Meetup page as well, including on direct visits.

Home also shows these notices as
[Updates to Your Meetups](community-dashboard.md#slice-3--updates-to-your-meetups).
Both surfaces read the same query, so a change to the audience, expiry, or
dismissal rules here applies to both.

Show members who answered Yes or Maybe before a material update what changed
and whether a fresh reply is needed. Show cancellation even when the Meetup no
longer appears in their upcoming plans. Start with an in-app section on Upcoming
for the latest 30 days. Each member can dismiss their own notice. Multiple
unseen updates to the same Meetup collapse to the latest applicable notice.

- Record the update and its audience in the existing Meetup write transaction,
  before rescheduling invalidates the old reply. Include current respondents and
  members with an unseen notice from that Meetup so they also learn about a
  subsequent cancellation. Check active membership and account status when
  delivering. Scope rows and dismissals by community and membership.
- Name changed fields and show old/new times where applicable. Use generic
  wording for location and meeting-link changes to avoid storing old join
  details in the notice. Link to the current detail page. Extend Meetup contracts,
  API, SQLite migrations, and the Upcoming screen from slice 1. Keep notices
  inside Meetups without introducing a push or email channel.
- Verify reschedule, a second update before acknowledgement, cancellation after
  reschedule, idempotent retry, per-member dismissal, expiry, and denial after
  membership revocation. Title and description corrections leave RSVPs and
  notices alone.

## 4. Meet again

- **Status:** merged in #64
- **Depends on:** shipped Meetups

A Meetup is completed when it is confirmed and its end time has passed. The
details page then offers **Meet again**, which opens the new-Meetup route with
`?from=<meetupId>`. The route loads the source through the community-scoped
detail endpoint and shows the unavailable page when the source is missing, in
another community, or not completed. There is no API or database change.

Virtue Crew at `59f08a4f1139973cdc8a1db63acb170598594282` gates a copied draft
on a completed Meetup, seeds it with a blank date, and links to it from the
completed Meetup. Folkstead carries those forward. It differs by leaving the
location and meeting link blank, by loading the source through the community's
own API, and by offering no copy of a Meetup that is not completed.
[Completed check](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L703-L706)
· [Seeded draft](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L747-L760)
· [Meet Again link](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L1158-L1160)

Verify on a phone-width screen: open a completed Meetup, choose **Meet again**,
and confirm the title, description, duration, and mode are filled while the
date, location, and meeting link are blank. Propose it and confirm the new
Meetup is Proposed with no replies and the original is unchanged.

On a completed Meetup, let an active member start a fresh proposal with the title,
description, duration, and participation mode filled in. Leave the date, address,
and meeting link for the new organizer to enter. Use the existing create flow,
including normal location and HTTPS validation. The organizer is the member who
submits the new proposal.

- Link from `meetup-details.tsx` to the existing new-Meetup route. Load the
  source from the same community before prefilling `meetup-form.tsx`. Create
  only on submit and reuse existing create-operation retry protection.
- Verify the source stays intact, the new Meetup starts Proposed with no RSVPs,
  and access to a source in another community is denied. Verify that in-person,
  online, and hybrid details still require the appropriate new joining details.

## 5. Time ballot

- **Status:** merged in #67
- **Depends on:** Slice 1 for the Upcoming page

**Find a time** on the Meetups page opens `/c/:slug/meetups/find-a-time`. A
ballot lives at `/c/:slug/meetups/ballots/:ballotId`, and open ballots appear
under **Finding a Time** in Upcoming. The API is
`/api/communities/:id/meetup-ballots`. Members choose with checkboxes and see
only their own selection. The organizer sees a count for each time and chooses
one, entering the location or meeting link then. Virtue Crew has no equivalent,
as recorded under [later candidates](#later-candidates-and-boundaries).

Verify at phone width: share three times, choose two as another member, and
confirm the organizer sees counts without names. Choose a time as the
organizer and confirm the new Meetup is Proposed with no replies and the
ballot reads **Time chosen**.

An active community member can ask which of **two or three times** works for one
Meetup. Choices share a planning time zone, duration, and participation mode.
Other members can select every time that works, revise their selections, or
clear them. The organizer sees per-option totals. Members see their own
selections. The ballot introduces neither a stored weekly schedule nor a public
voter roster. Explain that small groups can sometimes infer individual choices
from changes in totals.

### Create and find the ballot

- Add a **Find a time** entry point next to the existing manual proposal flow.
  Require a title, shared setup, and distinct future start instants. Use
  `meetupTimeOptions` and the existing server-side time validation. Reject a DST
  gap and require an explicit offset for an ambiguous wall time. Show the
  viewer-local time without a zone label. Ask for location and meeting link
  when the organizer turns the selected time into a proposal.
- Show open ballots in a bounded section of Upcoming, with a separate scoped
  ballot detail route. Keep closed details reachable through their links and
  link a converted ballot to its Meetup. Fix choices once published. An organizer
  can cancel and start over if the choices need to change. Disable each option
  when its start time arrives. The ballot closes when the last option starts,
  or earlier if the organizer selects a time or someone cancels it.

### Vote and convert

- Use community-scoped ballot, option, and member response records with composite
  references. Enforce one response per membership per ballot. Verify active
  membership on every operation. Reject foreign options and organizer votes.
  Count only active community memberships with active accounts. Expose no
  individual selections to the organizer or owner.
- The organizer can choose any future option, including one with zero votes, and
  enter the normal join details. A single transaction creates one normal
  **Proposed** Meetup, records its link, and closes voting. Reuse the normal
  creation rules and retry protection. Require a fresh RSVP from each member,
  including people who selected that time. The organizer confirms through the
  existing Meetup action.
- Only the organizer converts. The organizer or community owner can cancel.
  Expiry is derived when no option remains in the future, with no background
  job. Scope operation keys and keep separate versions for the ballot and each
  member’s response so concurrent voters can save independently. Resolve
  competing vote, cancel, and convert requests in transactions, with a unique
  conversion link. On conflicts, refresh the authoritative state and retain
  any still-applicable form input.

### Ownership and checks

Add ballot contracts alongside `libs/contracts/src/meetup.ts`, use the existing
Meetups Nest module with dedicated ballot service and controller files, and add
an additive migration under `apps/api/migrations/` plus scoped tables in
`apps/api/src/db/schema.ts`. Reuse Meetup form and time controls under
`apps/web/src/features/meetups/`. Wire the new routes and sign-in return paths
through the existing community router.

- API and integration checks cover two or three options, DST gap and fold,
  duplicate or foreign options, private projections, revoked members dropping
  from totals, and votes rejected for elapsed choices. Cover voting on still
  available choices, expiry, cancel/convert races, and retry after a lost
  conversion response. Assert one Meetup and zero inherited RSVPs.
- Browser journey creates a hybrid ballot, saves multiple choices as another
  member, converts an option as organizer, and completes a fresh RSVP and
  confirmation. Include keyboard navigation, errors that preserve input, and
  denial from a second community.

## 6. Instant Upcoming and Past switching

- **Status:** merged in #76
- **Depends on:** Slice 1, Slice 5 for the Upcoming page

Switching between **Upcoming** and **Past** on the Meetups page feels like a
full page load. The router already navigates on the client, but the route
caches nothing (`defaultGcTime: 0`) and preloads nothing, so every switch
refetches the list, plus the ballots for Upcoming. The old view and its active
tab stay on screen until the fetch finishes, with the route progress bar after
150 ms. Then `key={view}` remounts the whole page, including the header and
toolbar. Make the switch feel immediate without serving stale data.

- **Preload on intent.** Set `preload="intent"` on both view links. Give the
  Meetups route a short `staleTime` and a `gcTime` long enough that switching
  back within that window reuses the loaded result. The Refresh button,
  mutations, and community changes still load fresh data. Keep the cache scoped
  by community, and clear it on community change and sign-out.
- **Select the tab right away.** Set `aria-current` and the selected style on
  the chosen tab when it is pressed, before its data arrives. Keep the tab
  labels and sizes fixed, and keep the previous list visible but marked busy in
  a fixed slot, following the pending-indicator rules in [AGENTS.md](../../AGENTS.md).
  A failed load shows the existing inline error with a retry and keeps the
  chosen tab.
- **Change only the list.** Remove `key={view}` from `MeetupList`, or move it to
  the part that depends on the view, so the page header, **Find a time**, and
  the toolbar stay mounted. The list's resource, older-page state, and pending
  actions must still reset when the view changes, so an older page from Past
  can never be added to Upcoming.

**Reference.** Virtue Crew at `129cfe19776d396367aba4bea42b42416d7152ee` has no
view toggle. Upcoming Meetups and Meetup History are sections of one page,
filled from a single `/meetups` request, so moving between them never fetches
again.
[Single resource](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L247)
· [Upcoming and History groups](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L359-L365)
Folkstead keeps separate, paginated views and a shareable `?view=` URL, and
adds caching and preloading to reach the same immediacy.

**As implemented.**

- The view links preload on intent. The Meetups route keeps a view fresh for
  30 seconds and cached for 5 minutes, only while the page stays open:
  leaving it, to a Meetup or another page or community, or signing out, clears
  the cache, so mutations made elsewhere always load fresh data.
- A search-only change on the page on screen reuses the session and community
  checks already made for it, so a switch waits on nothing but the list. A new
  path, a retry, or reloading the same address checks again.
- The tab reads the router's pending location, so it is current at once. The
  previous list stays visible with `aria-busy` and dimmed, and **Refresh**,
  **Load more meetups**, and change-notice actions are disabled until the
  chosen view arrives. A failed load keeps the header and the chosen tab and
  shows an inline error with **Try again**.
- `MeetupList` is no longer keyed by view. Only the list body is, so the older
  pages and **Load more** state reset per view.

**Checks.** Journey tests cover these cases:

- Switching to a view preloaded within `staleTime` makes no new request.
- The chosen tab is current before the data arrives.
- The header and toolbar keep their DOM nodes, and focus stays on the chosen tab.
- **Load more** pages never mix between views.
- Refresh refetches.
- A cached view never shows across a community change or sign-out.

Run the existing Meetups list, change-notice, and ballot regressions.

**Verify at phone width.** Open Meetups and switch to Past, back to Upcoming,
and to Past again. Expected: the tab highlights as soon as it is tapped, the
header does not flash, and returning to a recently seen view shows it at once
with no progress bar. Press Refresh and confirm the list updates.

## 7. Upcoming and Past cross-fade

- **Status:** not kept
- **Depends on:** Slice 6

Tried in #80 and removed after hands-on testing on Dec 11, 2026 (reverted in #96):
Slice 6's immediate swap felt better than the fade. Don't restart this slice
without a new decision. The notes below record what was tried.

**Findings.** A 150 ms fade of the list region alone looked as planned on
desktop. On phones, the fixed bottom navigation was part of the page snapshot,
under the fading list layer, so it seemed to vanish and reappear on each switch.
Giving the navigation its own still layer fixed that, but the fade was still
not preferred.

Add a light cross-fade when the list changes between **Upcoming** and **Past**.
Keep it in its own PR so reverting it leaves Slice 6 intact.

- Use the View Transitions API through the router's view-transition option, on
  this switch only. Don't turn it on for every route.
- Give the list region its own `view-transition-name`, so only the list fades.
  The header and tabs stay still.
- Keep it short: about 150 ms, opacity only. The browser's default size change
  for the list region smooths the height difference between the views.
- Skip it under `prefers-reduced-motion`. In browsers without the API, the
  switch stays an immediate swap with no errors.
- Keep the change to the view links and a small CSS block, so reverting it
  touches nothing else.

**Checks.** A journey test confirms the switch still works when
`document.startViewTransition` is missing. Slice 6's checks still pass.

**Verify at phone width.** Switch views several times. Expected: only the list
fades, briefly, with no flash of the header or tabs and no visible delay. With
reduced motion on, the swap is immediate. Keep this slice only if it looks
better than Slice 6 alone.

## Slices 8 to 15: carried from Virtue Crew

Proposed on Dec 12, 2026. Slices 8 and 10 were authorized on Dec 12, 2026 and
are implemented. The others are not authorized for implementation.

The user confirmed that these Virtue Crew features are carried into Folkstead
([parity decisions](virtue-crew-parity.md#confirmed-decisions) 2, 17, 18, 25,
and 41). That supersedes the earlier position in
[Later candidates](#later-candidates-and-boundaries) of trying ideas and quick
invites in Chat first and leaving photos, feedback, and built-in video out.

Virtue Crew was inspected at `129cfe1`, from its server modules and Help text.
It was not run. Before building a slice, inspect its screens, record what is
kept and what differs, and confirm the scope with the user. Each slice is
scoped to one community, and every read checks the member's access to that
Meetup.

## 8. Arrival note

- **Status:** merged in #128
- **Depends on:** shipped Meetups
- **Parity:** M12

Authorized on Dec 12, 2026. Closes the first step of parity row M12. The row
stays Partial until [welcome buddies](#9-welcome-buddies).

Reference: `welcome_note` in [`meetups.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts) and
[`meetup-limits.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetup-limits.ts).

**Outcome** The organizer of an in-person or hybrid Meetup adds a short note on
how to find the group, such as "We are at the long table by the window."
Members who can see the Meetup read it on the details page.

- Up to 1,000 characters, plain text, optional.
- Editing the note is a Meetup change and follows
  [change notices](#3-meetup-change-notices).
- Meet again copies the note.

**Verify** The note saves, shows to members who can see the Meetup, is absent
for online Meetups, and appears in the change summary when edited.

**Virtue Crew at `129cfe1`** The organizer's `welcome_note` is labelled "What to
expect / how to find us", holds up to 1,000 characters, and shows on the
details page to anyone who can open the Meetup, with line breaks kept. Editing
it does not re-propose the Meetup; it refreshes the welcome-buddy details
instead.
[Limit](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetup-limits.ts#L2)
· [Optional note](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L290-L292)
· [Edit without re-proposing](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L1161-L1231)
· [Form field](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L932-L935)
· [Details panel](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L1116-L1119)

**Kept** The 1,000-character plain-text limit, an optional note, display with
line breaks to everyone who can see the Meetup, a hint to keep personal details
out, and editing without asking for fresh replies.

**Different, and why**

- Folkstead calls it the **Arrival note** and shows it in the details list
  beside the location. The label says what the note is for.
- Online Meetups have no note. Virtue Crew keeps one on virtual Meetups.
  Folkstead treats it like the location: the field shows only for in-person
  and hybrid, the form clears it when the mode becomes online, and the API
  rejects a note on an online Meetup ("Remove the arrival note for an online
  meetup."). So switching to online clears the note, and that change appears
  in the change notice.
- Meet again copies the note (this plan's scope). Virtue Crew starts the copy
  with an empty note.
- Members who replied Yes or Maybe get a [change notice](#3-meetup-change-notices)
  naming the arrival note. Virtue Crew only refreshes welcome-buddy details.

**Implementation decisions**

- `arrivalNote` joins the shared Meetup fields contract: trimmed, at most 1,000
  characters, default empty. The detail response carries it. A new
  `arrival_note` column defaults to an empty string (migration
  `0026_meetup_arrival_note`). A Meetup made from a time ballot starts with no
  note.
- Reads use the existing community-scoped detail endpoint, so only active
  members of that community can read the note.
- A note edit is limited to the organizer of an open, upcoming Meetup, the same
  check as other schedule and joining changes. An owner who is not the
  organizer cannot change it.
- A note-only edit records an `arrival-note` change notice for members who
  replied Yes or Maybe and members with an unseen notice. It keeps the
  Meetup's status, proposal revision, replies, and attendance notices, so the
  notice says no new RSVP is needed. A note edit made with a schedule or
  joining change names both, and fresh replies follow the schedule change. The
  notice never stores the note's text. As with other changes, a later notice
  for the same Meetup replaces an unseen earlier one.
- The form names the field "Arrival note (optional)" and says when an edit will
  tell members who replied.

**How to verify** On a phone-width screen: propose an in-person Meetup with an
arrival note; switch the mode to online and back and see the field hide and
keep the draft; open the Meetup as another member and read the note under the
location; reply Yes; edit the note as the organizer; as the member, see the
Meetups notice "Changed arrival note." with "No new RSVP is needed.", and the
Yes kept. An outsider gets the unavailable page. Covered by
`apps/api/src/meetups/meetups.spec.ts`, `meetup-details.spec.tsx`,
`journey.spec.tsx`, and `apps/web-e2e/src/meetup-arrival-note.spec.ts`.

## 9. Welcome buddies

- **Status:** merged in #315
- **Depends on:** Slice 8
- **Parity:** M12
- **Merge:** on green

Members can volunteer or ask one volunteer for a greeting at a confirmed
in-person Meetup. The panel shows each member who can see their name before
they share it, and an arranged greeting can continue in a private message.

Rules:

- Welcome Buddies uses the current Yes RSVP and opens from confirmation until
  the Meetup's scheduled end. A volunteer can accept one request. Only the two
  participants can read it, including when either hides their attendance name.
- A new time or place, cancellation, a changed RSVP, a block, or loss of access
  ends the request and leaves a private notice without a name or reason.
  Restoring access or removing a block does not revive it.
- Incoming requests and ended notices are delivered privately in Meetup details.
  When someone cancels a greeting or withdraws an offer, only the counterpart
  sees the ended notice. Arrival guidance applies to a confirmed Meetup that
  still has a place to go.
- An arrival-note-only edit preserves both the RSVP and the greeting.

## 10. Private feedback

- **Status:** merged in #133
- **Depends on:** shipped Meetups
- **Parity:** M13

Authorized on Dec 12, 2026.

Reference: the `feedback` routes in [`meetups.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts).

**Outcome** After a Meetup, a member who replied can send the organizer a
private note about how it went. Only the organizer reads it.

- Up to 2,000 characters. The author can edit or delete it.
- Available once the Meetup has started. Not available between two members
  when either has blocked the other.
- A Meetup that has feedback cannot be given a new time. The organizer uses
  Meet again, so feedback stays with the occasion it describes.
- Feedback is removed with the Meetup, and the author's name follows the
  [account lifecycle](accounts-and-owner-access.md) when they leave.

**Verify** Only the organizer and the author can read a note; edit and delete;
the block rule; and that owners and admins cannot read it.

**Virtue Crew at `129cfe1`** A member with a current Yes or Maybe reply sends
the organizer feedback once the confirmed Meetup ends, as two optional
answers ("What worked well?" and "What could improve?", up to 2,000 characters
each). One entry per member per Meetup, which the author can edit or delete.
The organizer reads every entry; nobody else does, admins included. Sending
or editing is refused while either of them has blocked the other, with a
message saying so. A Meetup with feedback refuses a new time ("This meetup
has private feedback. Use Meet Again to plan another meetup.").
[Routes](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L1444-L1524)
· [Eligibility and entries](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L233-L267)
· [Time change refused](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L1180-L1190)
· [Limit](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetup-limits.ts#L3)
· [Feedback panel](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetup-feedback.tsx)

**Kept** One private note per member per Meetup, up to 2,000 characters,
edited or deleted by its author and read only by the organizer and the author.
The author's community name shows with it. A block either way stops sending
and editing. A Meetup with feedback keeps its time, and the organizer uses
Meet again.

**Different, and why**

- One plain-text note instead of two prompts. The plan asks for a note about
  how it went; one field is simpler on a phone.
- Opens when the confirmed Meetup starts, not when it ends (this plan's
  scope). A Meetup that was never confirmed, or was cancelled, takes no new
  feedback.
- Any current reply counts: Yes, Maybe, or No, following "a member who
  replied". The organizer cannot send feedback on their own Meetup.
- The organizer does not see a note while either of them has blocked the
  other. Virtue Crew still shows it. Folkstead hides it so a block keeps both
  members apart in this space too.
- A blocked author is not told about the block. Following the
  [direct message rule](community-chat.md#blocking), they see the same
  neutral notice as when the organizer has left: "Private feedback isn’t
  available for this meetup." They can still read and delete their own note.
- No "I attended" checkbox. Replying is the eligibility rule.

**Implementation decisions**

- A `meetup_feedback` table keyed by community, Meetup, and author holds the
  note, a version, and its times. Its Meetup foreign key cascades, so the
  note is removed with the Meetup. Migration `0029_meetup_feedback`.
- The detail response carries `feedback`: for the organizer of a confirmed
  Meetup that has started, `{ role: "organizer", notes }` with each note's
  author name, text, and update time; for a member who replied to a
  confirmed Meetup that has started, or who already has a note,
  `{ role: "author", note, canWrite }`; otherwise `null`, so the panel stays
  hidden before the start.
  Owners and other members get `null`. The existing community-scoped detail
  check applies, so a platform session alone reads nothing.
- `PUT /api/communities/:id/meetups/:meetupId/feedback` takes
  `{ body, expectedVersion }` with the Meetup operation header, like an RSVP.
  A `body` of `null` deletes the note. Sending or editing needs a confirmed
  Meetup that has started, a current reply, an active organizer, and no
  block between the author and organizer; otherwise it answers
  `MEETUP_ACTION_UNAVAILABLE`. Deleting needs only an existing note. A version
  mismatch answers `MEETUP_STALE`, and the operation receipt makes a retry
  safe.
- The author name is the membership's community name, read when shown. A
  member who leaves keeps the name they wrote under, as for posts; account
  deletion will replace it with "Deleted member" when that slice lands.
- A time change already needs an upcoming Meetup and feedback needs one that
  has started, so the two cannot meet. The edit transaction still checks, and
  a change of start, planning zone, or duration on a Meetup with feedback
  answers on the date field: "This meetup has private feedback, so its time
  can’t change. Use Meet again to plan another meetup."
- The details page adds a **Private feedback** panel built from the existing
  panel, field, button, and confirmation controls. The organizer sees the
  notes or "No feedback yet."; the author writes, edits, and deletes with
  shared save confirmations.

**How to verify** On a phone-width screen: as a member, reply to a Meetup the
organizer confirms; after it starts, open it and send feedback, edit it, and
see "Feedback saved."; as the organizer, read the note under **Private
feedback** with the member's name; as an owner who is not the organizer, see
no feedback panel; as the member, delete the note and see the organizer's list
empty. Covered by `apps/api/src/meetups/meetup-feedback.spec.ts`,
`meetup-feedback.spec.tsx`, and `apps/web-e2e/src/meetup-feedback.spec.ts`.

## 11. Quick invites

- **Status:** merged in #323
- **Depends on:** meetups-and-chat/1
- **Parity:** P3, H6, C13
- **Merge:** on green

Members can post a Quick Invite from Meetups or Home for something starting in
the next 24 hours. Members can show interest from the invite page or its
Community Chat card, undo it, and message the organizer. The organizer can edit
or cancel, and ended or cancelled invites appear in History.

Rules:

- A title is limited to 120 characters. The start is in the future and at most
  24 hours away. Each invite is online or has a place name, address, or both.
- The invite uses the community's Meetups switch, active membership, and member
  visibility rules. Only the organizer sees names on the interest list, subject
  to the attendee-name switch and each member's attendance privacy setting.
- Posting saves the invite and its Chat card together. The card reads the
  current invite, and the start time closes active invites on Home and Meetups.
- Quick Invite alerts are an opt-in device category. Queuing, delivery, and the
  worker's lookup apply current eligibility and device timing. The worker
  displays an alert only after confirming the session and timing revision.
- This slice delivers the Quick Invite part of C13.

## 12. Activity ideas

- **Status:** merged in #320
- **Depends on:** meetups-and-chat/1
- **Parity:** P4, H5
- **Merge:** on green

Members suggest activities under Meetups, show interest privately, and offer to
organize. **Create Meetup from idea** fills the proposal's title and description
and links the saved Meetup to the idea. Home links to up to three open ideas
with interest.

Rules:

- Activity Ideas uses the community's Meetups switch and active membership.
  Interest exposes only the count and the viewer's own choice.
- Only the author can close an idea early. Otherwise it closes on conversion
  or expires after 30 days.
- One current volunteer can convert the idea. The proposal and its link are
  saved together, and a retry reuses the proposal. Everyone replies separately.

## 13. Shared Meetup photos

- **Status:** merged in #342
- **Depends on:** chat-follow-ups/1
- **Parity:** M11, S2, C13
- **Merge:** on green

Invited members can upload, view, report, and share Meetup photos into
Community Chat after a confirmed Meetup starts. The organizer can close
uploads while keeping the gallery available. Owners can hide Meetup photos
through Features.

Rules:

- An ordinary Meetup invites active members whose current community membership
  began by the confirmed start, including its active organizer. Gallery, report
  preview, protected content, and Chat use the same invitation rule.
- Each upload requires permission from recognizable people. A retry reuses the
  same upload, and the protected photo store strips metadata.
- The uploader, organizer, owner, and admins can remove a photo. Removal enters
  Activity Log, and the moderation permission grants removal of the exact photo.
- Existing report audiences can read evidence for 30 days after submission,
  even after the live photo is removed or the feature is turned off.

## 14. Video rooms

- **Status:** proposed
- **Depends on:** a cost decision in [monetization](monetization.md)
- **Gates:** separate authorization for the provider account, the secret, and
  the network rule
- **Parity:** M4

Reference: [`daily.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/daily.ts) and `virtualMeetupWindow` in
[`meetup-limits.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetup-limits.ts).

**Outcome** In a community that has video rooms turned on, an online Meetup can
have its own private room, so the organizer does not need to paste a link.

- Daily is the provider (decision 41). A pasted link stays the default, and
  the organizer chooses the room for each Meetup (decision 2).
- The room opens 15 minutes before the start and closes one hour after the
  planned end. **Join video call** appears on the details page in that window.
- Only members who can see the Meetup can join. Folkstead asks Daily for a
  short-lived entry for that member, carrying their community display name
  and nothing else about them.
- The room is deleted when the Meetup is canceled or removed, and re-timed
  when it moves.
- The owner turns rooms on under Admin. The switch is available only where
  the platform allows it, which waits on the cost decision (decision 25).
- The server needs a Daily key kept with the other secrets and an outbound
  HTTPS rule for Daily's address in the deployment's network policy. Rooms
  are off in the hosted demo.

**Verify** The window edges, access for a member who cannot see the Meetup,
room removal on cancel, a Daily outage that leaves the Meetup usable, and that
no key or room address reaches a member who may not join.

## 15. Recurring Meetups

- **Status:** merged in #284
- **Parity:** M9
- **Merge:** on green

[Meet again](#4-meet-again) suggests one editable date for the organizer of
a completed Meetup. Only submitting the proposal creates a new Meetup.

Rules:

- Suggest the same local time seven days after the original start in its
  planning zone. Ask the organizer to correct a skipped time or choose an
  occurrence when the clocks repeat a time.
- Leave the date blank for other members and when the suggested start has
  passed. Always ask for fresh joining details and start with no replies.
- Standing schedules, changes to one or all following dates, and series
  migration remain open under M9. Any future series design must be able to
  receive [Virtue Crew's existing series](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetup-series.ts).
  The [migration plan](virtue-crew-migration.md#open-questions) leaves the
  import design open.

## Slices 16 and 17: RSVP clarity and attendance sharing

Requested by the user on Dec 12, 2026, after using a Meetup's page, and built in
#222 and #227. The full slice text is in those PRs.

### RSVP and attendance rules

- **Answers.** Yes, Maybe, and No are buttons that save when tapped. A hybrid
  Meetup first asks how the member will join. The save is still
  revision-checked, and the page shows only a saved reply as saved. The
  [mobile redesign](mobile-redesign.md) Slice 5 replaced the radio group and
  its explicit save. The selection never depends on colour alone.
- **Attendance sharing.** One setting per community membership, stored by
  Meetups in `meetup_attendance_sharing`, and on when no row exists. It
  applies when attendance is read, to every reply, so the RSVP no longer
  carries a sharing choice. Attendee lists name Yes and Maybe respondents whose
  setting is on, and never No or unanswered replies. Consent is never inferred
  from another community.
- **Names on a No.** The setting above neither grants nor withdraws this. A No
  starts unnamed. A separate choice on that one reply shows the member's name to
  the organizer alone, on the Meetup page, while replies are open and Attendee
  Names is on ([Phone playtest follow-ups](phone-playtest-follow-ups.md) Slice 22).
- **Saving the setting.** `GET` and `PUT /api/communities/:id/attendance-sharing/me`
  act on the caller's own active membership. The `PUT` carries `expectedShown`
  and is refused as stale when the saved value has moved.
- **Chat notices** read the setting when they publish.
  `MeetupChat.attendanceSharingChanged` updates live notices in the same
  transaction as the save.
- **Profile composition.** The profile page takes the Privacy section as a
  composed panel, `profileRoutes(community, { privacy })`, so Profile never
  imports Meetups. It sits in the Edit Profile `settings` slot beside
  Available to Call.

## 16. Prominent RSVP answers

- **Status:** merged in #222
- **Depends on:** shipped Meetups
- **Gates:** none; the user reviewed the mockup on Dec 12, 2026
- **Parity:** M1

**Can you make it?** showed Yes, Maybe, and No as large tiles, with a filled,
checked selection and a "Your reply" status line for the saved answer. The
[mobile redesign](mobile-redesign.md) Slice 5 replaced the tiles and their save
button with answers that save in one tap. See
[RSVP and attendance rules](#rsvp-and-attendance-rules).

## 17. Attendance sharing from privacy settings

- **Status:** merged in #227
- **Depends on:** Slice 16, which edits the same RSVP form
- **Gates:** none
- **Parity:** M6, C15

A per-community **Show my name on Meetups I'm attending** setting, on by
default in the Privacy section of the member's profile, replaces the RSVP
sharing checkbox for attendee lists and Chat attendance notices. See
[RSVP and attendance rules](#rsvp-and-attendance-rules).

## Standing Meetup schedules

Decision 17 in the [parity plan](virtue-crew-parity.md#confirmed-decisions)
carries daily and weekly series. Slice 15 already gives organizers a one-date
suggestion through Meet again. Standing schedules add an explicit Repeat
choice to the normal proposal flow.

Virtue Crew [projects eight weeks and saves selected dates](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetup-series.ts#L41-L239).
Its [proposal flow](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L854-L889)
shows the cadence and end date. [Future edits](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L535-L696)
and [cancellations](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L1271-L1307)
retain exceptions and reserved dates. Carry these outcomes into Folkstead's
existing Meetup, RSVP, and community permissions flows.

Project eight weeks from the stored daily or weekly rule, in the series'
planning time zone. Save ordinary Meetups as dates become current or need an
RSVP, share link, or edit. Saving all projected dates would crowd Upcoming and
Home. Keeping every date virtual would require a separate identity throughout
RSVPs, calendar links, and Chat. Sparse storage lets each saved date use the
existing Meetup identity and revision checks.

### Slice 18 · Series rules and dates

- **Status:** merged in #318
- **Depends on:** Slice 15
- **Parity:** M9
- **Merge:** on green

Added community-scoped series and a pure eight-week projection for unsaved
Meetup dates.

Rules:

- A daily or weekly rule starts at its first ordinal and runs until the next
  rule. Its local end date is inclusive. A series can stop before an ordinal.
- Saved and cancelled ordinals reserve their places in the projection. A saved
  date uses an ordinary Meetup with a unique, immutable series identity.
- Generated dates follow the series' planning zone and preserve elapsed
  duration. Skipped times move forward by the clock gap and repeated times use
  the earlier instant. Manual date entry keeps its existing validation.

### Slice 19 · Save series dates as needed

- **Status:** merged in #345
- **Depends on:** Slice 18
- **Parity:** M9
- **Merge:** on green

Series dates become ordinary Meetups as they come up or when a member replies,
shares, or takes a permitted management action. Organizers can explicitly RSVP
to a series date.

Rules:

- Save the first date with its creation receipt. Save a later date in the
  transaction that performs its first action. Concurrent actions and retries
  use the same Meetup UUID, revisions, and receipts.
- Refill the earliest outstanding date on startup, rollover, or cancellation.
  Skip elapsed dates, cancelled ordinals, and inactive organizers.
- Keep proposal details in the rule's template so changing a saved date
  leaves other dates independent.
- Automatic refill queues no invitations or reminders. Explicit actions
  follow the existing Meetup notification and consent rules.

### Slice 20 · Browse dates and cancel a series

- **Status:** merged in #351
- **Depends on:** Slice 19, community-admin/10
- **Parity:** M9
- **Merge:** on green

Meetups shows one current date per series in Upcoming and groups saved history
in Past. **View series dates** opens individual dates. Organizers and community
admins can cancel one date or stop the series from a selected date.

Rules:

- Group series before pagination and priority limits. Browse dates by actual
  start time. Saved dates keep their Meetup links, confirmations, replies, and
  calendar entries.
- Default to **Only this meetup**. **This and following meetups** sets an
  exclusive stop ordinal. Apply it only to dates that have yet to start, even
  when their actual starts cross. Recheck the reviewed dates and replies in the
  write transaction, using existing community-scoped Meetup permissions.
- Keep cancelled rows and links, and skip cancelled dates during refill.
  Explicit cancellation uses the existing notices and device preferences.
  Automatic refill stays quiet.

### Slice 21 · Review changes to following dates

- **Status:** merged in #353
- **Depends on:** Slice 20
- **Parity:** M9
- **Merge:** on green

Organizers can edit this date or this and following meetups, and review
affected dates, overwritten exceptions, RSVPs that need to be renewed, and
cancellations before applying.

Rules:

- Use the same scope control as cancellation. Title, description, location,
  arrival note, start time, duration, and the inclusive series end date can
  change across following dates. Participation mode, planning zone, and
  meeting links are edited one date at a time.
- Apply by immutable ordinal to dates that have yet to start. Preserve
  earlier dates, already-cancelled ordinals, unrelated exceptions, and the
  links for saved dates. Photos, buddies, and room details belong to each
  Meetup and follow its existing lifecycle.
- Recheck the review and collisions in the write transaction. Use the
  existing RSVP revisions and notices for each changed date. Undo the whole
  write on failure, and replay a successful retry without extra notices.

### Slice 22 · Create a standing schedule

- **Status:** merged in #354
- **Depends on:** Slice 21
- **Parity:** M9
- **Merge:** on green

Organizers can propose a daily or weekly Meetup series in the usual proposal
form, review dates before saving, and confirm or download a calendar file for
each saved Meetup. Members RSVP to each date separately.

Rules:

- Proposals default to **Does not repeat** and use the community time zone.
  A daily or weekly series can run indefinitely or through an inclusive end date.
- Show the next three dates with an option to expand to the first eight weeks.
  Explain clock changes in the planning zone. Changes to the draft clear the
  review, and **Keep editing** returns keyboard focus to **Repeat**.
- Recheck the member- and community-scoped review in the save transaction. Save
  the series, rule, first Meetup, and creation receipt together. Retrying the
  same proposal returns the original saved Meetup.
- The explicit proposal can send one invitation per opted-in member. Refill
  and attaching existing dates stay quiet. Changes and cancellations use the
  existing Meetup notification categories and consent rules.

### Slice 23 · Import synthetic series

- **Status:** merged in #359
- **Depends on:** Slice 22, virtue-crew-migration/3
- **Parity:** M9, O2
- **Merge:** on green

The offline `meetup-series` fixture reconciles two series, four rules, two
cancelled ordinals, four saved Meetups, and five explicit replies. The member
journeys cover standing proposals, independent replies, following-date edits,
cancellation, and past imported dates opened from their mapped Meetup UUIDs.

Rules:

- Convert Virtue Crew's exclusive upper rule bounds into starting ordinals.
  Keep the first local date, planning zone, daily or weekly cadence, wall-time
  precision, inclusive local end date, generation cursor, and exclusive stop.
  Missing frequency means weekly. Folkstead uses the imported cursor as the
  lower bound and skips saved, cancelled, and elapsed dates.
  [Legacy rule and generation source](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetup-series.ts#L41-L160)
- Keep saved ordinals, actual UTC starts, status, and adjustment evidence,
  even when dates cross in time or a saved date sits at the stop. Bind replies
  at their original relative proposal revision. A deletion that left only an
  ordinal reservation supplies no Meetup ID or reply to recover.
  [Legacy cancellation and saved dates](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L1271-L1307)
- Map series and saved Meetup IDs within the destination community. Reconcile
  counts and links in the same transaction as identity and reply writes.
  Report missing joining details by source ID and leave provider rooms behind.
  Imported accounts stay staged, and the fixture writes no outbound work.
  Account claims, real-data rehearsal, and redirects require separate
  authorization.

### Slice 24 · Carry Over Yes Replies on Same-Day Time Change

- **Status:** merged in #377
- **Depends on:** meeting-slot-discovery/1
- **Merge:** on green
- **Parity:** M8

When an organizer moves a Meetup to another time or length on the same day, a
`Yes` stays if the member's saved usual times cover the new time. Everyone else
is asked again.

Rules:

- The old and new starts share a calendar day in an unchanged planning zone,
  and participation mode, location, and meeting link are unchanged. An arrival
  note can change too. Any other schedule or joining change resets every reply.
- A `Yes` stays when the active member has a saved time zone and has marked
  every day part the new time touches, read in that zone. The end is exclusive,
  so a Meetup that ends at noon is a morning. `Maybe` and `No` never carry over.
- The reply moves to the next proposal revision with its participation mode.
  The Meetup returns to Proposed, welcome greetings end, and confirming again
  queues a reminder for the carried reply.
- Published attendance notices stay for carried members and are withdrawn for
  the rest. A pending notice keeps its due time.
- Edits to one series date and to following dates apply the same rules to each
  date. The review says replies "may need to be renewed" when a `Yes` could stay.
- A carried member's change notice says "Your Yes still stands." Others see
  "RSVP again". Organizers are told only that some replies may be kept, never
  which or why. Usual Times discloses that others may infer a free time.

Differs from [Virtue Crew](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/server/src/meetups.ts#L769-L960)
by using day parts in place of exact hours (decisions 3 and 58).

### Slice 25 · Community Live Updates Stream and Meetup Pages

- **Status:** merged in #380
- **Merge:** on green
- **Parity:** M14

Open Meetup list, detail, and edit pages pick up other members' changes without
a reload, through one wakeup stream per tab that the whole community shares.

Rules:

- The community frame opens `GET /api/communities/:id/events`, which is part of
  core and works with Chat or Meetups off. It carries only a topic name. The
  page then reads the API as usual, so no one learns of something they cannot see.
- The stream checks the account on connect, and the session and membership
  before each delivery and every 15 seconds. It closes when access ends or the
  server stops. A hidden tab closes its stream, and a visible tab catches up
  each time it opens.
- Every saved Meetup, RSVP, time ballot, and photo change wakes the community
  after commit. Refused and repeated requests wake no one. A feedback change
  wakes its author, and the organizer if they can see the author. A greeting
  change wakes the two members, and the attending members whose list of
  volunteers changes.
- A page with nothing unsaved updates in place. With a feedback draft,
  a reply on its way, an open sheet or confirmation, or an edit form, it keeps what it shows and offers
  "This meetup was updated." with **Refresh**. Refreshing keeps the draft.
- Time ballot and series dates pages, dismissed change notices, and the
  attendance name setting do not update live.

Differs from [Virtue Crew](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/client/src/meetups.tsx#L78)
by sharing one stream across areas and by asking before it replaces unsaved work
(decision 59).

### Slice 26 · Live Updates on Home, Quick Invites, Activity Ideas, and Discussions

- **Status:** merged in #383
- **Merge:** on green
- **Parity:** M14

Open Home, Quick Invites, Activity Ideas, and Discussions pages pick up other
members' changes without a reload, through the stream from Slice 25.

Rules:

- A change wakes only the topics whose pages show it, after commit. Refused and
  repeated requests wake no one. Quick Invite and Activity Idea changes also
  wake Home, except offering to organize an idea, which Home does not show.
  Discussions wake only Discussions, which Home does not show either.
- Home also follows Meetups, joins, chat messages, announcements, and scheduled
  posts such as celebrations. Reading Chat wakes only the reader's own pages.
  Direct messages, feedback, and welcome requests never wake Home.
- Home updates in place, and a failed live read leaves it as it was.
- Other pages follow the rule from Slice 25. With a draft, an open
  confirmation, or older pages loaded, a page offers its update with
  **Refresh**, and refreshing keeps the draft. An edited Quick Invite takes the
  latest details in the fields the organizer has not changed.

Differs from [Virtue Crew](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/client/src/meetups.tsx#L78)
as Slice 25 does (decision 59).

## Later candidates and boundaries

Slices 8 to 15 and 18 to 23 above supersede the parts of this section about activity ideas,
spontaneous invitations, arrival notes, buddies, standing series, photos,
feedback, and built-in video. The rest stands.

Consider live Meetup cards after [base Chat](community-chat.md) lands. Keep them
community-scoped and resolve their current state from Meetups. Try activity ideas and spontaneous
invitations in Chat before adding separate workflows. Consider a structured
arrival or access note before buddy matching. Revisit weekly series and saved
availability when actual Meetup use demonstrates the need. Defer daily series,
photos, private feedback, and push reminders. Leave built-in video, calendar
sync, public decline lists, and platform-wide availability outside this plan.

Folkstead retains hybrid support, external HTTPS meeting links, consented attendance
sharing, and revision-bound RSVPs. Virtue Crew informed the list, calendar,
change summaries, and Meet Again. The time ballot is a Folkstead proposal that
uses event-specific choices in place of a standing availability profile.
[Virtue Crew Meetup flows](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx) ·
[Change summaries](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/home-meetup-changes.ts) ·
[Planning help](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/help-content.tsx)

## Verification for implementation threads

Start with focused failing checks for the acceptance cases above, implement the
slice, rerun the focused checks and relevant existing Meetup regressions, then
run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and the browser
journeys for the features the change touches before pushing. All should pass;
CI runs the full journey suite as the source of truth. Check affected API and browser paths using an isolated preview
and fixture data before opening the feature PR. Keep the preview running through
current-head CI and provide the user a short walkthrough with expected results.
