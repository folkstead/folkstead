# Meeting slot discovery

Status: Authorized on Dec 11, 2026 as four slices, each in its own PR from
fresh `master`. Slice 1 (usual times) is implemented. Slices 2 to 4 follow in
order. Learning from RSVP and attendance history is not authorized.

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
2026 as these slices, in this order. Run one slice per thread and start the
next only after the previous PR merges.

| Slice | Outcome | Depends on | Status |
| --- | --- | --- | --- |
| 1. Usual times | A member marks when they are usually free, from a prompt after their first RSVP or from their profile | | Implemented |
| 2. Suggested times | **Find a time** and the proposal form suggest times with a count of members each suits | 1 | Authorized |
| 3. Decline reason | A member who answers No can give a reason with one press; the organizer sees totals | | Authorized; organizer view needs a mockup review |
| 4. Reconfirmation | A member confirms with one tap that saved usual times still hold | 1 | Authorized; timing and placement need a decision |

## Preferred direction

The details below were confirmed on Dec 11, 2026.

1. **Usual times.** A member marks when they are usually free on a small grid
   with the seven days down the side, labeled "Mon" to "Sun", and morning,
   afternoon, and evening across the top. Each day and each time of day is a
   labeled button: pressing it fills all of its cells, or clears them when
   they are already full. Days run down the grid so every button keeps a 44px
   target at phone width. Show the grid once as a
   dismissible prompt after a member's first RSVP, and keep it editable from
   their community profile. It is optional and not part of onboarding.
2. **One-tap reconfirmation.** Occasionally ask a member who saved usual times
   whether they still hold, answerable in one tap, so saved answers do not go
   stale. Depends on 1.
3. **A reason when declining.** A member who answers No sees the reasons as
   buttons, each chosen with one press, not a dropdown. The reason is
   optional and saves with the RSVP. It tells the organizer whether to move
   the Meetup or leave it.

With 1 in place, **Find a time** and the manual proposal form suggest candidate
times, each with a count such as "Suits 6 of 9" among members who shared usual
times. A member who shared nothing counts as unknown, not unavailable. This
addresses the organizer effort noted above.

## Slice 1: Usual times

Status: Implemented.

- **Grid.** Days run down the side and Morning, Afternoon, and Evening run
  across the top, with their hours underneath: before noon, noon to 5, and
  after 5. Every label and every cell is a button of at least 44px. A cell
  shows a check mark when selected, so the state does not depend on color.
- **Profile.** Edit Profile has a **Usual Times** panel that links to a page
  titled "When Are You Usually Free?" at `/c/$slug/profile/usual-times`. The
  page has one action, **Save times**.
- **Prompt.** After a member saves an RSVP with an answer, the Meetup page
  shows the same grid in its own panel with **Save times** and **Not now**.
  The server decides whether the prompt is due: the member has replied to a
  Meetup in this community and has neither saved usual times nor pressed
  **Not now**. A member who ignores the prompt sees it again after their next
  RSVP. Organizers cannot RSVP to their own Meetups, so they reach the grid
  from their profile.
- **Storage.** One `member_usual_times` row per community membership holds
  the selected day and time-of-day pairs. The row exists once the member has
  saved or pressed **Not now**. A member who saved an empty grid has shared
  nothing.
- **API.** `GET` and `PUT /api/communities/:id/usual-times/me` read and
  replace the caller's own grid, and
  `PUT /api/communities/:id/usual-times/me/prompt/dismiss` records **Not
  now** without changing saved times. A save replaces the whole grid, so a
  retry is safe and the last save wins. No route accepts another member's
  id, and no other response includes usual times, so owners and organizers
  cannot read them.
- **Failures.** A failed save or dismissal keeps the member's selection and
  shows the error beside the action. Actions are disabled while a request is
  pending.

Reference: Virtue Crew's
[free time editor](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/free-time.tsx)
at `59f08a4f1139973cdc8a1db63acb170598594282`. Carried forward: a member
records when they are usually free, per community. Intentional differences:
21 coarse cells in place of an hour-by-hour week, no specific dates or
exceptions, and a prompt after the first RSVP in place of a standing
destination, for the reasons under
[Why not a weekly schedule](#why-not-a-weekly-schedule).

Verification: API tests cover sign-in, membership, suspended members,
validation, isolation between communities and between members, when the
prompt is due, and that the shared profile and member directory omit usual
times. A browser journey at phone width covers the prompt, row and column
fills, 44px targets, no horizontal scrolling at 320px, saving, dismissal, and
editing from the profile.

## Slice 2: Suggested times

Status: Authorized. Depends on Slice 1.

- A suggestion is a day plus a time of day, since that is all the grid
  captures. Each shows a count such as "Suits 6 of 9", where the denominator
  is members who shared usual times. Say how many have shared, for example
  "From the usual times 9 of 14 members have shared."
- In **Find a time**, adding a suggestion fills in a ballot time with an
  editable default start: 6:30 PM for an evening and 2:00 PM for an
  afternoon. The morning default is open.
- Offer the same suggestions in the manual proposal form.
- Show totals only, never names.

## Slice 3: Decline reason

Status: Authorized. Where the organizer sees the totals needs a mockup review
before implementation.

- When a member answers No, show the reasons as buttons under the question
  "What's in the way?", marked optional, with the line "The organizer sees
  how many chose each reason, never who." One press chooses a reason and a
  second press clears it. A member can choose one at most.
- Reasons: "The time doesn't work", "The place doesn't work", and "Not for me
  this time". Hide the place reason for online Meetups.
- The reason saves with the existing **Save RSVP** action.
- The organizer sees totals per reason only.

## Slice 4: Reconfirmation

Status: Authorized. Depends on Slice 1. How often the check appears, and
where, needs a decision before design.

## To do later

**Learn from RSVP and attendance history.** Use past replies and attendance to
show which days and times draw the most members in a community, and to rank
suggested times before anyone has saved a preference. Needs enough Meetup
history to be meaningful, so it follows the preferred direction.

## Considered and set aside

- **Asking only for times that never work.** Not chosen.
- **Standing slots for recurring groups.** Not chosen. Weekly series remain a
  [later candidate](meetup-follow-ups.md#later-candidates-and-boundaries).
- **Calendar sync** is covered separately in
  [native app and phone calendar](native-app-and-calendar.md).

## Boundaries to keep

- Preferences, decline reasons, and anything learned from history belong to one
  community membership. Nothing from one community informs another.
- Organizers and owners see totals, never an individual's preferences or
  reasons. This matches the ballot, and it keeps the existing exclusion of
  public decline lists. Small groups can sometimes infer individuals from
  totals. That is accepted for now, with no minimum group size.
- Everything is optional. A member who shares nothing can still be invited and
  reply as today.

## Open questions

- The default start a morning suggestion fills in (Slice 2).
- Where the decline reason totals appear for the organizer, and whether they
  prompt an offer of other times (Slice 3).
- How often reconfirmation appears, and where (Slice 4).

Decided on Dec 11, 2026: the hours each time of day covers, the three decline
reasons with one choice at most, and that copying usual times between
communities is out of scope.
