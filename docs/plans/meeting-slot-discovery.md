# Meeting slot discovery

**Status:** complete

All four slices have merged, in #95, #109, #219, and #215. Learning from RSVP
and attendance history, and the other ideas under [To do later](#to-do-later),
are not authorized.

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
  read them. Exception under parity decision 58: when an organizer moves a
  Meetup to another time on the same day, carrying over a named **Yes** reply
  ([Meetup follow-ups Slice 24](meetup-follow-ups.md#slice-24--carry-over-yes-replies-on-same-day-time-change))
  can indicate that the member's usual times cover the new time; Usual Times
  discloses this.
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
  again and a reschedule. The proposal form introduces the cards with
  "Pick a time. Suggestions come from the usual times 9 of 14 members shared."
  When nobody has shared or the totals cannot be loaded, the cards are
  absent and manual entry remains available.
- **Ranking.** Times that suit nobody are left out. The rest are ordered by
  how many members they suit, then by day from Monday and time of day from
  morning. At most five are shown.
- **Find a Time.** **Add** fills the first empty time, or adds a third time
  when both are filled. With three filled, **Add** is unavailable and a line
  says to clear one. A suggestion already among the times cannot be added
  twice.
- **Proposal form.** Choosing **Use this time** fills **Date** and **Starts**.
  The card stays selected while the start is on that date in that day part.
  Pick a nearby start or type one. **Find a Time** keeps its rows and **Add**.
- **Whole Meetup.** For a resolved start and duration, the proposal form
  counts members whose usual times cover every part of the window in their
  own saved zone. Only sharers with a usable zone enter this denominator.
  Everyone else is unknown. If nobody qualifies, the form omits the count.
  See [Phone playtest follow-ups, Slice 13](phone-playtest-follow-ups.md#slice-13--pick-and-refine-a-time-m3).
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
  `POST /api/communities/:id/suggested-times/window` takes only a UTC start
  and duration in minutes. With Meetups enabled, active members can read
  the totals for active members, sharers, sharers with usable zones and
  those whose usual times cover the whole window.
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

A member who answers No can choose one optional reason. The organizer and
owners see totals in the Attendance panel, and the organizer is offered
**Change the time** when the time is the leading reason. See
[Boundaries to keep](#boundaries-to-keep).

## Slice 4: Available to call

- **Status:** merged in #215
- **Depends on:** Slice 1, [Phone and
  Email](profile-fields.md#slice-b--phone-and-email)
- **Parity:** P5

A member can show an **Available to call** badge in one community's directory
and on their profile during their usual times, without revealing those times.
See [Boundaries to keep](#boundaries-to-keep).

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
memberships, since totals must stay per community. The proposal form now
resolves a dated window, but its count still uses usual times alone.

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
- **Decline reasons** are a nullable `decline_reason` on `meetup_rsvp`: `time`,
  `place`, or `not-this-time`. The place reason isn't offered for online
  Meetups. The reason is cleared when the answer leaves No, and it belongs to
  one proposal revision. Only the organizer and owners receive
  `declineReasons` totals, from active members' current replies. Only the
  organizer sees the **Change the time** prompt.
- **Available to call** is opt-in per membership and needs saved usual
  times. The server computes it on each request from the grid and the
  device zone recorded on the account. Responses carry only
  `availableToCall`, never the grid, zone, or day part. A block in either
  direction hides it from both members. Usual Times owns the rule and
  contributes it as a member badge and a member setting. Members and Profile
  Dates no longer import it, and an owner can turn it off for the community;
  see [Community features](community-features.md#slice-2-member-badges-and-member-settings).

## Open questions

Decided on Dec 11, 2026: the hours each time of day covers, the three decline
reasons with one choice at most, one grid per account in place of one per
community, a reminder at most once a week, and 10:00 AM as the default
start for a morning suggestion.
