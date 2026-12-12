# CI conflicts and monorepo structure

Status: Proposed on Dec 12, 2026, from a review of `master` at `ccebf01`. The
user asked for every idea here to be explored and settled the open questions
the same day (see [Decisions](#decisions)). No slice is authorized for
implementation yet. Once a slice is authorized, its PR merges when local
checks, a smoke check, and CI pass, without a separate testing pause.

| Slice | Status |
| --- | --- |
| 1. Planning index without status | Proposed |
| 2. Migration journal | Proposed (spike first) |
| 3. Schema by feature | Proposed |
| 4. Routes by feature | Proposed |
| 5. Styles by feature | Proposed |
| 6. Journey spec and demo seed by feature | Proposed |
| 7. Browser journeys on parallel runners | Proposed |
| 8. `contracts` and `ui` as Nx projects | Proposed |
| 9. Module boundary lint | Proposed |
| 10. Feature library pilot | Proposed |
| 11. Remaining feature libraries | Proposed; depends on the Slice 10 result |
| 12. Browser journeys scoped by feature | Proposed |
| 13. Remote cache | Proposed (spike first); needs hosting authorization |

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

**3. Schema by feature.** A slice that adds a Chat table no longer edits the
file a Meetup slice edits.

- Move tables into `apps/api/src/db/schema/<feature>.ts` with an index file
  that re-exports them; point `drizzle.config.ts` at the folder.
- Verify: `drizzle-kit generate` produces no migration, and type check and API
  tests pass unchanged.

**4. Routes by feature.** A new screen is registered in its feature's folder.

- Each feature exports its route definitions; `router.tsx` keeps the root, the
  shell, and the composition.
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

No slice starts until the implementation threads in flight on Dec 12, 2026
have finished, so this work does not conflict with them.

1. Slice 1. It is documentation only and removes the most frequent conflict.
2. Slice 7. It is the largest time saving and touches only the workflow.
3. Slice 2's spike, then Slices 3–6.
4. Slices 8 and 9, then the Slice 10 pilot and its decision.
5. Slices 11–13 according to that decision.

## Decisions

Confirmed by the user on Dec 12, 2026.

| Question | Decision |
| --- | --- |
| Merging | Authorized slices merge on green CI without a testing pause |
| When to start | After every implementation thread in flight on Dec 12, 2026, including the React reuse cleanup, has finished |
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
