# Chat follow-up slices

Status: proposed. None of these slices is authorized for implementation yet.

These slices bring the remaining Virtue Crew Chat features to Folkstead's
Community Chat after [message bubbles and actions](community-chat.md#message-bubbles-and-actions).
Virtue Crew was inspected at `129cfe19776d396367aba4bea42b42416d7152ee`.
Before planning a slice, re-inspect its reference, record the behavior to keep
and any intentional differences, and confirm the slice scope with the user.

Each slice is scoped to one community and is off for Announcements unless
stated. Each needs a community owner setting before it posts automatically,
because communities differ in how much automated activity they want.

## Shared prerequisite: scheduled Chat posts

The attendance-notice debounce introduced an in-process publisher in the API
for posts that are due later. Slices 1, 2, and 6 post on a schedule in each
community's time zone. Generalize that publisher only when the first of these
slices starts. It must survive restarts by publishing anything overdue on
startup, post at most once per community and period, and never post into a
community without an active owner setting.

## 1. Daily Tips

Reference: [`client/src/daily-tips.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/daily-tips.ts),
[`server/src/daily-content.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/daily-content.ts),
and the `daily-tip` row in [`client/src/chat.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L1736-L1745).

Outcome: once a day, Community Chat shows a highlighted tip card with a
**Show all** link to the full tip list. Virtue Crew's tips are about its own
recovery community. Folkstead needs its own tip library about using
Folkstead (Meetups, Profile Dates, Discussions), and owners can turn tips off.
Verify that one tip posts per community-local day and that tips are excluded
from unread counts.

## 2. Daily Roundups

Reference: [`server/src/chat-roundup.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat-roundup.ts)
and [`client/src/chat-roundup.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat-roundup.tsx).

Outcome: a morning roundup card, with an optional evening edition, lists the
day's confirmed and proposed Meetups with times and places, links to each,
and offers a prompt to plan something on quiet days. It refreshes while the
day's plans change and freezes into a snapshot afterwards. Folkstead uses the
community's time zone instead of a fixed Pacific zone. Quick invites and
activity ideas have no Folkstead equivalent yet; leave those sections out.
Verify the agenda against Meetup changes, cancellations, and the time-zone
boundary.

## 3. Photos in Chat

Reference: [`server/src/chat-photo.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat-photo.ts)
and the photo handling in the message row of [`client/src/chat.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L2115-L2160).

Outcome: members attach one photo to a message, see it in the bubble, open it
full screen, and double-tap it to add a heart. Uploads are community-scoped,
size-limited, stripped of metadata, and removed with the message. Depends on
an upload storage decision in [architecture](architecture.md).

## 4. Polls

Reference: [`server/src/chat-polls.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat-polls.ts).

Outcome: a member posts a poll from the composer's Chat actions menu. Members
vote, change their vote, and see results live, during voting if the author
allows it. The author can close the poll. Verify concurrent votes and isolation.

## 5. Mentions

Reference: [`server/src/chat-mentions.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat-mentions.ts)
and [`server/src/mention-handles.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/mention-handles.ts).

Outcome: typing `@` suggests community members by display name, and a
mention renders as a link to that member's community profile. The mentioned
member sees the message as a priority on Home. Mentions use community display
names only and never reveal other community identities. Notifications wait on
push delivery in [native app and phone calendar](native-app-and-calendar.md).

## 6. Profile Date celebrations

Reference: [`server/src/sobriety.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/sobriety.ts)
and the `sobriety-celebration` message kind in [`client/src/chat.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L2020-L2030).

Outcome: on a member's shared milestone date, Community Chat posts a
celebration bubble that members can react to and reply to. It uses
[Profile Dates](profile-fields.md) and requires the member's separate
celebration consent. Dates stay private by default, as in
[product scope](product-scope.md).

## 7. Sender profile card

Reference: the `onAuthor` sender button in [`client/src/chat.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L2255-L2259).

Outcome: selecting a sender's name or avatar opens a small card with their
community profile summary and a link to the full profile in the
[Members directory](members-directory.md). It shows only fields shared with
the viewer.
