---
name: folkstead-implement-plan-slices
description: Use when the user runs folkstead-implement-plan-slices or asks to coordinate delivery of several slices of a Folkstead plan through separate implementation threads.
---

# Implement Folkstead plan slices

This thread is the **coordinator**. It launches one implementation thread per
slice, then monitors, unblocks, and sequences them. It never implements slice
code itself. Use `waypoint:using-waypoint` throughout.

## 1. Establish scope and authority

Read `AGENTS.md`, `docs/plans.md`, the named plan section, and only its explicit
dependencies. Run `pnpm plans:ready --all` to see which of the plan's
authorized slices can start now and what the rest wait on, and `pnpm
plans:status <plan>` for every slice's state. Then write down the following in
the thread:

- **Slices:** for each, the user-visible outcome, its confirmed decisions, and its
  prerequisites. Use the user's slicing if they gave one; otherwise use the plan's
  delivery order. Keep each slice to one independently reviewable PR.
- **Authority:** implementation is authorized only when the user's message
  approves these slices or their Status lines say `authorized on <date>`. Proposed plans, open decisions, and a bare
  invocation are not authorization. If authorization is missing, stop and ask.
- **Merge:** the repository default is that merging needs the user's hands-on
  testing and explicit approval of the tested revision. Pass **merge on green**
  to slice threads only when the user grants it for these slices in this request
  or in the slice's existing thread. Never infer it from green CI. Deployment
  stays unauthorized unless the user says otherwise.
- **Open details:** settle any the plan leaves to the implementation plan in the
  slice thread, and record them there. Escalate only product, security, or
  privacy decisions the plan does not cover.

## 2. Find existing work

Before launching anything, check for threads, branches, and PRs already working
on a slice (`t3_thread_list`, `gh pr list`, `git branch -r`). Read the existing
thread and take it over by sending it any missing instructions. Never start a
duplicate.

## 3. Plan the order

Start slices with no unmerged prerequisites in parallel. Start a dependent
slice only after its prerequisites have merged and the merge SHA is on a freshly
fetched `origin/master`.

Name the conflict hotspots that parallel slices share, such as contract unions,
shared editors, and Drizzle migrations. Tell each thread that **whichever merges
second** must rebase onto the new `origin/master` and resolve conflicts by keeping
both sides' behavior. It must regenerate its migration with drizzle-kit so the
numbering and snapshot are correct, and never hand-edit a snapshot: after
resolving `schema.ts`, run `pnpm db:renumber` (see the
[CI plan](../../../docs/plans/ci-and-monorepo-structure.md), Slice 2). Then it
reruns the full checks and pushes.

## 4. Launch each slice thread

Use `t3_thread_launch` with `workspaceStrategy` `{type: "worktree", baseRef:
"origin/master", startFromOrigin: true, branch: "dh/<slice-name>"}`. Each prompt
must stand alone, because the thread starts without this conversation. Include:

1. The authority from step 1, stated exactly, with the merge and deployment
   limits.
2. Instructions to use `waypoint:using-waypoint` and the Waypoint workflow, with
   shared workers under the model-routing policy and TDD.
3. The documents to read and the slice's confirmed decisions, quoted or
   precisely referenced, plus explicit out-of-scope items, including the other
   slices.
4. Instructions to write the slice's implementation plan into the relevant plan
   with Virtue Crew reference findings per `AGENTS.md`, to set only its own
   slice's Status line to `merged in #N` with its own PR number (never the
   plan's Status line), to run `pnpm plans:check`, and to update any affected
   Virtue Crew parity row.
   `docs/plans.md` carries no status; a slice edits it only to add a plan.
5. Engineering constraints: community scoping, strict TypeScript with no `any`,
   casts, non-null assertions, or suppressions, and reuse of existing patterns.
6. The tests the slice needs: contracts and validation, API authorization and
   community isolation, web components, and a Playwright journey through the
   slice's user-visible outcome.
7. Instructions to run lint, typecheck, unit tests, builds, and the full e2e suite
   locally before pushing, and to use Conventional Commits with no AI
   attribution.
8. The merge-coordination rule from step 3, and an instruction to repair ordinary
   CI failures without asking.
9. The ending: with merge on green, queue with `gh pr merge --squash --auto`,
   watch until merged, and end with `MERGED <PR URL> <merge SHA>`. Without merge
   on green, end at a green PR with the preview and test checklist required by
   `AGENTS.md`, and stop for the user's testing.
10. The coordinator's thread ID (`currentThreadId` from `t3_thread_list`), with
    an instruction to `t3_thread_send` it the PR URL when the PR opens and a
    message on merge, a blocker, or a handoff for testing.

## 5. Monitor and sequence

Slices take hours, so rely on the slice threads' messages and on PR watches.
Don't use sleep loops or repeated short `t3_thread_wait` calls. Treat a thread's
report as evidence to check, not proof.

After each merge:

1. Fetch `origin/master` and confirm the merge SHA is on it.
2. Tell any still-open parallel slice to rebase under the step 3 rule.
3. Launch any slice whose prerequisites have now all merged, based on that fresh
   `origin/master`.

When a thread asks a question, answer it from the plan and the confirmed
decisions. Stop and ask the user only for one of these blockers:

- a product decision the plan does not cover
- a security or privacy tradeoff
- CI failing for reasons outside the slice
- missing authority

## 6. Finish

Once every slice has merged, or reached its authorized stopping point, update
the plan's own Status line if the plan as a whole changed state (for example to
`complete`), in one docs-only PR. Then report:

- each slice's thread link, PR URL, and merge SHA, or its current state;
- the plan decisions made along the way and where they are recorded;
- any follow-ups, kept as proposed unless the user approved them.

If T3 thread tools are unavailable, say so and ask how to proceed. Don't fall
back to implementing slices in the coordinator thread.
