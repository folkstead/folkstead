---
name: folkstead-build
description: Use when the user runs folkstead-build, with or without a plan name, or asks to find planned Folkstead slices to build or to coordinate delivery of several slices through separate implementation threads.
---

# Build Folkstead plan slices

This thread is the **coordinator**. It runs each slice in its own
implementation thread or, for small slices only contributors see, as a subagent
(step 5), then monitors, unblocks, and sequences them. It never implements slice
code itself. Its own docs PRs (the status PR and the Finish PR) use the branch
`dh/build-<plan>`, or `dh/build-batch` across several plans. Use `upshot:upshot-start` throughout.

Name the coordinator thread with `t3_thread_update` (`action: "rename"`), using
the plan's `#` heading as written. Skip this when the T3 thread tools are
unavailable.

- With a plan name, rename it to `Build: <plan title>` before anything else.
- Without one, rename it to `Build: choosing slices` first. Once the user picks
  the batch, rename it again: `Build: <plan title>` when every slice comes from
  one plan, or `Build: batch` when they span several.

## 1. Choose the slices

Read `AGENTS.md` and `docs/plans.md`. Run `plans ready --all` and
`plans status --json` (with a plan name, `plans status <plan> --json`) with
the pinned command in `AGENTS.md`.
Sort the open slices into three groups:

- **Ready:** authorized, no gates, every dependency merged.
- **Waiting on the user:** authorized but held by a gate the user can clear,
  such as a mockup review or a decision.
- **Candidates:** proposed, with every `Slice` and linked dependency merged and
  no gates, so only the user's approval is missing. A free-text dependency is
  unresolved until the user confirms it.

**Without a plan name**, cover every plan. Recommend one batch: the ready slices
plus the candidates worth doing next, chosen so their files do not overlap
(slices in different feature areas rarely do) and preferring slices that
unblock others or close [parity](../../../docs/plans/virtue-crew-parity.md)
rows. Show the three groups briefly, then the recommended batch with each
slice's outcome and why, and the merge order from step 4 when the slices
share hotspots. Number every slice you list and show its reference
beside it, such as `1. chat-follow-ups/3: Profile photos`. Stop and wait for the
user to pick, by number or by reference. Repeat the references you understood
before launching anything ("Building `chat-follow-ups/3` and
`chat-follow-ups/2`"). Their pick is the authorization for those slices, with
no separate authorization PR; the status PR in step 2 records it.

**With a plan name**, do the same for that plan only.

**With slices named**, skip the recommendation and build them. Arguments and
replies may mix references (`chat-follow-ups/3`) with numbers, such as
`/folkstead-build 1 2 chat-follow-ups/12`. Numbers mean positions in the latest
menu shown in this thread. Without one, ask for references instead of guessing.
Refuse a slice that has merged, is gated, or has unmerged dependencies, and say
why.

**Handed off from a `Plan:` thread**, the launch message carries the user's
pick by reference, with each slice's `Merge` policy and the deployment limit.
That pick is the authorization: skip the menu, repeat the references, and go
straight to step 2. A pick sent to a running build is added as step 6
describes.

## 2. Establish scope and authority

Read each chosen slice's section and only its explicit dependencies. Then write
down the following in the thread:

- **Slices:** for each, the user-visible outcome, its confirmed decisions, and its
  prerequisites. Use the user's slicing if they gave one; otherwise use the plan's
  delivery order. Keep each slice to one independently reviewable PR.
- **Authority:** implementation is authorized only when the user's message
  approves these slices or their `- **Status:**` items say `authorized on <date>`.
  Proposed plans, open decisions, and a bare invocation are not authorization.
  If authorization is missing, stop and ask.
- **Merge:** each slice's policy is `on green` or `after testing`. Use a
  slice's existing `- **Merge:**` item, or the policy the user grants for it in
  this request; otherwise it is `after testing`, the repository default, where
  merging needs the user's hands-on testing and explicit approval of the tested
  revision. Never infer `on green` from green CI. Deployment stays unauthorized
  unless the user says otherwise.
- **Open details:** settle any the plan leaves to the implementation plan in the
  slice thread, and record them there. Escalate only product, security, or
  privacy decisions the plan does not cover.

**Mark the slices in progress.** Before launching any slice thread, open one
docs-only PR that sets each chosen slice's `- **Status:**` item to
`in progress`, adds or updates its `- **Merge:**` item with the policy from
above, records the user's pick in the paragraph after its field list (for
example "Authorized by the user on Dec 13, 2026, at build start"), and changes
nothing else. Then `plans status` on `master` shows every
thread what is being built. The user's pick approves merging this PR: add it to
the merge queue (`gh pr merge --squash --auto`) once its checks pass. Launch the
slice threads only after it merges, so each slice branch starts from the
`in progress` line it later sets to `merged in #N`. If a slice is dropped
later, set it back in the Finish PR.

## 3. Find existing work

Before launching anything, check for threads, branches, and PRs already working
on a slice (`t3_thread_list`, `gh pr list`, `git branch -r`). Read the existing
thread and take it over by sending it any missing instructions. Never start a
duplicate.

## 4. Plan the order

Start slices with no unmerged prerequisites in parallel. Start a dependent
slice only after its prerequisites have merged and the merge SHA is on a freshly
fetched `origin/master`.

Name the conflict hotspots that parallel slices share, such as contract unions,
shared editors, components, the demo seed, and Drizzle migrations. Migrations
always collide but are mechanical; the shared code is where behavior gets lost.

When slices in the batch share hotspots beyond migrations, set a **merge order**
and enforce it:

1. **Foundations first.** A slice whose components or data others build on
   merges first, so later slices reuse it instead of each making their own.
2. **Then the smallest or least shared**, so each rebase stays small.
3. **Hold back heavy overlap.** If two slices would rewrite the same component,
   rather than both add to it, start the later one, or pause that part of it,
   only after the earlier one merges.
4. **Slices without shared hotspots** merge whenever they are ready.
5. **An investigation merges when it is ready.** A slice whose cause is still
   unknown, such as a flaky-test fix, never holds the others back, even when
   the plan puts it first. Another slice waits for it only if it fails on what
   that slice fixes.

Show the order with its reasons when you recommend the batch, and tell each
thread its place: which slices it waits for, and what it must reuse from them.
Ask the user to test and approve slices in this order. If a later slice is
green first, report that it is waiting instead of asking for testing early.
The user may override the order.

**Rebase only when needed.** Every rebase reruns CI, and the merge queue
already tests each PR against the latest `master`, so a slice never rebases just
because a slice ahead of it merged. It rebases only when GitHub reports a
conflict with `master`, as a clashing migration number does, or when it must
adopt code from a slice ahead of it. Do it once, when the slices ahead have
merged, in the same push that marks the PR ready. Resolve conflicts by keeping
both sides' behavior. A slice whose PR is already ready and conflict-free enters
the merge queue in its turn without rebasing. A rebased slice must regenerate its migration with drizzle-kit so the
numbering and snapshot are correct, and never hand-edit a snapshot: after
resolving `schema.ts`, run `pnpm db:renumber` (see the
[CI plan](../../../docs/plans/ci-and-monorepo-structure.md), Slice 2). Then it
reruns the local checks and the affected features' journeys and pushes; CI runs
the full journey suite.

## 5. Launch each slice

Choose how each slice runs:

- **A thread** for a slice members will see, or one that needs a preview, the
  user's testing, or a back-and-forth with the user.
- **A subagent** for a small slice only contributors see, such as a refactor, a
  style move, a docs or tooling change, or a test fix, whose policy is
  `on green`. Start it with the Agent tool, `isolation: "worktree"`, and the
  same prompt as a thread; it must create its branch `dh/<plan>-<id>` from a
  freshly fetched `origin/master`. Subagents get no PR events, so the
  coordinator watches the PR and queues it once its checks pass.

Without the T3 thread tools, run every slice as a subagent, or one after
another in this session when subagents are unavailable too, and tell the user
which.

For a thread, use `t3_thread_launch` with `title` `<plan title> · <slice heading>`, both as
written in the plan (for example `Meetup follow-ups · Slice 3: Decline reason`),
and `workspaceStrategy` `{type: "worktree", baseRef: "origin/master",
startFromOrigin: true, branch: "dh/<plan>-<id>"}`, such as
`dh/chat-follow-ups-3`. Each prompt must stand alone, because the thread starts
without this conversation. Open it with the slice's reference and ask for a
`Slice: <ref>` line in the PR body. Include:

1. The authority from step 2, stated exactly, with the slice's `Merge` policy
   and the deployment limit. When the slice has a "Changes for members"
   paragraph, the PR states it at the top and the merge report repeats it.
   Approved mockups are in `docs/plans/mockups/<plan>/`, linked from the slice.
2. Instructions to use `upshot:upshot-start` and the Upshot workflow, with
   shared workers under the model-routing policy and TDD.
3. The documents to read and the slice's confirmed decisions, quoted or
   precisely referenced, plus explicit out-of-scope items, including the other
   slices.
4. Instructions to keep the slice's implementation plan and Virtue Crew
   reference findings in the PR body, and to change only its own slice section
   in the plan (never the plan's `**Status:**` line or shared sections): set its
   `- **Status:**` item to `merged in #N` with its own PR number, and in the
   push that marks the PR ready replace the section's text with its summary as
   the [plan status format](../../../docs/plans/plan-status-format.md#slice-7-slices-summarize-themselves)
   describes, listing under "Promote" in the PR body any rule for the whole
   plan or beyond. Also to run `plans check` with the pinned command in `AGENTS.md` and update any affected
   Virtue Crew parity row.
   `docs/plans.md` carries no status; a slice edits it only to add a plan.
5. Engineering constraints: community scoping, strict TypeScript with no `any`,
   casts, non-null assertions, or suppressions, and reuse of existing patterns.
6. The tests the slice needs: contracts and validation, API authorization and
   community isolation, web components, and a Playwright journey through the
   slice's user-visible outcome.
7. The draft PR rule from `AGENTS.md`. Open a draft PR at the first meaningful
   commit, with `Slice: <ref>` in its body and the slice's Status item set to
   `merged in #N` for that PR. Push at task boundaries only, after lint, type
   checks, and the touched unit tests pass. Treat CI failures on the draft as
   information to fix in the next task. Before marking the PR ready, run lint,
   type checks, unit tests, the build, and the affected features' journeys;
   CI runs the full journey suite. Use Conventional Commits with no AI
   attribution.
8. The merge-coordination rule from step 4, and an instruction to repair ordinary
   CI failures without asking.
9. The ending: with merge on green, queue with `gh pr merge --squash --auto`,
   watch until merged, and end with `MERGED <PR URL> <merge SHA>`. Without merge
   on green, end at a green PR with the preview and test checklist required by
   `AGENTS.md`, and stop for the user's testing.
10. The coordinator's thread ID (`currentThreadId` from `t3_thread_list`), with
    an instruction to `t3_thread_send` it the PR URL when the draft opens and a
    message on merge, a blocker, or a handoff for testing.

## 6. Monitor and sequence

Slices take hours, so rely on the slice threads' messages and on PR watches.
Don't use sleep loops or repeated short `t3_thread_wait` calls. Treat a thread's
report as evidence to check, not proof.

After each merge:

1. Fetch `origin/master` and confirm the merge SHA is on it.
2. Tell the next slices in the merge order that their turn has come. Each
   rebases only if the step 4 rule calls for it, then marks its PR ready or
   enters the merge queue. Bring the next green slice to the user for testing.
3. Launch any slice whose prerequisites have now all merged, based on that fresh
   `origin/master`.

When a thread asks a question, answer it from the plan and the confirmed
decisions. Stop and ask the user only for one of these blockers:

- a product decision the plan does not cover
- a security or privacy tradeoff
- CI failing for reasons outside the slice, on a PR marked ready. Failures on
  draft PRs belong to their slice thread.
- missing authority

**Adding slices to a running build.** When the user brings in more slices
mid-run, often from a separate `Plan:` thread whose plan PR has merged, treat it
as a new pick and repeat the steps for those slices only:

1. Resolve their references on a freshly fetched `origin/master`, and confirm
   the plan PR that added them has merged.
2. Record the authority and merge policy the user gave for them (step 2).
3. Merge the status-only PR marking them `in progress` (step 2).
4. Fit them into the merge order with reasons (step 4), including overlap with
   slices from other plans. Restate the full order.
5. Tell every running thread whose order or shared code changed.
6. Launch them (step 5), or record when each will launch if it waits on
   another slice.

If this run started before a step existed in this skill, apply the current
skill to the added slices.

## 7. Finish

Once every slice has merged, or reached its authorized stopping point, open one
docs-only PR per plan touched, once no other open PR touches that plan, and only
if it has something to change:

- check that each merged slice summarized itself, as the
  [plan status format](../../../docs/plans/plan-status-format.md#slice-7-slices-summarize-themselves)
  describes, and summarize any that did not;
- move the rules the slice PRs flagged under "Promote" to the plan's Decisions
  section or the engineering principles;
- update the plan's own `**Status:**` line if the plan as a whole changed state
  (for example to `complete`);
- set any slice still marked `in progress` but no longer being built back to
  its earlier state, with a sentence on why.

The Finish PR merges once its checks pass, under the `AGENTS.md` exception,
as long as it does nothing but the steps above. If it records a decision the
user has not confirmed, it needs their approval like any other PR.

Then report:

- each slice's thread link, PR URL, and merge SHA, or its current state;
- the plan decisions made along the way and where they are recorded;
- each merged slice's "Changes for members", if it had any;
- any follow-ups, kept as proposed unless the user approved them.

If the user named a thread to notify when the run finishes, `t3_thread_send` it
the same report. The receiver checks the merges on `master` before acting on
it. Don't poll for, or launch, a next run unless the user authorized it.
Once the Finish PR has merged and the report is sent, settle this coordinator
thread with `t3_thread_organize` in T3 Code.
