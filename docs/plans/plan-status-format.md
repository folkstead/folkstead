# Plan status format

**Status:** superseded

Superseded by Upshot's [plan format](https://github.com/octadecimal/upshot/blob/main/references/plan-format.md)
and its pinned plan tools, in [Folkstead on Upshot](folkstead-on-upshot.md).
This plan stays for its history.

Proposed on Dec 12, 2026. Slice 1 started after the [CI conflicts and monorepo
structure](ci-and-monorepo-structure.md) and [React reuse
cleanup](react-reuse-cleanup.md) runs finished, because it changes CI, adds a
tool to the Nx workspace, and touches both plans.

[Planning index](../plans.md) · [Engineering principles](../engineering-principles.md)

**Goal** Keep planning in Markdown, with slice status that agents can read
reliably and that parallel slices never conflict on. Agent consumption and
conflict reduction come first; human readability is secondary.

## Why

Markdown plans in the repo stay. A GitHub issues pilot for the Meetups slices
(PR #188) was reverted in PR #193. Plan edits stopped causing conflicts once
parallel slices stopped editing shared status tables. Issues added a second
tracking system, labels maintained by hand, and duplicated status.

Three problems remain:

| Problem | Evidence on `master` at `524147c` |
| --- | --- |
| Status goes stale after merge | [Community Chat](community-chat.md#slice-6--message-bubbles-and-actions) still says "authorized and in progress" for the message bubbles, which merged in PR #91. [Communities Dashboard](communities-dashboard.md) Slice 4 still says "implemented in this PR, pending merge"; it merged in PR #141. Both lines were true when written and nobody returned to them |
| Status is written in several places and in free text | Slice tables, a plan's top Status line, each slice section, and the list of approved plans in `AGENTS.md` all carry status. Wording varies: "Implemented", "implemented in #151", "merged in PR #24", "Status —", "Option B implemented in #159" |
| Slice tables are shared rows | Parallel slices conflict on adjacent rows, so `AGENTS.md` defers table edits to one coordinator PR, and the tables are stale until it lands |

## Proposal

### Each slice section holds its status

Each slice section starts with a field list, one field per line, with the
status first:

```
### Slice 3: Decline reason

- **Status:** authorized on Dec 11, 2026
- **Depends on:** Slice 1, Slice 2
- **Gates:** mockup review
- **Parity:** M12, M13

Free prose goes here, as its own paragraph.
```

- **States:** `proposed`, `authorized on <date>`, `in progress`,
  `merged in #N`, `not kept`, and `superseded by <link>`. Explanation goes in
  its own paragraph after the list.
- **Optional fields:** `Merge` (`on green` or `after testing`: the merge
  policy the user gave when authorizing the slice; without it, merging waits
  for the user's testing), `Depends on` (slices in this plan, linked slices in
  another, or references such as `chat-follow-ups/3`), `Gates` (steps that must pass before implementation, such as a
  mockup review or a decision), and `Parity` (row ids in the
  [Virtue Crew parity plan](virtue-crew-parity.md)). Each appears at most once.
  A value runs to the end of the line and may wrap onto indented continuation
  lines, so long links stay readable.
- **Blank line, then prose.** The list ends at the first blank line. A list
  must not follow it directly, because Markdown would render the two lists as
  one; add a lead-in sentence such as "The slice covers:" first.
- **Why a list.** Each field sits on its own line, so the status scans quickly
  on GitHub, a slice PR changes only its own `Status` item, and no field needs
  a closing period for the parser to find.
- **The delivering PR writes its own merge.** A slice PR sets its `Status`
  item to `merged in #N` with its own PR number, which becomes true when it
  merges. In the push that marks it ready, it also replaces its section's text
  with a summary, as [Slice 7](#slice-7-slices-summarize-themselves)
  describes. Nothing is edited after merge, so status can go stale only when a
  PR is abandoned.
- **Authorization** is the `authorized` state, set through a reviewed PR like
  any decision, or the user's pick in a `/folkstead-build` run, which its
  status PR records as `in progress` with the date and each slice's `Merge`
  policy. The prose list of approved plans in `AGENTS.md` is replaced by
  a pointer to these items.

- **Every slice has an id and a reference.** A slice heading starts with
  `Slice <id>` or `<n>.`, where the id is a number with an optional letter
  (`3`, `3a`) or a capital letter (`A`). Ids are unique within a plan. A
  slice's reference is `<plan>/<id>`, the plan's filename without `.md`, such
  as `chat-follow-ups/3`. Use it to name a slice anywhere outside its plan: in
  messages, thread prompts, PR bodies, and branch names
  (`dh/chat-follow-ups-3`).
- **Slices are never renumbered.** A new slice takes the next unused number,
  or a letter suffix such as `3a` when it belongs between two others, so a
  reference written once keeps pointing at the same slice.

A plan's own state is a single line under its title, `**Status:** active`,
with any explanation in the paragraph after it.

### No slice tables in plans

Plans drop their slice tables. Each slice PR edits only its own section, so
there are no shared rows, and the coordinator's batched status PR is no longer
needed. A plan's top status line describes only the plan as a whole
(proposed, active, complete, or superseded) and changes rarely. Order and
conflict notes that tables carry today move into each slice's
`Depends on` field or its section.

### A format check in CI

A small strict TypeScript tool in `tools/`, with tests, fails CI when a slice
field list is missing or malformed, a `merged` slice names no PR, or a
dependency names a slice that does not exist. It runs in the Hygiene job,
because docs-only pull requests skip the application jobs. Nothing is
generated or committed.

The same check covers [the planning index](../plans.md): every plan file in
`docs/plans/` has exactly one row, and every row links a file that exists. A
plan missing from the index is invisible to agents, who start there.

### The planning index stays, for routing only

[The planning index](../plans.md) remains the one entry point agents read
first. It changes only when a plan is added, renamed, or removed, since
status left it in PR #148. Two changes keep it lean:

- **Routing only.** Its introduction shrinks to one line pointing to
  `AGENTS.md`. Rules about slicing and status live there, not in the index,
  so they are not written twice.
- **Rows grouped by area**, such as Meetups, Chat, members and profiles,
  community admin, accounts, and platform and CI. Agents find the right plan
  among more than 30 sooner, and two PRs that each add a plan conflict only
  when both add to the same group.

A decentralized index, with a "Read when" line in each plan gathered by a
command, was considered. It removes the shared file, but agents would have to
assemble the index before using it, and the file now changes rarely.

### Query commands

The same parser answers questions about slices, with `--json` output for
agents:

- `status [plan | ref]`: every slice with its reference, state, dependencies,
  and gates, or a single slice when given a reference.
- `ready`: slices that are authorized, have no open gates, and whose
  dependencies have merged.
- `show <ref>`: that slice's section plus the numbered decisions it
  cites, so an agent reads one slice instead of a plan of 700 to 1,300 lines.

`status` and `ready` ship in Slice 2, so the next parallel run picks slices with
one command instead of checking dependencies by hand. `show` waits for its
gate, per the [engineering principles](../engineering-principles.md).

### Decision numbers

Each plan keeps a numbered **Decisions** section, as the
[parity decisions](virtue-crew-parity.md#confirmed-decisions) do. Slices cite
decisions by number instead of restating them, so a decision changes in one
place and `show` can include only the ones a slice cites. Superseded decisions
stay, marked with what replaced them. Existing plans adopt this when work next
touches them.

## What does not change

- Plans stay in `docs/plans/` and change only through reviewed pull requests.
- [The planning index](../plans.md) stays the entry point, a table of
  contents with no status.
- Slices keep their outcome, reference findings, decisions, and verification.

## Slices

### Slice 1: Status rules and check

- **Status:** merged in #204

The tool's format check lands in the Hygiene job. Every plan's slice sections
get a valid status line, slice tables are removed, the stale lines above are
corrected, and the planning index is cut to routing and grouped by area.
`AGENTS.md`, the
[slice coordination skill](../../.agents/skills/folkstead-build/SKILL.md),
and a slice template describe the rules. One PR, run when no other plan PR is
open, because it touches every plan.

### Slice 2: Status and ready commands

- **Status:** merged in #208
- **Depends on:** Slice 1

Authorized by the user on Dec 12, 2026, ahead of a demonstrated need, because
the parser already exists and the next parallel run can use `ready` directly.

`pnpm plans:status [plan]` and `pnpm plans:ready [--all]`, with `--json`, as
described above. `ready` lists authorized slices with no gates whose
dependencies have merged; `--all` adds the authorized slices that are waiting
and why. A dependency on free text counts as unresolved, since a person must
confirm it.

### Slice 3: Show command

- **Status:** not kept
- **Depends on:** Slice 2
- **Gates:** plans with numbered decisions, or agents seen loading whole large
  plans for one slice

Not kept: Folkstead now uses Upshot's plan tools, which have no `show`
command ([Folkstead on Upshot](folkstead-on-upshot.md), Decision 7).

### Slice 4: Field lists

- **Status:** merged in #209
- **Depends on:** Slice 2

The one-line, sentence-style status becomes the field list described above, and
the plan's line becomes `**Status:** <state>`. The check rejects the old form
with a message that shows the new one, every plan is converted in the same PR,
and the template, `AGENTS.md`, and the skills describe the new shape. Agents
stay the primary readers; the query output is unchanged.

### Slice 5: Summarize merged slices

- **Status:** merged in #210
- **Depends on:** Slice 4

Authorized by the user on Dec 12, 2026. About half of all plan text describes slices that have already merged (5,297 of
10,827 lines on Dec 12, 2026), and agents still read it. Folkstead keeps one
file per plan, and each merged slice shrinks to a short summary:

- The heading stays, so links into the slice still resolve, and the field list
  stays as it is.
- The rest becomes one to three lines on what shipped and anything later work
  relies on. The full text stays in the PR and in git history, which the
  `merged in #N` item points to.
- Before a slice is summarized, every lasting decision or constraint in it moves
  to the plan's decisions section, or to the
  [engineering principles](../engineering-principles.md) when it applies beyond
  the plan. Nothing an open or future slice needs may exist only in the
  summarized text.
- Summaries land in a separate cleanup PR for one plan, opened when no open PR
  touches that plan, such as at the end of a parallel run. Slice 7 replaced
  this: a slice's own PR now summarizes it, and a cleanup PR is only for
  slices merged before that rule and for rules that span several slices.
- Plans whose own status is `complete` or `superseded` stay as they are, since
  the index keeps agents away from them, unless agents still read them: when
  skills, code comments, or other plans point into them for current rules.

This slice pilots the rule on the
[CI conflicts and monorepo structure](ci-and-monorepo-structure.md) plan, where
merged slices were about 92% of the text (1,603 lines, now 451). The plan is
`complete`, but skills, code comments, and the engineering principles still
point into it for migration, library, and remote cache rules, so its lasting
rules now sit in its Decisions section. A plan that holds too many active slices
is split by scope into separate plans instead; plans keep one layout, one file
each.

### Slice 6: Slice references

- **Status:** merged in #214
- **Depends on:** Slice 5

Authorized by the user on Dec 13, 2026, after the first `/folkstead-build` run
picked slices by their position in a list (`1 2`), which means nothing outside
that message. Every slice gets the `<plan>/<id>` reference described above:

- The check requires an id on every slice and rejects duplicates within a plan.
  Four slices that had none get the next free id: `community-chat/1a`, `/3a`,
  and `/6`, and `profile-fields/1`.
- `plans:status` and `plans:ready` print the reference as their first column
  and as `ref` in `--json`, and `plans:status <ref>` shows a single slice.
- `Depends on` accepts a reference, which the check confirms exists.
- `/folkstead-build` lists references beside its numbered menu, confirms the
  references it understood, and uses them in slice-thread titles, prompts,
  branches, and PR bodies.
- Before launching slice threads, `/folkstead-build` merges a status-only PR
  that marks the picked slices `in progress`, so any thread reading
  `plans:status` on `master` sees what is being built and doesn't plan over it.
  The pick approves that PR. Slice threads start after it merges, so each slice
  PR changes `in progress` to `merged in #N` without a conflict.
- When batched slices share code beyond migrations, `/folkstead-build` also
  sets a merge order: foundations first, then the smallest. Later slices rebase
  onto earlier ones and reuse their work, and slices that would rewrite the same
  component wait. The first run had five slices sharing the directory card, the
  Chat timeline, and the demo seed, with only "whichever merges second rebases"
  to go on.

### Slice 7: Slices summarize themselves

- **Status:** merged in #247
- **Depends on:** Slice 5

Authorized by the user on Dec 13, 2026, after three `/folkstead-build` runs
each ended with a cleanup PR the coordinator wrote from PR bodies and history
(#231, #232, #245). Draft PRs now open early, so the number is known, and a
summary touches only the slice's own section, so it never conflicts. A slice
PR therefore summarizes its own slice:

- In the push that marks it ready, the slice PR replaces its section's text
  with one to three lines on what shipped, then the rules it settled that later
  work relies on, after the lead-in "Rules:". The heading and field list stay.
  That push reruns CI anyway, so the summary costs no extra run. A later push
  that changes what shipped updates it.
- The full spec, the implementation plan, the Virtue Crew reference findings,
  and the reasoning live in the PR body, which reviewers and testers read, and
  in git history. The diff shows the removed spec beside the code.
- A rule for the whole plan or beyond it, or a decision the user confirms while
  the slice is built, goes in the slice's summary and is flagged in the PR body
  under "Promote". The coordinator moves flagged rules to the plan's Decisions
  section or the [engineering principles](../engineering-principles.md) in one
  docs PR when the run finishes, since those sections are shared.
- Later slices in the same run read summaries written by the threads that built
  the slices ahead of them, not full specs or a coordinator's reconstruction.
- Slices merged before this rule are summarized as Slice 5 describes.

### Slice 8: Merge policy, member callouts, and mockups

- **Status:** merged in #248
- **Depends on:** Slice 7

Authorized by the user on Dec 13, 2026, when settling the Waypoint 2.0
workflow after the Community features run, where merge on green lived only in
a conversation, a slice hid content members could see, and approved mockups had
no place in the repository. The slice covers:

- **A `Merge` field**, `on green` or `after testing`, set when a slice is
  authorized, so one plan can mix policies and the policy survives handoffs.
  `plans:check` validates it, and `plans:status` and `plans:ready` show it.
- **Authorization by pick.** Picking slices in `/folkstead-build` authorizes
  them; its status PR records the date and `Merge` policy. Authorizing ahead of
  a build stays a reviewed PR.
- **"Changes for members".** A slice that changes something members already
  see says so in a paragraph of that name. Its PR states it at the top, and the
  merge report repeats it, even under merge on green.
- **Mockups** the user approves live in
  `docs/plans/mockups/<plan>/<slice-id>.html`, linked from the slice. The
  slice's summary drops the link and its PR deletes the file; git history keeps
  it.
- **No combined "As built" section.** Rules stay in each slice's summary;
  rules flagged "Promote" move to Decisions, and recipes such as how to add a
  feature move to the [engineering principles](../engineering-principles.md)
  or another lasting doc.
- **How slices run.** `/folkstead-build` gives a slice members will see its
  own thread, and runs a small slice only contributors see as a subagent.

## Considered and set aside

- **GitHub issues for slice status.** Piloted and reverted (PRs #188 and
  #193); see [Why](#why).
- **Generated slice tables checked by CI.** Every slice PR would have to
  regenerate its plan's table, so parallel slices would conflict on adjacent
  rows again.
- **A generated ready-to-start file.** Every status change would rewrite one
  shared file.
- **One file per slice.** Parallel slices would never share a file, status
  could live in each file's frontmatter, and an agent could read one slice
  without the rest of its plan. But it reverses the rule of adding slices to
  the area's existing plan, separates slices from the decisions they rely on,
  turns short slices into many tiny files, and the status rules already
  remove the shared rows. Supporting it beside one file per plan would give
  tools and agents two layouts to handle. Summarizing merged slices and
  splitting plans by scope keep plans small instead; revisit only if a plan is
  still too large after both. A script can turn each field list into
  frontmatter.
- **Frontmatter for the plan's own status.** It would give plans a second
  format next to the slice field lists and separate the state from its
  explanation, and plans need no frontmatter for discovery because the index
  routes to them.
- **Condensing shipped slices as a rule.** Optional tidying: `show` keeps what
  agents read small without it.

## Verification

- Tool tests cover each state, each field, a missing or malformed line, a
  merged slice with no PR, an unknown dependency, an unindexed plan, and an
  index row with no file.
- After Slice 1, the check passes on `master`, no plan has a slice table, and
  no status line contradicts git history.
- A PR with a malformed status line fails the Hygiene job with a message that
  names the plan, the slice, and the expected format.
- A PR that adds a plan without an index row, or leaves a row pointing to a
  missing file, fails the Hygiene job.
