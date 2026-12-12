# CI conflicts and monorepo structure

Status: Proposed on Dec 12, 2026, from a review of `master` at `ccebf01`. The
user settled the open questions the same day (see [Decisions](#decisions)) and
then authorized every slice, one PR per slice, coordinated together with the
remaining [React reuse cleanup](react-reuse-cleanup.md) slices and with at
most four slice threads running at once. Each PR merges when local checks, a
smoke check, and CI pass, without a separate testing pause. Two limits remain:
Slice 11 proceeds only after the user has seen the Slice 10 record, and
creating the Slice 13 bucket needs separate hosting authorization.

| Slice | Status |
| --- | --- |
| 1. Planning index without status | Implemented |
| 2. Migration journal | Authorized (spike first) |
| 3. Schema by feature | Implemented |
| 4. Routes by feature | Authorized |
| 5. Styles by feature | Authorized |
| 6. Journey spec and demo seed by feature | Authorized |
| 7. Browser journeys on parallel runners | Implemented ([#149](https://github.com/folkstead/folkstead/pull/149)) |
| 8. `contracts` and `ui` as Nx projects | Authorized |
| 9. Module boundary lint | Authorized |
| 10. Feature library pilot | Authorized |
| 11. Remaining feature libraries | Authorized; waits for the user's review of the Slice 10 record |
| 12. Browser journeys scoped by feature | Authorized |
| 13. Remote cache | Spike authorized; the bucket needs hosting authorization |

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

**5. Styles by feature.** A feature's styles live beside its components.

- Split `styles.css` into per-feature files imported by each feature's entry,
  keeping shell and shared rules where they are. `libs/ui` is unchanged.
- The cascade order must not change. Verify with the browser journeys, plus a
  manual pass of each screen at desktop and phone width in light and dark.

**6. Journey spec and demo seed by feature.**

- Split `journey.spec.tsx` into one spec per feature beside that feature, with
  shared setup in one helper. The count of tests stays the same.
- Split `demo.ts` into per-feature seed functions that the existing entry
  calls in the current order.
- Verify: same test names and count before and after; demo data is identical
  (`demo.spec.ts` passes unchanged).

### CI time

**7. Browser journeys on parallel runners.** The longest step drops from about
7.5 minutes to about 2.5.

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

**9. Module boundary lint.** The dependency rules are enforced before
features are moved.

- Add `@nx/eslint-plugin`'s module boundary rule with tags for layer
  (`web`, `api`, `contracts`, `ui`) and feature. No circular dependencies; a
  feature reaches another feature only through that feature's entry point.
- Verify: a deliberate cross-layer import fails lint.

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

**11. Remaining feature libraries.** One PR per feature: Chat, Meetups,
Profile Dates, Community Admin, Discussions, Direct Messages, Members,
Invitations, Communities.

- Proceed only if the Slice 10 record supports it. Each move rewrites many
  import paths, so schedule each feature when no slice for it is in flight.

**12. Browser journeys scoped by feature.** A PR that changes one feature
runs that feature's journeys and the cross-feature ones.

- Group the specs into per-feature targets whose inputs are that feature's
  libraries plus the shell and shared libraries. Isolation, first community,
  and other cross-feature journeys always run.
- The merge queue keeps running every journey, so the required gate is not
  weakened; only PR runs are scoped.
- Depends on Slices 9 and 11: scoping is only safe when lint guarantees the
  declared dependencies are the real ones.

### Remote cache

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
| 12. Journeys scoped by feature | 7, 9, 11 | Workflow, browser test config |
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
