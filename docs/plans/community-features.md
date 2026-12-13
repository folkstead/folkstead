# Community features

**Status:** complete

Proposed on Dec 13, 2026, from a design discussion that started with making
Available to call optional. The user confirmed the decisions below and
authorized all eleven slices the same day, in a `/folkstead-build` run with
merge on green. Every slice has merged, and the rules later work relies on are
in [As built](#as-built).

[Planning index](../plans.md) · [Engineering principles](../engineering-principles.md) ·
[Community Admin](community-admin.md) · [Meeting slot discovery](meeting-slot-discovery.md) ·
[Monetization](monetization.md)

**Goal** An owner chooses which features their community uses, from main areas
such as Chat down to small extras such as Available to call. A feature that is
off costs that community nothing: no queries, no requests, no downloaded code.
Contributors add a feature without editing the others.

## Why

- **Some features suit only some communities.** Available to call came from
  Virtue Crew, a support community. A book club has no use for it.
- **Features lean on each other.** The `features` map in `eslint.config.mjs`
  lets Chat import seven other features, Members and Profile Dates import each
  other, and Invitations imports Chat (`master` at `8305814`).
- **Shared screens name features directly.** The community tabs are written out
  twice in `apps/web/src/routes/community-frame.tsx`, Home imports Chat, Meetups,
  and Profile Dates, and the sign-in redirect list in `apps/web/src/router.tsx`
  is kept by hand.
- **Every community pays for every feature.** The community frame checks Chat
  unread counts and loads Chat sounds for all communities, the shell runs Meetup
  calendar sync for everyone, and the web app is one bundle.
- **The pattern keeps growing.** Available to call
  ([#215](https://github.com/folkstead/folkstead/pull/215)) adds three entries
  to that map: Members and Profile Dates import Usual Times for the badge, and
  Usual Times imports Direct Messages to look up blocks. The directory entry
  gains a field named for one feature, `availableToCall`. Celebrations (#221)
  and Attendance sharing (#227) were built in the same run, before this plan.
- **The right pattern exists once.** Meetups posts to Chat through `MEETUP_CHAT`,
  an interface Meetups owns, Chat implements, and the app wires, with a
  do-nothing `QuietMeetupChat`. Members receives its Message button from the
  router in the same way.

## Decisions

All confirmed by the user on Dec 13, 2026.

### Product

1. **Every optional capability is a switch**, including main areas (Meetups,
   Chat, Discussions, Members Directory), their sub-features (such as Photos in
   Chat), and extras (such as Available to call).
2. **Core is always on:** membership, a member's own profile, profile fields,
   Home, Admin, invitations, notifications, and usual times, which belong to the
   account and cover all of a member's communities.
3. **Sub-features nest under a parent**, to any depth: photos in direct messages
   sit under Direct Messages, which sits under Chat. Turning a parent off hides
   everything beneath it. Each keeps its own choice, which returns with the
   parent.
4. **Off means hidden everywhere, with data kept.** Turning a feature on again
   restores it. A feature that needs a read-only state offers it as its own
   setting.
5. **Direct Messages follows decision 4** and drops today's read-only off state.
   It is a sub-feature of Chat.
6. **Chat can be turned off.** That community then has no Announcements and no
   automatic posts.
7. **Members Directory off hides the list only.** A member's shared profile
   still opens from Chat and Meetups.
8. **Each feature declares its default** for new communities: main areas and
   their common parts on, specialised extras off. Existing communities keep
   everything they have.
9. **Turning off a main area asks the owner to confirm**, naming what members
   lose and that content is kept. Members are not notified. An old link shows
   "This page is unavailable."
10. **Owners arrange the community tabs.** One order applies to every member.
    Home is first and Admin is last. The first three fill the phone bar and the
    rest go under More.

### Platform layer

11. **A feature can be unavailable to a community**, everywhere or for chosen
    communities. This allows early release and an emergency switch-off.
12. **Paid tiers, mechanism only.** A community has a plan, and each feature
    states which plans include it. Every feature is on every plan until pricing
    is decided in [monetization](monetization.md). Billing is out of scope.
13. **Losing access behaves as decision 4.**
14. **Unavailable features show as locked** on the Features page with a reason:
    "Coming soon" when not released, "Not included in your plan" otherwise.
15. **Staff set a community's plan and availability on a staff page**, and each
    change is recorded.

### Architecture

16. **Core owns a fixed set of extension points:** tabs, Home cards, unread
    totals, member badges (on a directory row and on a profile), member
    settings, admin pages, things shareable into Chat, automatic posts in Chat,
    and member lifecycle (joined, left, suspended, blocked). A new point is
    added only under decision 29.
17. **Extras depend only on core.** A link between features is either a declared
    `requires`, which the Features page enforces, or goes through an extension
    point. Lint rejects anything else.
18. **Extension points are typed interfaces called directly**, inside the
    caller's transaction, with one or many implementers and a do-nothing
    default. The owner is the side that makes sense alone. Each implementer
    checks its own switch.
19. **No event bus.** The durable queue stays for email, push, and delayed work,
    which checks the switch when it runs, not when it was scheduled.
20. **The server composes.** A page's endpoint asks each enabled feature for its
    data in one batch and returns one response. Small contributions, such as a
    badge, are data that core draws, so they need no web code.
21. **Switches live on the community row**, which every community request
    already loads to check membership, so reading them adds no query. The
    community payload carries the effective list.
22. **A disabled feature's endpoints answer 404**, as for a missing community.
23. **Core answers "can this member see that member?"** Features ask that one
    question and do not each implement blocks and suspension. Every feature
    states what it does when a member leaves, is suspended, or deletes their
    account.
24. **Each feature has one typed record:** id, parent, group, default, plans,
    what it requires, and what it contributes. Tabs, Home, the Features page,
    and on-demand loading are built from these records.
25. **One shared test suite runs against every feature:** off means 404 and no
    contributions, nothing crosses communities, and blocks are respected.
    Combinations are tested as all on, each feature off alone, and each
    `requires` pair.

### Delivery

26. **Nothing starts until the build run of Dec 13, 2026 is complete**,
    including Available to call (#215), Celebrations (#221), and Attendance
    sharing (#227). This plan converts what that run built.
27. **Foundation first** (Slices 1 to 3), then the conversion slices run
    alongside parity work where files do not overlap. New parity features are
    built switchable from the start.
28. **Mockups for the Features page, the switch-off confirmation, Navigation,
    and the staff page were approved in the planning thread.** They were not
    committed; each slice below describes its screen. The Features mockup
    showed Celebrations under Extras; it nests under Chat (Slice 10).

### Robustness

Confirmed by the user on Dec 13, 2026, after a review of the design's weak
points.

29. **A new extension point needs two features that use it**, and is designed
    from those two. Until a second feature arrives, the first keeps a declared
    `requires` or a point it owns itself, as `MEETUP_CHAT` does. This keeps core
    from collecting one-off points. The points in decision 16 are the starting
    set. Member badges are the one exception with a single user, Available to
    call: accepted because the alternative is a field named for one feature in
    the directory, which is what this plan removes.
30. **Work inside a caller's transaction is all or nothing and stays small.** An
    implementer receives the caller's transaction and does only quick database
    writes through it: no network, no files, no waiting. If it fails, the whole
    save fails. Anything slow, external, or allowed to fail goes on the queue.
    The rule must hold on PostgreSQL as well as SQLite, since Folkstead is
    expected to move there: implementers rely on no SQLite behaviour, such as
    one writer at a time, and an error inside a PostgreSQL transaction ends that
    transaction, so there is no partial success to design around. Database
    calls become awaited on PostgreSQL, so the interfaces change from plain
    calls to awaited ones; that mechanical change belongs to the migration.
31. **A hidden feature keeps its obligations.** While a feature is off or
    unavailable, its data is still removed when a member leaves or deletes their
    account, still withdrawn on a block or suspension, and still included in any
    export. Decision 23 applies whether or not the feature is on.

## As built

Settled by the slices while building, on Dec 13, 2026, and moved here when the
slices were summarized. These are implementation rules that later work relies
on; the numbered decisions above are the user's. Each slice's PR holds the full
record, including its Virtue Crew reference.

### Feature records

- **One list for the whole product**, `featureRecords` in
  `libs/contracts/src/features.ts`. `FeatureId` is the union of its ids. A
  record holds `id`, `parent`, `group` (`main` or `extra`), `default`, `plans`
  (`"all"` or plan ids), `requires`, `contributes`, an optional
  `released: false`, and the words the Features page shows: `title`, `summary`,
  and `whenOff`. Anything that needs code is attached by feature id in the web
  or API layer, not stored in the record.
- **To add a feature:** add its id to `featureIds` and its record to
  `featureRecords`, call `requireFeature` in its services, check `hasFeature`
  where the web shows it, and add its entry to the shared suite. The Features
  page, the payload, and the endpoints need no change.
- **The tree today.** Main areas: `members-directory`, `discussions`
  (`discussion-photos`), `meetups` (`find-a-time`, `meetup-feedback`,
  `attendee-names`), and `chat` (`announcements`, `direct-messages` with
  `direct-message-photos` beneath it, `chat-photos`, `join-notices`,
  `attendance-notices`, `celebrations`). Extra: `available-to-call`. All
  default to on except `celebrations` and `available-to-call`.
- **`requires` is enforced.** `effectiveFeatures` leaves out a feature while
  one it requires is off or locked, exactly as for a parent, and the choice is
  kept. The Features page says "Needs Meetups". The only one declared is
  `attendance-notices → meetups`.
- **Automatic posts are two switches**, Join Notices and Attendance Notices,
  not a parent with two children, so no community gains a choice it never
  made. Photos in Announcements have no switch and follow Announcements.
- **Left as part of Meetups, not switches:** decline reasons, the arrival
  note, change notices, calendar downloads, phone calendar sync, suggested
  times, and sharing a Meetup into Chat.

### Stored state

- **Three text columns on the community row** hold JSON that the application
  reads and writes whole: `feature_switches` (the owner's choices),
  `feature_availability` (staff), and `tab_order`. `plan` is plain text. No
  query uses a JSON function (decision 30). A missing key means the default,
  unknown keys and damaged values are ignored, and writes are conditional on
  the stored text they read, so they do not rely on one writer at a time.
- **Availability is kept apart from the switches**, so a staff write never
  touches the owner's choice and access returns intact (decision 13).
- **A migration writes an explicit choice only where it differs from the
  record's default** (decision 8), with plain string functions, as
  `0043_discussion_photos_switch` and `0046_chat_sub_feature_switches` do. A
  new feature whose default matches what communities have needs no migration.
- **The effective list** is `community.features` in the community payload,
  computed by `effectiveFeatures` from the row the membership check loaded. It
  and `tabOrder` are typed as strings, so an older browser build still reads a
  payload that names something newer.
- **Owner writes** (`PATCH .../features/:featureId`, `PATCH
  .../settings/navigation`) and the staff write take the expected value: a
  request for the current state succeeds, which makes a retry safe, and a
  stale one answers `COMMUNITY_SETTINGS_CONFLICT`.

### The server check

- `requireFeature`, `featureEnabled`, `featureChosen`, `communityFeatures`,
  and `communitiesWithFeature` are in `libs/platform/api/src/features.ts`.
  Every endpoint of a feature calls `requireFeature` after the membership
  check. A feature never reads the plan or availability itself.
- **Locked is treated exactly as off.** `featureLock` answers `release`
  ("Coming soon") or `plan` ("Not included in your plan"), and
  `effectiveFeatures` leaves out a locked feature and everything beneath it.
- **Plans** are `standard` and `plus`, placeholders that only staff see; both
  include every feature. [Monetization](monetization.md) decides the real
  ones, and a rename then needs a migration of the stored id.
- **"Not released" is the record's `released: false`**, in code. An emergency
  switch-off is immediate for chosen communities from the staff page;
  switching a feature off everywhere needs a deploy. A staff switch for every
  community at once was set aside, since it would add a query or a cache to
  every community request.
- **Staff pages** (`/staff/communities`) show a community's name, address,
  plan, and availability, and nothing else about it. Each change is recorded
  in `staff_community_change` in the same transaction. The list is not paged.

### Areas, tabs, and Home

- **Areas** are listed once in `libs/contracts/src/areas.ts`. An area names
  the feature that switches it, or none for Home, Profile, and Admin. Home is
  pinned first and Admin last by the records; a pinned id is never stored.
  A new area is added before Admin and joins the end of every community's
  order with no migration.
- **Both tab bars come from `communityTabs(community)`.** The first three
  fill the phone bar. Home cards, unread watchers, and background work keep
  record order.
- **`apps/web/src/areas.tsx` attaches code to each area by id**: the tab, the
  unread watcher, frame work, Home cards, and sign-in return paths. The app
  composes features, so no feature imports another for this.
- **Home is one request**, `GET /api/communities/:id/home`, with one entry
  for each enabled area that contributes. One failure shows one retry.
- **The Communities Dashboard** keeps its three endpoints; each takes only the
  member's communities where its area is on.

### Extension points

All are typed interfaces with a do-nothing default, wired once in
`apps/api/src/app.module.ts`.

- **`AreaSource`** (`libs/communities/api`): an area's Home data and unread
  counts. Core checks the switch before calling a source, so a read-only
  source cannot forget it. Points that write check their own.
- **Member extensions** (`libs/platform/api/src/member-extensions.ts`):
  `MemberBadgeSource` (a badge is data, `{ feature, label }`, answered for a
  whole batch in one query), `MemberVisibility.visibleIds` (active in the
  community and no block either way), `MEMBER_BLOCKS` (implemented by Direct
  Messages, asked whether or not it is on), and `MemberLifecycleSource`
  (`joined`, `suspended`, `left`, `accountDeleted`, called whether or not the
  feature is on). Folkstead has no flow yet for leaving a community or
  deleting an account; whichever slice builds one calls `left` or
  `accountDeleted` in its transaction.
- **Member settings** (`#platform/web`): an id, an optional feature, a loader,
  and a panel. A setting whose feature is off is neither loaded nor shown.
- **`ChatShareable`** (`libs/messaging/api`): what a Chat message may carry
  and what it shows now. Discussions and Meetups implement it. When the item
  or its feature is gone, the message shows one plain "no longer available"
  line and keeps its row, so it returns with the switch.
- **`AutomaticPosts`** (`libs/platform/api`): `post`, `withdraw`, and `wake`.
  Chat is the one implementer. Each caller (Invitations, Meetups, Profile
  Dates) checks its own switch when it runs, then asks the point, which checks
  Chat. With Chat off, `post` writes nothing and the caller's save goes on;
  what was asked is not kept for later. `withdraw` does not read the switch.
- **`ScheduledPosts`** (`libs/platform/api`) is the one timer behind delayed
  posts. A delayed post is settled when it comes due whatever the answer, so
  it never posts later. Profile Dates records each celebration that comes due
  in `profile_date_celebration`. Saving a switch re-arms the timer.
- **`MESSAGE_PHOTOS`** has `upload` and `read`; Discussions and Direct
  Messages serve their own photo routes with their own switch.
- **`MEETUP_CHAT`** keeps `meetupChanged`, `attendanceSharingChanged`, and
  `wake`, under the declared `attendance-notices → meetups`.

### What off hides

Every switch follows decision 4: content already posted is hidden, kept, and
returns with the switch. The user accepted each of these changes for existing
communities during the build.

- **Direct Messages** off hides conversations (decision 5). Blocks still hold
  on every shared screen. Nobody can add or lift a block while it is off.
- **Photo switches** off hide photos already sent. A message that was only a
  photo keeps its place and reads "This photo is no longer available."
- **Join Notices, Attendance Notices, and Celebrations** off hide notices and
  cards already posted.
- **Celebrations** keeps three layers: the owner switch, the celebrated date
  on the Admin page Celebrations, and each member's consent beside the date
  on Edit Profile. Archiving the date does not change the switch.
- **Attendee Names** off shows fewer names, never more, so it cannot override
  a member's consent. Counts stay.
- **Private Feedback** asks the visibility question, so an organizer does not
  see a note from a suspended or blocked member.
- **Reports** already made stay reachable to the owner and staff while Chat or
  Direct Messages is off; new ones need the switch on. The review screens live
  in Community Admin.
- **Phone calendar sync** leaves alone every tracked Meetup in a community
  with Meetups off, so the phone's event is kept.

### Loading on demand

- **Each web library has two entries.** `#<feature>/web/shell` holds the route
  declarations and what the shell needs before an area opens; `#<feature>/web`
  is the full entry. `apps/web/src/first-bundle.spec.ts` fails when the first
  bundle reaches an area's full entry.
- **Every route of an area loads its pages through `areaPages`**, which checks
  the area first: off or locked answers "This page is unavailable." and
  requests nothing. The download is part of the pending navigation.
- **Styles stay in the one stylesheet**, because `styles.css` sets the order
  in which rules win.
- **A failed download** shows "We couldn’t load this page." with Try again; a
  second failure while online reloads the app.
- The first bundle went from 1,039 kB to 508 kB (305 kB to 159 kB gzipped).

### Lint and tests

- **`eslint.config.mjs` has two maps.** `core` holds the always-on libraries
  of decision 2 (Communities, Members, Profile Dates, Invitations, Community
  Admin, Usual Times), which never reach an optional feature. `features` holds
  the optional main areas, which may build on core; the config refuses to load
  with an entry between optional features that is not a declared `requires`.
  Today that is only `chat → meetups`.
- **A sub-feature's library takes its main area's tag.** Direct Messages is
  tagged `feature:chat` and never imports Chat.
- **A library tagged `kind:extra` imports only shared code and its own.**
  Usual Times carries the tag because it holds Available to Call.
- **Shared libraries** are `contracts`, `ui`, `platform`, and `messaging`.
- **The shared suite** is `apps/api/src/features/feature-suite.spec.ts`; a
  feature joins with one entry in `feature-suite.ts`, and the suite fails for
  an id without one. It tests each feature off by its owner and locked by
  staff, each `requires` pair, isolation between two communities, and blocks
  and suspension.
- **A feature's own tests run with only itself, core, and the do-nothing
  defaults.** Specs that need several optional features together live in
  `apps/api/src`, where the app may compose them.

### Left open

Proposals only; none is authorized.

- Discussions answers 403 `CHAT_PHOTOS_DISABLED` to a stale photo send, while
  Chat and Direct Messages answer 404. Aligning it changes what a member
  reads.
- The Communities Dashboard is not yet composed into one response.
- The Community time zone select lists `Asia/Calcutta` and not `Asia/Kolkata`.
- `reports.css` still sits in `libs/chat/web`, though the review screens are
  in Community Admin.
- The [CI plan](ci-and-monorepo-structure.md) still describes a single
  `features` map.

## Slices

Every slice was authorized by the user on Dec 13, 2026, in a `/folkstead-build`
run, with merge on green. Each summary says what shipped; the rules later work
relies on are in [As built](#as-built).

### Slice 1: Feature switches and the Features page

- **Status:** merged in #234
- **Depends on:** meeting-slot-discovery/4, chat-follow-ups/12,
  meetup-follow-ups/17

Shipped the feature records, the stored switches, the effective list in the
community payload, the server check, and the Features pages in Admin with the
switch-off confirmation. Members Directory was the first switch.

### Slice 2: Member badges and member settings

- **Status:** merged in #235
- **Depends on:** Slice 1, meeting-slot-discovery/4

Shipped the member badge, visibility, blocks, lifecycle, and member settings
extension points, the `kind:extra` lint rule, and the shared suite. Available
to Call became the first extra: existing communities keep it on and new ones
start with it off.

### Slice 3: Tabs, Home, and background work from the feature records

- **Status:** merged in #236
- **Depends on:** Slice 1

Shipped the area records, tab bars and Home built from them, `AreaSource`,
and the one Home request. An area that is off has no tab, Home card, unread
count, or background work.

### Slice 4: Navigation order

- **Status:** merged in #238
- **Depends on:** Slice 3

Shipped the Navigation page in Admin and `community.tab_order`. Owners
reorder tabs by dragging or with Move up and Move down, and see a preview of
the phone bar.

### Slice 5: Load each area on demand

- **Status:** merged in #240
- **Depends on:** Slice 3

Shipped the shell and full entries for each web library and `areaPages`. A
member downloads an area's code when they first open it, and never for an
area that is off.

### Slice 6: Plans, availability, and the staff page

- **Status:** merged in #237
- **Depends on:** Slice 1

Shipped plans, availability, the lock with its two reasons, the staff
Communities pages, and the record of staff changes.

### Slice 7: Discussions

- **Status:** merged in #239
- **Depends on:** Slice 3

Discussions became a switchable main area with Photos in Discussions beneath
it, and `ChatShareable` replaced Chat's import of Discussions.

### Slice 8: Meetups

- **Status:** merged in #241
- **Depends on:** Slice 7

Meetups became a switchable main area with Find a Time, Private Feedback, and
Attendee Names beneath it. Meetup cards in Chat, Home, the dashboard, delayed
notices, and phone calendar sync follow the switch.

### Slice 9: Chat

- **Status:** merged in #242
- **Depends on:** Slice 8

Chat became a switchable main area. `AutomaticPosts` moved the rule for each
automatic post to the feature that knows when it is due, and `ScheduledPosts`
moved to core.

### Slice 10: Chat sub-features

- **Status:** merged in #243
- **Depends on:** Slice 9

Announcements, Direct Messages, both photo settings, Join Notices, Attendance
Notices, and Celebrations became switches under Chat, and `requires` became
enforced. Migration `0046_chat_sub_feature_switches` kept each community's
choice. Off now hides existing content; see [What off hides](#what-off-hides).

### Slice 11: Close the dependency map

- **Status:** merged in #244
- **Depends on:** Slice 10

Split the lint map into `core` and `features`, closed the remaining imports
between optional features and the Members and Profile Dates cycle, and moved
the report review screens to Community Admin. No behaviour change.

## Considered and set aside

- **Third-party plugins.** Folkstead is one hosted service, so outside code
  could run only as an external service or in a sandboxed frame. Not needed
  now. The extension points in decision 16 are where a public API would attach.
- **An event bus between features.** A Meetup and its Chat post save in one
  transaction today, most contributions are questions that need answers, and
  direct calls stay traceable. Revisit for more than one process or for
  third-party webhooks.
- **Each feature serving its own data from its own endpoint.** Simple for one
  feature, but a Members page with eight badge features would make eight
  requests.
- **A separate table of enabled features.** It adds a query to every community
  request.
- **Logging and skipping a failed implementer.** PostgreSQL ends the whole
  transaction on an error; see decision 30.
- **A profile sections extension point.** No feature needs one yet; see
  decision 29.
- **Off as read-only.** The feature's tab, code, and queries would still load.
- **Switches only for main areas.** Not chosen; see decision 1.
- **Announcements as always-on core.** Not chosen; see decision 6.
