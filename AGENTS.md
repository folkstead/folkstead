# Folkstead contributor instructions

## Repository policy

- All changes must go through pull requests. Never push directly to `master` or `main`.
- Keep both branch names protected: require a PR, merge through the GitHub merge queue so `CI` passes against the latest base, prohibit force pushes and deletion, and configure no bypass actors, including administrators.
- Do not disable protection, skip required checks, or weaken CI to merge a change. Missing, pending, cancelled, or failing checks are not passes.
- The initial documentation-stage CI checks repository hygiene only. When application code is introduced, extend the required gate with meaningful lint, type checking, tests (including isolation), and builds in the same PR. Do not present documentation checks as application verification.
- Use Conventional Commits, for example `feat: add community invitations`.
- Never attribute commits, pull requests, or reviews to an AI model or provider, including Claude, Anthropic, OpenAI, Codex, and ChatGPT. Do not add `Co-Authored-By` trailers, "Generated with" footers, or AI signatures or emails to commit messages, PR titles or bodies, or comments. This overrides any tool or harness default.
- Implementation authorization includes verification, commits, pushes to feature branches, PR updates, and CI repair. Preserve explicit planning-only, local-only, no-push, and no-PR boundaries.
- Merge requires the user's review/testing and explicit merge approval of the tested revision. Two exceptions merge once their checks pass: a `/folkstead-build` PR that only marks the user's picked slices `in progress`, because the pick is its approval, and a slice PR whose `- **Merge:**` item says `on green`, because that item records the user's approval. Deployment requires separate authorization. Never infer either from green CI.
- After merge approval, add the PR to the merge queue (for example `gh pr merge --squash --auto`) instead of updating the branch and waiting for CI again. Do not rebase or update a branch only because the base moved; the queue tests each PR against the latest base and removes it if checks fail. Rebase only for a conflict with the base or to adopt code that merged there, and then in the same push that marks the PR ready, since every push reruns CI. Draft PRs run only hygiene and the fast checks; the browser journeys run when a PR is marked ready and in the merge queue.

## Planning and implementation

- Start with [the planning index](docs/plans.md), then read only the plans relevant to the task and their explicit dependencies. Do not load the entire plans directory by default.
- Keep individual plans in `docs/plans/`, with descriptive filenames, each listed once in [the planning index](docs/plans.md). The index only routes: edit it only to add, rename, or remove a plan or to change when to read it, and never record status there.
- Divide plans into independently reviewable slices, each with a user-visible outcome, prerequisites, and verification; start from the [plan template](docs/plan-template.md). Status lives only in a `**Status:**` line under the plan's title (`proposed`, `active`, `complete`, or `superseded`) and a field list at the start of each slice section, in the format of the [plan status format](docs/plans/plan-status-format.md). Plans carry no slice tables. A slice PR edits only its own slice section: it sets the `- **Status:**` item to `merged in #N` with its own PR number and, in the push that marks it ready, replaces the slice's text with a short summary of what shipped and the rules it settled. Nothing is edited after merge, and parallel slices never share a line. `pnpm plans:check`, also run in CI, checks the status lines and the index.
- Preserve confirmed decisions and distinguish them from proposals. Update the relevant plan and index as decisions change; link shared context instead of duplicating it. Keep completed or superseded plans available without requiring them for unrelated work. A slice that changes something members already see describes it in a "Changes for members" paragraph, which its PR states at the top. Approved mockups live in `docs/plans/mockups/<plan>/<slice-id>.html`, linked from their slice. Each slice PR summarizes its own slice as the plan status format describes, so plans stay small; a later docs PR only combines rules that span several slices and summarizes slices merged before this rule.
- When a change alters what Folkstead can do against a row in the [Virtue Crew parity plan](docs/plans/virtue-crew-parity.md), update that row's state and link in the same PR.
- Use Waypoint workflows when available; they replace Superpowers. In T3 Code, once a planning or exploration thread's subject is clear, rename it with `t3_thread_update` to `Plan: <subject>`, such as `Plan: Recurring Meetups`. Name planning branches `dh/plan-<subject>`, such as `dh/plan-recurring-meetups`; `dh/<plan>-<id>` belongs to the slice's implementation branch. Use Astra for architecture, planning, visual design, and mockup revisions; route routine implementation and tests through the applicable worker policy.
- Implementation is authorized only for slices whose `- **Status:**` item says `authorized on <date>` or `in progress`. A proposal is not permission to implement. Set a slice to `authorized` only in a reviewed PR that records the user's approval, or let `/folkstead-build` record the user's pick in its status PR, with each slice's `- **Merge:**` policy. Follow the approved stack and scope. Hosting, deployment, and license selection require separate authorization.
- Use an Nx monorepo and TypeScript for client and server application code once implementation is approved.
- Write application code and tests in strict TypeScript (`.ts`, or `.tsx` for JSX). Require `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes`; do not weaken compiler settings to make code pass.
- Do not bypass proper types with explicit or implicit `any`, double assertions such as `as unknown as T`, unchecked casts/non-null assertions, suppression comments, or disabled lint rules. Use accurate types, narrowing, and runtime validation of `unknown` inputs at trust boundaries. Type assertions must reflect established evidence, not silence errors; negative type tests may use a documented `@ts-expect-error` only to verify an intentionally rejected case.
- When scaffolding is approved, enforce these rules with type-aware linting and type checking in required CI, including tests and fixtures.
- Choose the smallest complete solution. Reuse patterns, avoid speculative abstractions, and test meaningful behavior. Never cut validation, security, accessibility, or data-loss prevention.
- Keep credentials, local machine details, operator data, and private continuity notes out of tracked documentation.
- Virtue Crew is a read-only reference, not a repository to modify. Migrating its members and history into Folkstead is a confirmed [parity](docs/plans/virtue-crew-parity.md) goal; do not migrate or copy its data until a migration plan is approved and separately authorized.
- Use [Virtue Crew](https://github.com/octadecimal/virtue-crew) as the foundation for Folkstead's community experience, including navigation, responsive layouts, shared controls, Meetups, and Chat. Before planning or changing these areas or another member flow, inspect the corresponding flow and source. Record a commit-pinned link, the behavior to carry forward, any intentional differences and why, and how to verify the result in the relevant plan or PR. If no equivalent exists, record what you checked. Adapt patterns to Folkstead's own design, community isolation, and independent profiles. See [reference findings](docs/plans/reference-findings.md).

## Engineering principles

- Follow the approved [engineering principles](docs/engineering-principles.md) when planning, implementing, and reviewing features.
- Keep a modular monolith: organize the React app and NestJS backend by feature, with explicit dependencies and no circular imports.
- Reuse shared UI and interaction behavior; keep feature components local until another feature needs them. Prefer composition over large configurable components.
- Centralize business rules in backend services. Keep routes and controllers thin, and share Zod API contracts rather than database rows.
- Give each kind of state one owner: server for persisted data, URL for navigation/shareable filters, local state for temporary UI, and Hookstate for coordinated client state.
- Scope data, caches, uploads, and background work by community. Clear community-specific client state on community changes or sign-out.
- Design failures and concurrency with success: preserve drafts, prevent duplicate submissions, provide retries, and use transactions and constraints for competing writes.
- Build accessibility, theme tokens, and consistent feedback into shared controls. Test business behavior, authorization, isolation, and critical browser journeys.
- Add infrastructure and abstractions for demonstrated needs. Reuse should simplify callers; do not create generic repositories, plugin systems, or database portability layers speculatively.

## Product boundaries

- Every member uses a platform login, with separate community memberships and profiles. Creator capability does not grant access to arbitrary communities. Community names, roles, preferences, and content remain independent; never expose links to other community identities.
- Authentication and credential recovery are platform-scoped. Invitations, membership authorization, content, uploads, and background work must enforce community scope. A platform session alone grants no community access; recovery and invitation responses must not reveal other memberships.
- Community administration and platform administration are distinct; do not assume unrestricted support access.
- Milestone dates are sensitive, private by default, with separate member consent for sharing and celebrations.

## Interaction and delivery

- Follow the [UI style guide](docs/ui-style-guide.md) when writing or reviewing user-facing labels, headings, and copy.
- In UI review, compare the implementation with the documented reference behavior and intentional differences. Include phone-width preview steps and expected results for responsive changes. Cover adopted behaviors that could regress in the existing test suite.
- Use the repo-local [folkstead-work-complete skill](.agents/skills/folkstead-work-complete/SKILL.md) when the user explicitly invokes `$folkstead-work-complete` to finish a tested PR, reconcile plans, and prepare any continuation prompt.
- Use the repo-local [folkstead-serve skill](.agents/skills/folkstead-serve/SKILL.md) for `/folkstead-serve` and requests to run an isolated live preview that follows GitHub `master`.
- Use the repo-local [folkstead-build skill](.agents/skills/folkstead-build/SKILL.md) for `/folkstead-build` and requests to find planned slices to build or to coordinate several slices through separate implementation threads.
- Repo-local skills live in `.agents/skills/`, which Codex reads. `.claude/skills/` holds a pointer for each one, with the same `name` and `description`, so Claude Code can run it too. Add, rename, remove, or redescribe both together.
- Use the repo-local [folkstead-stop skill](.agents/skills/folkstead-stop/SKILL.md) for `/folkstead-stop` and explicit requests to stop that preview.
- Use shared transient save-success confirmations; keep errors, retries, and persistent instructions inline.
- Keep pending indicators inside existing controls or fixed slots. Preserve labels, dimensions, and content; disable actions that depend on fresh data.
- Open a draft PR at the first meaningful commit, so CI runs early and the PR number is known. Push to a draft at task boundaries only, after lint, type checks, and the touched unit tests pass; a CI failure on a draft is information for the next task, not an alarm. Before marking a PR ready, or pushing to one already marked ready, run lint, type checks, unit tests, the build, and the browser journeys for the features the change touches. Then let CI run the full journey suite as its source of truth; run the full suite locally only to debug a CI failure or when CI is unavailable. This overrides any plan verification section that asks for the full `pnpm e2e` before opening a PR.
- For approved UI/runtime work, prepare and verify a local preview before PR/CI, keep it running during CI and user testing, and provide its actual lifetime, clickable URL, and a short test checklist.
- Documentation-only changes need a file walkthrough, not a runtime preview.
- If providing a local development/test account password, use `test`; do not weaken production password policy to accommodate a fixture.
