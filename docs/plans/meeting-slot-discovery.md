# Meeting slot discovery

Status: Proposed. Direction chosen on Dec 11, 2026; nothing here is designed in
detail or authorized for implementation.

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

## Preferred direction

These three were chosen as worth designing. Order and slice boundaries are open.
The details below were confirmed on Dec 11, 2026; a mockup is under review.

1. **Usual times.** A member marks when they are usually free on a small grid
   of the seven days by morning, afternoon, and evening. Each day and each
   time of day is a labeled button: pressing it fills all of its cells, or
   clears them when they are already full. Show the grid once as a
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

- Whether days run across the grid or down it. Days down is taller but leaves
  room for "Mon" to "Sun" labels and a 44px target on every button at phone
  width; it is the recommended layout.
- The hours each time of day covers, and the default start a suggestion fills
  in. The mockup used before noon, noon to 5, and after 5.
- The decline reasons to offer, and whether a member can pick more than one.
- Whether a member in several communities can copy preferences between them,
  following the optional profile copying direction in
  [accounts](accounts-and-owner-access.md).
- Where the decline reason appears for the organizer, and whether it prompts an
  offer of other times.
- How often reconfirmation appears, and where.
