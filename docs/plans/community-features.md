# Community features

**Status:** proposed

Proposed on Dec 13, 2026, from a design discussion that started with making
Available to call optional. The decisions below are confirmed; no slice is
authorized.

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

## Slices

### Slice 1: Feature switches and the Features page

- **Status:** merged in #234
- **Depends on:** meeting-slot-discovery/4, chat-follow-ups/12,
  meetup-follow-ups/17

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

The dependencies are the unfinished slices of the build run in decision 26.

Reference: Virtue Crew has no equivalent. Its tree at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee)
has no feature switches or community settings; `client/src/admin.tsx` and
`server/src/admin.ts` manage users and activity for its single community.

**Outcome** An owner opens Features in Admin and turns Members Directory off and
on again.

- The feature record (decision 24) and the stored switches (21), with the
  effective list in the community payload.
- One owner-only endpoint to switch a feature, which rejects a stale value with
  the existing settings conflict and accepts a retry.
- A server check that features use to answer 404 when off (22).
- Features joins the Admin sections. The page groups Main Areas and Extras. A
  parent row summarises its sub-features ("3 of 5 on") and expands to list
  them. Each feature has a page with On, Off, and Save, in the form Direct
  Messages uses today.
- The confirmation in decision 9.
- Members Directory as the first switch (7). Its tab is hidden by a direct
  check until Slice 3.
- The [engineering principles](../engineering-principles.md) gain the rules in
  decisions 16 to 19 and 29 to 31, since they apply beyond this plan.

**Verify** API tests for owner-only writes, a stale write, a retried write, 404
from the directory when off, a profile that still opens, and isolation between
two communities with different switches. A browser journey at 320px and desktop
width: an owner turns the directory off, a member sees no Members tab, and an
old link shows the unavailable page.

#### Implementation

Settled while building this slice. Later slices build on these.

**The feature record** lives in `libs/contracts/src/features.ts`, which every
layer of every feature can already import.

- `featureRecords` is one list for the whole product, and `FeatureId` is the
  union of its ids, so a misspelt id fails type checking. A central list was
  chosen over a record in each feature's own library because the shared
  libraries that read it (the community payload, the server check) cannot import
  a feature, and Folkstead is one hosted service with no outside features.
- A record holds `id`, `parent`, `group` (`main` or `extra`), `default`,
  `plans`, `requires`, and `contributes`, plus the words the Features page
  shows: `title`, `summary`, and `whenOff`.
- `plans` is `"all"` everywhere and `requires` is empty; Slice 6 and the
  conversion slices give them behaviour. `contributes` declares the tab only.
  Slices 2 and 3 add Home cards, unread totals, and badges to it. Anything that
  needs code, such as a route or a badge lookup, is attached by feature id in
  the web or API layer, not stored in the record.
- **To add a feature:** add its id to `featureIds` and its record to
  `featureRecords`, call `requireFeature` in its services, and check
  `hasFeature` where the web shows it. The Features page, the payload, and the
  endpoints need no change. A spec checks that every `parent` and `requires`
  names a real feature and that nothing nests in a circle.

**Stored switches** are one text column on the community row,
`community.feature_switches`, holding a JSON object of the owner's choices, such
as `{"members-directory":"off"}`.

- A missing key means the record's default, so a new feature needs no
  migration and a new community stores nothing. A sub-feature's key is kept
  while its parent is off (decision 3).
- Existing communities keep what they have (decision 8) by this rule: a slice
  that converts an existing feature whose default is off, or that changes a
  default, writes the explicit choice for existing communities in its
  migration. Members Directory defaults to on, so this slice only adds the
  column.
- The column is plain text read and written whole by the application. No query
  uses a JSON function, so it moves to PostgreSQL unchanged (decision 30).
  Unknown keys are ignored when read, so retiring a feature cannot break a
  community.
- A column for each feature was set aside: it needs a migration and a core
  schema edit for every feature.

**The effective list** is `community.features` in the community payload: the
ids that are on with every ancestor on. `effectiveFeatures` computes it from the
row the membership check already loaded, so it adds no query. The payload types
it as strings, not the id union, so a browser on an older build still reads a
payload that names a newer feature. The web asks `hasFeature(community, id)`.
Slice 6 adds plan and availability to `effectiveFeatures`, and nothing else
needs to change for a locked feature to answer 404.

**The server check** is in `libs/platform/api/src/features.ts`:
`requireFeature(access.community, id)` throws the same 404 as a missing
community, and `featureEnabled` answers yes or no for an implementer or queued
work that checks its own switch (decisions 18 and 19).

**Endpoints**, both owner-only, in the Communities API:

- `GET /api/communities/:id/features` returns each feature's own choice, which
  can differ from the effective list for a sub-feature under a parent that is
  off.
- `PATCH /api/communities/:id/features/:featureId` takes `mode` and
  `expectedMode`. A request that asks for the current value succeeds, which is
  what makes a retry safe. Otherwise a stale `expectedMode` answers
  `COMMUNITY_SETTINGS_CONFLICT`. The write is conditional on the stored text it
  read, so it does not depend on SQLite allowing one writer at a time. An
  unknown feature answers 404.

**Members Directory.** `GET /api/communities/:id/members` answers 404 when the
directory is off. The same list also fills the New Message page and the
Selected Members picker, which belong to Direct Messages and Profile Fields and
keep working (decision 7), so they now read `GET
/api/communities/:id/members/choices`, which returns the same list without the
check. On the web, a direct `hasFeature` check hides the Members tab in both
tab bars, the "View member directory" button in Admin, and "Back to Members" on
a profile; shows the unavailable page at `/c/:slug/members` without a request;
and sends the community switcher to Home when the community it switches to has
the directory off.

**Screens**, in `libs/community-admin/web/src/features.tsx`:

- **Features** (`/c/:slug/admin/features`) lists top-level features under
  **Main Areas** and **Extras**, leaving out a group with nothing in it. Each
  row links to the feature's page and shows On or Off. A feature with
  sub-features has a button under its row, such as "Sub-features, 3 of 5 on",
  that expands the same kind of list one level down, to any depth. A
  sub-feature under a parent that is off keeps its own On or Off and says it is
  hidden while the parent is off.
- **A feature's page** (`/c/:slug/admin/features/:featureId`) has On, Off, and
  Save changes, sharing `useSettingsSave` and `SettingsSave` with the other
  settings forms, including the conflict message and the saved toast.
- **The confirmation** appears in place when the owner saves Off for a main
  area (a top-level feature in the `main` group). It names the feature, says
  what members lose from the record's `whenOff`, and says that nothing is
  deleted, that turning it on again restores it, and that members are not
  notified. It offers "Turn off" and "Cancel". Turning a feature on, or
  turning off an extra or a sub-feature, saves without it.

Reference: Virtue Crew has no equivalent, as recorded above at `129cfe1`, so
there is no behaviour to carry forward. The screens follow Folkstead's existing
Admin pages: the settings list on the Admin page, the On and Off form used for
Direct Messages, and the in-place confirmation used to suspend a member.

### Slice 2: Member badges and member settings

- **Status:** merged in #235
- **Depends on:** Slice 1, meeting-slot-discovery/4

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** An owner can turn Available to call off for the community. An extra
can add a badge to a Members row and to a profile, and a setting for the
member, without Members or profiles importing it.

[Available to call](meeting-slot-discovery.md#slice-4-available-to-call) was
built in #215 before this plan, with direct imports. This slice converts it as
the first extra:

- The two extension points. Badges are composed on the server in one batch
  (20), as data. `availableToCall` leaves the directory entry and the shared
  profile. The lookup from #215 already takes a batch of members.
- The `settings` slot that #215 added to the profile editor becomes the member
  settings extension point.
- The visibility question and the lifecycle interface (23). The block lookup
  moves from Direct Messages to core, so Usual Times no longer imports it.
- Available to call becomes an extra with an owner switch. Existing communities
  keep it on and new ones start with it off (8). A member's own opt-in is
  unchanged.
- The lint rule in decision 17 for libraries tagged as extras, which removes the
  three map entries #215 added.
- The shared test suite (25).

**Verify** The suite against Available to call, and its existing tests and
journey unchanged in what they assert. API tests that with the feature off the
directory adds nothing and runs no query for it, and that a batch of 50 members
costs one query for each contributing feature.

#### Implementation

Settled while building this slice. Later slices build on these.

Reference: Virtue Crew has no feature switches (Slice 1, at `129cfe1`), so the
owner switch and the extension points have nothing to carry forward. Available
to call itself follows the reference recorded with
[#215](https://github.com/folkstead/folkstead/pull/215): the
[`available-to-call` help topic](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/help-content.tsx#L122-L125),
the [setting](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/profile.tsx#L486-L489),
the [per-request check](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts#L243-L276),
and the [badge](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/crew-profile.tsx#L36-L58).
What a member sees and sets is unchanged. The intentional difference is that
the owner can turn it off for the community, and a new community starts with
it off, because Folkstead serves communities that have no use for it. The
[boundaries](meeting-slot-discovery.md#boundaries-to-keep) #231 recorded still
hold: responses carry the badge only, never the times, zone, or day part.

**Where core lives.** The server side of every point below is in
`libs/platform/api/src/member-extensions.ts`, exported from `#platform/api`.
Implementers are plain objects that take the caller's database or transaction
as an argument, so they need no injection. The app wires them once with
`memberExtensions({ blocks, badges, lifecycle })`, a module it passes to
Members and Profile Dates. Called with nothing, it is the do-nothing default
that feature specs use.

**Member badges** (decisions 16, 20 and 29).

- A badge is data: `{ feature, label }` (`memberBadgeSchema` in
  `libs/contracts/src/member-badges.ts`). A directory entry and a shared
  profile each carry `badges`, which replaces `availableToCall`. The label
  comes from the feature record's `contributes.badge`. There is one look, the
  green chip Available to call had; a second badge feature that needs another
  adds it then.
- A feature contributes with a `MemberBadgeSource`: its feature id and
  `wearers(db, { communityId, viewerId, subjectIds, now })`, which answers for
  the whole batch in one query.
- `MemberBadges.for(...)` composes. It skips a source whose feature is off for
  the community, read from the row the membership check loaded, and with no
  source on it runs no query at all. Otherwise it asks the visibility question
  once and hands each source only the members the viewer can see. This is how
  a badge source's switch is checked (decision 18): the source names its
  feature and core checks, so an extra cannot forget.
- On the web, `MemberBadges` in `#platform/web` draws them. Members and
  profiles import no badge feature.

**The visibility question** (decision 23). `MemberVisibility.visibleIds(db, {
communityId, viewerId, subjectIds })` returns the subjects that are active in
the community and have no block with the viewer in either direction. A member
sees themself.

- Suspension is the existing active-member rule. Blocks come through
  `MEMBER_BLOCKS`, an interface core owns and Direct Messages implements
  (`directMessageBlocks`), with a default of no blocks. A block is recorded on
  a direct conversation, so the rows stay in Direct Messages; the question
  moved to core, and no feature imports Direct Messages to ask it.
- The block source is asked whether or not Direct Messages is on
  (decision 31).
- Meetups still reads blocks directly for feedback. That moves in Slice 8.

**Member lifecycle** (decisions 23 and 31). A feature states what it does with
a `MemberLifecycleSource`: `suspended`, `left`, and `accountDeleted`, each
given the caller's transaction (decision 30). `MemberLifecycle` calls every
source, whether or not its feature is on.

- Suspension calls it today, from member access in Members. Folkstead has no
  flow yet for leaving a community or deleting an account; whichever slice
  builds one calls `left` or `accountDeleted` in its transaction.
- Available to call: a suspended member keeps their choice and the badge is
  hidden by the visibility question, so it returns with their access. Leaving
  removes the choice for that community. Deleting the account removes it for
  every community. A block is answered when the badge is read, so there is
  nothing stored to withdraw.
- Profile Dates withdrawing received grants on suspension is still a direct
  call from Members. It moves with the Members and Profile Dates cycle in
  Slice 11.

**Member settings** are a web extension point, because a setting needs its own
controls. `MemberSetting` and `memberSetting(...)` are in `#platform/web`: an
id, an optional feature, a loader, and a panel. The router passes the list to
`profileRoutes`, replacing the single `privacy` section, so Edit Profile
imports no feature for them. A setting whose feature is off is neither loaded
nor shown, so it costs no request. There are two users: Available to call, and
the attendance privacy setting from #227, which has no feature id until
Slice 8.

**Available to call as an extra.**

- Its record is `available-to-call`: an extra, off by default. The migration
  writes `"available-to-call":"on"` into every existing community's switches
  with plain string functions, so existing communities keep it (decision 8).
- Its own endpoint, `/available-to-call/me`, answers 404 when off. A member's
  choice is kept while it is off and returns with the switch (decision 4).
- The demo community that shows the badge turns the feature on when seeded.

**The lint rule** (decision 17). A feature whose libraries carry the
`kind:extra` tag in `project.json` may import only shared libraries and its
own. `eslint.config.mjs` reads the tags, and fails if an extra also has an
entry in the `features` map or if only some of its libraries are tagged. The
Usual Times libraries carry the tag because they hold Available to call. The
tag describes what they may import; usual times themselves stay always on
(decision 2). The three map entries from #215 are gone.

**The shared suite** (decision 25) is `apps/api/src/features/feature-suite.spec.ts`,
on the whole app. A feature joins with one entry in
`apps/api/src/features/feature-suite.ts`: its id, its endpoints, and, when it
contributes to a shared screen, how to set one up and how to read it back.
For every entry the suite checks that off answers 404 and contributes
nothing, whether the owner turned it off or staff locked it (Slice 6), that all on and each feature off alone behave, that two communities
with different switches do not affect each other, and that a block or a
suspension hides a contribution about a member.

### Slice 3: Tabs, Home, and background work from the feature records

- **Status:** merged in #236
- **Depends on:** Slice 1

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** A community with an area off has no tab, Home card, unread count, or
background check for it.

- Both tab bars, Home, and unread totals are built from the records.
- Work the shell starts for an area, such as Chat sounds, unread checks, and
  calendar sync, runs only where that area is on.
- The sign-in redirect list comes from the records.
- The Communities Dashboard and the switcher's counts respect each community's
  switches.

Members Directory is the only switchable area at this point. The others move in
Slices 7 to 9.

**Verify** Component tests for the tabs and Home with each area off. A browser
journey showing that a community with the directory off makes no directory
request.

#### Implementation

Settled while building this slice. Slices 4, 5, and 7 to 9 build on these.

**Areas** are the places a community's tabs lead to. `libs/contracts/src/areas.ts`
lists them once, in today's tab order: Home, Meetups, Chat, Discussions,
Members, Profile, and Admin.

- An area names the feature that switches it, or none. Members names
  `members-directory` and takes its tab from that record. Home, Profile, and
  Admin are core (decision 2) and name none. Meetups, Chat, and Discussions
  name none yet and carry a record-like `contributes` of their own.
- **To make an area switchable** (Slices 7 to 9): add the feature record, move
  the area's `contributes` into it, and name the feature on the area. Tabs,
  Home, unread totals, the switcher, and the shell then follow the switch with
  no other change.
- `contributes` gains `homeCards` (each card's id and its slot on Home) and
  `unread` (the area counts unread items). Admin is marked owner-only.
- Everything shared asks the same helpers: which areas are on for a community
  and role, and their tabs in order. The helpers take the list of areas as an
  argument, so tests turn each area off before it has a real switch, and
  Slice 4 passes the owner's order to the one function that returns the tabs.
- The first three tabs fill the phone bar and the rest go under More
  (decision 10). That is today's bar: Home, Meetups, Chat.

**On the web**, `apps/web/src/areas.tsx` attaches code to each area by id, as
Slice 1 settled for anything that needs code: the tab's route and phone icon,
the unread watcher, work that runs while the community is open, work that runs
for the signed-in account, the Home card components, and the paths that are
safe to return to after sign-in. The app composes features, so no feature
imports another for this.

- Both tab bars are drawn from one list by one component. An area that is off
  has no tab.
- An area's unread watcher and background work are components the frame mounts
  only while the area is on. Chat's unread count and arrival sounds move there,
  so a community with Chat off opens no stream and makes no unread request. The
  tab's count stays with the area's own web code, because Chat updates it live
  from direct messages and read positions.
- The shell starts account-wide work, the phone calendar sync and the sound
  unlock, from the same list and names no feature. Skipping communities that
  have Meetups off inside the sync is Slice 8's, as that slice says.
- The sign-in redirect list is the union of each area's own paths and the core
  paths. It accepts exactly what it accepted before. It cannot follow a
  community's switches, because nobody is signed in yet; an area that is off
  shows the unavailable page after sign-in.
- The community switcher sends a member to the same area in the next community
  when that area is on there, and to Home otherwise, for every area.
- `/c/:slug/members`, "Back to Members", and "View member directory" ask
  whether the Members area is on, not the feature by name.

**Home** is one request (decision 20). `GET /api/communities/:id/home` returns
one entry of data for each enabled area that contributes, and Home draws each
area's cards in their slots: main panels, the grouped panel, and the actions
beside Purpose and Guidelines. Purpose, Guidelines, the required-profile card,
and "Invite someone" are core and always shown.

- Meetups contributes Next Meetup, Meetup Updates, and Needs Your Reply from
  what `GET .../meetups/priorities` returned; that endpoint is removed. Chat
  contributes Announcements & Chat. Discussions contributes the "Go to
  Discussions" action and needs no data.
- One request means one failure: when Home cannot load, every data card shows
  its error and one retry reloads them all. Before, Chat's card failed and
  retried apart from the Meetups cards.
- With no enabled area that needs data, Home makes no request.

**On the API**, core owns one typed interface, `AreaSource`, in the Communities
library: an area's Home data and its unread counts for a batch of memberships.
Meetups and Chat each implement it, the app passes the list to
`CommunitiesModule`, and the default is an empty list (decision 18).

- Core checks the switch before it calls a source, from the row the membership
  check already loaded, so a source is never called for a community where its
  area is off. This is where decision 18's "each implementer checks its own
  switch" is kept for these read-only contributions: the area names its
  feature, so one check in core covers every source and none can forget it.
  Extension points that write still check their own.
- The check reads the effective list, so an area that staff have locked (Slice 6)
  contributes nothing, exactly as when its owner turns it off.
- `GET /api/me/communities/unread`, which the switcher reads, moves from Chat
  to core and sums each source's counts for the communities where its area is
  on. Sources are called inside core's one read transaction and only read.
- The Communities Dashboard keeps its three endpoints and their sections. Each
  query now takes only the member's communities where its area is on, from a
  shared helper that reads the switches in the application, not with a JSON
  function in SQL (decision 30). Composing the dashboard into one response is
  left until an area on it is switchable (Slices 8 and 9).

Reference: Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee).

| Behaviour | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| One list of destinations drawn by one component for the header bar and the phone bar, with an admin-only entry | [`client/src/main.tsx#L45-L52`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L45-L52), [`#L432-L447`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L432-L447) | One list, one component, an owner-only entry | The list is filtered by each community's switches, which Virtue Crew does not have. The phone bar keeps Folkstead's three tabs and More, as recorded in the [reference findings](reference-findings.md#mobile-community-navigation) |
| The Chat entry carries the unread count and describes it to assistive technology | [`client/src/main.tsx#L437-L443`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L437-L443) | Count on the tab, capped at 99+, with a spoken description | Any area can declare a count, and nothing is checked for an area that is off |
| Home loads one response that the server composes | [`client/src/home.tsx#L159`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/home.tsx#L159) | One request for Home | The response holds one entry for each enabled area, not one fixed shape, so an area that is off adds no query and no card |
| The shell opens the Chat connection for every member | [`client/src/main.tsx#L278`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L278) | Unread counts and arrival sounds start with the community frame | They start only where Chat is on |

Verify with the contract spec for areas, the API specs for unread totals, Home,
and the dashboard helper across two communities with different switches, the
component journeys for the tab bars and Home with each area off, and the
browser journey with the directory off at 320px and desktop width.

### Slice 4: Navigation order

- **Status:** merged in #238
- **Depends on:** Slice 3

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** An owner sets the order of the community's tabs on a Navigation page
in Admin (decision 10).

- Tabs move by dragging and by Move up and Move down buttons.
- The page shows which tabs sit on the phone bar and which go under More, with a
  preview of the bar.
- An area that is turned on later joins at the end.

**Verify** API tests for owner-only writes, a stale write, and isolation. A
browser journey at 320px with keyboard only: an owner reorders the tabs and a
member sees the new order.

#### Implementation

Settled while building this slice. Slices that add a switchable area build on
these.

**The stored order** is one text column on the community row,
`community.tab_order`, holding a JSON array of area ids, such as
`["chat","meetups","profile"]`. It sits beside `feature_switches` on the row the
membership check already loads, so reading it adds no query (decision 21).

- The default is `[]`, which means the order of `areaRecords`. Existing
  communities therefore keep today's order, and the migration only adds the
  column.
- The column is plain text read and written whole by the application. No query
  uses a JSON function, so it moves to PostgreSQL unchanged (decision 30).
- It is read as `unknown` and tolerantly: text that is not a JSON array gives no
  order, and an entry that is not a known, movable area id, or that repeats, is
  dropped. Removing an area later therefore cannot break a community.
- An area that is on but missing from the stored order joins after the stored
  ones, in `areaRecords` order. This covers an area added to the product later
  and an area that was off when the owner last saved, because a save stores
  only the tabs the owner arranged. **A slice that adds an area needs no
  migration and no change here:** it adds the area to `areaRecords` before
  Admin, and the area joins at the end of every community's order.
- Home and Admin are pinned by the records, not by the editor: `areaRecords`
  marks Home `pin: "first"` and Admin `pin: "last"`. A pinned id is never
  stored, the write rejects one, and reading ignores one, so no stored value
  can move them.

**The community payload** carries `tabOrder`, the stored ids after that
tolerant read. It is optional and typed as strings, like `features`, so a
browser on an older build still reads it. `communityTabs(community)` applies
it: pinned-first areas, then the stored order, then the rest in record order,
then pinned-last areas, keeping only areas that are on for the member. Both tab
bars come from that one function, and the frame still gives the first three to
the phone bar and the rest to More. Home cards, unread watchers, and
background work keep record order.

**The endpoint** is `PATCH /api/communities/:id/settings/navigation`,
owner-only, taking `order` and `expectedOrder`: the movable tabs the owner
arranged and the ones the owner was shown. It answers with the community
payload, as Appearance does.

- Both lists are validated as unique, known, movable area ids.
- A request whose `order` is already what the owner sees succeeds without a
  write, which makes a retry safe. Otherwise an `expectedOrder` that differs
  from what the owner sees now answers `COMMUNITY_SETTINGS_CONFLICT`. That
  includes an area switched on or off since the page loaded.
- The write is conditional on the stored text it read, as the Features write
  is, so it does not rely on one writer at a time.
- There is no separate read: the page takes the order, the switches, and the
  role from the community payload it already has.

**The screen** is Navigation (`/c/:slug/admin/navigation`), in
`libs/community-admin/web/src/navigation.tsx`, listed in Admin after Features.

- One ordered list. Home is shown first and Admin last, each marked as fixed
  and without controls. Every other tab that is on has a drag handle, its
  name, where it sits ("Phone bar" or "Under More"), and Move up and Move down
  buttons named for the tab, such as "Move Chat up".
- The buttons alone make the page complete. Dragging uses `@dnd-kit/react`,
  already in the repository for Profile Fields, with the pointer sensor only
  and a handle hidden from assistive technology, as there.
- After a move, focus stays on the moved tab: on the same button, or on the
  other one when the tab reaches an end and that button is disabled. Each
  move is announced in a status region, such as "Chat moved up. Position 1 of
  5. On the phone bar."
- A preview draws the phone bar members will see: Home, the next two tabs, and
  More, followed by the names under More. It notes that Admin is shown to
  owners only.
- Save changes uses `useSettingsSave` and `SettingsSave`, with the conflict
  message, the reload, and the saved toast. Nothing is saved until then.
- Profile gains a phone icon, because it can now reach the phone bar.

Reference: Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee).

| Behaviour | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| One fixed list of destinations, written in the client, drawn in the same order for everyone | [`client/src/main.tsx#L45-L52`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L45-L52), [`#L432-L447`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L432-L447) | One order for every member, Home first, the admin entry last, and that fixed order as the default | Each community's owner can change the order (decision 10), because Folkstead hosts many communities with different priorities. Virtue Crew has one community and no setting |
| No screen to arrange navigation; `client/src/admin.tsx` manages users and activity only | [`client/src/admin.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/admin.tsx) | Nothing to carry forward | The Navigation page follows Folkstead's own Admin settings pages, and the Move up and Move down controls and announcements of Profile Fields |

Verify with the contract spec for the order (stored values that are damaged,
unknown, repeated, or pinned; a missing area joining at the end), the API spec
(owner-only, stale, retried, two communities, an area turned on later), the
component specs for the page and the tab bars, and the browser journey at
320px by keyboard and at desktop width.

### Slice 5: Load each area on demand

- **Status:** merged in #240
- **Depends on:** Slice 3

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** A member downloads an area's code when they first open it, and never
for an area that is off.

- Each area's routes load on demand, in the form the Profile Fields settings
  page uses today.
- Pending navigation keeps the existing progress line and loading states.

**Verify** Bundle sizes before and after, recorded in the PR. A browser journey
confirming that a community with Meetups off requests no Meetups chunk.

#### Implementation

Settled while building this slice. Slices 7 to 10 build on these.

**Two entry points for each web library.** The browser journeys run against
development servers, which remove nothing unused: importing a library's
`index.ts` requests every module it exports. So the split is in the files, not
left to the bundler.

- `#<feature>/web/shell` is `libs/<feature>/web/src/shell.ts`: what the app
  loads at the start. It holds the route declarations and the few small things
  the shell, the frame, or sign-in need before an area opens.
- `#<feature>/web` stays the full entry, for the pages of other libraries.
- A test follows the imports from `apps/web/src/main.tsx` and fails when the
  first bundle reaches an area's full entry or one of its on-demand modules.

**What stays in the first bundle:** the shell and the community frame, Home,
each area's tab (route, label, and icon), the route declarations (paths, search
validation, and gates), the sign-in return lists, Your Communities, the
invitation page, and the shared controls. Two pieces of account-wide work stay
too, because they do not belong to one community: the device's Chat sound
switch with its unlock, which must hear the member's first tap, and the check
that starts the phone calendar sync, which downloads the sync itself only in
the native app.

**What moves into each area's files,** each downloaded the first time it is
needed:

| Area | Pages | Frame work | Home cards |
| --- | --- | --- | --- |
| Meetups | `meetups-pages` | none | `meetups-home` |
| Chat | `chat-pages` | `chat-frame` (unread count, arrival sounds) | `chat-home` |
| Discussions | `discussions-pages` | none | `discussions-home` |
| Members | `members-pages` (the directory), `member-profile-pages` (a member's profile) | none | none |
| Profile | `profile-pages` | none | none |
| Admin | `admin-pages` | none | none |

- A pages file holds the page components and the requests their routes make,
  so an area's contract schemas travel with it.
- Members has two files because the directory can be off while a member's
  profile still opens from Chat and Meetups (decision 7).
- The staff pages and the account's Usual Times page load the same way. The
  Profile Fields settings page keeps its own file, as before.
- Home's required-profile card is core, but its checks bring the phone number
  library with them, so it is fetched like an area's Home cards, for every
  community.
- Code that several areas share, such as the message renderer, goes into files
  of its own that the bundler names, and loads with the first area that needs
  it.
- Styles stay in the one stylesheet. `styles.css` sets the order in which
  rules win, and a stylesheet that arrived later would change it. The two
  files that components imported, for Chat and Usual Times, are now listed
  there too, in the place they held, and the built stylesheet is unchanged.

**How it loads.** `onDemand` in the platform library wraps a download: one
request however many callers ask, and a failed download is forgotten so the
next call tries again.

- Every route of an area asks for its pages in its loader, through
  `areaPages(community, area, pages)`. The download is part of the pending
  navigation, so the member keeps the page they were on and sees the existing
  progress line. Nothing shows loading words, and no page is replaced by a
  spinner.
- `areaPages` checks `areaOn` first. For an area that is off, or locked by
  staff, the route answers "This page is unavailable." and requests nothing.
  This is the one place the rule is kept, so an area that becomes switchable
  needs no change here.
- The route's request now starts after the pages arrive, not beside them. That
  costs one extra step the first time an area opens in a release, and nothing
  afterwards. Pointing at a tab, moving focus to it, or touching it starts the
  download of that area's pages, so they are usually there by the click. Only
  code is fetched this way, never data. An area that is off has no tab, so it
  is never fetched.
- The Message action on a member's profile belongs to Chat and is fetched
  only where Chat is on. Chat is always on today, so nothing changes; when
  Slice 9 adds the switch, the action goes with it (decision 4).
- Member settings (Slice 2) load the same way. A setting's light declaration,
  its id and feature, sits in its library's `shell.ts` and is made with
  `onDemandMemberSetting`; the panel and its request are fetched when the
  profile page loads the setting. The page already skips a setting whose
  feature is off, so that setting's code is never requested. The attendance
  sharing setting has no feature yet; Slice 8 names one.

**The frame and Home.** `areaWeb` keeps its shape with three mechanical
changes: `Unread` and `Work` move behind `frame`, the Home card components
move behind `home.cards`, and `preload` starts the pages download. The frame
mounts a watcher only for an area that is on, as before, and the watcher's
code is requested at that point.

- As soon as a community is known, the downloads for its enabled areas' frame
  work and Home cards start, beside the rest of the navigation.
- Home waits for its cards' code before it first draws, so no card appears
  late and moves the page. The files are small, started early, and kept by
  the browser afterwards. Drawing Home first and adding cards after was set
  aside because the page would shift under the reader.
- A tab's unread count has always arrived after the page, so the watcher's
  code does not hold anything up.

**When a download fails,** offline or because a new release removed the file:

- A page shows "We couldn’t load this page." with Try again, inside the
  frame, never a blank page. Try again downloads once more. If the same
  download fails again while the browser is online, Try again reloads the
  app, since only a reload can fetch the current release. Offline, it keeps
  retrying in place.
- Home shows "We couldn’t load part of Home." with Try again, and the rest of
  Home stays.
- A watcher that could not be downloaded is retried on the next navigation.

**To make an area switchable** (Slices 7 to 9), the steps in Slice 3 still
hold. Its routes already go through `areaPages`, so they answer as
unavailable and request nothing once the area names a feature.

Reference: Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee).
It does not split its bundle. `client/src/main.tsx` imports every page
directly
([`#L8-L43`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/main.tsx#L8-L43)),
no file under `client/src` has a dynamic import, and
[`client/vite.config.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/vite.config.ts)
sets no chunking. There is no behaviour to carry forward. The difference is
intentional: Virtue Crew is one community with every area always on, while a
Folkstead community can turn areas off and should not pay for them.

Verify with the unit tests for `onDemand` and `areaPages`, the import test
for the first bundle, the component tests (an off area's downloads are never
started, a failed download shows a retry, a pending navigation shows the
progress line), the browser journey, and the bundle sizes in the PR.

### Slice 6: Plans, availability, and the staff page

- **Status:** merged in #237
- **Depends on:** Slice 1

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** Staff set a community's plan and release a feature to chosen
communities. Owners see locked features with a reason.

- Decisions 11 to 15. Availability for a feature is Follow plan, Available, or
  Not available.
- The staff page lists communities and records each change with who made it.
- An unavailable feature answers 404, as when off.

**Verify** API tests that only staff can write, that an owner cannot turn on a
locked feature, that a feature in use disappears when access is lost and returns
intact, and that the record of changes is kept.

#### Implementation

Settled while building this slice. Later slices build on these.

Reference: Virtue Crew has no equivalent. Its tree at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee)
serves one community and has no plans, tiers, feature availability, or
platform staff. `client/src/admin.tsx`, `server/src/admin.ts`, and
`server/src/admin-activity.ts` manage that community's users and activity, and
`server/src/root-admin.ts` provisions its one root admin. There is no behaviour
to carry forward. The staff pages follow Folkstead's own Staff Reports: the
same staff check, the same 404 for everyone else, and a page that states what
staff can see.

**Plans** are a list in `libs/contracts/src/features.ts`: `planIds`,
`planRecords`, and `defaultPlan`.

- There are two, `standard` and `plus`, so that setting a plan is a real
  change that can be recorded and tested. Both include every feature. The
  names are placeholders that only staff see; [monetization](monetization.md)
  decides the real ones, and a rename then needs a migration of the stored id.
- A community's plan is the text column `community.plan`, default `standard`.
  It is plain text, so a retired plan cannot break a read: a feature limited
  to named plans is then locked, and a feature on every plan is unaffected.
- **A record states its plans** in `plans`: `"all"`, or a list of plan ids. A
  spec checks every id is a real plan.

**Released or not** is the record's optional `released` field. Leave it out for
a released feature; `released: false` holds a feature back everywhere as
"Coming soon" until staff make it available to chosen communities (early
release).

- It lives in code, so it costs no query, and releasing to everyone is a
  one-line change that ships with a deploy (decision 21).
- **An emergency switch-off** is immediate for chosen communities, from the
  staff page. Switching a feature off everywhere means setting
  `released: false` and deploying. A switch staff could flip for every
  community at once was set aside: it would add a query to every community
  request or a cache that every server process has to refresh, and nothing
  needs it yet.

**Availability** is one text column, `community.feature_availability`, holding
a JSON object such as `{"members-directory":"unavailable"}`.

- A feature's availability is Follow plan (`follow`), Available (`available`),
  or Not available (`unavailable`). A missing key means Follow plan, so a new
  feature and a new community store nothing.
- It is read and written whole by the application, as the switches are, with
  no JSON function in any query (decision 30).
- It is kept apart from `feature_switches` so that a staff write never touches
  the owner's choice. That is what makes access return intact (decision 13).

**The lock** is `featureLock(id, access)`, which answers `release`, `plan`, or
nothing for one feature, from the community's plan and availability:

| Availability | Not released | Released, not on the plan | Released, on the plan |
| --- | --- | --- | --- |
| Follow plan | Coming soon | Not included in your plan | available |
| Available | available | available | available |
| Not available | Coming soon | Not included in your plan | Not included in your plan |

`effectiveFeatures` leaves out a locked feature and everything beneath it, so
`community.features`, `hasFeature`, `requireFeature`, and `featureEnabled`
treat locked exactly as off: hidden everywhere and 404, with data kept. No
feature needs its own check. `communityFeatures(row)` reads the plan and both
text columns from the row the membership check already loaded.

**For the shared test suite and new features:** a feature must be tested as
off by its owner and as locked by staff, and both must give 404 and no
contributions. A feature never reads the plan or availability itself; it asks
`requireFeature`, `featureEnabled`, or `hasFeature`. Its obligations in
decision 31 hold while it is locked.

**Owner endpoints.** `GET /api/communities/:id/features` adds `locked` to a
locked feature and still returns the owner's own choice. `PATCH
/api/communities/:id/features/:featureId` answers
`COMMUNITY_SETTINGS_CONFLICT` for a locked feature, whatever it asks for, so
an owner who had the page open when access changed is told to reload. The
stored choice is not changed.

**Staff endpoints**, in `apps/api/src/staff`, for accounts that pass the staff
check Staff Reports uses. Everyone else, including the community's owner, gets
404. Staff need no membership.

- `GET /api/staff/communities` lists every community: id, name, address, plan,
  and how many features have an availability other than Follow plan. The list
  is not paged; add paging when the number of communities needs it.
- `GET /api/staff/communities/:id` adds each feature's availability and lock,
  and the 50 most recent changes.
- `PATCH /api/staff/communities/:id/access` takes the plan, the availability
  of each feature, and the `expected` values the page was showing. A request
  for the current state succeeds and records nothing, which makes a retry
  safe. A stale `expected` answers `COMMUNITY_SETTINGS_CONFLICT`. The write is
  conditional on the stored text it read.
- These endpoints return nothing else about a community: no members, no
  owner, no content, and not the owner's feature choices.

**The record of changes** is the table `staff_community_change`: who (the
staff account), which community, what (`plan` or `availability`, and the
feature), the value before and after, and when. Each row is written in the
same transaction as the change. Reading the pages is not recorded; they show
no member content.

**Screens.**

- **Features** (owner): a locked feature's row is not a link. It shows
  "Locked" and its reason underneath, "Coming soon" or "Not included in your
  plan". A sub-feature under a locked parent says it is hidden while the
  parent is unavailable. Opening a locked feature's page by its address shows
  the reason and no form.
- **Staff Communities** (`/staff/communities`), reached from the account menu
  beside Staff Reports: the list of communities with each one's plan.
- **A community's page** (`/staff/communities/:id`): one form with the plan,
  a Follow plan, Available, or Not available choice for each feature, and
  Save changes, using the conflict message and saved toast the settings forms
  use. Below it, Recent Changes lists each change with who made it.

### Slice 7: Discussions

- **Status:** merged in #239
- **Depends on:** Slice 3

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** An owner can turn Discussions off.

- Discussions becomes a main area with its tab and routes from the records.
- "Things shareable into Chat" becomes an extension point that Discussions
  contributes to, replacing Chat's import of Discussions. A message that carries
  a link to a Discussion shows a plain "no longer available" line when
  Discussions is off.
- The existing setting for photos in Discussions becomes a sub-feature.

**Verify** The shared suite, and a browser journey that turns Discussions off
and opens an old Chat message that linked to one.

#### Implementation

Settled while building this slice. Slices 8 to 11 build on these.

**The features.** `discussions` is a main area, on by default, and takes the
Discussions tab and the "Go to Discussions" Home action from the area record.
`discussion-photos` nests under it, on by default. Every Discussions endpoint
calls `requireFeature` after the membership check, and its pages check that the
area is on before they load, so an old link shows "This page is unavailable."
without a request.

**Things shareable into Chat** is `ChatShareable` in
`libs/messaging/api/src/chat-shareables.ts`, which Chat, Discussions, and
Meetups can all already import. Chat owns the calls; the interface sits in
Messaging because Chat makes sense alone and neither sharer may import it
(decision 18).

- It was designed from its two users (decision 29). Chat asks two questions of
  a shared item, and both the Discussions topic and the Meetup card answer them
  today: may this member attach it to a message, and what does a message that
  carries it show this viewer now.
- `requireShareable(tx, sharer, itemId)` runs inside Chat's send transaction
  and only reads (decision 30). It throws a 404 when the item is missing, is
  not this member's to share, or its feature is off.
- `shared(db, viewer, itemId)` returns what the message shows, or `null` when
  the item is no longer available: removed, or its feature off or locked.
- `sharer` and `viewer` are the account and the community row Chat's own
  membership check loaded, so an implementer checks its switch with
  `featureEnabled` at no cost (decision 18). Meetups needs the account because
  a Meetup card is read for one member.
- `ChatShareKinds` names what each kind returns: `thread` for a Discussions
  topic and `meetup` for a Meetup card. The kinds match the message fields
  that already exist, so the message contract and the draft store are
  unchanged.
- The app passes the implementers to Chat as `CHAT_SHAREABLES`, a list, built
  with `chatShareablesFrom` as `areaSourcesFrom` builds the area sources. The
  default, `quietChatShareables`, is an empty list: with no implementer for a
  kind, sending is refused with a 404 and reading gives `null`.
- Discussions implements it as `DiscussionsShareable`. `ChatService` no longer
  knows `ConversationsService`.
- **For Slice 8:** implement `ChatShareable<"meetup">` in Meetups from
  `MeetupsService.shared`, add it to the list in `app.module.ts`, and replace
  Chat's two `this.meetups.shared` calls with the point. The message's `meetup`
  field has no unavailable form yet; that slice adds one for `null`.
  `MEETUP_CHAT` is untouched here.

**No longer available.** A message keeps its row in `chat_message_thread`
whatever the switch says. When Discussions is off or locked, or the topic is
gone, the message's `thread` is `{ available: false }`, and Chat shows the
plain line "This discussion is no longer available." in place of the card.
Turning Discussions on again restores the link, since nothing was changed.
"Share a Discussion" leaves the composer's menu while the area is off, and a
send that still carries a topic is refused with the 404.

**Photos in Discussions** moves from the `community.discussion_photos` column
and the Privacy & Access page to the `discussion-photos` switch on the Features
page.

- The migration writes `"discussion-photos":"off"` into `feature_switches` for
  each community that had it off, with plain string functions and no JSON
  function (decision 30), then drops the column. A community that had it on
  stores nothing, as the default is on. A migration test covers both, and
  switches that already hold other choices.
- Its meaning changes under decision 4: off now hides photos already posted,
  where before they stayed visible. The photo endpoints answer 404 and a topic
  or reply is returned without its photo. The photos are kept and return with
  the switch.
- Discussions checks this switch itself. Chat's photo store no longer reads a
  setting for the `discussion` place.

**The shared suite** gained what these entries needed: `records`, which sets up
the topic, reply, and photos an endpoint's path names; `offCode`, for the photo
routes, which answer Chat's `CHAT_PHOTO_NOT_FOUND` as they do for a non-member;
and a raw `upload` body. A feature nested under the one a case turns off is no
longer expected to answer.

**Left for Slice 11.** Chat still imports Discussions in two places: the
foreign key from `chat_message_thread` to `thread`, and the photo routes for
topics and replies, which Chat hosts because it owns the photo store. Chat's
`discussions` entry in the lint map therefore stays.

**Obligations (decision 31).** Discussions removes nothing when a member leaves
today and has no check on blocks; this slice changes neither, and no clean-up
depends on the switch.

Reference: Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee)
has no Discussions and no feature switches. What it shares into Chat was
checked instead.

| Behaviour | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| A message carries one shared item: a Meetup, a quick invite, or a Meetup photo | [`client/src/share-to-chat.tsx#L8-L10`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/share-to-chat.tsx#L8-L10), [`server/src/chat.ts#L80-L82`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L80-L82) | One shared item per message, each kind with its own reference | Chat reads the item through an interface its feature implements, so Chat does not join another feature's tables and the feature can be off |
| A shared Meetup photo whose photo is gone still shows its message, without the photo | [`server/src/chat.ts#L212-L225`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L212-L225) | The message stays and says the item is gone | One plain line for every reason, including the feature being off, which Virtue Crew does not have |

Verify with the shared suite, where `discussions` and `discussion-photos` each
have an entry; the API specs for sharing while off or locked, an old message
while off and on again, a topic from another community, and the photos
migration; the component test for the plain line;
and the browser journey at 320px and desktop width.

### Slice 8: Meetups

- **Status:** merged in #241
- **Depends on:** Slice 7

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** An owner can turn Meetups off.

- Meetups becomes a main area. Its sub-features are listed and decided in this
  slice, including Attendance sharing (#227).
- Meetup cards in Chat use the extension point from Slice 7.
- Phone calendar sync, Home priorities, and dashboard entries follow the switch.
  Delayed attendance notices check it when they run (19).

**Verify** The shared suite, a delayed notice that does not post after Meetups
is turned off, and a browser journey covering Home and Chat with Meetups off.

#### Implementation

Settled while building this slice. Slices 9 to 11 build on these.

**The features.** `meetups` is a main area, on by default. It takes the Meetups
tab and the three Home cards from the area record. Every Meetups endpoint calls
`requireFeature` after the membership check, and its pages check that the area
is on before they load, so an old link shows "This page is unavailable."
without a request.

**Sub-features.** Meetups was surveyed for capabilities a community might
reasonably not want that can be hidden cleanly with data kept (decision 4).
Three qualify. All are on by default and none had an owner setting before, so
existing communities keep everything (decision 8) and there is no migration.

| Feature | Title | Off hides | Kept while off |
| --- | --- | --- | --- |
| `find-a-time` | Find a Time | The "Find a Time" button, the Finding a Time section, and a poll's page. The poll endpoints answer 404 | Polls and votes. An open poll returns with the switch |
| `meetup-feedback` | Private Feedback | The Private feedback section on a past Meetup. Saving a note answers 404 and a Meetup is returned without feedback | Every note. A Meetup with notes still cannot be rescheduled, so a note never describes a different time |
| `attendee-names` | Attendee Names | The names under Attendance on a Meetup, and "Show my name on Meetups I’m attending" on Edit Profile. Its endpoints answer 404. Attendance notices in Chat name nobody | Each member's own choice |

- **Attendee Names is Attendance sharing (#227) as an owner switch.** It only
  makes the capability available or not. Off shows fewer names, never more, so
  it cannot override a member's consent, and each member's choice is kept and
  applies again when the switch returns (decision 3). The counts stay, since
  they name nobody. The
  [RSVP and attendance rules](meetup-follow-ups.md#rsvp-and-attendance-rules)
  hold unchanged while it is on. A notice published while it is off stores the
  member's own choice and is served unnamed until the switch returns.
- **Considered and left as part of Meetups:** decline reasons, the arrival
  note, change notices, calendar downloads, phone calendar sync, suggested
  times, and sharing a Meetup into Chat. Each is a small part of planning or
  replying, not something a community would turn off alone, and splitting them
  would make many fine switches.
- **Not Meetups':** the owner setting for attendance notices is one of Chat's
  automatic posts and moves in Slice 10.

**Meetup cards in Chat** use `ChatShareable` from Slice 7. `MeetupsShareable`
implements the `meetup` kind and checks the Meetups switch itself. `ChatService`
no longer knows `MeetupsService`.

- A message's `meetup` field gains the unavailable form the `thread` field
  has: `{ available: true, ...card }`, or `{ available: false }` when Meetups
  is off or locked. Chat then shows the plain line "This meetup is no longer
  available." The message keeps its row in `chat_message_meetup`, so the card
  returns with the switch.
- "Share a Meetup" leaves the composer's menu while Meetups is off, and a send
  that still carries a Meetup is refused with the 404.

**Attendance notices** stay in Chat, which still implements `MEETUP_CHAT`
(Slice 9 moves the posts).

- A delayed notice checks the Meetups switch when it comes due, from the
  community row its query already joins, read in the application
  (decisions 19 and 30). Off settles the due time and posts nothing, as the
  attendance notices setting already does.
- Notices already posted are left out of the Chat timeline and its change feed
  while Meetups is off, and return with it. They never counted as unread.

**What follows the switch elsewhere.**

- **Home.** The three Meetups cards come from the record, so Home asks
  Meetups for nothing when it is off. Home's refresh error now reads "We
  couldn’t refresh this page.", since the one request serves every area.
- **Communities Dashboard.** Upcoming Meetups and Needs Your Reply already take
  only the member's communities where the Meetups area is on (Slice 3); naming
  the feature on the area is what makes that real. The two sections stay on
  the dashboard and say there is nothing when no community has Meetups on.
  Composing the dashboard into one response is still left for later.
- **Phone calendar sync** runs for the account, not for one community. Before
  it loads any tracked Meetup, it reads the member's communities once and
  leaves alone every tracked Meetup in a community with Meetups off: no
  request, and the phone's event and the link are kept, so syncing resumes
  with the switch. Without this, the 404 from a Meetup that is off would read
  as "gone" and delete the event. When the list cannot be read, the run does
  nothing.
- **Member settings.** The attendance setting is registered with
  `attendee-names`, so it is neither loaded nor shown while that or Meetups is
  off. It is declared in the shell and in its own file (Slice 5), and a test
  checks the two agree.
- **On-demand loading (Slice 5).** `areaPages` already answers "This page is
  unavailable." for the Meetups pages while the area is off. The poll form and
  a poll's page are their own part, `poll-pages.tsx`, behind `find-a-time`, so
  a community without it never downloads them. The on-demand journey now
  proves a community with Meetups off requests no Meetups page or Home card
  file. Chat's pages still import the full Meetups entry for the card's time
  and status, so those small pieces download with Chat until Slice 11.

**Visibility and obligations (decisions 23 and 31).** Private feedback asks
`MemberVisibility.visibleIds` in place of reading Direct Messages' block rows,
so Meetups no longer imports Direct Messages and its lint map entry goes.
One thing changes for existing communities: the question also covers
suspension, so an organizer no longer sees a note whose author is suspended,
until that member's access returns. Before, only a block hid it.
`MeetupsModule.register` takes the member extensions module the app already
builds. Meetups does nothing when a member is suspended today: unseen change
notices are kept through a suspension on purpose, and names and organizers are
read through the active-member rule. So it adds no lifecycle source. Folkstead
has no flow yet for leaving or deleting an account; whichever slice builds one
adds what Meetups removes.

**For Slice 9.** `MEETUP_CHAT` is unchanged. Its `settle`, `withdrawAll`, and
`arm` are the automatic posts (attendance notices); `meetupChanged` and
`attendanceSharingChanged` update cards and notices that already exist; `wake`
tells live clients. Chat still imports Meetups for the `meetup`,
`meetup_rsvp`, and `meetup_attendance_sharing` tables that the notices read,
the foreign key from `chat_message_meetup`, and the `MEETUP_CHAT` types. On
the web, Chat still imports `MeetupTime` and `MeetupStatus` for the card.

Reference: Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee)
has no feature switches, no time polls, no owner settings for Meetups, and no
phone calendar sync: `client/src/calendar.ts` only builds a calendar file and a
Google Calendar link. How its attendance notices and shared Meetups are read
was checked instead.

| Behaviour | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| A delayed attendance notice is decided when it comes due: the answer must still be Yes for the current proposal and the member active | [`server/src/chat.ts#L325-L348`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L325-L348) | Everything is checked at the due time, and whatever came due is settled | The Meetups switch is checked there too, which Virtue Crew does not have |
| A posted attendance notice is listed only while it still holds | [`server/src/chat.ts#L128-L130`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L128-L130) | A notice is read through its conditions, not copied into the message | Meetups being on is one of the conditions, so notices return with the switch |
| A message carries only the shared Meetup's id, and the card is read live | [`server/src/chat.ts#L219`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L219) | The message keeps the id and the card is read for the viewer each time | Chat reads it through an interface Meetups implements, and shows one plain line when Meetups is off |

Verify with the shared suite, where `meetups`, `find-a-time`,
`meetup-feedback`, and `attendee-names` each have an entry; the API specs for
a delayed notice with Meetups off, the dashboard across two communities,
sharing while off, an old message while off and on again, and notices named
and unnamed; the unit specs for calendar sync; the component tests for the
plain line and for Home with Meetups off; and the browser journey at 320px and
desktop width.

### Slice 9: Chat

- **Status:** merged in #242
- **Depends on:** Slice 8

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** An owner can turn Chat off (decision 6).

- Chat becomes a main area.
- "Automatic posts in Chat" becomes an extension point that core owns and Chat
  alone implements, with a do-nothing default (18). Join notices, attendance
  notices, and Celebrations ask it to post, so Chat no longer knows about any
  of them and none of them imports Chat. The posts `MEETUP_CHAT` makes move to
  it; anything else that interface does stays where it is.
- With Chat off, the point posts nothing and the caller still saves.
- Reports about messages stay with Chat. Their Admin and staff pages follow the
  switch for new reports and keep open ones reachable.

**Verify** The shared suite. API tests that a Meetup saves and a member joins
with Chat off, and that nothing is posted. A browser journey with Chat off.

#### Implementation

Settled while building this slice. Slices 10 and 11 build on these.

**The feature.** `chat` is a main area, on by default. It takes the Chat tab,
the unread card on Home, and the unread count from the area record. Every Chat
endpoint calls `requireFeature` after the membership check, and its pages
check that the area is on before they load, so an old link shows "This page is
unavailable." without a request. No existing community sees a change.

**Automatic posts in Chat** is `AutomaticPosts` in
`libs/platform/api/src/automatic-posts.ts`, bound to `AUTOMATIC_POSTS`. Core
owns it because its three users (decision 29) are Invitations, Meetups, and
Profile Dates, and none of them may import Chat.

- `post(tx, community, post, now)` runs inside the caller's transaction and
  only writes (decision 30). `post` is one of `member-joined`,
  `meetup-attendance`, or `celebration`. `community` is the id and the
  feature columns the caller already loaded, so Chat checks its own switch at
  no cost (decision 18). Asking twice posts once: Chat keeps its rules of one
  join notice per membership, one live attendance notice per member and
  Meetup, and one celebration per milestone and per day.
- `withdraw(tx, communityId, which, now)` removes one member's attendance
  notice for a Meetup, or everyone's. It does not read the switch, so a notice
  withdrawn while Chat is off does not return with it (decision 31).
- `wake(communityId)` tells live clients after the commit.
- `quietAutomaticPosts()` is the do-nothing default. `ChatAutomaticPosts`
  is the one implementer, and `ChatPostsModule` provides it.
- With Chat off or locked, `post` writes nothing and returns false, and the
  caller's save goes on. What was asked is not kept for later.

**What moved out of Chat.** The rule for each kind of post now lives with the
feature that knows when it is due. Chat keeps only how a post is written and
shown.

| Post | Now decided by | Asks the point |
| --- | --- | --- |
| Join notice | `InvitationsService`, when the owner's join notices setting is on | `post` inside the accept transaction, then `wake` |
| Attendance notice | `AttendanceNotices` in `libs/meetups/api`: the delay, the due time on the RSVP row, and the owner's setting | `post` when a notice comes due; `withdraw` when an answer leaves Yes or the Meetup is rescheduled or cancelled |
| Celebration | `CelebrationPosts` and the milestone rule in `libs/profile-dates/api` | `post` for each celebration that comes due |

- **`ScheduledPosts`**, the one timer behind delayed posts, moved to
  `libs/platform/api/src/scheduled-posts.ts`, since its two sources now live
  in Meetups and Profile Dates. It wakes feeds through the point.
- **`MEETUP_CHAT`** keeps what is not an automatic post: `meetupChanged`
  and `attendanceSharingChanged`, which update cards and notices that
  already exist, and `wake`. `settle`, `withdrawAll`, and `arm` are gone;
  `MeetupsService` calls `AttendanceNotices` directly.
- **A member's place in the feeds.** Invitations used to write Chat's read
  positions and history floor for a new member. Member lifecycle (decision 16)
  gains `joined`, called inside the accept transaction, and Chat's
  `chatLifecycle` writes them. It runs whether or not Chat is on, so the
  floor is right when Chat returns.

**Delayed work (decision 19).**

- An attendance notice that comes due while Chat is off is settled as Slice 8
  settles one for Meetups: the due time is cleared whatever the point answers,
  so it never posts later.
- A celebration needed a record of its own. Before, "already posted" was read
  from Chat's `chat_celebration`, so with Chat off a celebration would have
  stayed due and posted when Chat returned. Profile Dates now records each
  celebration that comes due in `profile_date_celebration`, with the same two
  uniqueness rules, in the transaction that asks the point. Migration
  `0045_celebrations_settled` copies what Chat had already celebrated with a
  plain `INSERT ... SELECT` (decision 30). `chat_celebration` stays as the
  card's content.

**Direct Messages** nests under Chat (decision 5). In this slice it is hidden
only because its parent is off: every Direct Messages endpoint also requires
`chat`, checked beside its membership check, and its pages are Chat's pages.
No `direct-messages` record is declared, and the existing Direct Messages
setting and its read-only off state are unchanged. Slice 10 adds the record.

**Reports.** Making a report, previewing one, and "my reports" need Chat on.
The owner's review endpoints and the staff endpoints do not read the switch,
so open reports stay reachable. On Admin, the report pages stay and "View
message in Chat" leaves while Chat is off.

**What Chat hosts for other features** keeps working while Chat is off: the
photo routes for Discussions follow only the Discussions switches, and mention
suggestions, which the Discussions composer also uses, need only an active
member.

**What follows the switch elsewhere.**

- **Home, unread totals, and the switcher** read Chat through its area source,
  which core calls only while the area is on. The Communities Dashboard takes
  Chat entries only from communities with Chat on.
- **Live streams.** The arrival stream and each feed's stream answer 404, and
  one opened earlier closes at its next check. So a community with Chat off
  rings no sound.
- **Other areas' ways into Chat** read the effective list: "Share in
  Community Chat" on a Meetup and on a Discussion, the Message action on a
  profile, and the wording under "Show my name on Meetups I’m attending".
- **Invitations.** The preview leaves out the Chat history rule while Chat is
  off, so the join page says nothing about messages.
- **Settings.** Chat history, the photo settings, Automatic Posts, and
  Celebrations stay on their Admin pages and keep answering while Chat is off.
  Slice 10 moves them.

**Obligations (decision 31).** Withdrawals and the new member's read positions
run while Chat is off. Chat removes nothing else when a member is suspended;
their messages are read through the active-member rule. Folkstead has no flow
yet for leaving or deleting an account.

**Left for Slice 10.** The Chat sub-feature records and their settings. Today
each lives on the community row: Direct Messages (`directMessages`), photos
in Community Chat and in direct messages (`chatPhotos`,
`directMessagePhotos`), join and attendance notices (`joinNotices`,
`attendanceNotices`), and Celebrations (the Profile Dates celebration
settings). The callers read the two notice settings before they ask the point.

**Left for Slice 11.** The lint map lost `invitations → chat`. Chat's entry
is unchanged. What still crosses:

- Chat's API imports Meetups for the `meetup` table (the notice title and the
  foreign key from `chat_message_meetup`) and the `MEETUP_CHAT` types;
  Profile Dates for `profileDateField` (the celebration card's field name);
  Discussions for the `thread` foreign key and `ConversationsService` (the
  photo routes); Direct Messages for `DirectMessagesService`, `directMute`,
  and `directMessageReport`; and Communities for the area source and
  dashboard types.
- `chat-test-modules.ts` still assembles Meetups, Discussions, and Direct
  Messages.
- On the web, Chat imports `MeetupTime` and `MeetupStatus` from the full
  Meetups entry, and Members and Profile Dates pieces for the sender card.
- Community Admin imports Chat's report contracts and the full `#chat/web`
  entry for the report views, so opening Admin downloads Chat's pages even
  with Chat off.

Reference: Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee)
has no feature switches and its chat cannot be turned off. How it makes its
automatic posts was checked instead.

| Behaviour | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| A join notice is written in the save that completes a member's setup | [`server/src/members.ts#L516-L519`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts#L516-L519) | The notice is written in the transaction that makes the membership | Invitations asks the point, so it does not write Chat's table and Chat can be off |
| A delayed attendance notice is published by the chat service, which reads the RSVP rows and clears every due time | [`server/src/chat.ts#L328-L348`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L328-L348) | Whatever came due is settled, posted or not | Meetups owns the due time and the rule; Chat only takes the post, and takes none while off |
| Celebrations are found by the milestone rule and written straight into chat messages, once per day | [`server/src/sobriety.ts#L33-L63`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/sobriety.ts#L33-L63) | Eligibility is read again inside the write, and a day posts once | Profile Dates records what was celebrated, so a celebration due while Chat is off is not posted later |
| One process-wide timer per kind of post | [`server/src/chat.ts#L288-L296`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L288-L296) | Posts are published by a timer, and on start | One timer in core serves every source and waits for the earliest due time |

Verify with the shared suite, where `chat` has an entry covering Chat's and
Direct Messages' endpoints; the API specs for a Meetup, an RSVP, and an
accepted invitation with Chat off, a notice and a celebration that come due
while off, a withdrawal while off, reports, two communities with one off, and
the celebrations migration; the component tests for the other areas' ways
into Chat; and the browser journey at 320px and desktop width.

### Slice 10: Chat sub-features

- **Status:** merged in #243
- **Depends on:** Slice 9

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** Announcements, Direct Messages, Photos, automatic posts, and
Celebrations (#221) are switches nested under Chat.

Celebrations shows the three layers a feature can have. This slice adds only the
first: the owner switch for the community. The choice of which Profile Date
fields are celebrated stays a setting on the Celebrations page, and each
member's consent stays theirs. All three are kept while the feature is off.

The slice covers:

- The existing Direct Messages and automatic post settings, and the separate
  photo settings for Community Chat and for direct messages, move from Privacy &
  Access and Automatic Posts to the Features page, keeping each community's
  current choice.
- Photos in direct messages nests under Direct Messages, which nests under
  Chat, so nesting goes three levels deep here.
- The photo settings change meaning under decision 4: off hides photos already
  sent, where today they stay visible. The PR names this change.
- Direct Messages off now hides conversations (5). A community that has it off
  today sees old conversations disappear, so the PR names this change.

**Verify** A migration test for each existing setting, the shared suite for each
sub-feature, and the existing Direct Messages journeys updated for decision 5.

#### Implementation

Settled while building this slice. Slice 11 builds on these.

**The tree under Chat.** Seven records, in this order on the Features page.
Every one except Celebrations is on by default, so a community that never
chose keeps what it has (decision 8).

| Feature | Title | Parent | Default | Was |
| --- | --- | --- | --- | --- |
| `announcements` | Announcements | `chat` | on | No setting |
| `direct-messages` | Direct Messages | `chat` | on | `community.direct_messages` |
| `direct-message-photos` | Photos in Direct Messages | `direct-messages` | on | `community.direct_message_photos` |
| `chat-photos` | Photos in Community Chat | `chat` | on | `community.chat_photos` |
| `join-notices` | Join Notices | `chat` | on | `community.join_notices` |
| `attendance-notices` | Attendance Notices | `chat`, requires `meetups` | on | `community.attendance_notices` |
| `celebrations` | Celebrations | `chat` | off | `profile_celebration_settings.celebrations` |

- **Automatic posts are two switches, not one with two children.** Each
  community has two choices today and keeps both. A parent over them would
  add a third choice nobody made and a level that groups nothing else, since
  Celebrations is listed on its own (decision 28).
- **Photos means the two existing settings.** Photos in Announcements have no
  switch, as before: only the owner posts there, and they follow
  Announcements.
- **Each record's summary and `whenOff` text** is in
  `libs/contracts/src/features.ts`. Chat's own `whenOff` is unchanged.

**`requires` is now enforced** (decision 17), because Attendance Notices is the
first feature with one: it nests under Chat and needs Meetups, which posts the
notice through `AutomaticPosts`.

- `effectiveFeatures` leaves out a feature while one it requires is off or
  locked, exactly as for a parent, so `featureEnabled(row,
  "attendance-notices")` alone answers for Chat, Meetups, and the switch.
- The choice is kept and returns with the required feature (decision 3). The
  owner may change it meanwhile, as with a child of a parent that is off.
- The Features page says "Needs Meetups" on the row and the feature's page,
  and "Hidden while Meetups is off." while that is so.
- A spec checks that no record requires itself, an ancestor, or a cycle.

**Migration `0046_chat_sub_feature_switches`** follows
`0043_discussion_photos_switch` (decision 30): plain string functions, no JSON
functions, one `UPDATE` per setting that writes only the value that differs
from the record's default, then drops the column.

- `direct_messages`, `direct_message_photos`, `chat_photos`, `join_notices`,
  and `attendance_notices`: a community with `off` gets `"<id>":"off"`; one
  with `on` stores nothing.
- Celebrations: a community whose `profile_celebration_settings.celebrations`
  is `on` gets `"celebrations":"on"`; the column is dropped and the chosen
  field stays in that table.
- A migration test covers both values of all six, alone and together, and
  switches that already hold other choices.

**Direct Messages off hides conversations (decision 5).** The read-only off
state is gone.

- Every Direct Messages endpoint requires `direct-messages`, checked beside
  the membership check, and answers 404 as a missing community does
  (decision 22). That covers the list, unread summary, stream, a conversation
  and its messages, mute, block, and the photo and report routes Chat hosts
  for it.
- `enabled` on the conversation list, the `disabled` send reason, and
  `DIRECT_MESSAGES_DISABLED` are removed.
- On the web the Direct Messages part of the Chat rail, its pages, the unread
  count, and the Message action on a profile go while it is off. The app
  makes no Direct Messages request.
- Nothing is deleted. Conversations, read positions, mutes, and blocks return
  intact with the switch.
- **Obligations (decision 31).** Core's block question still asks
  `directMessageBlocks` whatever the switch says, so a blocked pair stays
  hidden from each other on shared screens. A block is set inside a
  conversation, so nobody can add or lift one while Direct Messages is off.
  Reports about direct messages already made stay reachable to the owner and
  staff, with the reported text and photo, as Slice 9 arranged for Chat; new
  ones need the switch on. A report keeps a photo as evidence only when the
  reporter could see it. Folkstead has no flow yet for leaving or deleting
  an account.

**Photos off hides photos already sent (decision 4).**

- Chat checks `chat-photos` and Direct Messages checks
  `direct-message-photos`, each from the community row its membership check
  loaded. Chat's photo store reads no setting for any place now, as Slice 7
  arranged for Discussions, and `MESSAGE_PHOTOS.enabled` is removed.
- While off: a message is returned without its photo, the photo routes answer
  `CHAT_PHOTO_NOT_FOUND`, an upload is refused the same way, and a send that
  carries a photo answers 404. `CHAT_PHOTOS_DISABLED` is removed.
- A message that was only a photo keeps its place, so sequences, unread
  counts, and quotes hold. It carries `photoHidden: true`, and Chat shows the
  plain line "This photo is no longer available." A message with text shows
  its text alone.
- Photos, their files, and what a report keeps as evidence are untouched, and
  return with the switch.

**Announcements off.** It had no setting. Off hides the Announcements feed and
its posts everywhere and nothing can be posted there (decision 4): its
endpoints, stream, pins, and photos answer 404; it leaves unread counts, Home,
the Communities Dashboard, search, and mentions; and the web drops its link
and page. Posts are kept.

**Automatic posts (decisions 18 and 19).** Each caller checks its own switch
when it runs, then asks the point, which checks Chat.

- **Join notices:** `InvitationsService` reads `join-notices` in the accept
  transaction.
- **Attendance notices:** `AttendanceNotices` reads `attendance-notices` when a
  notice comes due, in the application. The due time is settled whatever the
  answer, so a notice never posts later.
- **Celebrations:** `CelebrationPosts` takes communities whose own Celebrations
  choice is on and not locked (`featureChosen`), whatever Chat says. So a
  celebration that comes due while Chat is off is still settled, as Slice 9
  arranged. Turning Celebrations itself on during a celebration day
  celebrates that day, as choosing the field or consenting already does
  (#221). Saving any switch re-arms the scheduled-post timer.
- **Notices and cards already posted follow their switch** (decision 4). The
  Chat timeline and its change feed leave out join notices, attendance
  notices, and celebration cards while their feature is off, as Slice 8 did
  for attendance notices with Meetups off. They return with it.

**Celebrations keeps its three layers.** This slice adds the owner switch
only.

- The Admin page "Automatic Posts" becomes "Celebrations" and holds the
  choice of date alone. It is listed and opens while Celebrations is on.
- The chosen field and every member's consent are kept while it is off.
  Archiving the celebrated field still clears the field and its consents; the
  switch stays as the owner left it, and nothing is celebrated until a field
  is chosen.
- "Celebrate my milestones in Community Chat" stays beside the date on Edit
  Profile, since it belongs to that field; moving it to a settings panel
  would change how consent is given, which is out of scope. The profile
  endpoint returns no celebration while the feature is off, so the checkbox
  is not shown and nothing is requested. Saving consent then answers 404.

**Where the old settings went.** The Photos and Direct Messages forms leave
Privacy & Access, which keeps Chat history and gains one line pointing to
Features. The Automatic Posts forms and the five settings endpoints are
removed. `/admin/automatic-posts` redirects to Features.

**The shared suite** has an entry for each of the seven, and each endpoint
moved to the entry of the feature that owns it. It gained an optional
`effect`, for a feature with no endpoint of its own: Join Notices and
Attendance Notices use it to show that a notice is posted while on and none
while off. It also gained a case for each `requires` pair, and checks that a
child keeps its choice while a parent is off and returns with it, three
levels deep for Photos in Direct Messages. `setFeature` in the journeys
reaches a nested feature at any depth.

**Core changes this needed.** `AreaMember` carries the community's switch
columns, which core already had at hand, so Chat's unread count leaves
Announcements out at no cost. `communitiesWithFeature` answers for the
Communities Dashboard as `communitiesWithArea` does. Home's unread card is
headed "Community Chat" while Announcements is off.

**Left for Slice 11.** No lint map entry is added or removed here. Chat still
imports Direct Messages for `DirectMessagesService`, `directMute`, and
`directMessageReport`, and hosts the photo and report routes for it. The one
`requires` declared is `attendance-notices → meetups`.

Reference: Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee)
has no feature switches: Crew Chat, Announcements, and private messages are
always on, with no owner setting for photos or automatic posts. How each part
is read and guarded was checked instead.

| Behaviour | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| Crew Chat, Announcements, and private messages are three scopes of one chat with the same routes | [`server/src/chat.ts#L117`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L117) | The three stay parts of Chat, under one tab | Announcements and Direct Messages are each a switch under Chat, so a community can keep Community Chat alone |
| Only the Operator posts announcements | [`server/src/chat.ts#L500-L504`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L500-L504) | Only the owner posts there | Off, nobody posts and nobody reads |
| A block between two members is checked on every private send, edit, and reaction | [`server/src/chat.ts#L783`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L783), [`server/src/member-boundaries.ts#L18`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/member-boundaries.ts#L18) | A block always holds | It also holds while Direct Messages is off, for every shared screen (decision 31) |
| A message's photo is read live from the photo table each time, not copied into the message | [`server/src/chat.ts#L107`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L107) | The photo is read for the viewer each time | The switch is one of the conditions, so photos return with it |
| A member is celebrated only after choosing it for themselves | [`server/src/sobriety.ts#L35-L37`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/sobriety.ts#L35-L37) | Consent is the member's and is kept | An owner switch sits above it and can only stop celebrations, never start one for a member who has not consented |

Verify with the migration spec; the shared suite; the API specs for Direct
Messages off and on again, photos off and on again in both places,
Announcements off, each automatic post with its switch or Chat off,
Celebrations off with the field and consent kept, and two communities that
share members; the component tests for the Features page with the full tree;
and the browser journeys at 320px and desktop width.

### Slice 11: Close the dependency map

- **Status:** merged in #244
- **Depends on:** Slice 10

Authorized by the user on Dec 13, 2026, in a `/folkstead-build` run, with
merge on green.

**Outcome** Every entry in the `features` map in `eslint.config.mjs` is a
declared `requires`, and each feature's tests run with only itself, what it
requires, and do-nothing defaults.

- Resolves what Slices 7 to 10 leave, including the Members and Profile Dates
  cycle and Community Admin's imports.

**Verify** Lint passes with no feature import outside core and declared
`requires`. Chat's test setup no longer assembles Meetups, Discussions, and
Direct Messages.

#### Implementation

Settled while building this slice. No behaviour changes for members or
owners, and there is no migration.

**The lint map is two maps.** `eslint.config.mjs` now separates what is always
on from what an owner can turn off.

- **`core`** holds the libraries of decision 2: Communities (membership and
  Home), Members and Profile Dates (a member's profile and its fields),
  Invitations, Community Admin, and Usual Times. Each lists the core libraries
  it builds on. None reaches an optional feature, so core works with every
  switch off. A switch that lives in a core library (Members Directory,
  Celebrations, Available to Call) is checked by that library.
- **`features`** holds the optional main areas. Each may build on core
  (decision 17). It reaches another optional feature only through a declared
  `requires`: the config reads the feature records and refuses to load with
  any other entry.
- **Shared** libraries are `contracts`, `ui`, `platform`, and now `messaging`,
  which every messaging feature builds on and which imports no feature.

| Map | Library | Reaches |
| --- | --- | --- |
| core | `communities`, `usual-times`, `profile-dates` | nothing |
| core | `members` | `profile-dates` |
| core | `invitations` | `communities` |
| core | `community-admin` | `communities`, `invitations`, `members`, `profile-dates` |
| features | `discussions`, `meetups` | nothing |
| features | `chat` | `meetups` |

- **`chat → meetups` is the one entry between optional features.** It is the
  declared `attendance-notices → meetups`: Attendance Notices is a part of
  Chat. It covers the `meetup` table (the notice title and the two foreign
  keys), Chat's side of `MEETUP_CHAT`, and the card's time and status. No new
  `requires` and no new extension point were needed.
- **A sub-feature's library takes its main area's tag.** Direct Messages nests
  under Chat and its pages are Chat's (decision 5), so `libs/direct-messages`
  is tagged `feature:chat` and has no entry of its own. Direct Messages never
  imports Chat.
- **Usual Times is core and holds an extra.** Usual times belong to the
  account (decision 2), so Meetups may suggest times from them. The library
  keeps its `kind:extra` tags, so Available to Call still imports only shared
  code.

**How each remaining import closed.**

| Import | Closed by |
| --- | --- |
| Chat hosting the photo routes for Discussions and Direct Messages | `MESSAGE_PHOTOS` gains `upload` and `read`. Each feature serves its own routes with its own access rule and switch. Paths, answers, and the photo store are unchanged |
| Chat reading `directMute` for the arrival sound | Direct Messages names who may hear a message when it publishes the arrival |
| Chat's reports using `DirectMessagesService` | Chat reads the reported message with Direct Messages' own access rule as plain functions, so `ChatModule` imports neither that module nor Discussions |
| The foreign key from `chat_message_thread` to `thread` | Chat's schema names the table for the constraint and does not import Discussions. The database keeps the foreign key |
| Community Admin importing Chat's report views and contracts | The review screens move to Community Admin, which Staff shares, and the report contracts to the shared contracts. Both review reports while Chat is off, so they cannot live in Chat |
| Members calling `revokeReceivedGrants` on suspension | Profile Dates implements the member lifecycle point (`profileDatesLifecycle`). It withdraws shared dates on suspension and on leaving, in the caller's transaction |
| The Members and Profile Dates cycle | The member directory contract moves to the shared contracts. Profile Dates no longer imports Members; Members still shows Profile Dates on a profile |
| Chat downloading the Meetups pages for the card's time and status | Chat takes `MeetupTime` and `MeetupStatus` from the Meetups shell, which the app already loads |

**Each feature's tests run alone.** `chatTestModules` is Chat with Communities
and `quietChatShareables()`. The specs that need Chat with real Discussions,
Meetups, and Direct Messages (mentions and shared topics) moved to
`apps/api/src/chat`, where the app may compose them. `quietMessagePhotos()` is
the do-nothing photo store for Discussions and Direct Messages on their own.

**Left as it is.** Discussions still answers 403 `CHAT_PHOTOS_DISABLED` to a
send that carries a photo after Photos in Discussions was turned off, so the
member is told why. Chat and Direct Messages answer 404 (Slice 10). Changing
it would change what a member reads, so it is not part of this slice; the
"chat" and "direct" place names in `libs/messaging/web` stay unused.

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
