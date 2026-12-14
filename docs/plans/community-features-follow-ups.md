# Community features follow-ups

**Status:** active

Proposed on Dec 13, 2026, from what the [Community features](community-features.md)
build left open. Each item was checked against `master` at `4ed99aa`. Slices 1 to 6
were built and merged on Dec 13, 2026. Slice 7 is gated and Slice 8 is
proposed; neither is authorized.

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
   assertion is loosened, and no journey is skipped. Applied in Slice 6.
4. **A switch below a place may tell a member it is off, with its own code on
   a 404, only after the membership and the place itself are checked.**
   Everyone else gets the answer for a community that does not exist. The
   shared feature suite records the code as `ownOffCode`. From Slice 1.
5. **A page that spans communities is composed like Home.** Core loads the
   account's active memberships once and passes each area only the
   memberships of communities where it is on. An area never works out the
   account's communities itself. From Slice 2.
6. **Zone names are listed and compared through `currentTimeZoneName`** in
   the contracts library, and stored values are sent back as stored. Any
   other place that lists or compares zone names, such as a Meetup's planning
   zone, uses the same table. From Slice 3.
7. **A member setting is declared once,** with `onDemandMemberSetting` in its
   library's shell. Its own file exports a `MemberSettingPart` (`load` and
   `Panel`), never an id or a feature. From Slice 5.
8. **Every save confirmation stays for its full four seconds,** including one
   that replaces or repeats the one before it. From Slice 6.
9. **A journey measures an animated element only after waiting for the size
   it should settle at,** and a journey that reads its community's link gives
   each repeat its own account and community, so it can be verified with
   `--repeat-each` and several workers. From Slice 6.

## Slices

Slices 1 to 6 merged on Dec 13, 2026, in the order 4, 5, 3, 2, 6, and 1. Each
section below is its PR's summary. The changes members see are stated at the
top of PRs #257, #254, #253, and #255.

### Slice 1: One answer when photos are off

- **Status:** merged in #257
- **Merge:** on green

With photos off in Community Chat, Direct Messages, or Discussions, a member
who adds or sends a photo reads "Photos are turned off in \<place\>.", keeps
their text and photo in the composer, and is no longer offered Add a photo.
Upload and send answer 404 `CHAT_PHOTOS_DISABLED` (`chatPhotosOffCode` in the
chat contracts), for a switch the owner turned off or staff locked.

Rules:

- Each place calls `requirePhotos` from `#messaging/api` only after its
  membership check and its own switch. Everyone but an active member of a
  place that is on gets the answer they got before, the same as for a
  community that does not exist.
- The photo store passes this one code through; every other 404 from a place's
  check, and every refusal to read a photo, stays `CHAT_PHOTO_NOT_FOUND`.
- In the shared feature suite, `ownOffCode` is the code an endpoint answers
  when its own feature is off; `offCode` applies while a feature above it is.
- Chat's composer hides Add a photo after this refusal until the page reloads,
  as `useFormPhoto` does for Discussions.

### Slice 2: Communities Dashboard in one response

- **Status:** merged in #254
- **Merge:** on green

The Communities Dashboard loads in one request. Communities owns
`GET /api/me/communities/dashboard` and composes it as Home is composed
(decision 20 of Community features); Meetups' endpoint and Chat's
`/announcements` and `/chat` under it are removed. The page has one loading
state and one retry; a failed refresh keeps the page on screen with its own
retry, as Home does.

Rules:

- Core loads the account's active memberships once, in one read transaction,
  and passes each area only the memberships of communities where it is on,
  through `AreaSource.dashboard`. An area that is on nowhere is not called, and
  an area never works out the account's communities itself.
- An area checks its own sub-features from the membership's community row, as
  Chat does for Announcements, with no query.
- The response is one strict contract in `libs/communities/contracts`; a new
  section is a new field that an area fills.

### Slice 3: Current time zone names

- **Status:** merged in #253
- **Merge:** on green

The Community time zone select lists each zone once, under its current IANA
name, whichever spelling the browser gives (decision 2). A community stored
under an old name, such as `Asia/Calcutta`, shows the current name selected
with Save unavailable.

Rules:

- `renamedTimeZones` in `libs/contracts/src/community.ts` holds the 19 old
  and current names, taken from the `iana` attribute in CLDR's
  `timezone.xml`. `currentTimeZoneName` maps either spelling to the current
  one. Use it wherever zone names are listed or compared.
- The server accepts both spellings and stores the name as given. Nothing is
  migrated; a stored old name is replaced only when its owner saves.
- A save sends the current name, with the stored spelling as
  `expectedTimeZone`, because the server compares that with what is stored.
- A new community still takes the device zone as the browser reports it, so
  old names can still be stored.

### Slice 4: Report list rules in the shared stylesheet

- **Status:** merged in #251
- **Merge:** on green

The four `.report-rows` rules moved from `libs/chat/web/src/reports.css` into
`apps/web/src/styles.css` at the place of the old `@import`, and the file was
deleted. The production build's CSS is byte-identical to `master`.

Rules: Rules used by more than one feature live in `apps/web/src/styles.css`,
not in either feature's library. A style move is verified by building `web` on
`master` and on the branch and comparing the emitted CSS file byte for byte.

### Slice 5: One declaration for an on-demand member setting

- **Status:** merged in #252
- **Merge:** on green

Available to Call and Attendance Privacy each declare their `id` and `feature`
once, in their library's `shell.ts`. The downloaded file exports only its
loader and panel, `memberSetting` is gone, and so are the two tests that the
declarations agreed. Nothing a member sees changed.

Rules: a member setting is declared with `onDemandMemberSetting` in its
library's shell, and its own file exports a `MemberSettingPart` (`load` and
`Panel`), never an id or a feature.

### Slice 6: Steady journeys for the header and the community logo

- **Status:** merged in #255
- **Merge:** on green

Both journeys were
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

### Slice 8: New communities stored under current zone names

- **Status:** in progress
- **Merge:** after testing

Picked for a build by the user on 2026-12-13.

Found by Slice 3. The create form stores the device zone as the browser
reports it, so a Chrome-family browser still stores a new community under an
old name such as `Asia/Calcutta`. It shows and works correctly (decision 2);
only the stored spelling is old.

Reference: the same as Slice 3. Virtue Crew takes the device zone the same
way and has no table of renamed zones.

**Outcome** A new community is stored under its zone's current IANA name.

- The create form sends the device zone through `currentTimeZoneName`
  (decision 6). Nothing a member sees changes, and nothing stored is migrated.

**Verify** A unit spec creates a community from a device zone of
`Asia/Calcutta` and sends `Asia/Kolkata`. The journey that creates a
community passes.

## Considered and set aside

- **Adding each slice to its area's plan.** Five of those plans are
  `complete`, and each would be reopened for one slice.
- **Friendlier time zone labels**, such as a city with its UTC offset. Not
  chosen; see decision 2. It would change the select and need a mockup.
- **A plain failure everywhere for photos off.** Not chosen; see decision 1.
- **Moving `reports.css` to Community Admin.** Chat still uses the rules.
- **Retries for browser journeys.** They hide the cause; see decision 3.
