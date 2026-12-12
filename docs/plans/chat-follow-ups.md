# Chat follow-up slices

Status: Slice 1 (photos in Community Chat) is implemented and awaits the
user's testing. It was authorized on Dec 12, 2026 and its mockup approved the
same day. Slices 2 to 13 are proposed. Product decisions are listed below.

This is the one plan for Chat slices still to build. It combines the earlier
Chat content plan with the earlier list of Chat follow-ups, so photos, polls,
and mentions are described once.

[Planning index](../plans.md) · [Virtue Crew parity](virtue-crew-parity.md#chat) ·
[Community Chat](community-chat.md)

## Goal

Let members say more in a message than plain text: share a photo, format what
they write, mention someone, run a quick poll, and hear when a message arrives.
Profile photos are planned here because they need the same protected uploads.
Let a community turn on posts that Chat writes itself: a daily roundup, a daily
tip, and milestone celebrations.

This plan closes parity rows C6, C8 to C11, C15, C16, D2, D5, and J5.

## Confirmed decisions

Confirmed by the user on Dec 11, 2026 and recorded in the
[parity plan](virtue-crew-parity.md#confirmed-decisions).

1. **Photos** can be posted in Community Chat, direct messages, Announcements,
   and Discussions (decision 12).
2. **Profile photos** are carried and planned with Chat photos (decision 30).
3. **Formatting** is Markdown, as in Virtue Crew (decision 20).
4. **Mentions.** Any member can mention an individual. Only the owner and
   admins can mention everyone (decision 11).
5. **Chat sounds** are carried (decision 20).
6. **Reactions** gain laugh, surprised, and folded hands, to match Virtue
   Crew's six (decision 31).
7. **Photo limits** are as in the table below (decision 32).
8. **An owner can turn photos off** separately for Community Chat, direct
   messages, and Discussions (decision 33).
9. **Discussions get no polls** for now (decision 34).

10. **The upload limit** is 30 photos an hour for each member in a community
    (decision 47).
11. **The full-size view has a Save button** (decision 46).
12. **Automated posts.** A community can turn on a daily roundup, a daily tip,
    milestone celebrations, and join and attendance notices. Celebrations and
    attendance need each member's consent (decision 7).
13. **Scheduled posts use a community time zone** set by the owner (decision 43).

Polls were not asked about separately. They are a Missing parity row (C10) and
are planned here to match Virtue Crew.

## Design

### Protected uploads

One upload path serves message photos and profile photos. It follows the
existing community logo upload (`apps/api/src/communities/logo.service.ts`):

- The server accepts JPEG, PNG, or WebP, rejects anything else, and re-encodes
  every image. Re-encoding drops location and camera metadata and any bytes
  that are not pixels.
- Files are stored beside the database under a directory for each community,
  named by a random key. The database row holds the key, the community, the
  uploader's membership, and what the photo is attached to.
- A photo is read only through an API route that checks access on every
  request. There are no public or guessable URLs. Responses are marked
  private so shared caches do not keep them.
- An upload carries a client key, so a retry after a lost response attaches
  the same photo once.
- Removing a message or a photo deletes the file. A report keeps its own copy
  of the photo for the 30-day evidence window.
- Backups and the restore check must cover the photo directories. Confirm what
  the current backup includes when Slice 1 is planned.

Limits, confirmed by the user on Dec 12, 2026. The hourly limit was confirmed the same day:

| Limit | Message photo | Profile photo |
| --- | --- | --- |
| Upload size | 8 MB | 8 MB |
| Stored as | WebP, longest side 1600 px | WebP, 320 px square |
| Per message | One photo | Not applicable |
| Rate | 30 uploads an hour for each member in a community | Not applicable |

Virtue Crew stores much smaller images inside its database: message photos
under about 48 KB and 160 px profile photos. Folkstead stores files on disk and
can afford sharper photos. Migrated photos arrive at their original size.

### Who can see a photo

A photo follows its message. Whoever may read the message may load the photo,
and nobody else:

- Community Chat, Announcements, and Discussions: active members of that
  community, within the community's Chat history setting.
- Direct messages: the two participants.
- A suspended member, a former member, and a member of another community get
  the same not-found answer as for a photo that does not exist.
- Where the owner has turned photos off for a place, nobody can post a new
  photo there. Photos already posted stay visible. Announcements have no
  switch, because only the owner and admins post there.
- Profile photos: active members of the community. A profile photo belongs to
  one community membership, in keeping with independent profiles. A member
  with two communities sets one in each.

### Formatting

- Messages are stored as the Markdown the member typed. The client renders a
  safe subset: bold, italics, strikethrough, inline code, code blocks, quotes,
  lists, and links. Bare web addresses become links.
- No raw HTML, no remote images, and no headings larger than body text.
  Links open in a new tab with `noopener noreferrer nofollow`.
- Search, quotes, Home, and notification previews use plain text taken from the
  Markdown, so nobody sees stray formatting characters.
- Existing plain-text messages render unchanged apart from characters that now
  mean formatting. Check a sample of real messages when Slice 4 is planned.
- Discussions and their replies use the same renderer.

### Mentions

- Typing **@** opens suggestions from the community's active members, matched
  on display name. Display names are already unique within a community.
- A mention is saved as the member it points to, with its position in the
  text. A later change of display name does not break it, and a mention of a
  member who has left shows as plain text.
- **@everyone** is offered only to the owner and admins, in Community Chat and
  Announcements. The server rejects it from anyone else.
- A mention inside a link or code is not a mention.
- Mentions work in Community Chat, Announcements, and Discussions. A direct
  message has one reader, so mentions add nothing there.
- Mentioned members see the message highlighted. The Mentions notification
  category in the [notifications plan](notifications.md#categories) starts
  with this slice. Mute and block rules apply as for any Chat alert.

### Polls

- A member creates a poll from the composer: a question and two to six
  distinct options.
- Each member has one vote and can change it while the poll is open. Votes are
  private; members see totals only.
- The creator chooses whether totals show while the poll is open or only once
  it closes. The creator closes it; the owner and admins can close any poll.
- Polls work in Community Chat and direct messages for any member, and in
  Announcements for those who can post there.
- A poll is a message. It can be quoted, reported, pinned, and removed like
  one, and removing it removes its votes.
- A message carries one attachment: a photo, a poll, a Meetup, or a
  discussion. The composer already asks which to keep when a second is added.

### Chat sounds

- A short tone plays when a message arrives while Folkstead is open, on by
  default, with a switch on the Notifications page for each device.
- The tone plays only after the member has interacted with the page, never for
  a muted conversation or community, and at most once in a short interval.
- With several tabs open, one tab plays. When a push notification arrives for
  the same message, the device makes one sound, not two.

## Slices

Each slice is one PR with a user-visible outcome.

### Slice 1 · Photos in Community Chat

- The protected upload path, storage, and access checks.
- A photo with an optional caption, or a photo alone.
- A full-size view that opens from the message and closes back to it.
- Photos in quotes, reports, and removal. Search matches the caption.
- The owner's switch for photos in Community Chat.

The mockup was approved on Dec 12, 2026, with a Save button added:

- **Add a photo** is the first entry in the composer's Chat actions menu.
  Pasting or dropping a photo also attaches it.
- The photo sits where a shared Meetup sits in the composer, with **Remove
  photo**. The message box becomes the optional caption.
- In the conversation a photo fills the bubble width, and tall photos are
  capped. A failed send keeps **Retry** and **Discard**.
- The full-size view covers the screen on a phone and is a centered dialog on a
  computer. It shows the sender, the time, the caption, **Save**, and **Close**.

As built:

- JPEG, PNG, and WebP are accepted. HEIC is refused with a plain message,
  because the server's image library cannot read it here. Phones usually
  convert a library photo to JPEG when a web page asks for one; confirm on an
  iPhone before relying on it.
- An upload that is never sent, such as a discarded failed send, is deleted
  within 24 hours.
- **Save** downloads the photo in a browser. It does not yet work inside the
  Android app; that follows with the [native app](native-app-and-calendar.md).
- The owner's switch is **Photos in Community Chat** under Privacy & Access.

### Slice 2 · Photos in direct messages, Announcements, and Discussions

- The same composer and viewer in the three other places, with the owner's
  switches for direct messages and Discussions.
- Direct-message reports include the photo, shared only with reviewers.

Depends on Slice 1.

### Slice 3 · Profile photos

- A member adds, replaces, or removes a photo on their community profile, with
  a crop to a square.
- The photo appears in the directory, on profiles, and beside Chat messages,
  with initials when there is none.

Depends on Slice 1.

### Slice 4 · Formatting

- Markdown rendering in Chat, direct messages, Announcements, and Discussions.
- Plain-text previews everywhere a message is summarized.

Depends on nothing.

### Slice 5 · Mentions

- Suggestions, saved mentions, highlighting, and **@everyone** for the owner
  and admins.
- The Mentions notification category, where notifications exist.

Depends on Slice 4, because mentions are found by the same parser. The admin
part of **@everyone** follows the admin role; until then it is the owner only.

### Slice 6 · Polls

- Create, vote, change a vote, and close.
- Live totals for members who have the conversation open.

Depends on nothing. Needs a mockup review of the poll card.

### Slice 7 · Chat sounds

- The tone, the per-device switch, and the one-sound rule across tabs and push.

Depends on nothing; the push part follows the notifications plan.

### Slice 8 · Three more reactions

- Laugh, surprised, and folded hands join like, love, and celebrate in Chat
  and direct messages.
- A double tap on a photo adds a heart, as in Virtue Crew.

Depends on nothing; the double tap follows Slice 1.

### Scheduled posts

Slices 9 to 12 post on a schedule. The attendance-notice debounce already has
an in-process publisher in the API for posts that are due later. Generalize it
when Slice 9 starts, and not before.

- It publishes anything overdue on startup, so a restart loses nothing.
- It posts at most once for each community and period, enforced by a unique
  constraint and not by timing alone.
- It never posts into a community whose owner has the post turned off, and it
  checks the setting again at the moment of posting.
- Each community has one time zone, set by the owner under Admin. It decides
  when a day starts for these posts and is the default zone when planning a
  Meetup. New communities start with the creator's device zone.
- Automated posts do not count as unread and send no notifications.

### Slice 9 · Community time zone and notice switches

- The owner sets the community time zone under Admin.
- The owner can turn join notices and attendance notices off or on. Both exist
  today (PR #91) and stay on by default. Attendance notices already name only
  members who chose to share their attendance.
- The scheduled-post publisher, with no new post type yet.

Depends on nothing. Closes parity row J5.

### Slice 10 · Daily roundup

- A morning card in Community Chat lists the day's confirmed and proposed
  Meetups with times and places and links to each. On a day with none it
  offers a prompt to plan something.
- The card follows the day's plans while they change and becomes a fixed
  record when the day ends.
- Off by default; the owner turns it on and picks the hour. Virtue Crew posts
  at 8 in the morning, with an afternoon edition.
- Quick invites and activity ideas join the card when those features exist
  ([Meetup follow-ups](meetup-follow-ups.md) Slices 11 and 12).

Depends on Slice 9. Needs a mockup review of the card.

### Slice 11 · Daily tip

- Once a day, Community Chat shows a tip card with a **Show all** link to the
  full list.
- Virtue Crew's tips are about its own community. Folkstead ships a short
  library about using Folkstead, and the owner can write the community's own
  tips, which replace the library when present.
- Off by default; the owner turns it on.

Depends on Slice 9. The tip wording needs the user's review before it ships.

### Slice 12 · Profile Date celebrations

- On a member's milestone, Community Chat posts a celebration that members can
  react to and reply to.
- It uses [Profile Dates](profile-fields.md). The owner chooses which date
  field is celebrated. A member is celebrated only after giving a separate
  consent for that field, which they can withdraw at any time. Sharing a date
  is not consent to celebrate it.
- Milestones follow Virtue Crew: weeks one to four, each month, and each year,
  with a month-end date clamped to the shorter month.
- Withdrawing consent, leaving, or suspension stops future celebrations.
  Posts already made stay, as other messages do.

Depends on Slice 9. Closes parity row D5.

### Slice 13 · Sender profile card

- Selecting a sender's name or picture opens a small card with their community
  profile summary and a link to the full profile in the
  [Members directory](members-directory.md).
- It shows only fields shared with the viewer.

Depends on nothing. Better after Slice 3, so the card has a photo.

## Not in this plan

- Several photos in one message, albums, video, and file attachments.
- Polls in Discussions.
- Meetup photos shared into Chat and quick invite cards. They belong with
  shared Meetup photos and quick invites (parity rows M11, P3, C13).
- A storage quota for each community. Raise it with
  [monetization](monetization.md) if photo use grows.

## Reference record

Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee).
Source inspected, not run.

| Behavior | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| Photos are validated and re-encoded on the server | `server/src/chat-photo.ts` | Yes | Stored as files, larger and sharper, as the logo upload already does |
| One photo for each message; a photo alone is a message | `server/src/chat.ts` (`attachmentCount`) | Yes | None |
| Photos served only to the conversation's readers | `server/src/chat.ts` (`photos/:messageId`) | Yes | Also checks the community and its history setting |
| Retry attaches the same photo once | `server/src/chat.ts` (`clientId`) | Yes | None |
| Profile photo: square JPEG, re-encoded, versioned address | `server/src/profile-photo.ts` | Yes | One for each community membership; 320 px |
| Markdown with bare links | `server/src/chat-markdown.mts`, `client/src/chat-message-body.tsx` | Yes | Also used by Discussions |
| Plain text for excerpts | `server/src/chat-markdown.mts` (`markdownPlainText`) | Yes | None |
| Mentions by a handle built from the display name | `server/src/mention-handles.ts` | Partly | Suggestions match display names, which are unique in a community; no separate handle to learn |
| Mentions saved as positions tied to the message text | `server/src/chat-mentions.ts` | Yes | None |
| Mention of everyone limited to admins | `server/src/chat.ts` (`resolveMentions`) | Yes | Owner and admins |
| Polls: two to six distinct options, private votes, optional live totals, closing | `server/src/chat-polls.ts` | Yes | The owner and admins can also close a poll |
| A short tone, on by default, one tab plays, only after interaction | `client/src/chat-sounds.ts`, `client/src/chat-sound-receipts.ts` | Yes | The switch lives on the Notifications page |
| A roundup of the day's Meetups, morning and afternoon, in one fixed zone | `server/src/chat-roundup.ts`, `server/src/daily-content.ts` | Yes | The community's zone and hour; off by default |
| A daily tip card | `client/src/daily-tips.ts` | Yes | Folkstead's own library, or the owner's tips |
| Milestone celebrations at weeks, months, and years | `server/src/sobriety.ts` | Yes | Any Profile Date field the owner picks, with separate consent |
| Selecting a sender opens their profile | `client/src/chat.tsx` (`onAuthor`) | Yes | A card first, then the profile |
| Tap, double-tap, and hold gestures on a photo | `client/src/help-content.tsx` (`chat-photo-gestures`) | Yes | The double tap arrives with Slice 8 |

## Verification

Each slice starts with failing checks for its acceptance cases. Across slices:

- API tests for image validation, re-encoding without metadata, retries, and
  file removal with its message.
- Isolation tests: a photo cannot be loaded by a suspended member, a former
  member, a member of another community, a non-participant of a direct
  conversation, or a member joined after the history cutoff.
- Rendering tests that raw HTML, script links, and remote images never reach
  the page.
- Mention tests for permission to mention everyone, renamed and departed
  members, and mentions inside links and code.
- Poll tests for one vote each, private votes, and closing racing a vote.
- Browser journeys for posting a photo, a poll, and a mention at phone and
  desktop widths.

- Scheduled-post tests for one post per community and period, a restart with
  a post overdue, a setting turned off before the hour, and the day boundary
  in the community's zone.
- Celebration tests for consent given, withdrawn, and never given, and for a
  member who shares a date without consenting to celebrations.

## Open questions

- The hour and editions of the daily roundup that an owner can choose.
- Who writes Folkstead's tip library, and its first wording.
