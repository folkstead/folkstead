# Chat follow-up slices

**Status:** active

Slices were authorized on Dec 12, 2026; the remaining slices are proposed.
Product decisions are listed below.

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

This plan closes parity rows C6 (done), C8 to C11, C15, C16, D2, D5, and J5.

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
  once notifications exist; Slice 5 found none to wire. Mute and block rules apply as for any Chat alert.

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

- **Status:** merged in #126
- **Parity:** C8

Authorized on Dec 12, 2026, with the mockup approved the same day.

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

- **Status:** merged in #223
- **Depends on:** Slice 1
- **Parity:** C8

The slice covers:

- The same composer and viewer in the three other places, with the owner's
  switches for direct messages and Discussions.
- Direct-message reports include the photo, shared only with reviewers.

Authorized on Dec 12, 2026.

#### Implementation plan

**One photo store, four places.** Slice 1's `chat_photo` rows, files,
re-encoding, hourly limit, client-key retry, and 24-hour cleanup serve every
place. Each row gains a `place` (`community`, `announcements`, `direct`, or
`discussion`), set when the photo is uploaded. A message claims only its
author's own staged photo for the same place, so a photo staged where the
switch is on cannot be attached where it is off. The hourly limit counts a
member's uploads across all places in the community.

**Who may post.**

| Place | Upload route | Posting rule |
| --- | --- | --- |
| Community Chat | `POST …/chat/community/photos` (Slice 1) | Active member; **Photos in Community Chat** on |
| Announcements | `POST …/chat/announcements/photos` | The owner (and admins, once the role exists); no switch |
| Direct messages | `POST …/direct-messages/:conversationId/photos` | A participant who can send; **Photos in Direct Messages** on |
| Discussions | `POST …/threads/photos` | Active member; **Photos in Discussions** on; for a topic or a reply |

The send itself re-checks the rule in its own transaction, so a switch turned
off between upload and send refuses the message and keeps the draft.

**Who may see.** Each place reads a photo through its own route, which first
loads the message exactly as that reader would, and answers
`CHAT_PHOTO_NOT_FOUND` for every refusal:

- `GET …/chat/:feed/messages/:messageId/photo`: active members within the
  history setting (Slice 1, now for Announcements too).
- `GET …/direct-messages/:conversationId/messages/:messageId/photo`: the two
  participants while active members.
- `GET …/threads/:threadId/photo` and
  `GET …/threads/:threadId/replies/:replyId/photo`: active members.

**Code layout.** Chat owns the photo store; Direct Messages and Discussions do
not depend on Chat. As with `MEETUP_CHAT`, Messaging declares a
`MESSAGE_PHOTOS` interface (claim a staged photo, read a message's photo size,
release a removed message's photo, sweep files, read a switch), Chat implements
it, and the app passes it to both modules. Chat hosts the upload and read
routes for direct messages and Discussions, beside its direct-message report
routes, and checks access through `DirectMessagesService` and
`ConversationsService`. On the web, the photo button, viewer, and photo checks
move from Chat into Messaging, so Discussions reuse them.

**Direct messages.** A message may be a photo alone or a photo with a caption.
Removing a message discards its photo and deletes the file unless a report
keeps it. A quote of a photo-only message reads **Photo**.

**Announcements.** The same composer, bubble, and viewer as Community Chat for
whoever can post there. Removal, quotes, pins, search, and reports already
follow the message.

**Discussions.** A new topic and a reply each take one photo, with the text
optional when a photo is attached. The form shows **Add a photo**, the photo
with **Remove photo**, and errors inline. A failed post keeps the text, the
photo, and both keys, so **Post discussion** or **Reply** retries the same
upload and post once. The photo appears below the text and opens the same
full-size viewer with **Save**. Discussions have no removal or reports yet,
so their photos stay until those exist.

**Reports.** A direct-message report records the reported photo and keeps its
file for the 30-day evidence window, as Slice 1 does for Community Chat.
Reviewers read it from the existing report photo routes; when evidence expires
the photo goes with it.

**Owner switches.** **Photos in Direct Messages** and **Photos in
Discussions** sit under Privacy & Access after **Photos in Community Chat**,
in the same On and Off form, each with its own setting route. Off stops new
photos only. Every page that can post tells the client whether the viewer
may add a photo there now (`photosEnabled`), so **Add a photo** is hidden
where it would be refused.

**Storage.** One migration: `chat_photo.place`, two `community` switches
defaulting on, and `direct_message_report.evidence_photo_id` (no foreign key,
since Direct Messages cannot reach Chat's table; Chat sets and reads it).

**Reference record.** Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee).
Source inspected, not run. Findings are in this plan's
[Reference record](#reference-record).

**Verification.** Contract tests for each place's create schema (photo alone,
caption, two attachments refused). API tests: upload and read in each place;
a non-participant, a suspended member, a former member, and another
community's member get not found; an Announcements reader past the history
cutoff gets not found; only the owner uploads to Announcements; each switch
off refuses upload and send while existing photos stay readable; a direct
message removed deletes its file; a direct-message report keeps the photo for
reviewers only and drops it on expiry. Web component tests for the composer
and viewer in direct messages, Announcements, and Discussions, and for both
switches. A browser journey at phone and desktop widths posts a photo in a
direct message, an Announcement, and a Discussion reply, opens each full
size, and checks that turning a switch off hides **Add a photo**.

### Slice 3 · Profile photos

- **Status:** merged in #224
- **Depends on:** Slice 1
- **Parity:** D2

The slice covers:

- A member adds, replaces, or removes a photo on their community profile, with
  a crop to a square.
- The photo appears in the directory, on profiles, and beside Chat messages,
  with initials when there is none.
- **Demo seed photos** (decided Dec 12, 2026): 20 of the 25 seeded people (80%)
  get a photorealistic AI-generated face of someone who does not exist. Each
  face matches the gender usually associated with the first name, so Jan and
  Yuki are women. Val M, Leeanne K, Kamila P, Cheryl A, and Sue G keep their
  initials, which keeps the no-photo case visible, and every other person who
  can sign in from the demo page has a photo. The same face is used in every
  community the person belongs to. The images are bundled with the demo seed
  and stored through the same protected upload path as member photos, so they
  pass the same access checks. Only the demo seed adds them.

#### Implementation plan

Authorized on Dec 12, 2026, in the folkstead-build run that also started
Slice 2.

*Storage and access.*

- The image checks and file handling that Chat photos use move into one shared
  helper in `#platform/api`, and Chat photos and profile photos both call it.
  It checks for JPEG, PNG or WebP, turns the image upright, drops metadata,
  re-encodes as WebP, and stores files in one directory for each community
  under a random key. Profile photos are stored under `profile-photos/`, beside
  `chat-photos/`.
- A `member_photo` table holds one row for each membership: the community, the
  membership, the storage key, and the last upload's client key and
  fingerprint. A photo's version is a short hash of its storage key, as for
  the community logo.
- `PUT /api/communities/:id/members/me/photo` takes the raw image, at most
  8 MB, with the crop in the query string. The crop is `x`, `y` and `size`,
  each a fraction from 0 to 1 of the upright image: `x` of its width, `y` of
  its height, and `size` of its shorter side. The square must fit inside the
  image. The server crops, resizes to 320 px square, and stores the result.
  An upload repeated with the same client key and image returns the stored
  photo without changing it. The same key with a different image is a
  conflict.
- `DELETE /api/communities/:id/members/me/photo` removes the photo, and
  removing a photo that's already gone also succeeds. Replacing or removing a
  photo deletes the old file after the row changes.
- `GET /api/communities/:id/members/:membershipId/photo` returns the image only
  when both the viewer and the photo's owner are active members of that
  community. Every refusal, including a suspended, former or other-community
  member, returns the same not-found answer as a missing photo. Responses use
  `Cache-Control: private, max-age=300`, as Chat photos do. The address carries
  `?v=` with the version, so a new photo is fetched straight away.
- Only the owner of a membership can change its photo. The routes act on the
  caller's own membership and take no membership ID.
- A demo reset removes the profile photo files along with the Chat photo files.

*Where the photo shows.* `photoVersion` (null when there is none) is added to
the directory entries, the shared profile, the member's own profile, and a
Chat message's author. A message author's field is optional, so existing
clients still compile. The shared `Avatar` gains an optional photo address. It
shows the photo with an empty `alt`, because the name always appears beside
it, and it falls back to the initial when there is no photo or the image fails
to load, for example after the photo was removed. The photo appears in the
directory, on the full profile, in Chat message author lines (your own
included), and in the sender card.

*Adding a photo.* A **Profile photo** group at the top of the member's own
**Profile** page shows the current photo or initial, with **Add photo**, or
**Change photo** and **Remove photo**. Choosing a file opens a crop dialog:
the image in a square frame, a **Zoom** slider, and **Horizontal position**
and **Vertical position** sliders. All of them are native range inputs, so
the crop works from the keyboard. The frame can also be dragged with a pointer
or finger. The dialog fits a phone screen and has **Save photo** and
**Cancel**. Saving shows the shared transient confirmation. Errors stay inline
in the dialog, and the upload retries with the same client key. Before
uploading, the client checks the file type and the 8 MB limit, with the same
messages the server gives.

*Demo seed.* The seed has a fixed list from each person's name to a face file
in `apps/api/src/demo/faces/`. It stores each face through the same upload
path, centre-cropped, for every membership that person has. A missing file is
skipped, so the seed still works with initials. The list gives faces to 20
people (17 women and Kyle G, John C and Dylan H) and leaves Val M, Leeanne K,
Kamila P, Cheryl A and Sue G on initials.

Decided by the user on Dec 12, 2026:

- **The 80/20 split stays**: 20 faces, and 5 people on initials. It mirrors
  a real community, where some members never add a photo, and it keeps both
  the photo and no-photo cases testable now and later. The demo seed test and
  the browser journey each check at least one person on each side, so a later
  change can't quietly drop either case.
- **Val M keeps initials**, following the explicit list. The slice text said
  every person who can sign in has a photo, which conflicted with that list.
  It now says every other sign-in persona does, so Val M is the persona for
  trying a first photo.
- **The faces are generated for Folkstead** with an openly licensed model,
  because no ready-made set had a clear license to redistribute (see Open
  questions). Neither stock nor scraped faces are used. Each output is
  re-encoded through the server's own upload pipeline, so it ships as a
  320 px square WebP.
- **Sources checked first.** Wikimedia Commons faces marked `PD-algorithm`
  gave only two usable adults. SFHQ's MIT license covers its code, not
  clearly its images. p1atdev/nobodies (CC0) has only women. Small MIT sets
  were 224 px or trained on research-only data. Generated Photos, Pexels and
  Unsplash forbid redistribution or are not free.
- **How the faces were made.** Stable Diffusion XL base 1.0, revision
  `462165984030d82259a11f4367a4eed129e94a7b`, under the CreativeML Open
  RAIL++-M license, which allows commercial use and redistribution of
  outputs. It ran locally with fp16 weights at 1024 px, 32 steps, and
  guidance 6. Two seeds were made for each person and one was picked. The
  prompt and settings are in `apps/api/src/demo/faces/generate.py`, and the
  folder's `README.md` records the method.

**Reference record.** Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee),
source inspected, not run.

| Behavior | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| The server validates and re-encodes the photo, dropping metadata | [`server/src/profile-photo.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/profile-photo.ts) (`profilePhoto`) | Yes | WebP at 320 px, stored as a file rather than in the database, using the protected upload path Chat photos already use |
| The photo address carries a version, so a change shows at once | [`server/src/profile-photo.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/profile-photo.ts) (`photoUrl`, `storePhoto`) | Yes | The version is a query parameter on one route for each membership |
| Only signed-in crew members can load a photo | [`server/src/members.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts#L713-L722) (`crewPhoto`) | Yes | Scoped to one community's active members; other answers are not found |
| Choose, change or remove a photo on the profile page | [`client/src/profile.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/profile.tsx#L340-L370) (`ProfilePhotoPicker`) | Yes | Each change saves on its own, without the profile form's Save button |
| The client crops to a square | [`client/src/profile-photo.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/profile-photo.ts) (`preparePhoto`) | Partly | Virtue Crew always crops the centre. Folkstead lets the member move and zoom the square, and the server does the crop |
| An avatar shows the photo or the member's initial | [`client/src/profile.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/profile.tsx#L349) (`Avatar` with `photoUrl`) | Yes | Also falls back to the initial when the image fails to load |
| Seeded demo photos | [`server/src/profile-photo.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/profile-photo.ts) (`is_seeded`) | Partly | Seeded photos go through the same upload path as members' photos, and no flag marks them |

**Verification.** Contract tests: the crop fields and the square-fits check.
API tests: type and size refused; the stored file is 320 px WebP without
metadata; the crop is applied; a retry with the same key is idempotent, and
the same key with a different image conflicts; the old file is removed on
replace and on remove; only the caller's own membership is changed; a
suspended member, a former member, and a member of another community get not
found; `photoVersion` appears in the directory, the shared profile, and Chat
authors. Web tests: the avatar shows the initial without a photo and after an
image error; add, replace and remove; the crop sliders change the crop sent.
Demo seed test: with faces present, the 20 listed people have photos in every
community and the five named keep their initials; with none present, the seed
still succeeds. Browser journey, at phone and desktop widths: add a photo with
a crop; see it in the directory, on the profile, beside your Chat messages,
and in another member's sender card; then remove it and see the initial.

### Slice 4 · Formatting

- **Status:** merged in #132
- **Parity:** C11

Authorized on Dec 12, 2026.

- Markdown rendering in Chat, direct messages, Announcements, and Discussions.
- Plain-text previews everywhere a message is summarized.

#### Implementation plan

**Library.** The [unified](https://unifiedjs.com/) stack, as Virtue Crew uses
it: `remark-parse` builds a syntax tree and `react-markdown` turns that tree
into React elements, so no HTML string reaches the page and nothing uses
`dangerouslySetInnerHTML`. Both are widely used, typed, and maintained. GitHub
extensions are added one by one (`micromark-extension-gfm-strikethrough` and
`micromark-extension-gfm-autolink-literal` with their `mdast-util-*`
partners) rather than through `remark-gfm`, so tables, footnotes, and task
lists stay plain text. `remark-breaks` keeps a single line break a line
break, as messages show today. Strikethrough needs two tildes, so `~5 people`
stays as typed.

**One parser, two consumers.** `libs/contracts/src/message-markdown.ts` holds
the parser and plain-text extraction. It has no React, so the API and the web
app share it:

- `parseMessageMarkdown(body)` returns the syntax tree with source positions.
  Raw HTML becomes literal text there, so `<b>` and `<script>` show as typed
  instead of vanishing. Slice 5 walks this same tree to find mentions and
  skips link and code nodes.
- `messagePlainText(body)` flattens the tree: text, code, and link text are
  kept; image syntax keeps its alt text; whitespace collapses to single
  spaces.

`apps/web/src/features/chat/message-text.tsx` (`MessageText`) renders the
tree for Chat, direct messages, Announcements, Discussions, their replies, and
a Discussion outcome:

- Allowed: paragraphs, line breaks, bold, italics, strikethrough, inline code,
  code blocks, quotes, ordered and unordered lists, links, and a thematic break.
- A heading renders as a bold paragraph at body size.
- Image syntax renders as a link to the address with the alt text, never as an
  image. Remote images are never fetched.
- Links keep `http:`, `https:`, and `mailto:` only. Any other scheme,
  including `javascript:` and `data:`, renders as its text with no link. Links
  open in a new tab with `rel="noopener noreferrer nofollow"`.
- Bare `https://…`, `www.…`, and email addresses become links.
- Styling uses existing theme tokens; code uses the monospace token and wraps
  rather than widening a bubble.

**Plain-text places.** Everywhere a message is summarized uses
`messagePlainText`:

- Quotes: the API flattens the quoted message before cutting it to the quote
  length, so a cut never leaves half a `**`. This covers Community Chat,
  Announcements, and direct messages, and the client's own optimistic quote.
- Search results, the pinned-messages strip and list, the "Replying to" line,
  the message excerpt in the remove and report dialogs, and the Discussions
  list excerpt.
- Home shows unread counts, not message text, and Folkstead has no push
  notifications yet, so neither needs a change. When notification previews
  arrive they use `messagePlainText`.
- A report keeps the text exactly as typed, Markdown included, in the member's
  report confirmation and in the reviewer's evidence. Reviewers then see a
  link's real address rather than its label.
- Search still matches the stored text, so `bold` finds `**bold**`.

**Existing messages.** Messages are stored unchanged, with no migration.
Characters that now mean formatting: `*`, `_`, and `~~` pairs, backticks, a
line starting with `>`, `-`, `*`, `+`, `1.`, or `#`, four leading spaces, and
`[text](address)`. Several blank lines in a row now show as one paragraph
break.

Sample check, Dec 12, 2026, using local data only (no Virtue Crew data): 200
thread, reply, Community Chat, and Announcements bodies from the demo seed
(`apps/api/src/demo/demo-communities.ts`), and every string literal in the
end-to-end suite (`apps/web-e2e/src`, 1,638) and the API test helpers
(`apps/api/src/testing`, 68). No demo or existing fixture message changes:
its plain text equals the text as typed and it parses as paragraphs only. The
only formatted literals are the new formatting journey's. Bare email addresses
in sign-up fixtures would become links, but they are never message bodies.
The demo seed has no direct-message bodies.

**Tests.** Parser and plain-text unit tests, run by the API suite (each
element, raw HTML, image syntax, schemes, bare addresses, nesting, positions);
renderer component tests in the web app; API tests that quotes are plain text;
and a browser journey that posts a formatted message, sees it rendered, and
sees a plain-text quote and search result.

### Slice 5 · Mentions

- **Status:** merged in #138
- **Depends on:** Slice 4
- **Parity:** C9

Authorized on Dec 12, 2026. Mentions are found by the same parser as Slice 4.
**@everyone** is the owner's only, as the user restricted it, until the [admin
role](community-admin.md) exists; admins gain it with that role. The Mentions
notification category starts when [notifications](notifications.md#categories)
exist: there are no notifications yet, so nothing is sent today.

- Suggestions, saved mentions, highlighting, and **@everyone** for the owner
  and admins.
- The Mentions notification category, where notifications exist.


#### Implementation plan

**What counts as a mention.** `libs/contracts/src/message-markdown.ts` gains
`mentionCandidates(body)`, which walks the Slice 4 tree. An `@` is a
candidate only in a text node outside a link, whose source text is exactly
its value (so an escape or entity never shifts an offset), at the start of
the text or after a space or an opening bracket or quote. Inline code and
code blocks are separate nodes, so a mention inside code or a link is never
a mention. Each candidate returns its offset and the text that follows in
that node. Offsets are positions in the stored (trimmed) body.

**Resolving on the server.** The client never sends member ids. When a
message is created or edited, the API matches each candidate against the
community's active members (`activeCommunityMember()`), comparing names
the way unique display names are compared (`comparableDisplayName`: trim,
collapse spaces, NFKC, lowercase). The longest name that ends at a word
boundary wins, so `@Ana Lopez` beats `@Ana`. A name shared by two active
members (a duplicate kept from before names were unique) is ambiguous and
stays plain text. A member of another community, a suspended member, and a
former member never resolve, so nothing outside the community can be saved.
`@everyone` (any case) is reserved: it resolves to everyone only for the
owner in Community Chat and Announcements. From anyone else, or in a
Discussion, the server rejects the message with
`Only the owner can mention everyone.` and the composer keeps the draft and
shows the error inline. Writing it in code (`` `@everyone` ``) is not a
mention. Because the word is reserved, a member named Everyone cannot be
mentioned by name.

**Storage.** Mention rows, one per span, written in the same transaction as
the text:

- `chat_message_mention` (community, feed, message, start, end, member):
  `member` null means everyone. Composite foreign keys tie the row to its
  message and the member to a membership of the same community.
- `thread_mention` and `reply_mention` for a Discussion's opening message
  and its replies, with the same keys and no everyone.

A display-name change therefore never breaks a mention. Removing a message
deletes its rows. Direct messages have no mention rows.

**Edits.** An edit resolves the new text again in the same transaction and
replaces the rows. So that editing a message never drops a mention of a
member who was renamed since, the text of each existing mention also
resolves to its member during the edit, while that member is still active.
Discussions have no edits.

**Reading.** Each message carries `mentions` (start, end, member id or null
for everyone, current display name) for active members and everyone only. A
mention of a member who is no longer active is left out and so renders as the
text that was typed. `mentionsYou` is true when the message mentions the
viewer or everyone and the viewer is not its author. Community Chat,
Announcements, search, pins, change feeds, Discussions, their replies, and a
Discussion outcome all carry both.

**Rendering.** `MessageText` takes the mentions and renders each span as
`@CurrentName` in bold primary text (`.message-mention`). A mentioned message
gets a primary bar on its inline-start edge using the existing `--primary`
token, and a visually hidden "Mentions you" for screen readers. Discussions
show the same bar on a mentioning post.

**Plain-text previews.** Quotes, search snippets, pinned messages, the
Replying to line, report excerpts, and the Discussions list show the text as
it was typed. A preview is a short excerpt and search matches the stored
text, so the current name appears only in the message itself.

**Suggestions.** `GET /api/communities/:id/mention-suggestions?q=` returns up
to 8 active members of the community (`{ id, displayName }`), names starting
with the query first, then names containing it, then alphabetical. It
requires active membership like every community route, leaves out the
viewer, and takes a query of at most 60 characters. There is no separate rate
limit: the query is bounded and membership-gated, and the composer asks only
while an `@` token is open, debounced by 150 ms, with the latest answer
winning. Blocking applies to direct messages only, as the directory and
sender card already treat it, so blocked members are still suggested and
their mentions still highlight. Mutes are for direct conversations, which
have no mentions. Notifications will apply mute and block when they send
Mentions alerts.

**Composer.** Community Chat, Announcements, the Chat edit form, a new
Discussion's message, and a reply use one `MentionTextarea` behavior.
Typing `@` after a space or at the start opens a listbox under the existing
`.chat-composer-menu` look. The textarea gets `aria-autocomplete="list"`,
`aria-controls`, and `aria-activedescendant`; options have `role="option"`
and `aria-selected`. Arrow Up and Down move, Enter or Tab inserts
`@Name ` at the token, Escape closes the list without leaving an edit or a
reply, and Enter does not send while the list is open. The owner sees
**Everyone** first when the query matches it, in Community Chat and
Announcements only. Direct messages have no suggestions.

**Reference record.** Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee),
source inspected, not run.

| Behavior | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| Mentions found by the Markdown parser, never inside a link or code, only after a space or opening punctuation | [`server/src/chat-markdown.mts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat-markdown.mts#L43-L76) (`rewriteMentions`) | Yes | Folkstead walks the Slice 4 tree instead of adding an `@` syntax token |
| Mentions resolved on the server, active members only | [`server/src/chat.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L236-L251) (`resolveMentions`) | Yes | Matches display names, which are unique in a community, instead of a separate handle; scoped to one community |
| Everyone limited to admins | [`server/src/chat.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L247) | Yes | The owner only until the admin role exists. Virtue Crew ignores the token from others; Folkstead rejects it, as the plan requires |
| Spans saved with the message and replaced on edit | [`server/src/chat-mentions.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat-mentions.ts), [`server/src/chat.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L1035-L1038) | Yes | Rows with foreign keys instead of JSON with a body hash; an edit keeps mentions of renamed members |
| Mentions only in the main Chat | [`server/src/chat.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L825) | Partly | Also Announcements and Discussions, as the plan decides; never direct messages |
| Mention rendered bold in the primary color | [`client/src/chat-message-body.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat-message-body.tsx#L34-L57), `client/src/styles.css` (`.chat-mention`) | Yes | Shows the current name; not a button, since the sender card already opens from the author line |
| Suggestion listbox above the composer, Everyone first for admins | [`client/src/chat.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L2457-L2540) (`mentionAtCaret`, `ChatComposer`) | Yes | A textarea with `aria-activedescendant` instead of an editable div; suggestions come from a capped server query instead of the whole member list |
| Mentioned message highlighted for the member | None found in Virtue Crew | Not applicable | The plan asks for it; an inline-start primary bar plus hidden text |

**Verification.** Parser tests: candidates in text, after punctuation, not
inside words, emails, links, inline code, or code blocks, and offsets with
escapes before them. API tests: suggestions are scoped to the community and
to active members, leave out the viewer, and cap at 8; a name from another
community, a suspended member, and an ambiguous name do not resolve;
`@everyone` is accepted from the owner in Community Chat and Announcements
and rejected from a member and in Discussions; a removed member's mention is
left out; a renamed member shows the new name and survives an edit;
`mentionsYou` for the mentioned member, for everyone, and not for the author.
Web tests: the combobox keyboard flow, insertion, Escape, the owner-only
Everyone option, and the highlight. A browser journey: a member mentions
another, who sees the highlight; the owner uses `@everyone`; a member is not
offered it. At phone width the list fits without horizontal scrolling.

### Slice 6 · Polls

- **Status:** proposed
- **Gates:** mockup review of the poll card
- **Parity:** C10

The slice covers:

- Create, vote, change a vote, and close.
- Live totals for members who have the conversation open.

### Slice 7 · Chat sounds

- **Status:** merged in #134
- **Parity:** C16

Authorized on Dec 12, 2026. Shipped without the push part: the rule that a push
notification and the open page make one sound, not two, remains and ships with
[notifications](notifications.md) Slice 2, which brings Chat pushes. Parity row
C16 is Partial until then.

- The tone, the per-device switch, and the one-sound rule across tabs and push.

**Implementation details settled for this slice**

- *Which messages play.* A new message from another member in Community Chat,
  Announcements, or one of the member's direct conversations. Nothing plays
  for the member's own messages, edits, reactions, removals, or automated
  posts (join and attendance notices and later scheduled posts), which send
  no notifications.
- *Who decides.* The server, as in Virtue Crew, because it owns the facts:
  the author, direct-message participants, and mutes. After a message
  commits, Chat and Direct Messages publish an in-process arrival. A new
  stream, `GET /api/communities/:id/chat-arrivals`, built on the existing
  wakeup stream (session and membership rechecked before every delivery),
  sends the member an event naming only the message id, and only when they
  are not the author, the message is in a shared feed or a direct
  conversation they are part of, and they have not muted that conversation.
  An arrival missed while a stream reconnects makes no sound; sounds are a
  courtesy, and unread counts remain the record.
- *Muted community.* Folkstead has no community mute yet. It arrives with
  notifications Slice 1, which must add it to the arrival check.
- *Where it listens.* The community frame holds the stream, so any page in a
  community plays for that community only. Switching community closes it and
  opens the new one; signing out closes it. Platform pages outside a
  community play nothing.
- *Interaction gate.* A trusted pointer or key press creates or resumes one
  Web Audio context. An incoming message never starts or resumes it, so
  nothing plays until the member has interacted with the page.
- *One tab, and at most once in five seconds.* The tab that plays takes the
  Web Lock `folkstead:chat-sound` with `ifAvailable` and holds it for five
  seconds. Every tab of the device receives the same arrival at about the
  same time; only one gets the lock, and further arrivals in those five
  seconds are quiet in every tab. A browser without Web Locks plays only in a
  visible tab, with the same five-second limit inside that tab. Chosen over a
  BroadcastChannel leader because a lock needs no election and cannot be
  left held by a closed tab.
- *The tone.* Original: two short sine notes generated with Web Audio, about
  a quarter second, soft attack and decay. No audio file ships.
- *The setting.* On by default. Stored on the device in `localStorage` as
  `folkstead:chat-sounds` (`on` or `off`; anything else, or unreadable
  storage, counts as on). It belongs to the device, not the account or a
  community, so signing out keeps it. Other open tabs follow a change.
- *Notifications page.* No Notifications page existed, so this slice adds a
  minimal **Notifications** page at `/account/notifications`, linked from the
  account menu after Usual Times. It holds one **Chat Sounds** panel with On
  and Off radios, the same pattern as Admin's on/off settings, a hint, and a
  **Play sound** button to hear the tone. A choice saves at once, because it
  stays on the device, and confirms with the shared toast. Notifications
  Slice 1 still owns its mockup review for the whole page, and adds its
  sections around this one.

**Reference record.** Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee),
source inspected, not run.

| Behavior | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| A short generated tone, on by default, stored on the device | [`client/src/chat-sounds.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat-sounds.ts) | Yes | Folkstead's own two-note tone |
| A trusted click or key press unlocks audio; messages never resume it | `client/src/chat-sounds.ts` (`listenForChatSoundGestures`) | Yes | Pointer down instead of click, so a tap counts at once |
| The server sends a sound event to recipients only, skipping muted conversations | [`server/src/chat.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts) (`chat:incoming`) | Yes | A per-community stream; the event carries only the message id |
| One sound across tabs and push, with a five-second cooldown | [`client/src/chat-sound-receipts.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat-sound-receipts.ts) (IndexedDB receipts) | Partly | A Web Lock replaces the receipts while there is no push; the push half follows notifications Slice 2 |
| The switch and a Play sound button in notification settings | [`client/src/notifications.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/notifications.tsx) (`ChatSoundsSetting`) | Yes | On and Off radios on a minimal Notifications page |

**Verification.** API tests: the arrival stream sends nothing for the
member's own message, a notice, a direct conversation they are not part of,
or a muted conversation, and sends the id otherwise; it closes when the
membership ends. Unit tests for the player: nothing before an interaction,
nothing when off, one tone when two tabs race for the lock, nothing again
within five seconds, and the visible-tab fallback. Web tests for the
Notifications page. A browser journey with the tone stubbed: after a click,
another member's Community Chat message plays once; the member's own message
does not; with the switch off, nothing plays. At phone width the page fits
without horizontal scrolling.

### Slice 8 · Three more reactions

- **Status:** merged in #136
- **Parity:** C6

Authorized on Dec 12, 2026. The three reactions shipped. The double tap on a
photo remains, and is built after Slice 1 (photos) lands. It is not part of
parity row C6, which is Done.

- Laugh, surprised, and folded hands join like, love, and celebrate in Chat
  and direct messages.
- A double tap on a photo adds a heart, as in Virtue Crew.

**Implementation details settled for this slice**

- *Names.* The contract values are `laugh`, `surprised`, and `folded-hands`,
  with the labels **Laugh**, **Surprised**, and **Folded hands** and the
  emoji 😂, 😮, and 🙏. Like the existing three, they are Unicode emoji drawn
  by the device's font, so there are no icon files to license.
- *Order.* Everywhere reactions are listed (the action sheet, the Add reaction
  picker, and the pills under a message) they follow Virtue Crew's order:
  like, love, laugh, celebrate, surprised, folded hands.
- *Storage.* The `chat_reaction` and `direct_message_reaction` emoji checks
  accept the six values, in one migration generated by drizzle-kit. Existing
  reactions are unchanged.
- *Rules.* Reacting with a new kind follows the existing rules unchanged:
  members of the conversation only, community scoping, block rules for direct
  messages, at most one reaction for each member, message, and emoji.
- *Layout.* The pills keep their current size. The six choices stay in one row
  in the action sheet and the picker down to a 320 px wide phone; at that width
  each choice shrinks from 44 px to fit instead of wrapping onto a second line.
- *Where reactions appear.* Only on messages in Community Chat and direct
  messages. No Home or unread surface summarizes reactions today, so nothing
  else changes.
- *Not included.* Notifications for reactions (Notifications Slice 2).

**Reference.** Virtue Crew at `129cfe1`:
[`client/src/chat.tsx` (`reactionOptions`)](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L38-L40)
and
[`server/src/chat.ts` (`reactionEmojis`)](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L73-L74).
Folkstead keeps the six reactions, their labels, their order, and the
"Label, N reactions" accessible names on the pills. It differs by storing a
short name rather than the emoji character, as its first three reactions
already do, so the stored value does not depend on emoji presentation
variants.

**Verification.** Contract tests accept the six values and reject others.
API tests add and remove each new reaction in Community Chat and a direct
message, and refuse them to a non-member, a member of another community, and a
blocked participant. Web tests show six choices in the sheet and picker and
labelled pills. A browser journey reacts with Laugh in Community Chat and
Folded hands in a direct message at phone width.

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

- **Status:** merged in #131
- **Parity:** J5

Authorized on Dec 12, 2026.

- The owner sets the community time zone under Admin.
- The owner can turn join notices and attendance notices off or on. Both exist
  today (PR #91) and stay on by default. Attendance notices already name only
  members who chose to share their attendance.
- The scheduled-post publisher, with no new post type yet.

**Implementation details settled for this slice**

- *Storage.* `community` gains `time_zone` (text, not null), `join_notices`
  and `attendance_notices` (`on` or `off`, default `on`), following the
  existing `direct_messages` switch.
- *Existing communities.* A generated custom migration sets each existing
  community's zone to the planning zone of its most recently created Meetup,
  which an organizer already chose, and to `UTC` when it has none. `UTC` is
  the column default. The owner can change it at any time.
- *New communities.* The create form sends the creator's device zone. The
  field is optional in the contract, so an older client still creates a
  community, in `UTC`. The zone is not part of the create retry fingerprint:
  it describes the device, not the request.
- *Validation.* One shared Zod schema accepts at most 100 characters in IANA
  form (letters, digits, `_+-/`) that `Intl.DateTimeFormat` accepts as a
  `timeZone`. It is used by the create and settings contracts on the API and
  in the browser. Values are stored as given, not canonicalized.
- *Who sees it.* The zone is part of the community summary every member
  already receives, because it is the default when planning a Meetup. New
  Meetup and time ballot forms start with the community zone instead of the
  device zone; editing keeps the Meetup's own zone. Only the owner can read
  or change the notice switches.
- *Admin.* The zone is a **Time Zone** panel on Community Details, with the
  shared `Field` select listing `Intl.supportedValuesOf("timeZone")` plus
  `UTC` and the current value when the list lacks them. A new Admin section,
  **Automatic Posts**, holds one form with On and Off radio groups for join
  and attendance notices, reusing the Direct Messages pattern. Both use the
  existing expected-value conflict check and saved confirmations. The
  Automatic Posts entry sits after Privacy & Access in the Admin list. Slices 10
  to 12 add their switches to Automatic Posts.
- *Turning a notice off* stops new notices only. Notices already posted stay,
  as other messages do, and an attendance notice is still removed when its
  Yes ends. A Yes still waiting for its short delay when the switch is turned
  off is settled without posting.
- *Publisher.* `ScheduledPosts` (`apps/api/src/chat/scheduled-posts.ts`, in
  its own small module, since the Chat module already imports Meetups) owns one unref'd timer,
  the startup run, and retries. A post source registers with it and supplies
  its next due time and a `publishDue` step that runs in an immediate
  transaction, re-reads the community switch there, and returns the
  communities it posted to so their feeds wake. Attendance notices are the
  first source. Each post kind keeps a partial unique index over the
  community and its period (join: the membership; attendance: the member's
  live notice for a Meetup), and a notice that already exists counts as
  posted: the writer checks inside the immediate transaction and the index is
  the backstop. One failing source does not stop another from posting.
  Slice 10 adds a daily kind keyed by the community's local date.
- *Unread and notifications.* Notices are already excluded from unread counts
  and Home; tests keep that covered. Folkstead sends no push notifications yet.

**Reference record.** Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee),
source inspected, not run.

| Behavior | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| Join and attendance notices in the Chat timeline | [`server/src/chat.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts) (timeline kinds `member-joined`, `meetup-attendance`) | Yes, since PR #91 | None |
| Each viewer hides attendance, tips, and roundups with request headers | `server/src/chat.ts` (`includesAttendance`, `includesDailyTips`) | No | Decision 7 makes these community choices by the owner, since Folkstead hosts many communities |
| Scheduled posts use one fixed zone | [`server/src/schedule.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/schedule.ts) (`legacyTimeZone`), `server/src/chat-roundup.ts` | Partly | Each community has its own zone (decision 43) |
| Zones are validated with `Intl` after a pattern check | `server/src/schedule.ts` (`parseTimeZone`) | Yes | Not canonicalized, so the stored value is what the owner chose |
| A new account takes the device zone | `server/src/auth.ts` (`deviceTimeZone`) | Yes, for a new community | Folkstead stores the zone on the community, not the member |

**Verification.** API tests: the zone and switch contracts reject invalid
input; only the owner can read or change the switches, and only in their own
community; a join or a due attendance notice is not posted when its switch is
off, including when it is turned off after the Yes and before the delay ends;
publishing twice posts once; a notice overdue at startup posts on bootstrap.
Web tests for both forms. A browser journey: the owner sets the zone, sees it
as the default on a new Meetup, turns join notices off, and a new member's
join posts no notice. At phone width, the Time Zone select and Automatic Posts
radios fit without horizontal scrolling.

### Slice 10 · Daily roundup

- **Status:** proposed
- **Depends on:** Slice 9
- **Gates:** mockup review of the card
- **Parity:** C15

The slice covers:

- A morning card in Community Chat lists the day's confirmed and proposed
  Meetups with times and places and links to each. On a day with none it
  offers a prompt to plan something.
- The card follows the day's plans while they change and becomes a fixed
  record when the day ends.
- Off by default; the owner turns it on and picks the hour. Virtue Crew posts
  at 8 in the morning, with an afternoon edition.
- Quick invites and activity ideas join the card when those features exist
  ([Meetup follow-ups](meetup-follow-ups.md) Slices 11 and 12).

### Slice 11 · Daily tip

- **Status:** proposed
- **Depends on:** Slice 9
- **Gates:** user review of the tip wording
- **Parity:** C15

The slice covers:

- Once a day, Community Chat shows a tip card with a **Show all** link to the
  full list.
- Virtue Crew's tips are about its own community. Folkstead ships a short
  library about using Folkstead, and the owner can write the community's own
  tips, which replace the library when present.
- Off by default; the owner turns it on.

### Slice 12 · Profile Date celebrations

- **Status:** merged in #221
- **Depends on:** Slice 9
- **Parity:** C15, D5

Authorized on Dec 12, 2026.

The slice covers:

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

**Details settled for this slice**

- *Which fields.* Only active Date fields with a full date can be celebrated.
  A month-and-day date (a birthday) has no year to count weeks or months from.
- *Owner settings.* Automatic Posts gains a **Milestone Celebrations** form
  below the notice switches: On and Off radios and a **Celebrated date**
  select listing the eligible fields. On needs a field. It saves with the
  same expected-value conflict check and saved confirmation as the notices,
  and never bumps the Profile Dates layout revision. Celebrations start off in
  every community. The settings are profile data, in a new
  `profile_celebration_settings` table (one row per community, `celebrations`
  `on` or `off`, and the field, with a composite foreign key to it; no row
  means off), read and written by the Profile Dates service at `GET` and
  `PUT /communities/:id/profile-dates/celebrations`, owner only.
- *Consent.* A row in `profile_celebration_consent`, one for each community,
  membership, and field, removed with either. It is given and withdrawn on
  Edit Profile with a **Celebrate my milestones in Community Chat** switch
  directly under the celebrated date, saved on its own at
  `PUT /communities/:id/profile-dates/me/:fieldId/celebration`, with its
  pending state inside the switch and errors inline. Its hint says what a
  post shares: "Posts a celebration in Community Chat on your milestones, so
  members can work out your date even if it is private. Posts already made
  stay." The switch appears whenever a celebrated field is chosen, under that
  field, and says when celebrations are paused, so a member can always
  withdraw. Withdrawing is always accepted; consent is refused for a field
  that is not the celebrated one. Only the member sees their consent. Sharing
  the date and consenting stay separate, and editing or clearing the date keeps
  the consent.
- *Changing the celebrated field* removes every consent for the old field in
  the same transaction, as turning off a field's sharing does, so choosing it
  again later celebrates nobody until each member consents again. Archiving
  the celebrated field does the same and turns celebrations off. Turning the
  switch off keeps consents: it pauses posting.
- *The card.* A celebration is a Community Chat entry whose author is the
  member celebrated, served as a notice of kind `celebration`. Unlike other
  notices, members can react to it and reply to it; it cannot be edited,
  removed, pinned, or reported, even by its author, and it never counts as
  unread, rings, or appears on Home. It reads "Congratulations, Dana!" and
  "1 year since their Sober Date", with a party icon and the **Celebration**
  kind label, in the Chat card style. It shows the member's current name, the
  milestone, and the field's current name, never the date. A reply quotes it as
  "Celebrating Dana: 1 year".
- *Storage.* SQLite cannot change `chat_message`'s notice shape check without
  rebuilding the table (see migration 0025), so the notice columns stay null and
  a new nullable `card_kind` column, with its own check, marks the row. Every
  query that treats notices as not messages also excludes `card_kind`, except
  reactions and quotes. `chat_celebration` records the community, the message,
  the member, the field, the date it counted from, the celebration day, and the
  milestone (`week`, `month`, or `year` and a count).
- *One post each.* Two unique indexes: one per member, field, starting date,
  and milestone, so a member who resets their date is celebrated again from
  the new date; and one per member, field, and celebration day, so repeated
  date edits never post more than one card a day. When week four and month one
  fall on the same day, the month wins, as in Virtue Crew.
- *When it posts.* At 9:00 in the community time zone on the milestone day. A
  celebration day runs from 9:00 to 9:00 the next morning, so something that
  becomes due later, by a consent, a date edit, the switch, or a restart, still
  posts until the next morning, and an outage overnight loses nothing.
- *Publisher.* A `celebrations` source registered with `ScheduledPosts`.
  Profile Dates owns the eligibility rule: one read returns the consenting,
  active members with a value in an active celebrated field in a community with
  celebrations on, with that community's zone. Chat calls it with the
  milestone function both to find the next due time and inside the posting
  transaction, so the switch, the field, the consent, and membership are
  re-checked at the moment of posting. When nothing is due now, the next due
  time is the next 9:00 in any community with celebrations on, and at most an
  hour away, so a zone change or a reinstatement is noticed without a signal.
  A community whose zone cannot be read is skipped, not allowed to stop other
  posts. Profile Dates cannot import Chat, so it exposes a small change signal
  module that the source listens to and re-arms on after a settings, consent,
  or date save commits.
- *Leaving and suspension.* Only active members with a verified, active
  account are celebrated. A suspended member is celebrated again after
  reinstatement if their consent still stands; a removed member never returns.

**Reference record.** Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee),
source inspected, not run.

| Behavior | Source | Carried forward | Intentional difference and why | Verification |
| --- | --- | --- | --- | --- |
| Milestones at weeks one to four, each month, and each year, with the day clamped to a shorter month and later anniversaries returning to the original day | [`server/src/sobriety.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/sobriety.ts) (`milestone`) | Yes | None | Unit tests of the milestone function, including January 31, leap days, and 28-day Februaries |
| A separate switch to celebrate, apart from showing the date | [`client/src/profile.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/profile.tsx) (`celebrateSobrietyMilestones`) | Yes | Consent belongs to one membership and one owner-chosen field | API and web tests for consent given, withdrawn, and never given |
| The switch's hint says a celebration shares the milestone even when the date is hidden, and that past posts stay | `client/src/profile.tsx` | Yes | Worded for Folkstead | Web test of the hint |
| Eligibility re-checked in the posting write; one post per member and day | `server/src/sobriety.ts` (`recordSobrietyCelebrations`) | Yes | Also one post per member, field, starting date, and milestone, each enforced by a unique index | API tests for publishing twice, a date reset, and consent withdrawn after becoming due |
| A minute timer checks every member, in each member's zone, from midnight | `server/src/chat.ts` (`celebrateSobriety`) | No | The shared `ScheduledPosts` timer, waking at 9:00 in the community's zone (decision 43), with a day that runs to 9:00 the next morning so a restart loses nothing | API tests of the 9:00 boundary and the day in the community's zone |
| The post is a message with Markdown, sent as "Crew celebration", that mentions the member and notifies them | `server/src/sobriety.ts`, `server/src/chat.ts` (`displayName`) | Partly | A notice card naming the member without a mention, so it sends no notification and counts as unread for nobody | API unread tests; web card test |
| Members react to and reply to a celebration; it cannot be edited, and reacting to it sends no notification | `server/src/chat.ts` (`changeMessage`, reactions), [`client/src/chat.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx) (`celebration`) | Yes | It also cannot be removed or pinned, as other notices | API tests for reacting and quoting; browser journey |
| Only a full sobriety date | `server/src/sobriety.ts` (`parseSobrietyDate`) | Yes | Any full-date field; Folkstead allows future dates, which simply have no milestone yet | Settings validation test |

**Verification.** Unit tests of the milestone function: weeks one to four,
months, years, January 31 clamping and returning, February 1 and February 29
starts, and week four meeting month one. API tests: consent given, withdrawn
(including after becoming due and before posting), never given, and a shared
date without consent; consent saved over HTTP after 9:00 posts without a
manual publish; the switch off, including turned off just before posting; the
celebrated field changed and archived; suspension and removal; publishing
twice posts once, a post overdue at startup posts once, and the next due time
is in the future after publishing; a date reset is celebrated again, and
repeated edits post once a day; the 9:00 boundary and the day in the
community's zone, and a community with an unreadable zone does not stop
others; celebrations excluded from unread counts, Home, and arrivals; reactions
and replies on a celebration, its quote text, and no edit, removal, or pin,
even by its author; authorization and isolation for the settings and consent,
including another community's field and consent never shown to others. Web
tests for the card, the consent switch, and the Admin form. A browser journey
at phone and desktop widths: the owner turns celebrations on and picks a field;
a member saves a shared date whose milestone is today and nothing posts; the
member consents and a card posts that members react to and reply to; the
member withdraws and nothing more posts. The journey picks a community zone
where it is between 10:00 and 22:00 so the milestone is due.

### Slice 13 · Sender profile card

- **Status:** merged in #137

Authorized on Dec 12, 2026. It was built before Slice 3, so the card shows the
initial avatar Chat already uses. The photo follows Slice 3.

- Selecting a sender's name or picture opens a small card with their community
  profile summary and a link to the full profile in the
  [Members directory](members-directory.md).
- It shows only fields shared with the viewer.

**Implementation details settled for this slice**

- *Surfaces.* The card belongs to the shared Chat message row, so it serves
  Community Chat, Announcements, and direct messages. Discussions render their
  own author lines from a name alone, with no membership ID, so they are not
  part of this slice. Pinned Messages and search results keep plain names.
- *Trigger.* In a message's author line, the initial avatar and the name are
  one button named "View profile for {name}". Grouped messages have no author
  line and no trigger. A long press that starts on the button still opens the
  message actions, as on the rest of the bubble.
- *Who gets a card.* Other members' messages only. Your own messages keep the
  plain name, since your profile is under **Profile**. A message whose author
  is gone ("Former member") and activity notices keep plain text, as before.
- *Data.* The card loads the existing shared profile endpoint
  (`GET /api/communities/:id/members/:membershipId/profile`) each time it
  opens. That endpoint already requires active membership in the community,
  applies each field's sharing on the server (Community Members, Selected
  Members, not shared), and answers not found for a member outside the
  community. The response gains `owner`, the subject's current Owner role in
  this community, which the directory already shows. Nothing is cached between
  opens, so there is no community state to clear on a switch or sign-out.
- *Summary.* The display name, the **Owner** label when it applies, and the
  first three shared fields in the community's field order (the layout's
  sections, then their subsections), rendered as the full profile renders
  them. Then **View full profile**, which opens the member's page in the
  Members directory. The full profile page also shows the **Owner** label.
- *A member who is no longer active.* Chat still shows the name of a suspended
  or removed member's messages, but the endpoint answers not found for them,
  as the directory and profile page already do. The card then says
  "This profile isn’t available." with no link. It does not say why.
- *Blocked members.* Blocking applies to direct messages only. The directory
  and profile pages ignore it, and so does the card.
- *Control.* Chat's existing modal dialog (`chat-dialog`, as for removing or
  reporting a message), with a Close button. Escape and a backdrop press close
  it, and focus returns to the name. While loading it shows a skeleton in
  place; a failed load shows an inline error with **Retry**.

**Reference record.** Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee),
source inspected, not run.

| Behavior | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| The sender's avatar and name are one button that opens their profile | [`client/src/chat.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L2255-L2259) (`chat-sender`, `onAuthor`) | Yes | Not on your own messages |
| The profile opens in a dialog over Chat | [`client/src/chat.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L1804) (`CrewProfileDialog`), `client/src/crew-profile.tsx` | Partly | A short summary with a link to the full profile, since Folkstead's profiles have owner-defined sections that are long on a phone |

**Verification.** API tests: the response carries `owner`; a field shared with
Community Members, with the viewer as a selected member, with someone else as
a selected member, and not shared; a non-member and a member of another
community get not found. Web tests: only the fields the response holds appear,
at most three, in layout order; the link targets the member's profile; the
dialog opens from the keyboard, closes on Escape, and returns focus to the
name; your own messages and Former member have no button. A browser journey:
open a sender's card from Community Chat, see the shared field, and follow
**View full profile** to their page. At phone width the card fits without
horizontal scrolling.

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
| Photos in direct messages, photo-only or with a caption, readable only by the two participants | [`server/src/chat.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L754-L877) (`send`), [`photos/:messageId`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L879-L890) | Slice 2 | A photo follows its message: a participant who is suspended or has left can no longer read it. The owner can turn new photos off |
| Photos in Announcements, posted only by the operator | [`server/src/chat.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L500-L504) (`requirePostingAccess`) | Slice 2 | The owner posts, and admins once that role exists. Reads also follow the Chat history setting, which Virtue Crew's photo route does not check |
| No switch for photos | Searched `server/src` and `client/src` for a photo setting | No | The owner's switches for Community Chat, direct messages, and Discussions (decision 33) |
| A message report copies the photo for reviewers | [`server/src/message-reports.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/message-reports.ts#L41-L67) (`submitMessageReport`) | Slice 2, for direct messages | The report keeps the stored file for its 30-day evidence window instead of a second copy, as Slice 1 does; Virtue Crew keeps reports for 90 days |
| Photos in Discussions | No equivalent: no forum, topic, or discussion feature in the tree; `forum`, `discussion`, `topic`, and `thread` searched across `server/src`, `client/src`, `e2e`, and `server/test` | Not applicable | Discussions take one photo on a topic or a reply, by the same rules as Chat |
| Profile photo: square JPEG, re-encoded, versioned address | `server/src/profile-photo.ts` | Yes | One for each community membership; 320 px |
| Markdown with bare links | [`server/src/chat-markdown.mts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat-markdown.mts), [`client/src/chat-message-body.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat-message-body.tsx) | Yes: the same unified, `remark-parse`, and `react-markdown` stack, one shared parser, autolinked bare addresses, line breaks kept, images never shown | Also used by Discussions. Adds strikethrough. Raw HTML shows as typed rather than being dropped. Headings render at body size. Links allow only http, https, and mailto, always open in a new tab, and add `nofollow`; Virtue Crew opens its own pages in place, and Folkstead has no public site to match yet |
| Plain text for excerpts | [`server/src/chat-markdown.mts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat-markdown.mts) (`markdownPlainText`) | Yes | Quotes are flattened before they are cut. Reports keep the text as typed |
| Mentions found by the Markdown parser, never inside a link | [`server/src/chat-markdown.mts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat-markdown.mts) (`remarkChatMentions`) | Slice 5 | Slice 4 exports the shared parser it will extend |
| Mentions by a handle built from the display name | `server/src/mention-handles.ts` | Partly | Suggestions match display names, which are unique in a community; no separate handle to learn |
| Mentions saved as positions tied to the message text | `server/src/chat-mentions.ts` | Yes | None |
| Mention of everyone limited to admins | `server/src/chat.ts` (`resolveMentions`) | Yes | Owner and admins |
| Polls: two to six distinct options, private votes, optional live totals, closing | `server/src/chat-polls.ts` | Yes | The owner and admins can also close a poll |
| A short tone, on by default, one tab plays, only after interaction | `client/src/chat-sounds.ts`, `client/src/chat-sound-receipts.ts` | Yes | The switch lives on the Notifications page |
| A roundup of the day's Meetups, morning and afternoon, in one fixed zone | `server/src/chat-roundup.ts`, `server/src/daily-content.ts` | Yes | The community's zone and hour; off by default |
| A daily tip card | `client/src/daily-tips.ts` | Yes | Folkstead's own library, or the owner's tips |
| Milestone celebrations at weeks, months, and years | `server/src/sobriety.ts` | Yes | Any Profile Date field the owner picks, with separate consent |
| Selecting a sender opens their profile | `client/src/chat.tsx` (`onAuthor`) | Yes | A card first, then the profile |
| Tap, double-tap, and hold gestures on a photo | `client/src/help-content.tsx` (`chat-photo-gestures`) | Yes | The double tap is the part of Slice 8 that remains; it follows Slice 1 |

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
