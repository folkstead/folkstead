# CI conflicts and monorepo structure

Status: Implemented. Proposed on Dec 12, 2026, from a review of `master` at
`ccebf01`; the user settled the open questions the same day (see
[Decisions](#decisions)) and authorized every slice, one PR per slice,
coordinated with the [React reuse cleanup](react-reuse-cleanup.md) slices.
All 13 slices merged by Dec 13, 2026. The user reviewed the Slice 10 record
and chose "prep first, then Slice 11"; Slice 13's hosting was authorized
separately; Slice 12 started before Slice 11 finished (see Slice 12).

| Slice | Status |
| --- | --- |
| 1. Planning index without status | Merged in [#148](https://github.com/folkstead/folkstead/pull/148) |
| 2. Migration journal | Merged in [#151](https://github.com/folkstead/folkstead/pull/151) |
| 3. Schema by feature | Merged in [#150](https://github.com/folkstead/folkstead/pull/150) |
| 4. Routes by feature | Merged in [#170](https://github.com/folkstead/folkstead/pull/170) |
| 5. Styles by feature | Merged in [#154](https://github.com/folkstead/folkstead/pull/154) |
| 6. Journey spec and demo seed by feature | Merged in [#160](https://github.com/folkstead/folkstead/pull/160) |
| 7. Browser journeys on parallel runners | Merged in [#149](https://github.com/folkstead/folkstead/pull/149) |
| 8. `contracts` and `ui` as Nx projects | Merged in [#156](https://github.com/folkstead/folkstead/pull/156) |
| 9. Module boundary lint | Merged in [#162](https://github.com/folkstead/folkstead/pull/162) |
| 10. Feature library pilot | Merged in [#171](https://github.com/folkstead/folkstead/pull/171) |
| 11. Remaining feature libraries | Merged: prep [#172](https://github.com/folkstead/folkstead/pull/172), [#173](https://github.com/folkstead/folkstead/pull/173), [#174](https://github.com/folkstead/folkstead/pull/174); features [#175](https://github.com/folkstead/folkstead/pull/175)–[#178](https://github.com/folkstead/folkstead/pull/178), [#192](https://github.com/folkstead/folkstead/pull/192), [#196](https://github.com/folkstead/folkstead/pull/196)–[#198](https://github.com/folkstead/folkstead/pull/198), [#200](https://github.com/folkstead/folkstead/pull/200)–[#202](https://github.com/folkstead/folkstead/pull/202) |
| 12. Browser journeys scoped by feature | Merged in [#189](https://github.com/folkstead/folkstead/pull/189) |
| 13. Remote cache | Merged: spike [#153](https://github.com/folkstead/folkstead/pull/153), Option B [#159](https://github.com/folkstead/folkstead/pull/159) (fix [#161](https://github.com/folkstead/folkstead/pull/161)), Option A [#164](https://github.com/folkstead/folkstead/pull/164) (fix [#168](https://github.com/folkstead/folkstead/pull/168)) |

[Planning index](../plans.md) · [Engineering principles](../engineering-principles.md) · [Architecture](architecture.md) · [Deployment](deployment.md)

**Goal** Let slices that run in parallel merge without colliding, and make
each CI run shorter. Members see no change, so each slice's outcome is stated
for contributors. No member flow changes, so there is no Virtue Crew flow to
compare against.

## Findings

### Where conflicts come from

Commits touching each file, out of the last 139 on `master` (six weeks):

| File | Commits | Lines | Why parallel slices collide |
| --- | --- | --- | --- |
| `docs/plans.md` | 89 | | Every slice rewrites a status cell or the "Current work" list |
| `apps/web/src/styles.css` | 56 | 780 | One stylesheet for every feature |
| `apps/web/src/journey.spec.tsx` | 50 | 3,400 | One spec file for many features |
| `apps/web/src/router.tsx` | 47 | 1,057 | Every screen registers here |
| `apps/api/src/db/schema.ts` | 32 | 867 | Every table in one file |
| `apps/api/migrations/meta/_journal.json` | 29 | | Two PRs with a migration append at the same place and take the same number |
| `apps/api/src/demo/demo.ts` | 25 | 230 | One seeder for every feature |

A conflict costs more than the fix: resolving it changes the PR head, which
reruns CI, and a conflicting PR is removed from the merge queue.

### Where CI time goes

Step times from a successful `master` run at `ccebf01`:

| Step | Seconds |
| --- | --- |
| Browser journeys and community isolation | 442 |
| Lint, type check, test, and build (all projects) | 120 |
| Production release: build the API and web app | 7 |

- The browser journeys are about three quarters of a run. They run as one
  Playwright process with four workers on one runner.
- `web-e2e` depends on all of `web` and `api`, so any application change reruns
  every journey.
- `libs/contracts` and `libs/ui` are not Nx projects. `nx.json` lists
  `libs/**/*` in the `shared` input, so a change to either invalidates every
  task in every project.
- `apps/web` and `apps/api` are one project each. A change to one feature
  reruns every feature's unit tests, but all of those together are within the
  120 seconds above.
- Each merge runs the full suite three times: on the PR, in the merge queue,
  and on the push to `master`. The queue and `master` runs test the same
  commit. GitHub scopes caches by ref, so neither can read the other's Nx cache.

### What this changes about the original ideas

- **Unit test caching is a small win.** Feature libraries can save at most
  part of 120 seconds. Their value is enforced boundaries, and making Slice 12
  possible. Slice 10 measures this before the rest is migrated.
- **Web build caching is dropped.** The build takes 7 seconds.
- **Parallel runners are the largest time win** and need no restructuring
  (Slice 7).

## Slices

One PR per slice, each from fresh `master`. Slices 1–7 are independent of each
other. Slices 3–6 touch files the [React reuse cleanup](react-reuse-cleanup.md)
is still changing; see [Order](#order).

### Conflicts

**1. Planning index without status.** Contributors stop editing
`docs/plans.md` when a slice merges.

Status: implemented in [#148](https://github.com/folkstead/folkstead/pull/148).

- Reduce the index table to Document and Read when. Each plan already carries
  its own Status line; that becomes the only place status lives.
- Remove the "Current work" list. Each plan's slice table holds the same facts.
- Update the wording in `AGENTS.md` and the repo-local skills that tell
  contributors to keep status in the index.
- Verify: the index has no status text, every plan it links has a Status line,
  and all links resolve.

**2. Migration journal.** Two PRs that each add a migration merge without a
journal conflict.

- Spike first, with a written result in this plan. If Drizzle v1 is stable
  for SQLite, move to it; if it is still in beta, use the script below and
  revisit v1 later. Drizzle v1 replaces
  `meta/_journal.json` with one timestamped folder per migration, and
  `drizzle-kit up` converts an existing folder
  ([upgrade guide](https://orm.drizzle.team/docs/upgrade-v1)). The spike
  answers: is v1 stable, does the runtime migrator
  accept the deployed database's migration history unchanged, and does
  `drizzle-kit check` catch two branches that alter the same table.
- While v1 is in beta: keep 0.x and add a `tools/` script that
  renumbers a branch's new migration onto the current journal, with a CI check
  that the journal is in order.
- This touches how the deployed database is migrated. The PR must show the
  release smoke test and the backup and restore test passing, and a migration
  run against a copy of a database created by the current release.

Status: implemented in #151.

**Spike result (Dec 12, 2026).** v1 is not stable, so the slice keeps 0.x
and adds the renumber script. Revisit v1 when it is released as stable.

- **Is v1 stable?** No. On npm, `latest` is `drizzle-orm` 0.45.4 and
  `drizzle-kit` 0.31.11. v1 is published only under the `rc` tag
  (`1.0.0-rc.6`, Nov 20, 2026), and the upgrade guide installs `@rc`.
- **Does the runtime migrator accept the deployed history unchanged?**
  Partly verified, on a copy of a database created by the current release
  (never the deployed one). `drizzle-kit up` converted the 34 migrations to
  timestamped folders. The v1 `rc.6` migrator then applied nothing and
  reported "migrate ok"; `__drizzle_migrations` kept 34 rows. It did change
  that table by adding `name` and `applied_at` columns and filling `name`.
  After that, v1 matches migrations by folder name rather than by timestamp,
  so folder names must never change. Not verified: rolling a migrated database
  back to a 0.x release. The old migrator reads only `hash` and `created_at`,
  so the extra columns should be harmless, but this was not run.
- **Does `drizzle-kit check` catch two branches that alter the same table?**
  Only some cases. Tried with v1 `rc.6` on a small schema, with two branches'
  folders side by side. Both branches adding a column to `user`: no warning,
  exit 0. One adding a column while the other rebuilt `user` (a NOT NULL
  change): reported as non-commutative, exit 1. Renames were not tried; they
  need interactive answers.
- **On 0.x** the migrator applies a journal entry only when its `when` is
  later than the newest applied migration. A migration renumbered by hand
  without a new `when` would be skipped silently on the deployed database.
  That is why the script below regenerates rather than renames.

**How a branch uses it.** After rebasing onto `origin/master`, resolve
`schema.ts` first, then run `pnpm db:renumber` (default base
`origin/master`) and `git add apps/api/migrations`. The script:

- restores `apps/api/migrations` to the base's state, setting aside the
  branch's own SQL files;
- regenerates each branch migration, in order, with
  `drizzle-kit generate --name <its name>`. drizzle-kit writes the number,
  `when`, and snapshot; nothing edits a snapshot by hand. A migration with
  no schema change (a data backfill) is regenerated with `--custom`, and its
  SQL is kept verbatim;
- stops with an error, and leaves the branch's original as `<tag>.sql.orig`,
  when the regenerated SQL differs from the branch's. This usually means both
  branches changed the same table. Review the regenerated SQL, carry over
  any hand-written statements, and delete the `.orig` file.

`node tools/migration-journal.ts check` checks the folder. It runs in the
`tools` test target, whose inputs include `apps/api/migrations`, so the
required `CI` gate reruns it whenever a migration changes. It fails on:

- an entry numbered out of order, duplicated, or not matching its tag;
- a `when` that is not later than the previous entry's;
- a missing SQL file or snapshot, or a stray file such as a `.orig`;
- a snapshot whose `prevId` does not point to the previous snapshot.

A rebase still reports a text conflict in the journal. The script turns
resolving it into one command and makes a wrong resolution fail CI.

**3. Schema by feature.** A slice that adds a Chat table no longer edits the
file a Meetup slice edits.

Status: implemented in [#150](https://github.com/folkstead/folkstead/pull/150).

- Move tables into `apps/api/src/db/schema/<feature>.ts` with an index file
  that re-exports them; point `drizzle.config.ts` at the folder.
- Verify: `drizzle-kit generate` produces no migration, and type check and API
  tests pass unchanged.
- As implemented: tables live in `apps/api/src/db/schema/`, one file per
  feature folder in `apps/api/src`: `core.ts` (user, community, membership),
  `auth.ts`, `invitations.ts`, `communities.ts` (logo), `conversations.ts`
  (threads, replies, and their mentions), `meetups.ts`, `chat.ts` (including
  chat mentions), `direct-messages.ts`, `staff.ts`, `profile-dates.ts`, and
  `usual-times.ts`. `drizzle.config.ts` reads the folder. The index is
  `apps/api/src/db/schema.ts` rather than `schema/index.ts`, because callers
  import `../db/schema.js` and `NodeNext` does not resolve a folder index; it
  re-exports every table under its existing name, so no call site changed.
  Foreign keys import from the owning file and form no cycle: chat imports
  meetups and conversations; staff imports chat and direct messages; everything
  else imports only core. Table definitions are unchanged, and
  `drizzle-kit generate` reports no changes. A new table goes in its feature's
  file, or a new file added to the index.

**4. Routes by feature.** A new screen is registered in its feature's folder.

- Each feature exports its route definitions; `router.tsx` keeps the root, the
  shell, and the composition.
- The React reuse cleanup left `router.tsx` whole because `Shell` reads the
  `secure` and `community` routes while the root route renders `Shell`, so
  moving either creates an import cycle. Keep those parent routes and the
  shell together in `router.tsx`. A feature exports a function that takes its
  parent route and returns its routes, so features never import the router.
- Verify: every existing path still resolves, and unit tests and browser
  journeys pass unchanged.

Status: implemented in #170.

- Each feature folder has a `routes.tsx`: `discussionRoutes`, `meetupRoutes`,
  `chatRoutes`, and `profileRoutes` take the community route; Community Admin
  exports `communityAdminRoute` (the owner-only `/admin` parent),
  `communityAdminRoutes` (its pages, including Profile Fields), and
  `legacyCommunityAdminRoutes` (the `/invitations` and
  `/settings/profile-dates` redirects). `router.tsx` keeps the root, auth,
  `secure`, and `community` routes, the Shell, and the composition.
- Profile Fields stays with Community Admin, loading the Profile Dates page
  lazily as before. Registering it from Profile Dates would need
  `AdminSection` and close a cycle: Community Admin reaches Chat, which reaches
  Profile Dates.
- Features type their parent with `CommunityParent` or `CommunityAdminParent`
  from `apps/web/src/routing.ts`: the parent's literal id and full path, its
  context (`email`, `community`), and its params. Child routes keep their typed
  paths, so links still check against the full route tree. A generic parent
  was tried first and left loader and hook types as `any`. `routing.ts` also
  holds the helpers routes share: `routeResourceError`,
  `requireCommunityOwner`, and the id and Chat search validators.
- Left in `router.tsx`: Usual Times (Slice 10 moves it into
  `libs/usual-times`), and the pages under `routes/` (communities, home,
  members and member profiles, invitations, staff reports, notifications, and
  the dev pages). The member profile route uses Chat's Message action and
  Profile Dates' views, so it moves when Members becomes a feature (Slice 11).
- `router.spec.ts` records every route's id and full path. It passed before
  and after the move with the same 50 routes, so each still has the same
  parent and address.

**5. Styles by feature.** A feature's styles live beside its components.

- Split `styles.css` into per-feature files imported by each feature's entry,
  keeping shell and shared rules where they are. `libs/ui` is unchanged.
- The cascade order must not change. Verify with the browser journeys, plus a
  manual pass of each screen at desktop and phone width in light and dark.

Status: implemented in #154.

As implemented, each single-feature block of `styles.css` moved to a file
beside its feature: `changelog.css`; `routes/communities-dashboard.css`,
`communities.css`, `community-home.css`, `conversations.css`, and
`members.css`; `features/chat/chat-page.css`,
`direct-messages.css`, `chat-phone.css`, and `reports.css`;
`features/community-admin/community-admin.css`; `features/meetups/meetups.css`;
and `features/profile-dates/profile-date-settings.css` and `profile.css`. The
shell rules, the rules several features share (theme options, member rows,
`.button[aria-disabled]`, `.author`, `.item-title`), and the two `libs/ui`
imports stay in `styles.css`.

- `styles.css` imports each feature file with `@import` at the place its block
  held, instead of each feature's entry importing it. Tailwind inlines an
  import where it stands, so the built stylesheet keeps one rule order. Two
  reasons: a component import is emitted before `styles.css` (`main.tsx`
  imports the router first), so a feature rule would lose to shell and shared
  rules it overrides today; and it keeps this slice out of feature entry files
  that parallel slices edit. The existing `chat.css` and `usual-times.css`
  component imports are unchanged.
- Proof: the production build's CSS, split one rule per line, matches the
  previous build except that `.button[aria-disabled=true]` now comes five rules
  earlier, ahead of the Discussions rules. None of those five sets `opacity` or
  `cursor`, so no computed style changes. The phone-width Chat rules sit in
  their own `@media` block in `chat-phone.css`, and the minifier merges it with
  its neighbour, so the output there is unchanged.

**6. Journey spec and demo seed by feature.**

- Split `journey.spec.tsx` into one spec per feature beside that feature, with
  shared setup in one helper. The count of tests stays the same.
- Split `demo.ts` into per-feature seed functions that the existing entry
  calls in the current order.
- Verify: same test names and count before and after; demo data is identical
  (`demo.spec.ts` passes unchanged).

Status: implemented in [#160](https://github.com/folkstead/folkstead/pull/160). As implemented: the journey specs are named
`<area>.journey.spec.tsx` and sit beside the code they cover:
`features/meetups/meetups` and `ballots`, `features/community-admin/community-admin`,
`features/chat/chat-reports`, `features/usual-times/suggested-times`, and, for
screens that live in `routes/`, `routes/auth`, `communities`,
`communities-dashboard`, `community-home`, `invitations` (with joining),
`conversations`, and `members`. Tests that span features (the app shell,
account menu, community switcher, unavailable pages, and journeys between
Home, Meetups, Discussions, and Chat) stay in `apps/web/src/journey.spec.tsx`.
The shared helper is `apps/web/src/journey-harness.tsx`. Importing it mocks
the auth client and the changelog chunk and mounts a fresh React root for each
test. It holds the page helpers (`visit`, `interact`, `element`, `write`,
`submit`, `button`, `select`), `mockApi`, `remountRoot`, and every fixture that
more than one spec uses. A fixture that only one spec uses moved into that spec.
`remountRoot` replaces the two tests that reassigned the root inline; it is the
only change inside a test. Web unit tests: 787 before and after, with
identical full names (describe path and title). The per-feature seed functions
sit beside the entry in `apps/api/src/demo/`: `seed-accounts.ts` (users, usual
times, persona credentials), `seed-community.ts` (community and memberships),
and `seed-profile-fields.ts` (profile sections, fields, and choices). The entry
in `demo.ts` calls them in the old order, then the existing `seedContent`. They
import only `demo-communities.ts` and `demo-content.ts`, so imports stay acyclic.
`seedContent` in `demo-content.ts` was already its own module and is unchanged.
A dump of every table after a seed, a reset, and a second seed, with a fixed
clock and generated ids numbered in order of appearance, is identical before
and after.

### CI time

**7. Browser journeys on parallel runners.** The longest step drops from about
7.5 minutes to about 2.5.

Status: implemented in [#149](https://github.com/folkstead/folkstead/pull/149).

- Run the journeys as a matrix of four jobs using Playwright's `--shard`, each
  through the Nx target so each shard is cached on its own inputs.
- Keep one final job named `CI` that fails unless every shard and the checks
  job pass, so the required check keeps its name and meaning. A skipped or
  cancelled shard counts as a failure.
- Each shard uploads its own failure traces.
- Trade-off: wall time falls, billed runner minutes rise by roughly the setup
  time of three extra jobs.
- Verify: a deliberately failing journey in any shard fails `CI`; the total
  count of journeys run equals today's.

As implemented ([#149](https://github.com/folkstead/folkstead/pull/149)):

- Jobs: Hygiene, then the checks job and four journey shards in parallel. A
  final `CI` job runs with `if: always()` and passes only when Hygiene
  succeeded and the checks job and every shard succeeded, or, for a docs-only
  change, were both skipped.
- Each shard runs `nx run web-e2e:e2e --shard=N/4` with its own Nx cache key.
  The checks job has its own key too, so no job restores another's cache.
- Journeys: 71 before. Shards ran 18 + 20 + 16 + 17 = 71.
- Measured on the first PR run: the journey step went from 415 seconds
  (`master` at `3724041`) to 127 seconds in the slowest shard. `CI` reported
  3 minutes 21 seconds after the run started, against about 10 minutes
  before. The checks job is now the slowest, at about 3 minutes from a cold
  Nx cache.

### Granular projects

**8. `contracts` and `ui` as Nx projects.** A change to `libs/ui` no longer
reruns API tasks.

- Give each a `project.json` with its own lint and type check targets, and
  move its specs to a test target of its own.
- Remove `libs/**/*` from the `shared` input, so projects depend on the libs
  through the project graph.
- Verify with `nx graph`: `web` depends on both, `api` on `contracts` only. A
  change to `libs/ui` leaves `api` tasks cached; a change to `libs/contracts`
  reruns both apps.

As implemented: Status: implemented in [#156](https://github.com/folkstead/folkstead/pull/156).

- `libs/contracts` and `libs/ui` each have a `project.json` with lint and type
  check targets and a `tsconfig.json` of their own: contracts are checked as
  the API compiles them (`NodeNext`), the UI as the web app does (`Bundler`,
  JSX, DOM). ESLint reads the lib configs first; its rules are unchanged. The
  web app's lint no longer covers `libs`. Neither lib had specs, so neither
  has a test target.
- `nx.json` turns on source analysis (`pluginsConfig["@nx/js"]`), which infers
  `api` → `contracts` and `web-e2e` → `contracts` from relative imports. The
  web app imports the libs through aliases in its own `tsconfig.json`, which
  Nx does not read, so `web` lists `ui` and `contracts` as implicit
  dependencies. Analysis also found `web` → `tools` (the Vite config reads the
  release history).
- Verified: `libs/ui` change, `api` lint, type check, test, and build read
  from cache; `libs/contracts` change, both apps rerun. `web-e2e` reruns
  for either through `web`. Unit tests unchanged: web 787, API 595, tools 27,
  deploy 11.

**9. Module boundary lint.** The dependency rules are enforced before
features are moved.

- Add `@nx/eslint-plugin`'s module boundary rule with tags for layer
  (`web`, `api`, `contracts`, `ui`) and feature. No circular dependencies; a
  feature reaches another feature only through that feature's entry point.
- Verify: a deliberate cross-layer import fails lint.

Status: implemented in [#162](https://github.com/folkstead/folkstead/pull/162).

- Every project has a layer tag: `layer:web`, `api`, `e2e`, `native`, `ui`,
  `contracts`, `tools`, `deploy`. `eslint.config.mjs` turns on
  `@nx/enforce-module-boundaries` for all TypeScript: `ui` reaches only `ui`;
  `contracts` only `contracts`; `api` and `e2e` reach `contracts`; `web`
  reaches `ui` and `contracts`; `native`, `tools`, and `deploy` reach nothing
  else. No project may import an app.
- The rule rejects every relative import between projects, and Nx does not
  read the `@folkstead/*` aliases in `apps/web/tsconfig.json` (`web` still
  reaches the libs through its implicit dependencies). So today the relative
  check enforces the layers, and the tags apply once imports use aliases Nx
  can resolve. The existing relative edges are allowed only in the folder that
  has them: `apps/api` and `apps/web-e2e` reach `libs/contracts/src` (Node runs
  them without alias rewriting); `apps/web-e2e/vite.config.ts` reuses the web
  Vite config; `apps/web/vite.config.ts` reads the release history in `tools`.
  Web app source may not import `tools`. The browser suite's free-port picker
  lives in `apps/web-e2e` (its only user), with its spec in a `web-e2e:test`
  target, so `e2e` does not reach `tools`.
- Features are folders, not projects, and none has an entry point, so feature
  tags and "only through the entry point" land with Slices 10 and 11, when
  each feature library gets one; Slice 10 must expose its aliases where Nx
  resolves them (for example `paths` in `tsconfig.base.json`). Enforcing it
  now would need an entry file per feature and changes to the 7 web imports
  between features (chat to meetups and profile dates, community admin to
  chat, meetups to chat and usual times) and about 45 between API feature
  folders.
- The project graph has no cycles; the rule's circular check stays on.
- Verified: probes importing `apps/web` from `libs/ui`, `libs/ui` from
  `apps/api`, `libs/ui` from `libs/contracts`, `tools` from web app source,
  and `apps/web` source from `apps/web-e2e` each failed with the rule's
  message, and were removed. Existing lint rules unchanged.

**10. Feature library pilot.** One feature moves end to end, and the result
decides Slice 11.

- Move Usual Times, the smallest feature with web, API, and contract parts,
  into `libs/usual-times/{web,api,contracts}`. Apps keep the shell, routing
  composition, the Nest root module, and migrations.
- Shared API test helpers in `apps/api/src/testing` move to a library the
  feature can depend on.
- Record in this plan: files moved, problems met (Nest module wiring, database
  access, test setup), and task times before and after for a change inside the
  feature and a change outside it.
- Verify: a change inside the feature reruns only its projects and the apps;
  a change to another feature leaves its tasks cached.

Status: implemented in [#171](https://github.com/folkstead/folkstead/pull/171).

As implemented:

**Recommendation: proceed with changes.** Feature libraries do enforce feature
boundaries, and they give Slice 12 a dependency graph it can scope by. They do
not save CI time. The local Nx cache measurements below show that a change
inside a feature costs 8–10 seconds more than before. Slice 11 is worth doing
for boundaries and Slice 12, not for unit-test time. Before it starts:

1. Remove the re-export shims in a separate PR, one area at a time.
2. Expect each feature PR to touch `router.tsx`, `app.module.ts`, and
   `drizzle.config.ts` once.
3. Decide whether apps should stop type-checking and linting library files they
   import, for example with TypeScript project references. Without that, the
   cost of a change inside a feature stays doubled.

Stop instead if Slice 12 is dropped: the boundary rule from Slice 9 already
blocks layer crossings without the moves.

What moved (members see no change; routes, API paths, and data are the same):

- `libs/usual-times/contracts` (`usual-times-contracts`): `libs/contracts/src/usual-times.ts`.
- `libs/usual-times/web` (`usual-times-web`): the page, grid, reminder line,
  suggested times, save hook, stylesheet, and their 4 specs, from
  `apps/web/src/features/usual-times`. Following CI-4 (#170), its
  `/account/usual-times` route is `usualTimesRoutes(secure)`; `router.tsx` only
  spreads it under the signed-in route. Meetups import `#usual-times/web`
  (3 lines). The journey spec that drives the whole router
  (`suggested-times.journey.spec.tsx`) stays in `apps/web`.
- `libs/usual-times/api` (`usual-times-api`): both services, both controllers,
  the `account_usual_times` table, and both specs, plus a new
  `UsualTimesModule.register(db, auth)` that the root module imports in place
  of four listed controllers and providers.
- Shared code the feature needed went into platform libraries (`scope:shared`):
  - `libs/platform/api`: database token, type, and `openDatabase`; the `user`,
    `community`, `membership`, and `community_logo` tables; the session and
    membership guards; and `validation`.
  - `libs/platform/web`: the API client, account, native shell, and state hooks
    (`api.ts`, `account.ts`, `native.ts`, `native-urls.ts`, `state.ts`), with
    their 3 specs.
  - The old app paths re-export these names, so the other 118 web imports and
    every API import stayed unchanged while other slices were in flight.
- `libs/platform/api-testing`: `openFeatureTestApp`, which serves a feature's
  Nest modules on a migrated in-memory database. It replaces sign-in with a
  test cookie while the real session guard still runs, and it creates accounts,
  communities, and memberships in the database. Lint lets only specs import it.

Problems met:

- **The existing test helpers could not move.** `apps/api/src/testing` drives
  `createApp`, the whole composed app. A library that imports it would import an
  app and form a cycle: feature, then helpers, then app, then feature. The
  feature specs now run on `openFeatureTestApp`, which made their setup shorter.
  One test needs the whole app: that Members never shows usual times. It moved
  to `apps/api/src/members/usual-times-privacy.spec.ts`. Every other API spec
  still uses the old helpers. Each feature in Slice 11 will split its specs the
  same way.
- **Platform code had to move first.** The feature used the app's guards,
  database, schema, and validation on the API side, and its API client and
  state hooks on the web side. A library cannot import an app, so those became
  platform libraries. Every Slice 11 feature depends on them.
- **Nest module wiring.** A `register(db, auth)` dynamic module works, as it
  already does for Meetups. Guards stay classes in `@UseGuards`; the module
  provides `SessionGuard` and `MembershipGuard` itself.
- **Database access.** The app's database is typed with every table. Features
  use `Database` (query builders, no relational schema), which the app's
  database is assignable to.
  - `openDatabase(path, schema)` moved to the platform library. The schema
    still reaches drizzle, because better-auth reads its tables from it.
    Migrations stay in `apps/api/migrations`.
  - `usual-times-api:test` lists them as an input, since its test database
    runs them.
  - `drizzle.config.ts` lists the library schema files. `drizzle-kit generate`
    reports no changes.
- **Session typing.** `SessionGuard` now accepts `SessionAuth`, a one-method
  interface that better-auth satisfies, instead of the app's `PlatformAuth`
  type.
- **Alias resolution.** Libraries are imported as `#<area>/<layer>` (for
  example `#usual-times/web`), mapped to `libs/<area>/<layer>/src/index.ts`.
  The mapping is two wildcard entries, so Slice 11 adds no alias lines.
  `#contracts/*` and `#platform/api/schema` are the only other `#` entries.
  - `tsconfig.base.json` `paths`: Nx reads these. The web app's
    `@folkstead/ui/*` and `@folkstead/contracts/*` moved here too, so `web` no
    longer needs implicit dependencies, and the tag rules apply to every library
    import.
  - Root `package.json` `imports`: a `folkstead-source` condition points Vite,
    Vitest, and drizzle-kit at TypeScript source. The default points Node at
    `dist/api/libs/...`, where the existing single `tsc` build of `apps/api`
    already emits library files (`rootDir` is the repository).
  - The release needs no packaging change. Its `package.json` carries the map,
    and an extracted build loads under plain Node.
  - Workspace packages were rejected: each library would need its own build and
    `package.json`, and the release would need to copy them.
- **Hidden runtime traps** (both fixed):
  - drizzle-kit without the condition silently read a stale `dist`.
    `db:generate` and the renumber tool now pass `--conditions=folkstead-source`.
  - tsx applies `apps/api/tsconfig.json` (decorators) only to files that config
    includes. The dev API, demo, and browser-suite API crashed on library Nest
    code until `include` added `libs/*/api` and `libs/*/contracts`.
- **Boundary rules added.**
  - `scope:shared` libraries reach only shared libraries.
  - `feature:<name>` libraries reach their own feature and shared libraries.
    Features listed in `eslint.config.mjs` may reach each other, only through
    the entry alias, because relative paths between projects stay rejected.
  - Probes for each failed lint: shared importing a feature; API importing web;
    web importing API; relative imports into a library; a library importing an
    app; a cycle; production code importing the test app.

Task times, before at `81c5896` and after:

- Method: `nx run-many -t lint typecheck test build` (the CI gate without
  browser journeys) on a warm local Nx cache, on the Windows laptop, with no
  remote cache. A trailing comment was appended to one file, the gate run, and
  the file restored.
- Two samples per case, with different comments; the table gives the mean.
  Samples differed by at most 1.5 s.
- Tasks: 23 before, 38 after.

| Change | Before | After | Tasks that ran after |
| --- | --- | --- | --- |
| None | 2.2 s | 2.1 s | none |
| Inside the feature, web (`usual-times-grid.tsx`) | 26.9 s | 36.4 s | `usual-times-web`, `web`, `web-e2e` (lint, typecheck, test, build) |
| Inside the feature, API (`usual-times.service.ts`) | 34.3 s | 42.1 s | `usual-times-api`, `api`, `web-e2e` |
| Another feature, web (`meetup-form.tsx`) | 25.8 s | 30.3 s | `web`, `web-e2e` |
| Another feature, API (`meetups.service.ts`) | 34.4 s | 34.5 s | `api`, `web-e2e` |

- Verified: a change inside the feature reran only that feature's projects, the
  app, and `web-e2e`. Both changes to another feature left every
  `usual-times-*` task cached.
- Inside the feature costs more because the app still lints and type-checks the
  library files it imports, and reruns all of its own tests. The library's
  targets are added on top.
- The 4.5 s web increase for another feature was not investigated. A likely
  cause is the web Vite and lint configuration now resolving every alias
  through `tsconfig.base.json`.
- The API outside case is unchanged.
- `web-e2e` (browser journeys) depends on both apps, so it reran in every case,
  as before. Only Slice 12 can change that.

Tests: web 720, platform-web 47, usual-times-web 23; API 585, usual-times-api 10. Of
the 11 API Usual Times tests, 10 moved and 1 became the app privacy test; none
were dropped. Browser journeys: 71 passed locally. Smoke: Usual Times at 390px and
1280px with demo data, saving a cell and reloading.

**11. Remaining feature libraries.** One PR per feature: Chat, Meetups,
Profile Dates, Community Admin, Discussions, Direct Messages, Members,
Invitations, Communities.

- Proceed only if the Slice 10 record supports it. Each move rewrites many
  import paths, so schedule each feature when no slice for it is in flight.

Before Slice 11:

- **Decision (2026-12-12):** the user chose "Prep first, then CI-11": do the
  Slice 10 recommendations first (this change, and separate PRs removing the
  re-export shims), then move the nine features, then Slice 12.
- **Apps no longer lint or type-check library files.** Every library is a
  TypeScript project of its own (`composite`), and its `typecheck` emits
  declarations to `dist/out-tsc/<library>`. Apps and libraries list the
  libraries they import under `references`, so `tsc` reads those declarations
  instead of the library source, and each file is checked by one project only.
  Compiler settings are unchanged. The release does not ship `dist/out-tsc`.
- **Nx hashes declarations, not source.** `lint` and `typecheck` depend on
  `^typecheck` and take their dependencies' `.d.ts` files as inputs
  (`declarations` in `nx.json`), not their source. A change inside a library
  that leaves its declarations unchanged reruns only that library's checks,
  and the app's tests and build. A change to an exported type reruns the
  apps' checks and fails them if they break (probed with a new required
  parameter on `usualTimesRoutes`). `test` and `build` still read dependency
  source.
- **Files outside libraries stay source inputs.** `tools` and app files emit
  no declarations, so the targets that import them list them: `web` lint and
  type check take `tools/app-version-history.ts`, and `web-e2e` also takes
  `apps/web/vite.config.ts`.
- **Unresolvable declarations are checked.** Under pnpm, TypeScript can name a
  package in a declaration that resolves only through another package. Apps
  skip library checks, so such a type silently becomes `any`; this happened to
  `usualTimesRoutes` (`@tanstack/router-core`), which is now a direct dev
  dependency. Each library's `typecheck` runs
  `tools/check-library-declarations.ts`, which type-checks its emitted
  declarations without `skipLibCheck` and fails on any error.
- **Unchanged:** Vite and Vitest still read library source through the
  `folkstead-source` condition. tsx still reads `apps/api/tsconfig.json`, whose
  `include` keeps the API libraries for decorators; tsc reads their
  declarations instead. drizzle-kit, the single `tsc` API build to
  `dist/api` (`tsconfig.build.json` does not inherit `references`), and the
  release package are unchanged.
- Running `tsc -p` on an app directly needs its libraries' declarations first;
  `pnpm typecheck` builds them in order.
- Each feature library in Slice 11 adds `composite`, `outDir`, and its
  `references`, the same `typecheck` command as the others, and a reference
  from each project that imports it.

Task times, measured as in Slice 10 (warm local Nx cache, Windows laptop,
`nx run-many -t lint typecheck test build`, two samples each, mean). Before
is `60299c2`; a first before run on a busier machine gave 4–10 s more, so the
table uses a second run.

| Change | Before | After | Tasks that ran after |
| --- | --- | --- | --- |
| None | 1.4 s | 1.3 s | none |
| Inside the feature, web (`usual-times-grid.tsx`) | 37.0 s | 17.2 s | `usual-times-web` (lint, typecheck, test), `web` (test, build), `web-e2e:test` |
| Inside the feature, API (`usual-times.service.ts`) | 40.4 s | 33.7 s | `usual-times-api` (lint, typecheck, test), `api` (test, build), `web-e2e:test` |
| Another feature, web (`meetup-form.tsx`) | 28.7 s | 22.3 s | `web`, `web-e2e:test` |
| Another feature, API (`meetups.service.ts`) | 33.4 s | 32.4 s | `api`, `web-e2e:test` |

- The Slice 10 regression is gone: both inside-feature cases are below the
  pilot's pre-Slice 10 figures (26.9 s and 34.3 s). The API case is dominated
  by the app's tests and build, which still rerun.
- `web-e2e` lint and type check no longer rerun for app changes: they read
  only contracts declarations and the web Vite config.

Feature moves:

- **Profile Dates: implemented in [#175](https://github.com/folkstead/folkstead/pull/175).** `libs/profile-dates/{contracts,web,api}`
  (`feature:profile-dates`, a leaf). Chat, Community Admin, the router, and
  community home import `#profile-dates/web`; Members, the demo, and the app
  schema import `#profile-dates/api` and `#profile-dates/contracts`. Notable:
  - **Tailwind missed library utilities.** Tailwind detects classes only under
    `apps/web`, so the move silently dropped `grid`, `gap-4`, `sm:grid-cols-2`,
    and `min-w-0` from the build. `styles.css` now adds
    `@source "../../../libs/*/web/src/**/*.{ts,tsx}"`, which covers later
    features too; the built CSS is byte-identical to `master`. (The plain folder
    form of `@source` matched nothing.) Usual Times uses no Tailwind utilities,
    so the pilot was unaffected. Compare the built CSS in each feature PR.
  - **Route context is untyped in a library.** `route.useRouteContext()` is
    typed through the app's registered router, which a library cannot see, so
    it returns `any`. The profile route selects the community with the parent's
    declared context type (`CommunityParent["types"]["allContext"]`).
    `useLoaderData` and loader `context` stay typed.
  - Moved to `libs/platform/web`: `routing.ts` (parent route types and route
    helpers) and `list-memory.ts`, with 16 app imports switched to
    `#platform/web`; `ActionStatus` is now exported for declarations.
  - The lazy Profile Fields page is exported from the library, so its chunk
    split is unchanged.
  - Three contract specs run in a new `profile-dates-contracts:test` target.
    Three grants tests that suspend members through Members moved to
    `apps/api/src/members/profile-date-access.spec.ts`; one other test now sets
    membership status directly, as other feature specs do. No test was
    dropped (104 API, 76 web). `openFeatureTestApp`'s `createCommunity` takes
    an optional owner display name.
- Communities: implemented in [#176](https://github.com/folkstead/folkstead/pull/176).
  - Contracts: only the Communities Dashboard schemas moved
    (`#communities/contracts`). `community.ts` stays shared: the platform
    schema reads its themes, and every feature uses `Community`.
  - API: the whole feature, as `CommunitiesModule.register(db, auth, logos)`.
    The logo folder is passed in instead of the app's config. Chat,
    Invitations, and Meetups import `#communities/api`. Its main spec runs on
    `openFeatureTestApp`. The logo, display name, time zone migration, and
    contract specs stay in `apps/api`: they need the app's upload limit, other
    features, the migrations, or shared contracts. The feature has no tables of
    its own, so `drizzle.config.ts` is unchanged.
  - Web: Your Communities, the Communities Dashboard, Create a community, and
    the theme and logo controls, which Community Admin now imports from
    `#communities/web`. The community frame (the `/c/$slug` route's component,
    which reads Chat), the switcher (in the Shell), and the community home (it
    combines Chat, Meetups, and Profile Dates) stay in the app. The moved CSS
    is still imported from `styles.css`, so its place in the cascade is unchanged.
  - Moved to `libs/platform/web`: the community mark, preview, and logo
    address; list sizes kept for skeletons; `localZone` (from Meetups); and
    the parent route type, with a new `SecureParent`.
  - Problem: route hooks in a library return `any`, because only the app
    registers the route tree. The Usual Times page already passes such an
    `any` on unchecked. The dashboard checks the account it reads with Zod.
    Settle a typed pattern before features with many routes move.
  - Problem: ESLint's `project` list lints a file with the first program that
    includes it. That can be another library's program, which reaches the file
    through `paths`. `communities-web` sorts before `platform-web`, so
    `native.ts` lost its `env.d.ts` declaration. The declaration now lives in
    `native.ts`. Later moves can hit the same problem; `projectService` would
    avoid it.
- **Members: implemented in [#177](https://github.com/folkstead/folkstead/pull/177).** `libs/members/{contracts,web,api}`
  (`feature:members`; Members and Profile Dates may reach each other, since
  Members revokes shared dates on suspension and the recipient picker reads the
  directory). The API is `MembersModule.register(db, auth)`; the directory route
  is `membersRoutes(community)`. Chat, Community Admin, the router, the browser
  journeys, and app specs import `#members/contracts`. Notable:
  - **The member profile route stays in `router.tsx`.** It shows Chat's
    Message action, and Chat is still in the app.
  - **Lint read library files through another library's program** (the
    problem #176 met). #176 moved `native.ts`'s declaration; this change fixes
    the cause instead: each library's files are now read through its own
    `tsconfig.json` (`libraryProjects` in `eslint.config.mjs`), so later moves
    cannot hit it.
  - Specs: the 3 Members and 3 profile date access specs run on
    `openFeatureTestApp` in `members-api`. Two whole-app checks, that
    suspension blocks Discussions and a new invitation, moved to
    `apps/api/src/members/member-suspension.spec.ts`; `usual-times-privacy.spec.ts`
    stays. The journey spec stays in `apps/web`. No test was dropped. Members
    has no schema of its own, so `drizzle.config.ts` is unchanged; the built
    CSS is byte-identical to `master`.
  - The Members page imports `Community` from the shared
    `@folkstead/contracts/community`, which stays shared after #176.
- **Platform prep.** Before the remaining features move, the app code they
  share moved to the platform libraries:
  - `libs/platform/web`: posting times (`formatPostedAt`), the display mode,
    the sign-in client, the last opened community, and `SignOut` and
    `useSignOut` (from the Sign in route). Specs that replaced the sign-in
    client now mock `better-auth/client`; the web test setup loads the library
    in a hook, after a spec's mocks are registered.
  - `libs/platform/api`: the `MAIL` token with the `MailService` and
    `Message` interfaces (sending, the local inbox, and test capture stay in
    the app), and the `APP_CONFIG` token. A library declares an interface of
    only the configuration fields it reads, which the app's `AppConfig`
    satisfies (for example Chat's photo files read `databasePath`).
  - Chat, Conversations, Direct Messages, Invitations, Meetups, and Staff take
    `SessionAuth` and `Database` instead of the app's `PlatformAuth` and
    `AppDatabase`, which they used only as types.
- **Typed route hooks in libraries.** A route hook (`useLoaderData`,
  `useRouteContext`, `useParams`, `useSearch`, `useLoaderDeps`, `useMatch`)
  resolves against the router the app registers, so in a library it returns
  `any`. Pass the route's own router type instead:
  `route.useLoaderData<OwnRouter<typeof route>>()` (`OwnRouter` from
  `#platform/web`). It types the route's loader data, params, and search, and
  the context it inherits from the parent route it was given (`SecureParent`,
  `CommunityParent`). An explicit type argument stops `select` from being
  inferred, so read fields from the result:
  `route.useRouteContext<OwnRouter<typeof route>>().community`. Lint rejects a
  route hook without a type argument anywhere in `libs/*/web`. Usual Times,
  Communities, Members, and Profile Dates use it; Usual Times now takes
  `SecureParent`, and the Communities Dashboard reads the account from the
  route context instead of passing it through its loader.
- **Remaining order** (from an import analysis at `a9bd3e9`, rechecked after
  the prep):
  1. `libs/messaging/{api,web}`: fingerprint, page cursor, wakeup stream,
     Chat arrivals as one app-wide module, and mention resolution; on the web,
     the draft store, message text, and mention suggestions.
  2. Discussions (owns its thread and reply mention tables) and Direct
     Messages (contracts and API only; the Direct Message report service and
     its two routes move into Chat first, at the same paths), in parallel.
  3. Meetups. Its calls into Chat go through a `MEETUP_CHAT` token and
     interface (settle, withdraw all, arm, and meetup changed within the
     caller's transaction), which Chat implements and the app wires.
  4. Chat, including the Direct Message web pages, both report flows, photo
     files, and scheduled posts. The staff schema stays in the app.
  5. Invitations, including the join page.
  6. Community Admin (web only).

  Authentication and mail stay in the app.
- **P1 Messaging: implemented in [#192](https://github.com/folkstead/folkstead/pull/192).** `libs/messaging/{api,web}`
  (`feature:messaging`, reaching only shared libraries; the apps import it).
  API: `fingerprint`, the page cursor, `streamWakeups`, `ChatArrivals`, and
  mention resolution and suggestions. Web: the draft store, `MessageText`, and
  mention suggestions. Notable:
  - **One arrivals instance.** `ChatArrivals` is its own static
    `ChatArrivalsModule`, which Chat and Direct Messages both import, so Nest
    shares one instance. Direct Messages no longer imports Chat's
    `ChatFeedWakeupsModule`. The Chat arrivals spec's direct message case
    covers it.
  - **`comparableDisplayName` moved to `libs/platform/api`.** Mention
    resolution compares names as unique display names do, and messaging may not
    depend on Communities.
  - **Thread and reply mention persistence** moved from `apps/api/src/chat`
    to `apps/api/src/conversations/mentions.ts`, still in the app (Discussions
    takes them into its library in P2a). They touch only Discussions' tables,
    and moving them is what ends Discussions' import of Chat. Chat keeps
    `chatMessageMention`; both read mentions through `readableMentions`.
  - **Contracts stay shared.** `mention.ts` and `message-markdown.ts` remain in
    `libs/contracts`, the smaller change; the API also parses them.
  - **The mention suggestions spec was split.** Its three field tests moved to
    `messaging-web` with a small fetch stub; the Chat page tests stay in
    `apps/web`. Tests: web 629 before, now web 588 and messaging-web 41; API
    434, unchanged. The moved CSS stays in the app's `chat.css`.
  - **Remaining edges** (Nx graph): Discussions no longer imports Chat in
    either layer, and Meetups web no longer imports Chat web. Still in the app:
    Meetups API imports Chat's attendance notices, scheduled posts, and feed
    changes (P3's `MEETUP_CHAT` token); Chat API imports Meetups and
    Conversations services; Direct Messages API imports Chat's report records;
    Invitations imports Chat's notices and feed wakeups; Staff imports Chat's
    report records and photo files; Community Admin web imports Chat's report
    review.
- **P2b Direct Messages: implemented in [#196](https://github.com/folkstead/folkstead/pull/196).** `libs/direct-messages/{contracts,api}`
  (`feature:direct-messages`, reaching `messaging`); there is no web library,
  so the Direct Message pages stay in Chat's web folder. Notable:
  - **Reports moved into Chat first.** `DirectMessageReportsService` and a new
    `DirectMessageReportsController` in `apps/api/src/chat` serve the same two
    paths, methods, guard, and responses. Chat reads the conversation through
    `DirectMessagesService`, which `DirectMessagesModule` exports; the app
    passes the one registered module to `ChatModule.register`. Direct Messages
    no longer needs the app configuration, so it is
    `DirectMessagesModule.register(db, auth)`, and it imports nothing from Chat.
  - **Edges now point down.** Chat (`directMute`, `directMessageReport`), Meetups
    (`directBlock`, `directConversation`), the web app, and the browser journeys
    import `#direct-messages/api` or `#direct-messages/contracts`.
  - **A tables-only alias.** drizzle-kit loads the app's schema folder without
    decorators, so the staff schema's reference to `directMessageReport` cannot
    load the library entry. It imports `#direct-messages/api/schema`, a new
    entry like `#platform/api/schema` in `tsconfig.base.json` and `package.json`.
    Other code uses the entry. `drizzle.config.ts` lists the library schema;
    `db:generate` reports no changes.
  - **Specs.** `direct-messages.spec.ts` (12 tests) runs on `openFeatureTestApp`
    in `direct-messages-api`, with its fixture inline. The access, events, and
    report specs stay whole-app specs in `apps/api`: they suspend members through
    Members, change the owner's setting through Communities, compare Chat's shared
    feeds, sign out, or report through Chat. API tests: 422 in the app and 12 in
    the library, 434 as before.
  - **Journey scope.** `"direct-messages": []`: every community page's frame
    reads the Direct Messages unread summary for Chat's unread total, so every
    journey reaches the feature's API.
- **P2a Discussions: implemented in [#197](https://github.com/folkstead/folkstead/pull/197).** `libs/discussions/{contracts,web,api}`
  (`feature:discussions`, reaching Messaging). The API is
  `ConversationsModule.register(db, auth)`, with the thread, reply, outcome, and
  mention tables and their mention persistence; the routes are
  `discussionRoutes(community)`, now with `OwnRouter` route hooks. Chat imports
  `ConversationsService` from `#discussions/api`. Contract names, API paths, and
  routes are unchanged. Notable:
  - **A tables-only alias, as in P2b.** Chat's schema needs `thread` for its
    foreign key, so it imports `#discussions/api/schema`; drizzle-kit cannot
    load the library entry's Nest code. `drizzle.config.ts` lists the library
    schema; `db:generate` reports no changes.
  - **`sharedThreadSchema` moved to the shared chat contracts.** Chat's message
    contract (still shared) reads it, and shared libraries may not reach a
    feature. It can return to Discussions when Chat's contracts move (P4).
  - Specs: the 17 Discussions API tests run on `openFeatureTestApp` in
    `discussions-api`; Chat's share and mention specs stay in `apps/api`. The
    journey spec stays in `apps/web`. Tests: API 422 before, now API 405 and
    discussions-api 17; web 588, unchanged. The built CSS is byte-identical
    to `master`.
  - Journey scope: the `discussions` entry skips 9 Members, Profile Dates, and
    theme journeys that open neither Discussions nor Chat.
  - **Lint ran out of memory.** With Direct Messages and Discussions as
    libraries, ESLint on the web app exceeded Node's default heap: app files were
    read through the shared `project` list, after every library, so each
    library's program was built first. Apps now read their files through their
    own `tsconfig.json`, as libraries do since #177; the rules are unchanged.
- **P3 Meetups: implemented in [#198](https://github.com/folkstead/folkstead/pull/198).** `libs/meetups/{contracts,web,api}`
  (`feature:meetups`, reaching Communities, Direct Messages, Usual Times, and
  Messaging). Notable:
  - **Chat sits behind `MEETUP_CHAT`.** Meetups declares the token and a
    `MeetupChat` interface: `settle`, `withdrawAll`, and `meetupChanged` run
    inside the Meetup change's transaction, and `wake` and `arm` run after it
    commits. The calls happen in the same places and order as before.
    `meetupChanged` is the old block that records `meetup-updated` changes for
    shared cards and attendance notices, now in Chat. Chat implements the
    interface in `apps/api/src/chat/meetup-chat.ts` (`ChatMeetupLink`), and
    `MeetupChatModule.register(db, delay)` provides it with the one
    `AttendanceNotices` and its scheduled posts. The app wires
    `MeetupsModule.register(db, auth, MeetupChatModule.register(...))`, so
    `ChatModule` can keep importing Meetups for `MeetupsService.shared`.
    Meetups API imports nothing from Chat. Merging the two was not needed.
  - **Atomicity tests first.** `apps/api/src/chat/meetup-chat.spec.ts` (6
    whole-app tests, green before and after the move) checks the order of
    Chat changes on a reschedule, and that a failure late in the transaction
    (triggers on `meetup_mutation` or `chat_change`) leaves notices, cards,
    RSVPs, the Meetup, and the feed unchanged.
  - **Contracts.** Only `meetup-ballot.ts` moved (`#meetups/contracts`).
    `meetup.ts` stays shared: the shared Chat contract and
    `#communities/contracts` import it.
  - **Tables-only alias** `#meetups/api/schema`, like Direct Messages', for
    the app's chat schema. `db:generate` reports no changes.
  - **Specs.** `meetups`, `meetup-ballots`, and `meetup-feedback` run in
    `meetups-api` on `openFeatureTestApp` with a quiet `MEETUP_CHAT`
    (`quiet-meetup-chat.ts`, not exported). The dashboard, Home notices, and
    priorities specs stay in `apps/api`: they need Communities' logos or the
    app's middleware. Web: everything but the two journey specs moved to
    `meetups-web`. API 366 in the app and 45 in `meetups-api`, 411 (405 + 6
    new); web 485 and 103, 588. The built CSS is byte-identical.
  - **Web.** Chat's message row, Home, and the router import `#meetups/web`.
    Route hooks use `OwnRouter`.
  - **Journey scope.** `meetups: []`: every journey opens Your Communities,
    whose dashboard reads the Meetups API, and joining lands on Home.
- **P4 Chat: implemented in [#200](https://github.com/folkstead/folkstead/pull/200).** `libs/chat/{contracts,web,api}`
  (`feature:chat`, reaching Communities, Direct Messages, Discussions, Meetups,
  Members, Messaging, and Profile Dates; only the apps import it). The API is
  `ChatModule.register(...)` as before, with the reports (including
  `DirectMessageReportsController`), photo files, scheduled posts, attendance
  notices, and `MeetupChatModule`, which the app still passes to Meetups. Staff,
  the demo, Invitations, and the test app import `#chat/api`. Notable:
  - **Contracts split.** `chat-report.ts` and the Chat-only parts of `chat.ts`
    (photo limits, quotes, sending, search, pins, unread summary) moved to
    `#chat/contracts`. The message model stays in `@folkstead/contracts/chat`:
    Direct Messages, Messaging, and Discussions read it. So
    `sharedThreadSchema` cannot return to Discussions after all:
    `chatMessageSchema` reads it, and a shared library may not reach a feature.
  - **Tables-only alias** `#chat/api/schema`, for the app's staff schema, as in
    P2b. `db:generate` reports no changes.
  - **The member profile route moved to Members.** `membersRoutes(community,
    { MessageAction })` takes Chat's Message action as a component, so Members
    does not import Chat. Staff routes, `nextSearch`, and the sign-in redirect
    stay in `router.tsx`: they belong to Staff and the shell.
  - **`useRouter()` is `any` in a library**, like the route hooks. Use
    `useRouter<OwnRouter<typeof route>>()`.
  - **Export order sets CSS order.** `#chat/web` made Community Admin load all of
    Chat (and Meetups through it) before `chat.css`, which moved the Usual Times
    rules in the built CSS. The entry exports the report review first, so the
    built CSS is byte-identical to `master`.
  - **Specs.** `chat-unread`, `chat-unread-totals`, `chat-mentions`, and
    `chat-thread-share` (42 tests) run in `chat-api` on `openFeatureTestApp`.
    Their `Cache-Control: no-store` checks need the app's `/api` middleware, so
    they became `apps/api/src/chat/chat-unread-caching.spec.ts`. The other Chat
    specs stay whole-app specs in `apps/api/src/chat`: they need invitations,
    sign-out, the inbox, restarts, the upload limit and data directory (photos),
    logos, staff, or Meetups composed with Chat. Web: all but the journey spec
    moved to `chat-web`, with its own setup for jsdom's missing `showModal`.
    Tests: API 325 and `chat-api` 42 (366 before, plus 1); web 328 and
    `chat-web` 157 (485 before).
  - **Journey scope.** `chat: []`: every community page's frame reads Chat's
    unread summary, and the community switcher reads its unread totals.
- **P6 Invitations: implemented in [#201](https://github.com/folkstead/folkstead/pull/201).** `libs/invitations/{contracts,web,api}`
  (`feature:invitations`, reaching Chat and Communities; only the apps import
  it). The API is `InvitationsModule.register(db, auth, config, mail,
  communities)`: it provides `MAIL` (the app's implementation and local inbox),
  `APP_CONFIG` declaring only `origin`, and imports Chat's
  `ChatFeedWakeupsModule` and the app's one registered Communities module.
  Contract names, API paths, responses, and status codes are unchanged; the
  service and controller changed only their imports. Notable:
  - **Contracts.** All of `invitation.ts` moved (`#invitations/contracts`);
    no shared library read it. The browser journeys' fixtures import it too.
  - **No tables-only alias.** No app schema file references `invitation`;
    `apps/api/src/db/schema.ts` re-exports it from `#invitations/api` for the
    demo. `drizzle.config.ts` lists the library schema; `db:generate` reports
    no changes.
  - **The `/invitations/$token` route stays in `router.tsx`.** It hangs off the
    root route and redirects to the shell's sign-in, so it imports `JoinPage`,
    `InvitationUnavailable`, and `invitationPreviewSchema` from the libraries.
    Community Admin imports `InvitationsPage` and `requestInvitations` from
    `#invitations/web` until P7 moves it.
  - **Specs.** The 8 invitation specs run in `invitations-api` on
    `openFeatureTestApp`, with a capturing `MailService`. Two tests were added
    there: a preview and an acceptance reveal none of the recipient's other
    memberships, and an owner of two communities cannot revoke, retry, or list
    one community's invitation through the other's path. The
    `Cache-Control: no-store` check needs the app's `/api` middleware, so it
    became `apps/api/src/invitations/invitation-caching.spec.ts`, which also
    checks the app's mail service and origin. The web journey spec stays in
    `apps/web`, so `invitations-web` has no test target. Tests: API 318 and
    `invitations-api` 10 (325 before, plus 3); web 328, unchanged. The built
    CSS is byte-identical; no CSS belonged only to these pages.
  - **Journey scope.** `invitations: []`: every journey either joins through
    an invitation or creates a community, which lands on Admin's Members &
    Invitations and reads the invitations API.
- **P7 Community Admin: implemented in [#202](https://github.com/folkstead/folkstead/pull/202).** `libs/community-admin/web`
  (`feature:community-admin`, reaching Chat, Communities, Invitations, Members,
  and Profile Dates; only the web app imports it). It holds the Admin pages
  (details, appearance and its preview, privacy and access, automatic posts,
  Members & Invitations with member access, profile fields, and report
  review) and its CSS. Routes are `communityAdminRoute(community)`,
  `communityAdminRoutes(communityAdmin)`, and
  `legacyCommunityAdminRoutes(community)`, as before. Notable:
  - **Web only.** There is no Community Admin API: the owner-only routes it
    calls stay in Chat, Communities, Invitations, Members, and Profile Dates.
    Owner access is still checked in the `/admin` route's `beforeLoad` and in
    the two legacy redirects. The API enforces it as before.
  - **Route hooks use `OwnRouter`.** The settings forms call plain
    `useRouter().invalidate()`, as Chat's Direct Message pages do. That is
    typed without the app's router.
  - The journey spec stays in `apps/web`, so `community-admin-web` has no test
    target. `styles.css` imports the moved CSS at the same place; the built
    CSS is byte-identical. Tests are unchanged (web 328, API 318).
  - **Journey scope.** `"community-admin": []`: creating a community lands on
    Admin's Members & Invitations, so every journey reaches it.

**Slice 11 summary.** Every feature is now a library:

- Usual Times, Profile Dates, Communities, Members, Messaging, Direct
  Messages, Discussions, Meetups, Chat, Invitations, and Community Admin,
  under `libs/<feature>/{contracts,web,api}`. There are 32 projects with their
  own `project.json` under `libs`, and 40 Nx projects in all.
- Shared code lives in `libs/platform/{web,api,api-testing}`, `libs/ui`, and
  `libs/contracts`.
- **What stays in the apps.**
  - Web: the shell and root composition (`router.tsx`, `main.tsx`, the
    community frame, switcher, account menu, notifications, and community
    home), sign-in, the staff report pages, the demo and dev inbox pages, the
    changelog, and the journey harness.
  - API: the root module and its wiring (`app.module.ts`, `main.ts`,
    `config.ts`), authentication, mail sending and the local inbox, Staff, the
    demo, the database, and the app schema. It also keeps the whole-app test
    helpers (`apps/api/src/testing`) and the migrations (`apps/api/migrations`).
- **Whole-app specs.** These need the composed app, so they stay in the apps:
  - `apps/api/src/<feature>/*.spec.ts`: Chat, Communities, Direct Messages,
    Invitations, Meetups, and Members. These checks need the `/api`
    middleware, several features at once, the upload limit, or restarts.
  - `apps/web/src/features/<feature>/*.journey.spec.tsx` and
    `apps/web/src/routes/*.journey.spec.tsx`: specs that drive the whole
    router.
  - The browser journeys in `apps/web-e2e`.
- **Task times now**, measured as in Slice 10 and "Before Slice 11": a warm
  local Nx cache on the Windows laptop, `nx run-many -t lint typecheck test
  build`, a trailing comment in one file, and the mean of two samples. The
  same four files are now all inside libraries.

  | Change | Pilot before (`81c5896`) | Before Slice 11 (after) | Now | Tasks that ran now |
  | --- | --- | --- | --- | --- |
  | None | 2.2 s | 1.3 s | 1.8 s | none |
  | Usual Times web (`usual-times-grid.tsx`) | 26.9 s | 17.2 s | 19.6 s | `usual-times-web` (lint, typecheck, test), `meetups-web:test`, `chat-web:test`, `web` (test, build), `web-e2e:test` |
  | Usual Times API (`usual-times.service.ts`) | 34.3 s | 33.7 s | 32.4 s | `usual-times-api` (lint, typecheck, test), `api` (test, build), `web-e2e:test` |
  | Meetups web (`meetup-form.tsx`) | 25.8 s | 22.3 s | 19.3 s | `meetups-web` (lint, typecheck, test), `chat-web:test`, `web` (test, build), `web-e2e:test` |
  | Meetups API (`meetups.service.ts`) | 34.4 s | 32.4 s | 35.6 s | `meetups-api` (lint, typecheck, test), `chat-api:test`, `invitations-api:test`, `api` (test, build), `web-e2e:test` |

  - Samples differed by at most 0.6 s. The Meetups API figure uses the second
    and third samples. The first (43.3 s) also reran the dependents' lint and
    type checks, because its declaration cache entry was cold. Two further
    samples matched the steady state (35.4 s and 36.0 s).
  - **Before and after.** A change inside a feature no longer lints or
    type-checks the apps. It reruns that library's checks, the tests of the
    libraries that depend on it, and the app's tests and build. Meetups web
    is down from 25.8 s in the pilot's before to 19.3 s, and Usual Times web
    from 26.9 s to 19.6 s.
  - The API cases are dominated by the app's own tests and build, which still
    rerun. A Meetups API change also runs Chat's and Invitations' library
    tests. That is why it is 3 s slower than before Slice 11, when those tests
    ran inside `api:test`.
  - Since Slice 12, a PR inside a feature also skips the browser journeys
    listed for that feature.

**12. Browser journeys scoped by feature.** A PR that changes one feature
runs that feature's journeys and the cross-feature ones.

Status: implemented in [#189](https://github.com/folkstead/folkstead/pull/189).

- Group the specs into per-feature targets whose inputs are that feature's
  libraries plus the shell and shared libraries. Isolation, first community,
  and other cross-feature journeys always run.
- The merge queue keeps running every journey, so the required gate is not
  weakened; only PR runs are scoped.
- Depends on Slices 9 and 11: scoping is only safe when lint guarantees the
  declared dependencies are the real ones.

**Order change (Dec 13, 2026).** Slice 12 started before Slice 11 finished,
for the features already in libraries: Usual Times, Profile Dates,
Communities, and Members. The coordinator made this change under the user's
instruction to reorder the plan when that is neither high-risk nor
conflict-heavy. It is neither:

- **Low risk.** A journey is skipped only when its feature is already a
  library and the change provably cannot reach it. Every other journey is
  cross-feature and runs on every pull request until its feature moves. The
  merge queue and `master` still run every journey.
- **Few conflicts.** Slice 12 touches only the workflow, `apps/web-e2e`, and
  this plan. The Slice 11 threads edit libraries, `eslint.config.mjs`,
  `tsconfig`, `router.tsx`, `app.module.ts`, and `drizzle.config.ts`.
- **Cheap to extend.** Each later Slice 11 PR adds its own feature with one
  entry (see "Adding a feature" below).

As implemented:

- **Pull request runs only.** Each journey shard runs a step for
  `pull_request` events only. It writes the Nx project graph
  (`nx graph --file`) and runs `apps/web-e2e/scope-journeys.ts` on the PR's
  diff against its base. Markdown and images under `docs/` are ignored, as in
  the docs-only check. The step prints either the features the change reaches
  or `all`. The shard then runs
  `nx run web-e2e:e2e --shard=N/4 --changed-features=<features>`. `run.ts`
  turns the features into Playwright's `testIgnore`.
- **Decided from the project graph.** `scopeJourneys` in
  `apps/web-e2e/journey-scope.ts` makes the decision. Each changed file
  belongs to the project with the deepest `root` that contains it. The scope
  is `all` in any of these cases:
  - a changed file belongs to no project;
  - a changed file is in a project without a `feature:<name>` tag (an app, the
    shell, `platform`, `ui`, `contracts`, `web-e2e`, or a root or workflow
    file);
  - a changed feature has no entry;
  - a library of a feature without an entry depends on the change, directly
    or not.

  Otherwise the features reached are the changed libraries' features plus the
  features of every library that depends on them, which is what Nx's
  `affected` computes. Slice 9's boundary lint guarantees that these edges are
  the real imports.
- **What is skipped.** `journeysOutsideFeature` has one entry per scoped
  feature. Each entry lists the journeys that never reach that feature's code:
  none of its pages, components, or API routes, directly or through another
  screen. A run skips only the journeys listed under every reached feature.
  `isolation.spec.ts` and `first-community.spec.ts` are never skipped, even if
  listed.

  Today only Usual Times skips anything. The other three entries are empty:
  - every journey signs up into Your Communities and creates its community
    through the Communities API;
  - creating a community lands on Admin's Members & Invitations, which reads
    member access;
  - joining lands on Home, whose required-profile card calls the Profile Dates
    API.

  Usual Times is reached only through Meetups and the account page. A Usual
  Times PR skips the 10 Profile Dates, Members, and Communities journey files
  that never open them: 13 of 73 journeys. A spec checks that those files
  never mention Meetups, Usual Times, or suggested times. Boot-time breakage
  (a library that crashes the router or the Nest module) is still caught,
  because the reached feature's own journeys and the cross-feature journeys
  always run.
- **Every shard still runs.** A scoped PR spreads the remaining journeys over
  the same four shards. No job is ever skipped by scope, so the `CI` gate's
  logic is unchanged: Hygiene must succeed, and the checks job and all four
  shards must succeed. The docs-only skip and #159's queue-verdict skip on
  `master` are unchanged too. `merge_group` and `push` runs never run the
  scope step. The shard command adds `--changed-features` only when the event
  is `pull_request` and the value is a well-formed feature list, and
  `scopeJourneys` returns `all` for any other event (tested). If the graph or
  the script fails, the shard warns and runs every journey.
- **Remote cache.** Nx hashes `--changed-features` with the task. A scoped run
  is cached apart from a full one, and the merge queue's full run never
  reuses a scoped result. Option A's remote cache is otherwise unchanged.
- **Adding a feature** (each later Slice 11 PR). Add one entry to
  `journeysOutsideFeature` in `apps/web-e2e/journey-scope.ts`:
  `"<feature>": [...]`, keyed by the library's `feature:<name>` tag. List the
  journey files, among those whose own feature is already a library, that
  never reach the new feature's pages, components, or API routes. Use `[]` if
  every journey reaches it. Without the entry, a change to the feature runs
  every journey, which is safe but unscoped. The same PR may also add its own
  journeys to existing entries that they never reach, for example
  `direct-messages.spec.ts` under `"usual-times"`. This is optional: an
  unlisted journey always runs.

### Remote cache

Status: Option B implemented in [#159](https://github.com/folkstead/folkstead/pull/159);
Option A implemented in [#164](https://github.com/folkstead/folkstead/pull/164)
(see [Option A as implemented](#option-a-as-implemented)).
The spike is in [#153](https://github.com/folkstead/folkstead/pull/153). On
Dec 12, 2026 the user chose B now, then A, and authorized A's hosting
resources to follow in their own slice (see [Decision](#decision) and
[Option B as implemented](#option-b-as-implemented)).

**13. Remote cache.** The `master` run after a merge reuses the queue's
results for the same commit instead of repeating them.

- Spike first. Findings so far:
  - Nx's bucket plugins (`@nx/s3-cache`, `@nx/gcs-cache`) are free with an
    activation key
    ([Nx blog](https://nx.dev/blog/custom-runners-and-self-hosted-caching)).
  - They are subject to CVE-2025-36852: whichever run writes an entry first is
    trusted by later runs, so a run of untrusted code can poison the cache
    ([advisory](https://nx.dev/blog/cve-2025-36852-critical-cache-poisoning-vulnerability-creep)).
    Nx is reported to have deprecated the plugins and to recommend a server
    that implements its remote cache API. The spike confirms their status with
    Nx 24.
- Shape: a Google Cloud Storage bucket, because the deploy job already signs
  in to Google Cloud without stored keys. PR, merge queue, and `master` runs
  all read and write, so the queue reuses a PR's results and the `master` run
  reuses the queue's. A deletion rule keeps the bucket small.
- Accepted risk: a PR run could store a wrong passing result that a later run
  trusts. Two limits hold it: fork PRs never receive credentials, and the
  production release job keeps building without any cache. The cache
  service account can reach this bucket and nothing else.
- Creating the bucket, the service account, and its access is hosting work
  and needs its own authorization.

#### Spike result (Dec 12, 2026)

The bucket plugin the shape above assumed cannot be used. Two options remain;
the user chooses one before any hosting work (see
[Decision](#decision)). Option A keeps every confirmed decision
but adds a service to build and run. Option B needs no cloud resources but is
not a cache.

**Plugin status.** Checked against `nx` 24.1.1 in `package.json`.

- `@nx/gcs-cache` is deprecated. Its latest version, 5.0.7, is still on npm
  and carries the npm deprecation notice. Its peer dependency is
  `nx >= 18 < 23`, so it does not support Nx 24 (`npm view @nx/gcs-cache`).
- Nx deprecated `@nx/s3-cache`, `@nx/gcs-cache`, `@nx/azure-cache`, and
  `@nx/shared-fs-cache` on 2026-05-21: "The flaw is in their design and
  cannot be patched." They "will not receive updates or security patches, and
  may be removed in the future"
  ([deprecation notice](https://nx.dev/docs/reference/deprecated/self-hosted-cache-packages)).
- The plugins were free for everyone after an activation in the CLI
  ([Nx blog, March 2025](https://nx.dev/blog/custom-runners-and-self-hosted-caching)).
  This no longer matters.
- Nx's replacement for self-hosting is a server that implements its remote
  cache OpenAPI spec ([self-hosted caching](https://nx.dev/docs/kb/self-hosted-caching)).
  Nx reads `NX_SELF_HOSTED_REMOTE_CACHE_SERVER` and
  `NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN`, sends the token as a bearer
  token, and calls `GET` and `PUT /v1/cache/{hash}`. A `PUT` for a hash that
  already exists must return 409, and Nx then skips the upload; a 403 on `PUT`
  means read-only, and Nx also skips the upload. That page mentions no
  activation key or license. It does not state a minimum Nx version.
- Nx's own recommendation is Nx Cloud or no remote cache. Nx Cloud is not
  pursued (see [Not pursued](#not-pursued)).

**Options.**

| Option | Meets the decisions | `master` reuses the queue | Queue reuses the PR | What it adds |
| --- | --- | --- | --- | --- |
| A. Cache server on Cloud Run in front of the bucket | Yes | Yes | Yes, when the base has not changed | A small server in this repo, its container image, and seven cloud resources |
| B. `master` reuses the queue's verdict | No conflict; no cache, so the storage decisions do not apply | Yes | No | One workflow step; no cloud resources |
| C. GitHub Actions cache (today) | Not GCS | No | No | Nothing |
| D. `@nx/gcs-cache` | Yes | Yes | Yes | Not usable: deprecated, and does not support Nx 24 |

- **A. Cache server on Cloud Run.** A small HTTP service implements the two
  endpoints and stores each entry as one object in the bucket. It runs in the
  existing project as a managed serverless service, so nothing runs on the
  shared VM. It returns 409 on an existing hash, and creates objects only when
  none exists. Its service account has create and read rights on the bucket,
  and no delete, so it cannot overwrite an entry. Cloud Run's built-in
  invoker check does authentication: CI sends a Google ID token for the
  service as the Nx access token. The service code would live in this repo.
  Building its image and deploying it is hosting work. Do not use a
  third-party cache server image: whoever publishes it could change what CI
  trusts.
- **B. `master` reuses the queue's verdict.** Every commit on `master` comes
  through the merge queue, which tests that exact commit: the queue run for
  #150 and the `master` push after it both ran at `6844ebf`. On a push to
  `master`, the hygiene job checks with `GITHUB_TOKEN` that the commit already
  has a successful `CI` check run from a `merge_group` run. If so, the checks
  and journeys jobs skip, and `CI` accepts that. If not, for example on a
  first run after a queue outage, everything runs as today. Production release
  runs as today. B does not let the queue reuse a PR's results, but that gain
  is small until the feature libraries land (see below).
- **C. GitHub Actions cache.** "Workflow runs can restore caches created in
  either the current branch or the default branch," and not those of sibling
  branches ([dependency caching](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching)).
  A queue run's branch begins with `gh-readonly-queue/master`
  ([merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)),
  so the `master` run cannot read the queue's cache. `merge_group` is not
  among the events that can write to the default branch's cache scope.
- An option that copies the whole `.nx/cache` folder to the bucket with
  `gcloud storage rsync` was rejected. Nx does not support it, parallel jobs
  race on the same folder, and each job downloads the whole cache.

**Recommendation.** B now: it delivers this slice's outcome without hosting
work. Revisit A after Slice 12, when PR runs miss less and the queue would
reuse more. If the user prefers A now, the resource list below is ready.

**Authentication for A.** No stored keys:
[google-github-actions/auth](https://github.com/google-github-actions/auth)
exchanges the job's GitHub OIDC token through workload identity federation.

- **Not the deploy pool.** The deploy service account trusts
  `principalSet://…/workloadIdentityPools/POOL_ID/attribute.repository_id/REPO_ID`
  ([runbook](../../deploy/gce/README.md#one-time-gcp-and-github-setup)). That
  identifier names the pool and the repository, not a provider
  ([principal identifiers](https://docs.cloud.google.com/iam/docs/workload-identity-federation)).
  A second provider in the deploy pool that accepted PR tokens would then
  be able to act as the deploy account. The cache therefore gets its own pool
  and provider. This is read from the identifier format, which the page does
  not spell out.
- **Events.** The cache provider's attribute condition accepts `ci.yml` from
  this repository for `pull_request`, `merge_group`, and `push` to `master`
  only, using the numeric `repository_id` and `repository_owner_id` claims
  ([GitHub OIDC claims](https://docs.github.com/en/actions/reference/security/oidc);
  [Google's guidance](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)).
  The deploy provider stays as it is: `master` pushes in the `production`
  environment only.
- **Forks.** For a fork PR, GitHub changes "any write permissions to read
  only," and requesting an OIDC token needs `id-token: write`
  ([permissions](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions)).
  The docs do not say in one sentence that this covers `id-token`. As a second
  guard, the auth step runs only when
  `github.event.pull_request.head.repo.full_name == github.repository`, or the
  event is not `pull_request`. Without the token, Nx runs with its local cache
  only.
- **Cannot deploy.** The cache identity is a different pool and service
  account. Its only grant is the invoker role on the cache service. The
  service's own account has rights on the cache bucket only. Neither has IAP,
  Compute, or backup bucket access, and neither is in the `production`
  environment.

**Security.** CVE-2025-36852 (CREEP): when PR runs and protected branches
share a cache, "whichever branch or PR first uploads a build artifact for a
particular source file state will have its version used everywhere that source
state appears"
([advisory](https://nx.dev/blog/cve-2025-36852-critical-cache-poisoning-vulnerability-creep)).
Nx adds that a server that allows overwrites is vulnerable "even without a
race," so it must return 409 on existing keys
([deprecation notice](https://nx.dev/docs/reference/deprecated/self-hosted-cache-packages)).

- **Option A** blocks overwrites but keeps the first-write risk by design,
  because PR runs write. Someone with push access could run a modified
  workflow or task on a PR and store a wrong result for a task hash. A later
  queue or `master` run with the same inputs would then report that task as
  passed without running it. This is the accepted risk. Fork PRs never get a
  token.
- **Option B** reuses no outputs. It trusts the queue's `CI` result for the
  same commit, which is the required check that gated the merge.
- **Both:** the production release job builds with `--skip-nx-cache`, which
  makes Nx rerun tasks rather than use the cache. The job also gets neither
  the cache variables nor `id-token: write`, so released archives never come
  from a cache. Branch protection, the merge queue, and the required checks are
  unchanged.

**Expected benefit.** Measured on the `master` push at `6844ebf`: Hygiene 10
seconds, checks job 2 minutes 48 seconds (its Nx step 147 seconds), journey
shards 1 minute 39 seconds to 2 minutes 35 seconds. `CI` passed 3 minutes 5
seconds after the run started, and deploy finished at 4 minutes 34 seconds.

- **With B:** `CI` would pass in about 20 seconds, and deploy would finish
  about 2 minutes after the push. That saves about 10.5 runner minutes per
  merge. These are estimates.
- **With A:** every task is a cache hit, but five jobs still set up and
  download outputs. `CI` would pass in about 1 minute, and deploy would finish
  about 2.5 minutes after the push. These are estimates.
- **PR runs before Slices 8–12:** little gain over today. PR runs can
  already restore `master`'s GitHub cache. `libs/**/*` is a `shared` input,
  and `web` and `api` are one project each, so any app change reruns that app's
  tasks and every journey. The web build's hash includes `git rev-parse HEAD`
  and the PR number, so it never hits across commits, but it takes about 7
  seconds. With A, the queue reuses a PR's journeys and checks only when no
  other app change merged after the PR's last run.

**Resources to authorize for A.** Proposed names. The region is
`us-west1`, as in the [runbook](../../deploy/gce/README.md#one-time-gcp-and-github-setup).
The project is the existing one in `FOLKSTEAD_GCP_PROJECT`. "Console" means
the user acts in the Google Cloud console or GitHub settings. "Thread" means a
thread can run it with `gcloud` once authorized and given operator credentials.

| # | Resource | Settings | Who |
| --- | --- | --- | --- |
| 1 | Bucket `folkstead-nx-cache` (or the same with a suffix, if taken) | `us-west1`, Standard class; uniform bucket-level access on, which federated principals require ([uniform access](https://docs.cloud.google.com/storage/docs/uniform-bucket-level-access)); public access prevention enforced ([public access](https://docs.cloud.google.com/storage/docs/public-access-prevention)); no versioning; soft delete off (retention 0), since soft-deleted objects are billed ([soft delete](https://docs.cloud.google.com/storage/docs/soft-delete)); lifecycle rule: Delete at age 7 days ([lifecycle](https://docs.cloud.google.com/storage/docs/lifecycle)) | Thread |
| 2 | Service account `folkstead-nx-cache-server` | Runs the cache service. On bucket 1 only: `roles/storage.objectCreator` and `roles/storage.objectViewer`. No delete, so no overwrite | Thread |
| 3 | Artifact Registry repository `folkstead-ci` | Docker, `us-west1`, holds the cache server image; delete untagged images after 30 days | Thread |
| 4 | Cloud Run service `folkstead-nx-cache` | Image from 3, runs as 2, requires authentication (no `allUsers`), max instances 2, min 0, `NX_CACHE_BUCKET` set to 1 | Thread |
| 5 | Service account `folkstead-nx-cache-ci` | CI identity. `roles/run.invoker` on service 4 only. Needed because ID tokens require a service account ([auth action](https://github.com/google-github-actions/auth)) | Thread |
| 6 | Workload identity pool `folkstead-ci-cache` and GitHub OIDC provider `github` | Issuer `https://token.actions.githubusercontent.com`; map `google.subject=assertion.sub`, `attribute.repository_id=assertion.repository_id`; condition below. Separate from the deploy pool | Thread |
| 7 | Binding on 5: `roles/iam.workloadIdentityUser` for `principalSet://iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/folkstead-ci-cache/attribute.repository_id/REPO_ID` | | Thread |
| 8 | GitHub repository variables `FOLKSTEAD_NX_CACHE_URL`, `FOLKSTEAD_NX_CACHE_WIF_PROVIDER`, `FOLKSTEAD_NX_CACHE_SERVICE_ACCOUNT` | Repository-level, not in the `production` environment. Not secrets: none is a credential | Console |
| 9 | Nx key | None needed | — |

Attribute condition for provider 6, with `REPO_ID` and `OWNER_ID` from
`gh api repos/folkstead/folkstead --jq '[.id, .owner.id]'`:

```cel
assertion.repository_id == 'REPO_ID' &&
assertion.repository_owner_id == 'OWNER_ID' &&
assertion.workflow_ref.startsWith('folkstead/folkstead/.github/workflows/ci.yml@') &&
(assertion.event_name in ['pull_request', 'merge_group'] ||
 (assertion.event_name == 'push' && assertion.ref == 'refs/heads/master'))
```

Unverified until set up: that `roles/iam.workloadIdentityUser` alone lets
the auth action mint an ID token for service account 5. The first
implementation PR confirms it, and adds `roles/iam.serviceAccountOpenIdTokenCreator`
on 5 if it does not.

**Changes that follow** (not made in this spike):

- B: one step in the hygiene job, on `push` to `master` only, that looks up
  the commit's check runs and sets a `reuse` output. The checks and journeys
  jobs skip when it is true, and `CI` accepts skipped jobs in that case.
  `actions: read` or `checks: read` is added only to the hygiene job.
- A: a `tools/nx-cache-server` project (strict TypeScript, tests for 409 on
  an existing hash, 404, a rejected incomplete upload, and no overwrite), and
  a manually run workflow, or an operator step, that builds and deploys it. In
  `ci.yml`, the checks and journeys jobs get `id-token: write`, the guarded
  auth step with `token_format: id_token` and the service URL as audience, and
  `NX_SELF_HOSTED_REMOTE_CACHE_SERVER` and
  `NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN` from its output. The
  `Cache Nx task outputs` steps are removed. The production release and deploy
  jobs are unchanged. `nx.json` needs no change: Nx reads the server from the
  environment.

#### Decision

Asked after the spike: B (no hosting) or A (the resources above), and for A,
authorization for resources 1–8 and for a thread to build and deploy the cache
server. On Dec 12, 2026 the user chose **B now, then A**. A's hosting
resources are authorized to follow in their own slice; B creates none.

#### Option B as implemented

[#159](https://github.com/folkstead/folkstead/pull/159). On a push to
`master`, the `master` run reuses the merge queue's verdict for the same
commit instead of repeating the checks job and the journey shards.

- **Lookup.** The last steps of the Hygiene job, on a `push` to `master`
  only, run `tools/merge-queue-verdict.ts`. It lists the `ci.yml` runs for
  the pushed SHA with event `merge_group`, then each run's jobs in every
  attempt. The commit is verified only when a job named `CI` in such a run
  has status `completed` and conclusion `success`, and the run's and job's
  head SHA, event, workflow path, and run ID all match. A PR run, a push
  run, a run for another SHA, or another workflow never counts. The job's
  conclusion is used rather than the run's, because the queue run's
  Production release job may still be running when `master` moves.
- **Fallback.** Anything else runs everything as before: no queue run (a
  direct merge), a queue `CI` job that failed, was cancelled, or is still
  running, a lookup error, an unexpected response, a missing token, or a
  lookup slower than 60 seconds (each request times out after 15). The step
  sets `queue_verified=true` only when the script printed exactly `true`.
- **Jobs.** The checks job and the four shards skip when
  `queue_verified` is true. The `CI` job accepts both as skipped only on a
  `push` to `master` with `queue_verified` true. On `pull_request` and
  `merge_group` its logic is unchanged: Hygiene must succeed, and the checks
  job and every shard must succeed, or be skipped for a docs-only change. A
  skipped or cancelled shard still fails `CI` there.
- **Release and deploy.** Production release still needs `CI`, runs on
  every `master` push, and builds from source with `--skip-nx-cache`.
  Deploy still needs Production release. A skipped `master` run reaches
  deploy only when `CI` passed on the queue's verified result for that SHA,
  or on the full run.
- **Fix after the merge.** On the first verified push (`1415721`,
  [run 49018293749](https://github.com/folkstead/folkstead/actions/runs/49018293749)),
  `CI` passed but Production release and Deploy were skipped. Their `if`
  conditions had no status function, so GitHub added an implicit
  `success()`, and that is false when any upstream job was skipped, here
  the checks job and the shards. The fix in
  [#161](https://github.com/folkstead/folkstead/pull/161) gives both jobs explicit
  conditions. Production release runs when the workflow was not cancelled,
  `CI` succeeded, and the change is not docs-only. Deploy runs when the
  workflow was not cancelled, Production release succeeded, and the existing
  `master` push and `FOLKSTEAD_DEPLOY_ENABLED` checks hold. A failed or
  cancelled `CI` still stops both, and docs-only changes still skip them.
  No release was built or deployed for `1415721`. The next `master` push
  builds and deploys as before.
- **Permissions.** Only the Hygiene job gains `actions: read`, used with the
  workflow's `GITHUB_TOKEN`. No new secrets or repository settings, and the
  required check is still named `CI`.
- **Tests.** `tools/merge-queue-verdict.spec.ts` covers the reuse case, a
  queue run still running later jobs, a failed then passing queue run, and
  each fallback: no queue run; a `CI` job that failed, was cancelled, was
  skipped, is running, or belongs to another SHA or run; another job name;
  PR, push, other-SHA, and other-workflow runs; a failed or timed-out
  lookup; malformed responses; and invalid inputs.
- **Verified before merge.** Run against the PR's own head, which has no
  queue run, the script printed `false`, so that push would run everything.
  Run against `6844ebf` and `abc1f43`, which went through the queue, it
  printed `true`. The first `master` push after the merge confirms the skip.
- **Runner time saved per merge.** Measured on the `master` push at
  `6844ebf`: the checks job took 168 seconds and the shards 100, 113, 101,
  and 155, so B saves about 10.6 runner minutes (12 billed minutes, since
  each job rounds up). At `abc1f43`, with a warm Nx cache, it saves about
  8.1 runner minutes (10 billed). The lookup adds a few seconds to Hygiene.
  `CI` should pass about 20 seconds after the push instead of about 3
  minutes, so deploy starts about 2.5 minutes sooner. These are estimates
  until the first push after the merge confirms them.

#### Option A as implemented

Status: Option A implemented in [#164](https://github.com/folkstead/folkstead/pull/164).
PR, merge queue, and `master` runs of the checks job and the journey shards
share task results through an Nx remote cache server on Cloud Run. B's
queue-verdict skip and #161's release and deploy conditions are unchanged.

- **Server.** [`tools/nx-cache-server`](../../tools/nx-cache-server/README.md),
  part of the `tools` project: `GET` and `PUT /v1/cache/{hash}`, no
  dependencies beyond Node. A `PUT` for an existing hash returns 409 and never
  overwrites; empty, incomplete, and over-32 MiB uploads store nothing; a hash
  must be 1–128 letters or digits. Each entry is one object, created with
  `ifGenerationMatch=0`. Tests cover each of these, storage failures, and the
  Cloud Storage calls. The server checks no tokens; Cloud Run's invoker check
  does.
- **Image.** `tools/nx-cache-server/publish.sh` builds the image without
  Docker or Cloud Build, with crane, from the distroless Node 24 base pinned
  by digest, then deploys it. Redeploying after a server change is an
  operator step.
- **Created** on Dec 12, 2026, in the existing project, region `us-west1`, as
  in the resources table: bucket `folkstead-nx-cache` (Standard, uniform
  access, public access prevention, no versioning, soft delete off, deleted
  after 7 days); service account `folkstead-nx-cache-server` with
  `storage.objectCreator` and `storage.objectViewer` on that bucket only;
  Artifact Registry repository `folkstead-ci` (untagged images deleted after
  30 days); Cloud Run service `folkstead-nx-cache` (authentication required,
  0–2 instances, runs as the server account); service account
  `folkstead-nx-cache-ci` with `run.invoker` on that service only; pool
  `folkstead-ci-cache` with provider `github` and the attribute condition
  above; `iam.workloadIdentityUser` on the CI account for the repository's
  principal set; and the three repository variables. The Cloud Run Admin and
  Artifact Registry APIs were disabled in the project; the user authorized
  enabling them, the only project-level change. No project-level role and
  no change to an existing resource.
- **Authentication.** The checks job and each shard have `id-token: write`
  and run `google-github-actions/auth` with `token_format: id_token` and the
  service URL as audience, through the new pool only. The step is skipped for
  fork PRs and when `FOLKSTEAD_NX_CACHE_URL` is unset, and is
  `continue-on-error`. Nx gets `NX_SELF_HOSTED_REMOTE_CACHE_SERVER` and the
  token only when a token was issued. `iam.workloadIdentityUser` alone is
  enough (it includes `iam.serviceAccounts.getOpenIdToken`); the first run
  was denied only because the new binding had not yet propagated. The
  `Cache Nx task outputs` steps were removed. `nx.json` is unchanged.
- **Failure.** Nx 24 treats a cache error as a miss, warns, and runs the task.
  An unreachable server adds about 20 seconds of retries per task. CI passed
  on the first PR run, whose sign-in was denied, without the cache. To turn
  the cache off, delete `FOLKSTEAD_NX_CACHE_URL`.
- **Production release** keeps `--skip-nx-cache`, gets neither the variables
  nor `id-token: write`, and logs `Cache: Skipped (--skip-nx-cache)`.
- **Measured** on the #164 PR run. Its second attempt, the first with a
  token, hit nothing and stored 25 entries: 22 checks job tasks and three
  shards. The fourth shard failed on a browser timeout unrelated to the
  cache, and failures are not stored. The third attempt, on the same commit,
  hit 22 of 22 tasks in the checks job, which took 22 seconds instead of 2
  minutes 52 seconds, and 1 of 1 in those three shards, which took 25–30
  seconds instead of about 2 minutes 15 seconds. The fourth shard ran, passed,
  and stored its entry. The bucket then held 650 KB. A deliberate second
  `PUT` against the deployed service returned 409 and left the entry
  unchanged; an unauthenticated request returned 403. Queue and `master` hit
  rates depend on whether other changes merged after the PR's last run (see
  Expected benefit).
- **Subject mapping** (changed Dec 12, 2026). The provider first mapped
  `google.subject` to `assertion.sub`. The repository uses GitHub's immutable
  subject, whose prefix `repo:folkstead@367744711/folkstead@1486127472` puts
  a merge queue `sub` (`…:ref:refs/heads/gh-readonly-queue/master/pr-<n>-<sha>`)
  at 133 bytes, past Google's 127-byte limit, so every queue run's sign-in
  failed and ran without the cache. The provider now maps
  `google.subject` to `"gh:" + repository_id + ":" + event_name + ":" +
  run_id + ":" + run_attempt`, under 60 bytes for any event and unique per
  run attempt. Only that provider's mapping changed: `attribute.repository_id`,
  the attribute condition, and the CI account's binding (on
  `attribute.repository_id`) are unchanged.

## Order

These slices run together with React reuse cleanup Slices 3–8 (R3–R8 below),
at most four slice threads at a time. A slice starts when everything in its
"After" column has merged. When more slices are ready than there are free
threads, take them in table order.

| Slice | After | Shares files with |
| --- | --- | --- |
| 1. Planning index | Nothing | Every open PR, through `docs/plans.md` |
| 7. Parallel runners | Nothing | Other workflow changes |
| R3. `InlineError` | Nothing (in progress) | 34 web files, `eslint.config.mjs`, `libs/ui` |
| 2. Migration journal | Nothing | Any PR that adds a migration |
| 3. Schema by feature | Nothing | Any PR that adds a table |
| 5. Styles by feature | Nothing | Any PR that adds styles |
| R4. Date formats | R3 | `chat.tsx`, `conversations.tsx` |
| 8. Libs as Nx projects | R3 | `nx.json`, `eslint.config.mjs`, `libs/ui` |
| R5. Chat thread parts | R4 | `chat.tsx` |
| R7. Profile Fields settings | R3 | `profile-date-settings.tsx` |
| R8. Discussions folder | R4 | `conversations.tsx`, `router.tsx` |
| 6. Journey spec and demo seed | R3 | Any PR that adds a web test or demo data |
| R6. Chat thread hooks | R5 | `chat.tsx` |
| 9. Module boundary lint | 8 | `eslint.config.mjs` |
| 4. Routes by feature | R8 | `router.tsx` |
| 10. Feature library pilot | 9 | Usual Times files |
| 11. Remaining feature libraries | 10 and the user's review; 3–6; R5–R8 | One feature at a time |
| 12. Journeys scoped by feature | 7, 9, and the features already moved by 11 (order change, Dec 13, 2026: it starts before 11 finishes; each later 11 PR adds its feature's entry; see Slice 12) | Workflow, browser test config |
| 13. Remote cache | 7 for the spike; hosting authorization for the bucket | Workflow |

After Slice 1 merges, no slice edits `docs/plans.md` for status. An open PR
that still does drops that edit when it rebases.

## Decisions

Confirmed by the user on Dec 12, 2026.

| Question | Decision |
| --- | --- |
| Merging | Authorized slices merge on green CI without a testing pause |
| When to start | Together with the React reuse cleanup, by the conditions in [Order](#order); at most four slice threads at once |
| "Current work" list in the index | Deleted in Slice 1 |
| Migration journal while Drizzle v1 is in beta | Renumber script on 0.x |
| Browser journey shards | Four |
| Pilot feature | Usual Times |
| Feature library layout | `libs/<feature>/{web,api,contracts}` |
| Remote cache storage | Google Cloud Storage, in the existing project |
| Remote cache writes | PR runs write as well as queue and `master` runs |
| Merge queue journeys after Slice 12 | The queue runs every journey; only PR runs are scoped |

## Not pursued

- Web build caching: the build takes 7 seconds.
- `merge=union` for the planning index: Slice 1 removes the cause.
- Nx Cloud: the free tier's limits are the reason for Slice 13.
- An S3 bucket, or a cache server on the shared VM.
