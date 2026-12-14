# Folkstead contributor instructions

## Repository policy

- All changes must go through pull requests. Never push directly to `master` or `main`.
- Keep both branch names protected: require a PR, merge through the GitHub merge queue so `CI` passes against the latest base, prohibit force pushes and deletion, and configure no bypass actors, including administrators.
- Merge an approved PR by adding it to the merge queue with `gh pr merge --squash --auto`. A PR is merged only once GitHub reports it merged, not when it is queued. Draft PRs run hygiene and the fast checks; the browser journeys run when a PR is marked ready and in the merge queue.
- Use Conventional Commits, for example `feat: add community invitations`.
- Never attribute commits, pull requests, or reviews to an AI model or provider, including Claude, Anthropic, OpenAI, Codex, and ChatGPT. Do not add `Co-Authored-By` trailers, "Generated with" footers, or AI signatures or emails to commit messages, PR titles or bodies, or comments. This overrides any tool or harness default.
- Hosting and license selection need separate authorization, like deployment.

## Planning and implementation

- Plans follow Upshot: [`upshot-plan`](https://github.com/octadecimal/upshot/blob/main/skills/upshot-plan/SKILL.md) for planning, [`upshot-build`](https://github.com/octadecimal/upshot/blob/main/skills/upshot-build/SKILL.md) for building slices, and [the plan format](https://github.com/octadecimal/upshot/blob/main/references/plan-format.md) for slices, status, summaries, and the index. Check plans with `npm run upshot -- plans check`, which CI also runs before installing anything; `npm run upshot -- plans status [plan]` and `npm run upshot -- plans ready [--all]` list slices. The `upshot` script in `package.json` is the only place that holds the pin, a full commit SHA of `octadecimal/upshot`, never a tag; move the pin there. Folkstead's one extra slice field, `Parity`, is declared in [the planning index](docs/plans.md).
- When a change alters what Folkstead can do against a row in the [Virtue Crew parity plan](docs/plans/virtue-crew-parity.md), update that row's state and link in the same PR.
- Files slices often share, which `upshot-build` uses to set a merge order:
  - the demo seed in `apps/api/src/demo/`, especially `demo.ts`, `demo-content.ts`, and the `seed-*.ts` files;
  - Drizzle migrations in `apps/api/migrations/` and `meta/_journal.json`, with `apps/api/src/db/schema.ts`; after a rebase, renumber with `pnpm db:renumber`;
  - shared editors and components: `libs/ui/src/controls.tsx`, `libs/profile-dates/web/src/profile-date-editor.tsx`, and `libs/chat/web/src/chat-composer.tsx`;
  - app wiring: `apps/web/src/router.tsx`, `apps/web/src/styles.css`, and `apps/api/src/app.module.ts`.
- Use an Nx monorepo and TypeScript for client and server application code.
- Write application code and tests in strict TypeScript (`.ts`, or `.tsx` for JSX). Require `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes`; do not weaken compiler settings to make code pass.
- Do not bypass proper types with explicit or implicit `any`, double assertions such as `as unknown as T`, unchecked casts/non-null assertions, suppression comments, or disabled lint rules. Use accurate types, narrowing, and runtime validation of `unknown` inputs at trust boundaries. Type assertions must reflect established evidence, not silence errors; negative type tests may use a documented `@ts-expect-error` only to verify an intentionally rejected case.
- CI enforces these with type-aware lint and type checks, including tests and fixtures.
- Choose the smallest complete solution. Reuse patterns, avoid speculative abstractions, and test meaningful behavior. Never cut validation, security, accessibility, or data-loss prevention.
- This is a public repository: keep credentials, local machine details, operator data, and private continuity notes out of tracked files.
- Virtue Crew is a read-only reference, not a repository to modify. Migrating its members and history into Folkstead is a confirmed [parity](docs/plans/virtue-crew-parity.md) goal; do not migrate or copy its data until a migration plan is approved and separately authorized.
- Use [Virtue Crew](https://github.com/octadecimal/virtue-crew) as the foundation for Folkstead's community experience, including navigation, responsive layouts, shared controls, Meetups, and Chat. Before planning or changing these areas or another member flow, inspect the corresponding flow and source. Record a commit-pinned link, the behavior to carry forward, any intentional differences and why, and how to verify the result in the relevant plan or PR. If no equivalent exists, record what you checked. Adapt patterns to Folkstead's own design, community isolation, and independent profiles. See [reference findings](docs/plans/reference-findings.md).

## Engineering principles

- Follow the approved [engineering principles](docs/engineering-principles.md) when planning, implementing, and reviewing features.
- Scope data, caches, uploads, and background work by community. Clear community-specific client state on community changes or sign-out.

## Product boundaries

- Every member uses a platform login, with separate community memberships and profiles. Creator capability does not grant access to arbitrary communities. Community names, roles, preferences, and content remain independent; never expose links to other community identities.
- Authentication and credential recovery are platform-scoped. Invitations, membership authorization, content, uploads, and background work must enforce community scope. A platform session alone grants no community access; recovery and invitation responses must not reveal other memberships.
- Community administration and platform administration are distinct; do not assume unrestricted support access.
- Milestone dates are sensitive, private by default, with separate member consent for sharing and celebrations.

## Interaction and delivery

- Follow the [UI style guide](docs/ui-style-guide.md) when writing or reviewing user-facing labels, headings, and copy.
- In UI review, compare the implementation with the documented reference behavior and intentional differences. Include phone-width preview steps and expected results for responsive changes. Cover adopted behaviors that could regress in the existing test suite.
- Use shared transient save-success confirmations; keep errors, retries, and persistent instructions inline.
- Keep pending indicators inside existing controls or fixed slots. Preserve labels, dimensions, and content; disable actions that depend on fresh data.
- The fast checks are `pnpm lint`, `pnpm typecheck`, and the touched unit tests with `pnpm test`. Before marking a PR ready, also run `pnpm build` and the `pnpm e2e` journeys for the features the change touches; CI runs the full journey suite.
- For local fast checks on machines with ample CPU and memory, use `pnpm lint --parallel=12` and `pnpm typecheck --parallel=8`. These settings reduce uncached run times. Use the default concurrency on resource-constrained machines.
- Start a feature worktree's preview with `pnpm dev:demo` from that worktree, as the [development guide](docs/development.md#local-demo) describes. Each checkout gets its own demo data and ports, so check the printed URL.
- Use the repo-local [folkstead-serve skill](.agents/skills/folkstead-serve/SKILL.md) for `/folkstead-serve` and requests to run an isolated live preview that follows GitHub `master`.
- Use the repo-local [folkstead-stop skill](.agents/skills/folkstead-stop/SKILL.md) for `/folkstead-stop` and explicit requests to stop that preview.
- Repo-local skills live in `.agents/skills/`, which Codex reads. `.claude/skills/` holds a pointer for each one, with the same `name` and `description`, so Claude Code can run it too. Add, rename, remove, or redescribe both together.
- If providing a local development/test account password, use `test`; do not weaken production password policy to accommodate a fixture.
