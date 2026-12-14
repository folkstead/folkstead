# CI conflicts and monorepo structure

**Status:** active

Proposed on Dec 12, 2026, from a review of `master` at `ccebf01`; the user
settled the open questions the same day (see [Decisions](#decisions)) and
authorized every slice, one PR per slice, coordinated with the [React reuse
cleanup](react-reuse-cleanup.md) slices. The user reviewed the Slice 10 record
and chose "prep first, then Slice 11"; Slice 13's hosting was authorized
separately; Slice 12 started before Slice 11 finished (see Slice 12).
Slice 14 is proposed and awaits authorization.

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
was still changing; see [Order](#order).

### Conflicts

### 1. Planning index without status

- **Status:** merged in #148

`docs/plans.md` only routes (Document and Read when); status lives in each
plan, so a merging slice never edits the index.

### 2. Migration journal

- **Status:** merged in #151

Drizzle stays on 0.x. After rebasing a branch that adds a migration, run
`pnpm db:renumber`; `node tools/migration-journal.ts check` guards the journal
in CI. See Migrations under [Decisions](#decisions).

### 3. Schema by feature

- **Status:** merged in #150

App tables live in `apps/api/src/db/schema/<feature>.ts`, re-exported by
`apps/api/src/db/schema.ts`; a new table goes in its feature's file.

### 4. Routes by feature

- **Status:** merged in #170
- **Depends on:** [React reuse
  cleanup](react-reuse-cleanup.md#slice-8-discussions-folder)

Each feature registers its screens from its own `routes.tsx`; `router.tsx`
keeps the root, auth, `secure` and `community` routes, the Shell, and the
composition. `router.spec.ts` records every route's id and full path.

### 5. Styles by feature

- **Status:** merged in #154

Feature CSS sits beside its feature and is imported by `styles.css` at its old
cascade position; shell and shared rules stay in `styles.css`.

### 6. Journey spec and demo seed by feature

- **Status:** merged in #160
- **Depends on:** [React reuse
  cleanup](react-reuse-cleanup.md#slice-3-inlineerror)

Web journey specs are `<area>.journey.spec.tsx` beside their code, sharing
`apps/web/src/journey-harness.tsx`; demo seeding is split into per-feature
functions in `apps/api/src/demo/`, called in order from `demo.ts`.

### CI time

### 7. Browser journeys on parallel runners

- **Status:** merged in #149

The browser journeys run as four Playwright shards in parallel with the checks
job; a final job named `CI` is the required check.

### Granular projects

### 8. `contracts` and `ui` as Nx projects

- **Status:** merged in #156
- **Depends on:** [React reuse
  cleanup](react-reuse-cleanup.md#slice-3-inlineerror)

`libs/contracts` and `libs/ui` are Nx projects with their own lint and type
check targets, and `libs/**/*` is no longer a `shared` input.

### 9. Module boundary lint

- **Status:** merged in #162
- **Depends on:** Slice 8

`@nx/enforce-module-boundaries` enforces `layer:*` tags and rejects relative
imports between projects, except the existing edges listed under Boundaries in
[Decisions](#decisions).

### 10. Feature library pilot

- **Status:** merged in #171
- **Depends on:** Slice 9

Usual Times moved to `libs/usual-times/{web,api,contracts}`, creating the
`libs/platform` libraries, the `#<area>/<layer>` aliases, the `feature:<name>`
boundary rules, and `openFeatureTestApp`. See Feature libraries under
[Decisions](#decisions).

### 11. Remaining feature libraries

- **Status:** merged in #172, #173, #174, #175, #176, #177, #178, #192, #196, #197, #198, #200, #201
  and #202
- **Depends on:** Slice 10, the user's review of the Slice 10 record, Slice 3,
  Slice 4, Slice 5, Slice 6, [React reuse
  cleanup](react-reuse-cleanup.md#slice-5-chat-thread-parts), [React reuse
  cleanup](react-reuse-cleanup.md#slice-6-chat-thread-hooks), [React reuse
  cleanup](react-reuse-cleanup.md#slice-7-profile-fields-settings), [React reuse
  cleanup](react-reuse-cleanup.md#slice-8-discussions-folder)

Every feature is a library under `libs/<feature>/{contracts,web,api}`, and apps
type-check against library declarations ("Before Slice 11" and P1–P7 notes are
now under Feature libraries and Contracts in [Decisions](#decisions)).

### 12. Browser journeys scoped by feature

- **Status:** merged in #189
- **Depends on:** Slice 7, Slice 9, the features already moved by Slice 11 (see
  the order change below)

PR runs skip journeys that cannot reach the changed feature libraries
(`apps/web-e2e/journey-scope.ts`). Order change: it started before Slice 11
finished, for the features already in libraries. See Journey scope under
[Decisions](#decisions).

### Remote cache

Slice 13's design, accepted risk, and cloud resources are recorded under
Remote cache in [Decisions](#decisions).

### 13. Remote cache

- **Status:** merged in #153, #159, #161, #164 and #168
- **Depends on:** Slice 7 for the spike, and hosting authorization for the
  bucket

The `master` run reuses the merge queue's verdict (Option B, #159, fixed in
#161), and all CI runs share an Nx remote cache server on Cloud Run
(Option A, #164, fixed in #168).

### 14. Run plan mockups through docs-only CI

- **Status:** in progress
- **Merge:** on green

Picked for a build by the user on 2026-12-13.

**Outcome** A pull request containing Markdown, documentation images, and
single-file HTML plan mockups reaches green CI in about 20 seconds under normal runner
availability. Aim for a median of 25 seconds or less in both PR and merge-queue
workflow runs. The subsequent `master` push still builds and deploys a release
under the existing rules. The push after #277 took about two minutes and is
outside this timing target.

[PR #277](https://github.com/folkstead/folkstead/pull/277/files) changed two
Markdown files and one HTML mockup. The HTML triggered lint, type checks, unit
tests, build, browser shards, and the production release job. The
[PR run took 120 seconds](https://github.com/folkstead/folkstead/actions/runs/49226357758)
and its [merge-queue run took 113 seconds](https://github.com/folkstead/folkstead/actions/runs/49227002811).
Comparable Markdown-only runs took 20 seconds on the PR and 22 seconds in the
merge queue. [PR baseline](https://github.com/folkstead/folkstead/actions/runs/49225533196) ·
[Queue baseline](https://github.com/folkstead/folkstead/actions/runs/49225623518)

- Add `docs/plans/mockups/**/*.html` to the existing docs-only diff allowlist
  in `.github/workflows/ci.yml`. Apply the same exclusion in
  `apps/web-e2e/scope-journeys.ts` so a mockup alongside a scoped feature change
  does not force every PR journey to run. The exclusion covers lowercase
  `.html` mockups with inline CSS and JavaScript. Linked images in the existing
  docs formats remain eligible. Separate CSS, JavaScript, data, and fonts keep
  the usual checks. Update the workflow and journey scoping comments.
- Keep the Hygiene job and both required statuses, `CI` and `Production
  release`. Keep filtering at job level so the workflow always reports the
  required statuses. For a docs-only PR or merge
  group, run whitespace and conflict marker checks, Upshot plan validation,
  and the existing Conventional Commit checks. Report lint, type checks, unit
  tests, build, browser journeys, and `Production release` as skipped. Keep
  the workflow triggers and required check names.
- Classify the diff from each merge-group event's `base_sha` to its checked-out
  head. Any runtime, tooling, workflow, or other non-allowlisted change in
  that diff triggers full queue checks and release verification. Folkstead's
  ALLGREEN queue requires checks to pass for each queued entry. Keep
  protected-branch push behavior, exact-commit queue verdict reuse, and
  production release and deployment rules.

**Verify**

- Exercise the production path filters with Git fixtures for #277's file mix,
  Markdown only, mockup only, and a feature change with a mockup. Include app
  HTML, HTML outside the mockup directory, uppercase or alternate HTML
  extensions, sibling assets outside the allowlist, and renames across the
  allowlist boundary. Verify both filters agree on the documentation paths,
  mixed feature PRs can still scope their journeys, and a failure in Hygiene
  blocks `CI`.
- On the first qualifying PR and merge group after rollout, confirm `CI`
  succeeds, `Production release` reports skipped, and the merge queue accepts
  the required statuses. When a docs-only entry follows a code entry, inspect
  the actual event base and head and confirm the code entry runs all four
  shards and release verification. On the first qualifying `master` push,
  confirm the exact-commit queue verdict skips checks and journeys when found,
  that the uncached production release succeeds, and that the deploy job
  follows the existing enablement and current-head checks.
- Compare workflow creation to completion across the next ten docs-only PR
  runs and ten docs-only merge-group runs, including the first run with a
  mockup for each event when available. Record the timings in the slice's
  rollout notes and track time spent waiting to enter the queue separately.
  Use the median to decide whether runner startup or the summary job warrants
  follow-up. Timing is a rollout metric.

## Order

These slices ran together with the
[React reuse cleanup](react-reuse-cleanup.md) Slices 3–8, at most four slice
threads at a time. A slice started when everything in its `Depends on:` field
had merged. When more slices were ready than there were free threads, the
coordinator took them in plan order. Slices that shared files with others: Slice 1 with
every open PR through `docs/plans.md`; Slice 2 with any PR that adds a
migration; Slice 3 with any PR that adds a table; Slice 5 with any PR that adds
styles; Slice 6 with any PR that adds a web test or demo data; Slice 8 and
Slice 9 with `nx.json` and `eslint.config.mjs`; Slice 10 with the Usual Times
files; Slice 11 with one feature at a time; Slices 7, 12 and 13 with the
workflow files.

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

Carried forward from the merged slices; the full records are in their PRs.
The [engineering principles](../engineering-principles.md) hold the library
layout, boundary rules, `OwnRouter`, and test placement; these add the rest.

**Migrations (Slices 2 and 3).**

- Drizzle stays on 0.x until v1 is released as stable (v1 was only `rc` on
  Dec 12, 2026). Under v1, migration folder names must never change, since
  it matches applied migrations by name.
- After rebasing a branch that adds a migration: resolve the schema first,
  run `pnpm db:renumber` (base `origin/master`), then
  `git add apps/api/migrations`. It regenerates each branch migration with
  drizzle-kit (`--custom` for data-only ones, SQL kept verbatim). Never rename
  a migration or edit a snapshot by hand: 0.x silently skips an entry whose
  `when` is not later than the newest applied one. If the regenerated SQL
  differs, the script stops and leaves `<tag>.sql.orig`; review it, carry
  over hand-written statements, and delete the `.orig`.
- `node tools/migration-journal.ts check` runs in the `tools` test target
  (inputs include `apps/api/migrations`). It fails on misnumbered, duplicate,
  or mismatched entries, a `when` not later than the previous one, a missing
  SQL file or snapshot, a stray file such as `.orig`, and a broken `prevId`
  chain.
- A change to how migrations run (such as moving to v1) must show the release
  smoke test, the backup and restore test, and a migration run against a copy
  of a database created by the current release, never the deployed one.
- App tables live in `apps/api/src/db/schema/<feature>.ts`, re-exported under
  their names by `apps/api/src/db/schema.ts` (not `schema/index.ts`:
  `NodeNext` does not resolve a folder index). Foreign keys import from the
  owning file, without cycles. Feature library tables live in the library, and
  `drizzle.config.ts` lists each library schema file.
- When an app schema file needs a library's table, it imports a tables-only
  alias `#<feature>/api/schema` (declared in `tsconfig.base.json` and root
  `package.json`), because drizzle-kit loads schema without decorators and
  cannot load the library's Nest entry. Other code uses the library entry.
- drizzle-kit must run with `--conditions=folkstead-source`, as `db:generate`
  and the renumber tool do; without it, it silently reads a stale `dist`.
  Moving tables must leave `db:generate` reporting no changes.

**Routes, styles, specs, and demo data (Slices 4–6).**

- `router.tsx` keeps the root, auth, `secure`, and `community` routes, the
  Shell, staff routes, `/invitations/$token`, and the composition. Parent
  route types (`SecureParent`, `CommunityParent`, `CommunityAdminParent`) and
  shared route helpers live in `#platform/web`. In a library, `useRouter()`
  also needs `OwnRouter<typeof route>`. `router.spec.ts` records every route's
  id and full path; a move must leave it unchanged.
- Profile Fields stays registered by Community Admin, which loads the Profile
  Dates page lazily. Registering it from Profile Dates would close an import
  cycle: Community Admin already reaches Profile Dates.
- Feature CSS sits beside its feature, but `styles.css` imports it with
  `@import` at its cascade position, not the feature entry: component imports
  are emitted before `styles.css`, so feature rules would lose to rules they
  override. Shell and multi-feature rules stay in `styles.css`.
- `styles.css` declares `@source "../../../libs/*/web/src/**/*.{ts,tsx}"` so
  Tailwind sees library utilities (the plain folder form matches nothing). A
  move compares the production build's CSS with `master`; a library entry's
  export order can change rule order.
- Web journey specs are `<area>.journey.spec.tsx` beside the code they cover
  and stay in `apps/web` even when their feature is a library; journeys across
  features stay in `apps/web/src/journey.spec.tsx`. The shared helper
  `apps/web/src/journey-harness.tsx` holds fixtures used by more than one
  spec; a single-spec fixture lives in its spec.
- Demo seeding is per-feature functions in `apps/api/src/demo/`, called from
  `demo.ts` in a fixed order; `demo.spec.ts` checks the data.

**CI jobs (Slices 7 and 8).**

- Jobs: Hygiene, then the checks job and four journey shards
  (`nx run web-e2e:e2e --shard=N/4`), each with its own Nx cache key. The
  required check is the final `CI` job (`if: always()`): Hygiene must succeed,
  and the checks job and every shard must succeed, or all be skipped for a
  docs-only change or a verified `master` push. A skipped or cancelled shard
  otherwise fails `CI`.
- `libs/contracts` and `libs/ui` are Nx projects; `nx.json` turns on `@nx/js`
  source analysis, and `libs/**/*` is not a `shared` input.

**Boundaries (Slice 9).**

- Layer tags: `layer:web`, `api`, `e2e`, `native`, `ui`, `contracts`,
  `tools`, `deploy`. `web` reaches `ui` and `contracts`; `api` and `e2e`
  reach `contracts`; `native`, `tools`, and `deploy` reach nothing else. No
  project imports an app, and the circular check stays on.
- The only relative imports allowed between projects are the existing ones,
  each limited to its folder: `apps/api` and `apps/web-e2e` reach
  `libs/contracts/src` (Node runs them without alias rewriting);
  `apps/web-e2e/vite.config.ts` reuses the web Vite config;
  `apps/web/vite.config.ts` reads the release history in `tools`. Web app
  source may not import `tools`.

**Feature libraries (Slices 10 and 11, including "Before Slice 11").**

- Feature libraries are for enforced boundaries and journey scoping, not
  unit-test time; the pilot measured no CI saving.
- Aliases: `#<area>/<layer>` maps to `libs/<area>/<layer>/src/index.ts`
  through wildcard entries in `tsconfig.base.json` `paths` (read by Nx) and
  root `package.json` `imports`, so a new library adds no alias lines. The
  `folkstead-source` condition points Vite, Vitest, and drizzle-kit at source;
  Node's default points at `dist/api/libs/...`, which the single `tsc` API
  build emits. Workspace packages were rejected (a build and `package.json`
  per library).
- Library declarations ("Before Slice 11"): each library is a `composite`
  TypeScript project whose `typecheck` emits declarations to
  `dist/out-tsc/<library>`. Importers list it under `references`, so each file
  is checked by one project. `lint` and `typecheck` depend on `^typecheck` and
  take dependency `.d.ts` files (`declarations` in `nx.json`) as inputs;
  `test` and `build` still read source. A new library adds `composite`,
  `outDir`, `references`, the same `typecheck` command, and a reference from
  each importer. Run `pnpm typecheck`, not `tsc -p` on an app, so declarations
  build first. The release does not ship `dist/out-tsc`.
- Files outside libraries emit no declarations, so targets that import them
  list them as inputs: `web` lint and type check take
  `tools/app-version-history.ts`, and `web-e2e` also takes
  `apps/web/vite.config.ts`.
- Each library's `typecheck` runs `tools/check-library-declarations.ts`,
  which checks its declarations without `skipLibCheck`. A package that a
  declaration names but that resolves only through another package must
  become a direct dependency, or apps silently see `any`.
- tsx reads `apps/api/tsconfig.json`, whose `include` must keep `libs/*/api`
  and `libs/*/contracts` so library Nest decorators work in the dev API, demo,
  and browser-suite API.
- ESLint reads each library's and app's files through that project's own
  `tsconfig.json` (`libraryProjects` in `eslint.config.mjs`), which avoids
  linting a file with another library's program and running out of memory.
- Nest wiring: a feature API is a `register(...)` dynamic module that
  provides its own `SessionGuard` and `MembershipGuard`. Libraries take
  `SessionAuth`, `Database`, `MAIL`, and `APP_CONFIG` (with an interface of
  only the fields they read) from `#platform/api`, never the app's types. A
  module that several features share, such as `ChatArrivalsModule`, is one
  static module so Nest keeps one instance. Authentication, mail sending, the
  local inbox, Staff, and the staff schema stay in the app.
- Specs: a library cannot import `apps/api/src/testing` (it would import an
  app), so feature specs use `openFeatureTestApp` from
  `libs/platform/api-testing`, which lint lets only specs import. Migrations
  stay in `apps/api/migrations`; each `*-api:test` target lists them as an
  input. When a feature moves, specs that need the composed app split out into
  whole-app specs, and no test is dropped.

**Contracts (Slice 11, P1–P7).**

- Shared in `libs/contracts`: `community.ts`, `meetup.ts`, `mention.ts`,
  `message-markdown.ts`, and the message model in
  `@folkstead/contracts/chat`, which Direct Messages, Messaging, and
  Discussions read. `sharedThreadSchema` stays there with it (P4): a shared
  library may not reach a feature.

**Journey scope (Slice 12).**

- Only `pull_request` runs are scoped. Each shard writes the Nx graph, runs
  `apps/web-e2e/scope-journeys.ts` on the diff (ignoring Markdown and images
  under `docs/`), and passes `--changed-features` to
  `nx run web-e2e:e2e --shard=N/4`; `run.ts` turns it into `testIgnore`.
  Every shard still runs, the `CI` gate is unchanged, and a failure of the
  graph or the script runs every journey.
- `scopeJourneys` in `apps/web-e2e/journey-scope.ts` returns `all` when a
  changed file is outside any project, in a project without a `feature:<name>`
  tag, in a feature without an entry, or reaches a library of such a feature;
  otherwise the reached features are the changed libraries' and their
  dependents'. It returns `all` for any other event.
- Adding a feature: add `"<feature>": [...]` to `journeysOutsideFeature`,
  keyed by its `feature:<name>` tag, listing the journey files that never
  reach its pages, components, or API routes (`[]` if all do). A run skips
  only journeys listed under every reached feature. `isolation.spec.ts` and
  `first-community.spec.ts` always run.
- Nx hashes `--changed-features`, so a scoped result is cached apart from a
  full run and the merge queue never reuses it.

**Remote cache (Slice 13).**

- Option B: on a `push` to `master`, Hygiene runs
  `tools/merge-queue-verdict.ts`, which sets `queue_verified` only when a
  `merge_group` `ci.yml` run for that SHA has a `CI` job that completed with
  success (the job, not the run, whose release job may still be going). The
  checks job and shards then skip. Any doubt (no queue run, failure, timeout,
  malformed response) runs everything. Only Hygiene has `actions: read`.
- Production release and deploy have explicit `if` status functions; without
  them GitHub adds `success()`, which is false when an upstream job skipped.
- Option A: [`tools/nx-cache-server`](../../tools/nx-cache-server/README.md)
  on Cloud Run (`folkstead-nx-cache`, `us-west1`, authentication required)
  stores each entry once in bucket `folkstead-nx-cache` (deleted after 7
  days). An existing hash returns 409 and is never overwritten; the server's
  account `folkstead-nx-cache-server` can only create and read objects. Cloud
  Run's invoker check is the only authentication. Never use a third-party
  cache server image.
- CI signs in as `folkstead-nx-cache-ci` (invoker on that service only)
  through its own pool `folkstead-ci-cache`, never the deploy pool. The
  provider accepts `ci.yml` from this repository for `pull_request`,
  `merge_group`, and `push` to `master`, and maps `google.subject` to
  `"gh:" + repository_id + ":" + event_name + ":" + run_id + ":" +
  run_attempt`, because the queue's `sub` exceeds Google's 127-byte limit.
  The server image lives in Artifact Registry repository `folkstead-ci`. CI
  reads the repository variables `FOLKSTEAD_NX_CACHE_URL`,
  `FOLKSTEAD_NX_CACHE_WIF_PROVIDER`, and `FOLKSTEAD_NX_CACHE_SERVICE_ACCOUNT`
  (not secrets, not in the `production` environment).
- The auth step is skipped for fork PRs and when `FOLKSTEAD_NX_CACHE_URL` is
  unset, and is `continue-on-error`; Nx treats a cache error as a miss.
  Delete that variable to turn the cache off. Production release builds with
  `--skip-nx-cache` and gets neither the cache variables nor
  `id-token: write`.
- Accepted risk: PR runs write, so someone with push access could store a
  wrong passing result that a later run with the same inputs trusts
  (CVE-2025-36852). Fork PRs never get a token, and releases never use the
  cache.
- Rebuilding and redeploying the server (`tools/nx-cache-server/publish.sh`)
  is an operator step. Nx's bucket plugins (`@nx/gcs-cache` and others) are
  deprecated and do not support Nx 24, and syncing `.nx/cache` to the bucket
  was rejected.

## Not pursued

- Web build caching: the build takes 7 seconds.
- `merge=union` for the planning index: Slice 1 removes the cause.
- Nx Cloud: the free tier's limits are the reason for Slice 13.
- An S3 bucket, or a cache server on the shared VM.
