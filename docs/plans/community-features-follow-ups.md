# Community features follow-ups

**Status:** proposed

Proposed on Dec 13, 2026, from what the [Community features](community-features.md)
build left open. Each item was checked against `master` at `4ed99aa`. Nothing
here is authorized.

[Planning index](../plans.md) · [Community features](community-features.md) ·
[Engineering principles](../engineering-principles.md) ·
[Communities Dashboard](communities-dashboard.md) ·
[CI conflicts and monorepo structure](ci-and-monorepo-structure.md)

**Goal** Members are told the same thing in Chat, Direct Messages, and
Discussions when photos are turned off, owners find their time zone under its
current name, the Communities Dashboard loads in one request, and contributors
no longer meet the small leftovers of the build: rules in the wrong file, a
setting declared twice, and journeys that fail without a cause.

## Why

Community features is `complete`, and its slices span six areas whose own
plans are mostly `complete` too (Communities Dashboard, Discussions, React
reuse cleanup, CI). One small plan keeps these together, instead of reopening
five finished plans for one slice each.

What the check on `master` found:

| Follow-up | Finding |
| --- | --- |
| Stale photo send | Holds, and is wider than recorded. See Slice 1 |
| Communities Dashboard in one response | Holds. Three endpoints: `GET /api/me/communities/dashboard` in Meetups, and `/announcements` and `/chat` in Chat |
| Time zone select | Holds, for at least nine zones. See Slice 3 |
| `reports.css` location | Holds, but Community Admin is not its home: Chat's "Your reports" list uses the same rules. See Slice 4 |
| CI plan wording | Did not hold as recorded. The CI plan never describes the lint map; it points to the engineering principles, which #244 updated. One sentence about an import cycle was stale and is corrected in this plan's PR, so there is no slice |
| Member setting declared twice | Holds. See Slice 5 |
| Flaky journeys | Hold by report: #240 and #243 both record `sticky-header.spec.ts:51` failing on unmodified `master`. Not reproduced while planning. No plan covers flaky tests, so they are Slices 6 and 7 here |

## Decisions

1. **A member is told why when photos are off, in every place.** Chat, Direct
   Messages, and Discussions all say "Photos are turned off in \<place\>.",
   keep what the member wrote, and stop offering Add a photo. The server
   answers 404, as decision 22 of Community features requires, with a code
   that says photos are off. Only an active member of the community receives
   that code, and only while the place itself is on, so it reveals nothing the
   community's feature list does not already show them. Confirmed by the user
   on Dec 13, 2026.
2. **The Community time zone select lists each zone once, under its current
   IANA name, in every browser.** The select looks the same. A community
   stored under an old name shows as the current name and keeps working, and
   nothing stored is rewritten until its owner saves. Confirmed by the user on
   Dec 13, 2026.
3. **Flaky tests are fixed at their cause.** No retries are added, no
   assertion is loosened, and no journey is skipped. Proposed.

## Slices

Recommended merge order: 6, then 4 and 5, then 3, 2, and 1. Slice 6 goes
first because its two flaky journeys force CI reruns on every other slice's PR.

**Changes for members.** A slice that changes something a member sees today
says so in a "Changes for members" paragraph. That slice's PR states those
changes at the top of its description, and so does the build's report when
the PR merges, because a build may merge on green before the user has tested.
The PR's summary replaces the slice's section here, so the paragraph moves to
the PR description and is not kept only in this plan.
Slices 4 to 7 change nothing a member sees.

**Shared files.** Each slice lists the files it touches. Two pairs meet:

- Slices 1 and 2 both edit `libs/chat/api/src/chat.service.ts`, in different
  methods: Slice 1 the photo check, Slice 2 the dashboard's unread query. They
  are not built at the same time; Slice 1 rebases onto Slice 2.
- Slices 3 and 6 share no file as planned. Slice 3 runs
  `community-admin.spec.ts` and does not edit it. They would meet in
  `libs/community-admin/web/src/community-settings.tsx` only if Slice 6 finds
  the logo failure is in the product, and then in a different form. Slice 6
  merges first.

### Slice 1: One answer when photos are off

- **Status:** in progress
- **Merge:** after testing

Authorized by the user on Dec 13, 2026, at build start.

Reference: Virtue Crew has no switch for photos in a place. A code search at
`129cfe1` for `photosEnabled`, `PHOTOS_DISABLED`, and `chatPhotos` found
nothing, and the photo mentions in `client/src/admin.tsx` are report evidence.
There is no equivalent to carry forward.

**Outcome** A member who is writing a post with a photo when the owner turns
photos off reads "Photos are turned off in Community Chat.", "in direct
messages.", or "in Discussions.", and keeps their text (decision 1).

**Changes for members** In Chat and Direct Messages, a post whose photo can
no longer be sent stops showing "Failed to send" with Retry. The text and the
photo return to the composer with the line above, and Add a photo goes. In all
three places, "We couldn’t send this photo. Add it again." no longer appears
for photos turned off.

What a member reads on `master` depends on the place and the moment:

| Moment | Chat and Direct Messages | Discussions |
| --- | --- | --- |
| The photo is uploaded after the switch | 404 `CHAT_PHOTO_NOT_FOUND`: "We couldn’t send this photo. Add it again." | The same |
| The photo was uploaded before, and the post is sent after | 404 `COMMUNITY_NOT_FOUND`: "Failed to send" with a Retry that cannot succeed | 403 `CHAT_PHOTOS_DISABLED`: "Photos are turned off in Discussions." |

The slice covers:

- Upload and send answer 404 with one code for photos off, in all three
  places, for a switch turned off by the owner or locked by staff. Reading a
  photo keeps its plain 404. With the place itself off (Chat, Direct Messages,
  or Discussions), every answer stays the plain 404 of a missing community.
- The photo store all three places upload through
  (`libs/chat/api/src/chat-photos.service.ts`) turns every 404 from a place's
  check into `CHAT_PHOTO_NOT_FOUND` today. It lets this one code through.
- Chat and Direct Messages return the text and photo to the composer with the
  line, as Discussions does, and stop offering Add a photo. "Failed to send"
  with Retry stays for failures a retry can fix.
- The "chat" and "direct" place names in `libs/messaging/web` become used, so
  they stay. The earlier idea of dropping them no longer applies.
- Found while planning: two specs stub answers the server cannot give. The
  Discussions journey spec stubs a 403 on upload
  (`discussion-photos.journey.spec.tsx`), and `chat-photos.spec.tsx` stubs a
  403 for Chat. Both change to the real answer.

Files: in `libs/chat/api/src`, `chat-photos.service.ts` and the photo check
in `chat.service.ts`; `libs/direct-messages/api/src/direct-messages.service.ts`;
`libs/discussions/api/src/conversations.service.ts`;
`libs/messaging/web/src/message-photo.tsx`; `libs/chat/web/src/chat.tsx`; and
their specs, with the photo specs in `apps/api/src` and `apps/web/src`.

**Verify** API specs for each place, off by the owner and locked by staff:
upload and send answer 404 with the code, a post without a photo still saves,
a non-member and a member of another community get the plain 404, and the
place itself off gives the plain 404. Web specs for each place show the line,
keep the text, and hide Add a photo. The `photos-everywhere` and
`chat-sub-features` browser journeys pass.

### Slice 2: Communities Dashboard in one response

- **Status:** in progress
- **Merge:** after testing

Authorized by the user on Dec 13, 2026, at build start.

Reference: Virtue Crew has one crew and no cross-community dashboard, as the
[Communities Dashboard plan](communities-dashboard.md#virtue-crew-reference)
records. This slice changes no content on the page.

**Outcome** Your Communities loads its Meetups, unread Announcements, and
unread Community Chat in one request, as Home does (decision 20 of Community
features).

**Changes for members** Your Communities has one loading state and one retry
for the whole page, where Meetups, Announcements, and Community Chat each
have their own today. This matches Home ("One failure shows one retry").

The slice covers:

- One endpoint owned by Communities, which asks each area that contributes for
  the member's communities where that area is on. An area that is on nowhere
  runs no query. Meetups and Chat are the two contributors that decision 29
  asks for.
- The three existing endpoints are removed in the same PR, with their web
  calls.
- The comment in `apps/web-e2e/journey-scope.ts` that names the Meetups
  dashboard API is updated.
- No query uses a JSON function or relies on one writer at a time.

Files: `libs/communities/{api,web,contracts}/src`; in `libs/chat/api/src`,
`chat-dashboard.controller.ts`, `chat.module.ts`, and the dashboard query in
`chat.service.ts`; in `libs/meetups/api/src`, `meetup-dashboard.controller.ts`,
`meetups.module.ts`, and `meetups.service.ts`; `apps/api/src/app.module.ts`;
`apps/web-e2e/journey-scope.ts`; and their specs.

**Verify** API specs: one response holds all three sections; a community with
Meetups, Chat, or Announcements off contributes nothing to that section; a
suspended or former membership contributes nothing; another account's
communities never appear. The feature suite still passes. The
`communities-dashboard` and `community-switcher` browser journeys pass, and
the page makes one dashboard request.

### Slice 3: Current time zone names

- **Status:** in progress
- **Merge:** on green

Authorized by the user on Dec 13, 2026, at build start.

Reference: Virtue Crew builds its list the same way, from
`Intl.supportedValuesOf('timeZone')` plus UTC, the device zone, and the saved
value
([`client/src/time.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/time.ts#L1-L7)),
so it has the same old names. Folkstead keeps that source and differs only in
showing current names.

**Outcome** An owner finds `Asia/Kolkata`, `Europe/Kyiv`, and every other
renamed zone under its current name in Community Details, in any browser
(decision 2).

**Changes for members** An owner whose community is stored under an old name,
such as `Asia/Calcutta`, sees it selected under the current name,
`Asia/Kolkata`. The old names leave the list. Times do not change.

Checked in Node 24.19, which shares its zone data with Chrome-family browsers:
the list has the old name and not the current one for `Asia/Calcutta`
(Kolkata), `Asia/Saigon` (Ho_Chi_Minh), `Europe/Kiev` (Kyiv), `Asia/Katmandu`
(Kathmandu), `Asia/Rangoon` (Yangon), `America/Buenos_Aires`
(Argentina/Buenos_Aires), `America/Godthab` (Nuuk), `Atlantic/Faeroe` (Faroe),
and `Pacific/Enderbury` (Kanton). The slice starts by listing every such pair.
Firefox and Safari were not checked.

What is stored: the name as given, either spelling. The contract accepts both,
and a new community takes the device zone, which a Chrome-family browser
reports under the old name. So old names are already stored and stay valid.

The slice covers:

- A fixed table of old and current names in the shared contracts. The select
  maps the browser's list through it and removes duplicates, so it is right
  whichever spelling a browser gives.
- A stored old name selects its current name and does not count as a change.
  Saving writes the current name. No migration.
- The server keeps accepting both spellings.
- `apps/web-e2e/src/chat-celebrations.spec.ts` returns to `Asia/Kolkata`.

Files: `libs/contracts/src/community.ts`; `zoneChoices` and `TimeZoneForm` in
`libs/community-admin/web/src/community-settings.tsx`;
`apps/web-e2e/src/chat-celebrations.spec.ts`; and their specs.

**Verify** Unit specs with a browser list of old names, of current names, and
of both: each zone appears once under its current name. A stored
`Asia/Calcutta` shows `Asia/Kolkata` selected with Save unavailable. The
contract spec keeps both spellings valid. The `chat-celebrations` and
`community-admin` browser journeys pass.

### Slice 4: Report list rules in the shared stylesheet

- **Status:** in progress
- **Merge:** on green

Authorized by the user on Dec 13, 2026, at build start.

**Outcome** Contributors find the report list rules where rules shared by two
features live. Nothing changes on screen.

`libs/chat/web/src/reports.css` holds four rules for `.report-rows`. Chat's
"Your reports" list and Community Admin's review list both use them, so they
belong to neither library. The CI plan's rule is that rules for several
features stay in `apps/web/src/styles.css`.

- The four rules move into `styles.css` at the place of today's `@import`, and
  the file is deleted.

Files: `apps/web/src/styles.css` and `libs/chat/web/src/reports.css`.

**Verify** The production build's CSS is the same as on `master`, compared as
the CI plan describes for a style move.

### Slice 5: One declaration for an on-demand member setting

- **Status:** in progress
- **Merge:** on green

Authorized by the user on Dec 13, 2026, at build start.

**Outcome** A contributor adding a member setting writes its id and feature
once.

Available to Call and Attendance Privacy each declare `id` and `feature` in
their library's shell (`onDemandMemberSetting`) and again in the downloaded
file (`memberSetting`), and each has a test that the two agree. Both settings
are on demand, and no setting uses `memberSetting` alone.

- The shell keeps the one declaration. The downloaded file exports only its
  loader and panel.
- The two agreement tests are removed, since there is nothing left to
  disagree.

Files: `libs/platform/web/src/member-settings.tsx`; `shell.ts` and the
setting's own file in `libs/usual-times/web/src` and `libs/meetups/web/src`;
and their specs.

**Verify** Type checks, the member settings specs, and both settings' specs
pass. `apps/web/src/first-bundle.spec.ts` still passes, so neither setting's
code joined the first bundle. The `available-to-call` browser journey passes.

### Slice 6: Steady journeys for the header and the community logo

- **Status:** merged in #255
- **Merge:** on green

Authorized by the user on Dec 13, 2026, at build start. Both journeys were
reproduced and fixed at their cause (decision 3). `sticky-header.spec.ts:51`
read the bar's resting height while the bar was still growing back, and now
waits for it. `community-admin.spec.ts:5` exposed a product fault: a save
confirmation raised as the one before it expired was cleared by the older
one's timer. `useNotice` in `libs/platform/web/src/state.ts` now cancels
that timer when the next confirmation is raised, and
`libs/platform/web/src/notice.spec.tsx` covers it.

Rules:

- Every save confirmation stays for its full four seconds, including one that
  replaces or repeats the confirmation before it.
- A journey measures an animated element only after waiting for the size it
  should settle at; the end of the state that started the animation is not
  the end of the animation.
- A journey that reads its community's link gives each repeat its own account
  and community, from `test.info().repeatEachIndex`, so it can be verified
  with `--repeat-each` and with several workers.

### Slice 7: Migration specs under load

- **Status:** proposed
- **Gates:** an issue titled "Migration specs failed under load" that holds
  the output of a second failure

Slice 11 of Community features saw eight migration specs in `apps/api` fail
once, in a local run of lint, type checks, tests, and build together. They
passed alone, on rerun, and in CI. No output was kept, so there is nothing to
investigate yet.

**When it happens again.** Whoever sees a migration spec in `apps/api` fail
in a combined local run does this before rerunning:

- Saves the full output of the failing run, with the command, the machine,
  and the commit.
- Opens an issue titled "Migration specs failed under load" and attaches the
  output, or adds it to that issue when one exists.
- Names the issue in the description of the PR being worked on. That PR does
  not edit this slice.

The gate opens when that issue exists. None does yet.

**Outcome** The migration specs pass when every target runs at once.

- A guess, not checked: each spec replays the migrations into its own
  temporary database file, which may pass the test timeout when the machine
  is busy.
- The fix is to the specs' timing or isolation. Migrations do not change.

**Verify** The combined run passes ten times in a row on the machine where it
failed.

## Considered and set aside

- **Adding each slice to its area's plan.** Five of those plans are
  `complete`, and each would be reopened for one slice.
- **Friendlier time zone labels**, such as a city with its UTC offset. Not
  chosen; see decision 2. It would change the select and need a mockup.
- **A plain failure everywhere for photos off.** Not chosen; see decision 1.
- **Moving `reports.css` to Community Admin.** Chat still uses the rules.
- **Retries for browser journeys.** They hide the cause; see decision 3.
