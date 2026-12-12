# Meetup Follow-ups Implementation Plan

Status: Upcoming Meetup priorities and calendar download merged in PRs #15 and
#19. Meetup change notices merged in PR #23. Meet again and the time ballot are implemented. Instant Upcoming and Past
switching merged in PR #76. The optional cross-fade is implemented.

> **Execution**  Use `waypoint:executing-plans` for coupled tasks within a slice.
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

## Thread order

| Thread | Scope | Dependencies |
| --- | --- | --- |
| 1 | [Upcoming Meetup priorities](#1-upcoming-meetup-priorities) | Shipped Meetups |
| 2 | [Calendar download](#2-calendar-download) | Shipped Meetups. Can run alongside 1 |
| 3 | [Meetup change notices](#3-meetup-change-notices) | 1 for placement in Upcoming |
| 4 | [Meet again](#4-meet-again) | Shipped Meetups. Coordinate details-page edits with 2 |
| 5 | [Time ballot](#5-time-ballot) | 1 for the Upcoming page. Coordinate proposal-form changes with 4 |
| 6 | [Instant Upcoming and Past switching](#6-instant-upcoming-and-past-switching) | 1 and 5 for the Upcoming page. Merged in PR #76 |
| 7 | [Upcoming and Past cross-fade](#7-upcoming-and-past-cross-fade) | 6. Optional, its own PR so it can be reverted alone. Implemented |

The order is a priority recommendation. Avoid concurrent editing of the same
Meetup files. Each section below defines a complete user outcome and the tests
for it. The implementation thread can refine file-level tasks against its base.

## 1. Upcoming Meetup priorities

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

Status: Merged in PR #19 at `a4ef268`.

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

Status: Merged in PR #23.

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

Status: Implemented.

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

Status: Implemented.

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

Status: Implemented. Merged in PR #76.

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

Status: Implemented. Optional.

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

**As implemented.**

- The **Upcoming** and **Past** links set the router's `viewTransition` option,
  unless the viewer prefers reduced motion. No other link or route uses it. The
  router wraps only the commit in the transition, after the chosen view's data
  arrives, so a slow load still shows the busy list from Slice 6.
- `.meetup-view` has `view-transition-name: meetup-view`. Its fade and size
  change last 150 ms. The page snapshot (`root`) does not animate, so the
  header, **Find a time**, and the tabs stay still.
- On phones, the fixed bottom navigation has its own still layer during the
  switch. Without it, the fading list layer painted over the navigation, so the
  bar seemed to vanish and reappear.
- Without `document.startViewTransition`, the router commits directly and the
  switch is the Slice 6 swap. Under reduced motion the links start no
  transition.
- Journey tests cover the missing API, one transition per view switch and none
  for Refresh or other navigation, and no transition under reduced motion.
  Reverting the slice means reverting the link option, the CSS block after
  `.meetup-view[aria-busy="true"]`, and those tests.

## Later candidates and boundaries

Consider live Meetup cards after [base Chat](community-chat.md) lands. Keep them
community-scoped and resolve their current state from Meetups. Try activity ideas and spontaneous
invitations in Chat before adding separate workflows. Consider a structured
arrival or access note before buddy matching. Revisit weekly series and saved
availability when actual Meetup use demonstrates the need. Defer daily series,
photos, private feedback, and push reminders. Leave built-in video, calendar
sync, public decline lists, and platform-wide availability outside this plan.

Folkstead retains hybrid support, external HTTPS meeting links, opt-in attendance
sharing, and revision-bound RSVPs. Virtue Crew informed the list, calendar,
change summaries, and Meet Again. The time ballot is a Folkstead proposal that
uses event-specific choices in place of a standing availability profile.
[Virtue Crew Meetup flows](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx) ·
[Change summaries](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/home-meetup-changes.ts) ·
[Planning help](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/help-content.tsx)

## Verification for implementation threads

Start with focused failing checks for the acceptance cases above, implement the
slice, rerun the focused checks and relevant existing Meetup regressions, then
run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm e2e`.
All should pass. Check affected API and browser paths using an isolated preview
and fixture data before opening the feature PR. Keep the preview running through
current-head CI and provide the user a short walkthrough with expected results.
