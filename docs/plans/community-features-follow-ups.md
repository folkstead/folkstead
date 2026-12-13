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

Slices 1 to 6 are independent and can be built in any order or together.

### Slice 1: One answer when photos are off

- **Status:** proposed

Reference: Virtue Crew has no switch for photos in a place. A code search at
`129cfe1` for `photosEnabled`, `PHOTOS_DISABLED`, and `chatPhotos` found
nothing, and the photo mentions in `client/src/admin.tsx` are report evidence.
There is no equivalent to carry forward.

**Outcome** A member who is writing a post with a photo when the owner turns
photos off reads "Photos are turned off in Community Chat.", "in direct
messages.", or "in Discussions.", and keeps their text (decision 1).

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

**Verify** API specs for each place, off by the owner and locked by staff:
upload and send answer 404 with the code, a post without a photo still saves,
a non-member and a member of another community get the plain 404, and the
place itself off gives the plain 404. Web specs for each place show the line,
keep the text, and hide Add a photo. The `photos-everywhere` and
`chat-sub-features` browser journeys pass.

### Slice 2: Communities Dashboard in one response

- **Status:** proposed

Reference: Virtue Crew has one crew and no cross-community dashboard, as the
[Communities Dashboard plan](communities-dashboard.md#virtue-crew-reference)
records. This slice changes no content on the page.

**Outcome** Your Communities loads its Meetups, unread Announcements, and
unread Community Chat in one request, as Home does (decision 20 of Community
features).

The slice covers:

- One endpoint owned by Communities, which asks each area that contributes for
  the member's communities where that area is on. An area that is on nowhere
  runs no query. Meetups and Chat are the two contributors that decision 29
  asks for.
- The three existing endpoints are removed in the same PR, with their web
  calls.
- One member-visible change: the page has one loading state and one retry,
  where each section has its own today. This matches Home ("One failure shows
  one retry").
- The comment in `apps/web-e2e/journey-scope.ts` that names the Meetups
  dashboard API is updated.
- No query uses a JSON function or relies on one writer at a time.

**Verify** API specs: one response holds all three sections; a community with
Meetups, Chat, or Announcements off contributes nothing to that section; a
suspended or former membership contributes nothing; another account's
communities never appear. The feature suite still passes. The
`communities-dashboard` and `community-switcher` browser journeys pass, and
the page makes one dashboard request.

### Slice 3: Current time zone names

- **Status:** proposed

Reference: Virtue Crew builds its list the same way, from
`Intl.supportedValuesOf('timeZone')` plus UTC, the device zone, and the saved
value
([`client/src/time.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/time.ts#L1-L7)),
so it has the same old names. Folkstead keeps that source and differs only in
showing current names.

**Outcome** An owner finds `Asia/Kolkata`, `Europe/Kyiv`, and every other
renamed zone under its current name in Community Details, in any browser
(decision 2).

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

**Verify** Unit specs with a browser list of old names, of current names, and
of both: each zone appears once under its current name. A stored
`Asia/Calcutta` shows `Asia/Kolkata` selected with Save unavailable. The
contract spec keeps both spellings valid. The `chat-celebrations` and
`community-admin` browser journeys pass.

### Slice 4: Report list rules in the shared stylesheet

- **Status:** proposed

**Outcome** Contributors find the report list rules where rules shared by two
features live. Nothing changes on screen.

`libs/chat/web/src/reports.css` holds four rules for `.report-rows`. Chat's
"Your reports" list and Community Admin's review list both use them, so they
belong to neither library. The CI plan's rule is that rules for several
features stay in `apps/web/src/styles.css`.

- The four rules move into `styles.css` at the place of today's `@import`, and
  the file is deleted.

**Verify** The production build's CSS is the same as on `master`, compared as
the CI plan describes for a style move.

### Slice 5: One declaration for an on-demand member setting

- **Status:** proposed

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

**Verify** Type checks, the member settings specs, and both settings' specs
pass. `apps/web/src/first-bundle.spec.ts` still passes, so neither setting's
code joined the first bundle. The `available-to-call` browser journey passes.

### Slice 6: Steady journeys for the header and the community logo

- **Status:** proposed

**Outcome** Contributors stop rerunning CI for two journeys that fail without
a change behind them (decision 3).

- `sticky-header.spec.ts:51` is reported to measure the header while it is
  still resizing. #240 and #243 each saw it fail on unmodified `master`.
- `community-admin.spec.ts:5` is reported to fail while waiting for
  "Community logo saved.".
- The slice first reproduces each failure and records its cause. A cause in
  the product, such as a confirmation that can leave before it is seen, is
  fixed in the product.

**Verify** Each journey passes 30 times in a row locally with
`--repeat-each=30`, and with four workers as CI runs them. The PR records the
cause found for each.

### Slice 7: Migration specs under load

- **Status:** proposed
- **Gates:** a second failure, with its output kept

Slice 11 of Community features saw eight migration specs in `apps/api` fail
once, in a local run of lint, type checks, tests, and build together. They
passed alone, on rerun, and in CI. No output was kept, so there is nothing to
investigate yet.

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
