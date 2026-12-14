# Folkstead on Upshot

**Status:** proposed

Proposed on Dec 14, 2026, after Waypoint became Upshot 2.0 and gained the plan
tools and slice workflow Folkstead built for itself. Nothing in it is
authorized yet. Its PR also gives `upshot-build`'s status and Finish PRs the
same merge exceptions in `AGENTS.md` that `/folkstead-build`'s have, so the
first build of this plan can run under `upshot-build`.

[Planning index](../plans.md) · [Plan status format](plan-status-format.md) ·
[Upshot](https://github.com/octadecimal/upshot)

**Goal** Contributors and agents use Upshot's skills and plan tools directly,
with one set of instructions, so an agent never chooses between a Folkstead
skill and an Upshot skill that do the same thing.

## Why

Folkstead grew its own plan workflow before Upshot had one, and Upshot 2.0 now
ships the same thing:

| Folkstead | Upshot 2.0 | Overlap |
| --- | --- | --- |
| `/folkstead-build` (289 lines) | `upshot-build` | Pick, status PR, slice threads, merge order, Finish PR |
| `$folkstead-work-complete` | `upshot-deliver` | Tested merge and plan reconciliation |
| `tools/plan-status.ts`, `plan-queries.ts`, `check-plan-status.ts`, 517 lines of tests | `upshot plans check \| status \| ready` | Same format, same checks; `upshot plans check` already passes on Folkstead (36 plans, 143 slices) |
| [Plan status format](plan-status-format.md), [plan template](../plan-template.md) | `references/plan-format.md` | Same states, fields, references, summaries, and template |
| `AGENTS.md` rules on the handoff, build pick, status and Finish PRs, slice status | `upshot-plan`, `upshot-build`, `ci-completion.md` | Restated in both |

Agents load both and must reconcile them. The two copies have already drifted
in small ways, such as `dh/` branch prefixes in Folkstead against Upshot's
exact names. The `Parity` field, the one Folkstead-only part of the format, is
declared under `## Slice fields` in [the planning index](../plans.md) (#264).

## Decisions

1. `upshot-build` replaces `folkstead-build`, and `upshot-deliver` replaces
   `folkstead-work-complete`. `folkstead-serve` and `folkstead-stop` stay,
   since they run Folkstead's own preview. The `.claude/skills/` pointers
   change with them (user, Dec 14, 2026).
2. Folkstead's plan tools, their tests, the `pnpm plans:*` scripts, and their
   CI step are replaced by Upshot's pinned command,
   `npx github:octadecimal/upshot#<sha> plans check|status|ready`. The pin is a
   current `main` commit until the user tags `v2.0.0`, then moves to the tag.
   Any Folkstead-only check Upshot lacks is kept, or shown to be covered
   (user, Dec 14, 2026). The move to the tag is replaced by Decision 8.
3. Branch names drop the `dh/` prefix and use Upshot's exact names:
   `plan-<subject>`, `<plan>-<id>`, and `build-<plan>` (user, Dec 14, 2026).
4. `AGENTS.md` defers to Upshot for the plan handoff, the build pick, the
   status and Finish PR merge exceptions, and the slice status format. It keeps
   only what is Folkstead's own: the merge queue, Virtue Crew reference rules,
   product boundaries, engineering principles, previews, and the test password
   (user, Dec 14, 2026).
5. A real slice with merge policy `on green` proves that `upshot-build` works
   with Folkstead's GitHub merge queue. A change Upshot needs is filed as an
   issue on `octadecimal/upshot`, not made from here (user, Dec 14, 2026).
6. `folkstead-work-complete`'s copyable next-thread prompt is dropped, not
   proposed upstream: Upshot's handoff question and build completion already
   route the next step (user, Dec 14, 2026).
7. [Plan status format](plan-status-format.md) becomes `superseded` by
   Upshot's plan format and stays for its history; its unbuilt `show` slice
   becomes `not kept`. `docs/plan-template.md` is deleted, since Upshot's
   template replaces it (user, Dec 14, 2026).
8. The pin is always a full 40-character commit SHA, never a tag, because a
   tag can move (Upshot's Decision 58, confirmed by the user in
   octadecimal/upshot#44). It lives in one place, a `package.json` script
   named `upshot`, which `AGENTS.md` and CI call without repeating the SHA, as
   Upshot's `docs/adopting.md`, "3. The pinned command and CI", describes.
   After the user tags 2.0.0, a one-line change moves the pin to the commit
   the tag points at (Dec 14, 2026).

## Slices

### Slice 1: Upshot plan tools in CI

- **Status:** merged in #267
- **Merge:** after testing

CI's Hygiene job and contributors check plans with Upshot's pinned command,
`npx -y github:octadecimal/upshot#<sha> plans check|status|ready`, pinned to
`octadecimal/upshot` `main` at `fac4c6be`. Folkstead's plan tools, their tests,
and the `pnpm plans:*` scripts are gone; the `tools` Nx project stays. On the
pinned commit, a lone `Parity: m12`, a bad `Merge` value, and the old
`Status: proposed` line each fail with the plan and line, and the runner
fetches the `github:` spec without the HTTPS tarball fallback.

Rules:

- The pin's SHA is written only in `AGENTS.md` and
  `.github/workflows/ci.yml`; every other file says "the pinned command in
  `AGENTS.md`".

### Slice 2: One set of instructions

- **Status:** in progress
- **Depends on:** Slice 1
- **Merge:** on green

Picked for a build by the user on Dec 14, 2026.

**Outcome** Agents in Folkstead read Upshot for the plan workflow and
`AGENTS.md` only for what is Folkstead's own, and the first build under
`upshot-build` merges through Folkstead's merge queue.

Before it starts, the slice confirms that no `/folkstead-build` coordinator
thread is alive, since that run's slices still follow the skill this slice
deletes. If one is, it waits for that run to finish and says so.

The slice covers:

- Delete `.agents/skills/folkstead-build/` and
  `.agents/skills/folkstead-work-complete/`, and their pointers in
  `.claude/skills/` (Decisions 1 and 6). `folkstead-serve` and
  `folkstead-stop` and their pointers stay.
- Rewrite the `AGENTS.md` sections that restate Upshot (Decision 4): the plan
  handoff, the build pick, the status and Finish PR merge exceptions, slice
  status, summaries, "Changes for members", and mockups become one pointer to
  Upshot's `upshot-plan`, `upshot-build`, and `references/plan-format.md`.
  Keep, and state once:
  - the plan commands, as the pinned command from Slice 1;
  - the merge queue: merge with `gh pr merge --squash --auto`, a PR is merged
    only once GitHub reports it merged, never rebase only because the base
    moved, and draft PRs skip the browser journeys;
  - files slices share, which `upshot-build` reads to set a merge order: the
    demo seed, Drizzle migrations (renumber with `pnpm db:renumber` after a
    rebase), shared editors and components;
  - Virtue Crew reference rules, product boundaries, engineering principles,
    previews (`folkstead-serve`, `folkstead-stop`, the feature-worktree
    preview), and the test password.
- Drop every `dh/` branch name (Decision 3) in `AGENTS.md` and any remaining
  skill or doc.
- Mark [Plan status format](plan-status-format.md) `superseded` by a link to
  Upshot's plan format, set its Slice 3 to `not kept`, and delete
  `docs/plan-template.md` (Decision 7). Update the index: the plan's row says
  to read Upshot's plan format for the rules, and the introduction points
  there instead of `AGENTS.md`.
- Merged plans keep their history: past slices that mention
  `/folkstead-build` are not edited.

**Verify** `plans check` passes with the pinned command. No instruction file
mentions `folkstead-build`, `folkstead-work-complete`, `pnpm plans:`, or
`dh/`: `AGENTS.md`, `.agents/`, `.claude/`, `docs/plans.md`, and the docs
directly in `docs/`. Plans are not searched, because they keep their history:
complete and superseded plans, merged slices, and this plan's shared sections
are left as they are. Every link in `AGENTS.md` and `docs/plans.md` resolves.

The merge-queue proof (Decision 5) comes from the first slice of this plan
that `upshot-build` merges with policy `on green`, and Slice 2 is the
recommended one. That build's coordinator queues the PR with
`gh pr merge --squash --auto`, reports it merged only after GitHub does, and
does not rebase it because the base moved. Each step where Upshot's
instructions were silent or wrong for a merge queue becomes an issue on
`octadecimal/upshot`, listed in a comment on that slice's PR and in the
build's run report, which works even for a gap seen after the merge. If every
slice here merges `after testing`, the proof is still owed: the build's
Finish PR leaves this plan `active` and says so, and the next `on green`
slice any `upshot-build` run merges supplies it.

### Slice 3: Pin in one place

- **Status:** in progress
- **Depends on:** Slice 2
- **Merge:** on green

Picked for a build by the user on Dec 14, 2026.

**Outcome** The Upshot pin lives only in a `package.json` script, at a current
`main` commit, and everyone runs the plan tools through it.

The slice covers:

- Add `"upshot": "npx --yes github:octadecimal/upshot#<full sha>"` to
  `package.json` scripts, at the head of `octadecimal/upshot` `main` when the
  slice is built (`4977ddc74dd3d32cdc83183dfe3e95ca057890e0` on Dec 14, 2026,
  with all 21 Upshot 2.0 slices merged), per Decision 8.
- The Hygiene step runs the script before any install, and `AGENTS.md` names
  the script command, such as `npm run upshot -- plans check`, with no SHA in
  either. Slice 1's rule that the SHA lives in `AGENTS.md` and `ci.yml` is
  replaced: the SHA appears only in `package.json`.
- Confirm that the command runs in a fresh checkout before `pnpm install`,
  with the `packageManager` field present, on the CI runner and locally on
  Windows. If `npm run` refuses in this pnpm repository, use `pnpm upshot` and
  name that in `AGENTS.md` instead.

**Verify** Hygiene passes with the script. `plans check`, `plans status`, and
`plans ready --all` run locally through it. A search finds the SHA only in
`package.json`.

### Slice 4: Pin to the 2.0.0 commit

- **Status:** proposed
- **Depends on:** Slice 3
- **Gates:** the user tags 2.0.0 on `octadecimal/upshot`

**Outcome** Folkstead runs the released Upshot plan tools.

The slice replaces the SHA in the `package.json` `upshot` script with the full
commit SHA that the 2.0.0 tag points at (Decision 8), and nothing else. The
pin stays a SHA, not the tag.

**Verify** Hygiene passes at the new pin, and `plans check` passes locally
through the script.

## Considered and set aside

- **Keeping `pnpm plans:*` as aliases for the pinned command.** Set aside in
  Slice 1, then replaced by Decision 8's single `upshot` script, since a
  script runs without installing dependencies.
- **Upshot as a pinned dev dependency.** The lockfile would hold the pin, but
  Hygiene would need a full install to check Markdown.
- **A separate slice for the merge-queue proof.** Any real `on green` slice
  proves it; Slice 2 is docs-only, so a queue problem there costs nothing.

## Risks

- **The pin fetches from GitHub on every Hygiene run.** A GitHub outage fails
  Hygiene, as it would fail checkout. The pin is a commit, so the tool cannot
  change under Folkstead.
- **Slices in flight while Slice 2 lands** may follow `/folkstead-build`.
  Slice 2 waits until no `/folkstead-build` run is alive.
