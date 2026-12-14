---
name: folkstead-work-complete
description: Use when the user explicitly runs folkstead-work-complete to finish a tested Folkstead pull request, reconcile relevant plans, and hand off the next agreed task.
---

# Complete Folkstead work

An explicit `$folkstead-work-complete` invocation is the user's report that they tested the
revision handed to them and approve its merge. Apply it only to the one Folkstead
PR and tested revision identified by their message or the thread's testing handoff.
Reading this skill, unrelated praise, or a CI notification does not supply approval.
If the PR or tested revision is ambiguous, ask only for the missing fact.

1. Read `AGENTS.md`, then `docs/plans.md` and the relevant plans and dependencies.
   Reconcile live GitHub and workspace state against the testing handoff. Say in
   the current thread which revision the user tested and approved, separately from
   whether it satisfies the merge gates. Record both tested and current SHAs when
   carrying approval across a base-only update under repository policy.
2. Use `upshot:upshot-deliver` for current-head CI, review, branch protection,
   merge, and safe cleanup. Preserve local edits, preview data and unrelated
   processes. If the tested behavior changed, obtain renewed testing and approval.
   If only checks or reviews are pending, use the host's PR watch to resume on a
   status change. Verify GitHub reports the merge and record its commit. Approval
   applies to this merge only. Deployment requires separate authorization. If the
   identified PR was already merged, verify that state and continue with the plan
   check and handoff.
3. Check whether the result changes plan status, confirms decisions, or reveals a
   follow-up. Update only the affected slices' `- **Status:**` items (`merged in #N`),
   summarize any merged slice whose section still holds its full text (see
   `docs/plans/plan-status-format.md`, Slice 7), and,
   if the plan as a whole changed state, its own `**Status:**` line, then run
   `plans check` with the pinned command in `AGENTS.md`; the index carries no status. Record implementation, merge and CI only from
   observed evidence. Keep unapproved follow-ups proposed. If the plan edits
   would change the approved PR head, carry them as a separate documentation
   patch for the next PR. Preserve existing edits and follow the repository's PR
   policy for publishing the patch.
4. When there is a concrete next task and the user could benefit from a fresh thread,
   generate a concise, copyable prompt in the completion handoff. Include the
   repository, merged PR and commit, relevant plan paths, carried decisions, open
   questions, and whether the next task is planning or approved implementation.
   Include any pending plan patch the next thread needs to preserve. Use the
   verified merge commit as the baseline. If the next direction is undecided,
   identify the decision and ask whether the user wants a planning prompt. Honor a
   request to skip the handoff. A prompt is a draft. Launch a new thread only when
   the user explicitly asks for one.

In T3 Code, keep the target PR linked so its verified merge settles the existing
thread. Use the normal PR linking and watch rules. Unwatch on handback if this
thread is watching the PR and leave the link in place. Report the merge and any
remaining plan patch in the final handoff. If GitHub or thread integration is
unavailable, report the specific limitation instead of claiming settlement.
