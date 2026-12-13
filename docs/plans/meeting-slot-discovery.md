# Meeting slot discovery

**Status:** active

Authorized on Dec 11, 2026 as three slices, each in its own PR from fresh
`master`. Learning from RSVP and attendance history is not authorized.

**Goal** Help organizers pick Meetup times that suit more members, without
asking members to maintain a detailed schedule.

## Why not a weekly schedule

Virtue Crew's **My Free Time** asks each member for a usual week, specific
dates, and exceptions, and uses the saved answers to rank suggested times when
someone plans a Meetup. About one member in three filled it in. The likely
causes are the effort of entering a schedule and the fact that many people's
weeks are not predictable enough to write down.

Reference, Virtue Crew at `59f08a4f1139973cdc8a1db63acb170598594282`:
[free time editor](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/free-time.tsx)
· [suggested times when planning](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L1678-L1755).
Carry forward the outcome, suggested times with a count of members who can
make each. Do not carry forward the hour-by-hour editor.

Folkstead already has the [time ballot](meetup-follow-ups.md#5-time-ballot),
which asks about two or three specific times for one Meetup. It costs the
organizer effort: they must think of the candidate times and wait for answers.
The ideas below should reduce that effort.

## Slices

The preferred direction below was authorized for implementation on Dec 11,
2026. Run one slice per thread and start the next only after the previous PR
merges. Reconfirmation was first planned as its own slice and is now part of
Slice 1.

## Preferred direction

The details below were confirmed on Dec 11, 2026.

1. **Usual times.** A member marks when they are usually free on a small grid
   with the seven days down the side, labeled "Mon" to "Sun", and morning,
   afternoon, and evening across the top. Each day and each time of day is a
   labeled button: pressing it fills all of its cells, or clears them when
   they are already full. Days run down the grid so every button keeps a 44px
   target at phone width. The grid belongs to the member's account and
   applies in every community they belong to, so they fill it in once. It is
   optional and not part of onboarding.
2. **A reminder after an RSVP.** Saving an RSVP is the moment to keep usual
   times current. A quiet line under the RSVP form invites a member with no
   grid to set one, and asks a member whose grid has not been checked for a
   week whether it is still right, answerable in one tap.
3. **A reason when declining.** A member who answers No sees the reasons as
   buttons, each chosen with one press, not a dropdown. The reason is
   optional and saves with the RSVP. It tells the organizer whether to move
   the Meetup or leave it.

With 1 in place, **Find a time** and the manual proposal form suggest candidate
times, each with a count such as "Suits 6 of 9" among members who shared usual
times. A member who shared nothing counts as unknown, not unavailable. This
addresses the organizer effort noted above.

## Slice 1: Usual times

- **Status:** merged in #95

A member marks when they are usually free, once for every community, and a line
after an RSVP keeps it current.

The first version of this slice kept a grid per community membership and
showed it in a panel after a member's first RSVP. Before it merged, the user
chose one grid per account instead: when a person is free does not depend on
the community, and a member of several communities should not fill in
several grids.

- **Grid.** Days run down the side and Morning, Afternoon, and Evening run
  across the top, with their hours underneath: before noon, noon to 5, and
  after 5. Every label and every cell is a button of at least 44px. A cell
  shows a check mark when selected, so the state does not depend on color.
- **Page.** The account menu has **Usual Times**, which opens "When Are You
  Usually Free?" at `/account/usual-times`. The page says the times apply in
  every community the member belongs to, and has one action, **Save times**.
- **Reminder.** After a member saves an RSVP with an answer, a line appears
  under the RSVP form when a reminder is due. It is not a panel and does not
  take focus.
  - With no grid: "Tell organizers when you're usually free." with a link to
    the page and **Not now**. **Not now** is remembered for the account, so
    the line does not return; the page stays in the account menu.
  - With a grid last saved or confirmed more than seven days ago: "Are your
    usual times still right?" with **Yes** and a link to update them.
  - Otherwise nothing.
- **Storage.** One `account_usual_times` row per account holds the selected
  day and time-of-day pairs and when the member last saved, confirmed, or
  dismissed. A member with no row or an empty grid has shared nothing.
- **API.** `GET` and `PUT /api/account/usual-times` read and replace the
  caller's own grid. `PUT /api/account/usual-times/confirm` records **Yes**
  and `PUT /api/account/usual-times/dismiss` records **Not now**; neither
  changes saved times. A save replaces the whole grid, so a retry is safe
  and the last save wins. No route accepts an account or membership id, and
  no other response includes usual times, so owners and organizers cannot
  read them.
- **Failures.** A failed save, confirmation, or dismissal keeps the member's
  selection and shows the error beside the action. Actions are disabled
  while a request is pending.

Reference: Virtue Crew's
[free time editor](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/free-time.tsx)
at `59f08a4f1139973cdc8a1db63acb170598594282`. Carried forward: a member
records when they are usually free. Intentional differences: 21 coarse cells
in place of an hour-by-hour week, no specific dates or exceptions, and a
reminder after an RSVP, for the reasons under
[Why not a weekly schedule](#why-not-a-weekly-schedule).

Verification: API tests cover sign-in, validation, isolation between
accounts, when each reminder is due, and that the shared profile and member
directory omit usual times. A browser journey at phone width covers the
reminder, row and column fills, 44px targets, no horizontal scrolling at
320px, saving, dismissal, and the account menu entry.

## Slice 2: Suggested times

- **Status:** merged in #109
- **Depends on:** Slice 1

**Find a time** and the proposal form suggest times with a count of members each
suits.

- **Suggestion.** A day plus a time of day, since that is all the grid
  captures, shown as "Thursday evening" with a count such as "Suits 6 of 9".
  The denominator is active members of this community who shared usual
  times. A member who shared nothing is unknown, not unavailable.
- **Where.** A **Suggested times** group in the **When** section, above the
  time fields, in **Find a Time** and in the proposal form, including Meet
  again and a reschedule. It opens with "From the usual times 9 of 14 members have
  shared." When nobody has shared, or the totals cannot be loaded, the group
  is absent and the form works as before.
- **Ranking.** Times that suit nobody are left out. The rest are ordered by
  how many members they suit, then by day from Monday and time of day from
  morning. At most five are shown.
- **Find a Time.** **Add** fills the first empty time, or adds a third time
  when both are filled. With three filled, **Add** is unavailable and a line
  says to clear one. A suggestion already among the times cannot be added
  twice.
- **Proposal form.** **Use** fills **Date and time**.
- **Default start.** A suggestion fills the next date after today that falls
  on its day, in the planning zone, at 10:00 AM for a morning, 2:00 PM for an
  afternoon, and 6:30 PM for an evening. The field stays editable.
- **API.** `GET /api/communities/:id/suggested-times` returns the number of
  active members, the number who shared, and up to five day and time-of-day
  pairs with a total each. Only an active member of that community can read
  it; anyone else gets the same not-found response as other community
  routes. Totals count that community's active members only, so nothing
  reveals another community's membership. The response has no names or
  member ids, and organizers and owners get the same totals as any member.
- **Demo.** Some demo people have usual times, so the local preview shows
  varied counts.

Reference: Virtue Crew's
[suggested times when planning](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L1678-L1755)
at `59f08a4f1139973cdc8a1db63acb170598594282`. Carried forward: suggested
times with a count of members who can make each, and a line saying how many
members the counts draw on. Intentional differences: a suggestion is a day
and a time of day in place of an exact start within a chosen date range,
because the grid is coarse; suggestions sit above the ordinary time fields
in place of a separate tab, so adding one and adjusting it happen in one
place; and they also feed the ballot, which Virtue Crew does not have.

Verification: API tests cover sign-in, membership, inactive members,
isolation between communities with shared members, counts, ranking, and the
limit. A browser journey at phone width covers the counts, adding two
suggestions to a ballot, editing a filled time, using a suggestion in the
proposal form, 44px targets, no horizontal scrolling at 320px, a second
community's separate totals, and a community where nobody has shared.

## Slice 3: Decline reason

- **Status:** merged in #219
- **Parity:** M7

A member who answers No can give a reason with one press; the organizer sees
totals.

On Dec 12, 2026 the user approved option A of the mockup: totals in the
Attendance panel, and a prompt to change the time when that is the leading
reason.

- **Member.** When a member answers No, the RSVP form shows "What's in the
  way? (optional)" with the line "The organizer sees how many chose each
  reason, never who." The reasons are full-width toggle buttons of at least
  44px, each with a check mark when chosen: "The time doesn't work", "The
  place doesn't work", and "Not for me this time". One press chooses a
  reason, a second press clears it, and choosing another replaces it. The
  place reason is hidden for online Meetups.
- **Saving.** The reason saves with the existing **Save RSVP** action and its
  retry protection. Changing the answer away from No clears it, in the form
  and on the server.
- **Organizer.** Under the Yes, Maybe, and No counts, the Attendance panel
  shows "Why people said No": a total for each reason that applies to the
  Meetup, a "No reason given" total, and "Totals only. Nobody's reason is
  shown." The organizer and community owners see it once someone has said
  No. Other members see only the three counts.
- **Prompt.** When "The time doesn't work" has more than each other reason,
  the organizer also sees "Most who said No say the time doesn't work." with
  **Change the time**, which opens the existing edit form, where suggested
  times help pick a new one. Owners see the totals without the prompt.
- **Storage.** A nullable `decline_reason` on `meetup_rsvp`, so a reason
  belongs to one membership's reply to one proposal revision. A reschedule
  starts a new revision, so earlier reasons stop counting with earlier
  replies.
- **API.** `PUT .../rsvp` accepts `declineReason`, one of `time`, `place`,
  and `not-this-time`, or null. The contract rejects a reason with any answer
  but No, and the server rejects `place` for an online Meetup. The Meetup
  detail response carries `declineReasons` totals for the organizer and
  owners and null for everyone else. Totals count active members' current
  replies only and never include names or member ids.

Reference: Virtue Crew at `129cfe19776d396367aba4bea42b42416d7152ee` has no
decline reasons. Checked:
[the RSVP write](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L740-L780),
which stores only the answer, and
[the organizer's Replies panel](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L1405-L1420),
which shows Can make it, Maybe, Can't make it, and Awaiting reply only to
the organizer, beside the way to propose a replacement time. Carried
forward: organizer-only totals beside the way to change the time.
Intentional differences: the reason itself, and owners seeing the totals
too, as the plan's boundaries require. Verify with the browser journey
below.

Verification: contract tests for reason values and a reason with Yes or
Maybe. API tests for the place reason on an online Meetup, totals for the
organizer and owners, null totals for other members, no member ids,
isolation between communities, the reason cleared when the answer leaves
No, and a retried save. Component tests for both views. A browser journey
at 320px with no horizontal scrolling and at desktop width: a member
declines with a reason and the organizer sees the totals and the prompt.

## Slice 4: Available to call

- **Status:** merged in #215
- **Depends on:** Slice 1, [Phone and
  Email](profile-fields.md#slice-b--phone-and-email)
- **Parity:** P5

Authorized on Dec 12, 2026.

**Outcome** A member can choose to show an **Available to call** badge on
their community profile and in the directory during their usual times.

- Off by default. The member turns it on for each community separately
  ([parity decision](virtue-crew-parity.md#confirmed-decisions) 4).
- The badge follows usual times by day part, in the member's own time zone.
  It never shows the usual times themselves.
- The badge says nothing about a phone number. Who sees the number is the
  member's choice on the Phone field in [profile fields](profile-fields.md#additional-widgets).
- A block between two members hides the badge from both.
- A suspended member, a former member, and anyone outside the community see
  nothing.

Decided on Dec 12, 2026 while planning the slice:

- **Time zone.** The device's zone is recorded on the account when usual
  times are saved, and when the switch is turned on if no zone is recorded
  yet (grids saved before this slice). A device zone that is not a valid
  IANA zone is left out, so saving usual times never fails on it. The zone is
  never returned by any route, including to the member.
- **Switch.** An **Available to Call** panel on Edit Profile, after the
  profile fields, with the checkbox "Show when I'm available to call". It
  saves on change, with the pending state in the control, an inline error,
  and a shared success notice. It is loaded with Edit Profile, so it has no
  loading state of its own.
- **Usual times first.** Turning it on needs a saved grid; the API refuses
  otherwise, and the switch is disabled with a link to set usual times. A
  member who is on and later clears the grid can still turn it off, and the
  badge stays hidden until times return. Without this, an early opt-in
  would start showing a badge later from a page that promises organizers
  see only totals.
- **Computed per request.** The server works out the current day and day
  part in the member's zone when the directory or a profile is read, and
  returns only `availableToCall: true` or `false`. No grid, zone, or day
  part is in any response. Day parts match Slice 1: before noon, noon to 5,
  and after 5.
- **Who sees it.** Active members of the community. The member sees their
  own badge, the only sign the setting works. A block in either direction
  hides it from both members; other members still see it.
- **Ownership.** Usual Times owns the opt-in table and the rule; Direct
  Messages owns the block lookup; Members and Profile Dates ask Usual Times
  for the badge.

Storage: a nullable `time_zone` on `account_usual_times`, and an
`available_to_call` row per community membership that is on.

API: `GET` and `PUT /api/communities/:id/available-to-call/me` read and set
the caller's own switch, `{ on, hasUsualTimes }`. Only an active member of
that community can use them; anyone else gets the same not-found response
as other community routes. `PUT /api/account/usual-times` accepts an
optional `timeZone`. The directory entry and the shared profile gain
`availableToCall`.

Reference: Virtue Crew at `129cfe19776d396367aba4bea42b42416d7152ee`:
the [`available-to-call` help topic](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/help-content.tsx#L122-L125),
the [setting](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/profile.tsx#L486-L489),
the [per-request check](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts#L243-L276),
the [badge](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/crew-profile.tsx#L36-L58),
and the [block topic](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/help-content.tsx#L139-L143).
Carried forward: an opt-in setting titled "Show when I'm available to
call", off by default; a badge reading "Available to call" in the directory
and on the profile; a check on the server for each request against the
member's saved free time in their own zone; exact hours kept private; the
phone number's audience kept separate; and a block hiding the badge both
ways. Intentional differences: the badge follows Slice 1's day parts, not
exact windows; it is turned on per community, since profiles are separate
in each; the zone comes from the device when usual times are saved, in
place of a time zone field on the profile, because Folkstead has no member
zone setting yet (parity row P2); and turning it on needs saved usual times.
How to verify: the browser journey below, and comparing the copy with the
help topic.

Verification: contract tests reject extra keys and invalid zones. API tests
cover each day-part boundary (11:59, 12:00, 16:59, 17:00, and midnight),
one instant that is a different day in two zones, a clock change, the
opt-in in each community, the grid requirement, a block in either
direction, suspended and former members and other communities, and that no
response includes usual times or the zone. Web component tests cover the
badge and each state of the switch. A browser journey with a fixed browser
zone sets a full grid, turns the badge on, and checks that another member
sees it in the directory and on the profile at phone and desktop widths,
that the second community shows none, and that turning it off removes it.
Demo people in one community have the badge on.

## To do later

**Learn from RSVP and attendance history.** Use past replies and attendance to
show which days and times draw the most members in a community, and to rank
suggested times before anyone has saved a preference. Needs enough Meetup
history to be meaningful, so it follows the preferred direction.

**Check suggested times against Meetups already planned.** Requested on Dec
11, 2026 for a later slice; not yet authorized or designed. When counting who
a suggested time suits, take into account the Meetups a member is already
committed to at that time, so a time that clashes with a confirmed Meetup
does not count as free for the members going to it. To decide when it is
designed: which Meetups count (confirmed only, or proposed too), which
replies count (Yes only, or Maybe too), whether Meetups in the member's
other communities count, and how to do that without revealing those
memberships, since totals must stay per community. A suggestion would need a
date, not only a day of the week, for a clash to mean anything.

## Considered and set aside

- **Asking only for times that never work.** Not chosen.
- **Standing slots for recurring groups.** Not chosen. Weekly series remain a
  [later candidate](meetup-follow-ups.md#later-candidates-and-boundaries).
- **Calendar sync** is covered separately in
  [native app and phone calendar](native-app-and-calendar.md).

## Boundaries to keep

- Usual times belong to the member's account and count in every community
  they belong to. A community sees only its own totals, and nothing reveals
  which other communities a member belongs to. Decline reasons and anything
  learned from history belong to one community membership.
- Organizers and owners see totals, never an individual's preferences or
  reasons. This matches the ballot, and it keeps the existing exclusion of
  public decline lists. Small groups can sometimes infer individuals from
  totals. That is accepted for now, with no minimum group size.
- Everything is optional. A member who shares nothing can still be invited and
  reply as today.

## Open questions

Decided on Dec 11, 2026: the hours each time of day covers, the three decline
reasons with one choice at most, one grid per account in place of one per
community, a reminder at most once a week, and 10:00 AM as the default
start for a morning suggestion.
