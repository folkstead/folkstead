# Plan status format

Status: Proposed on Dec 12, 2026. Not authorized. Implementation waits until
the [CI conflicts and monorepo structure](ci-and-monorepo-structure.md) and
[React reuse cleanup](react-reuse-cleanup.md) runs finish, because Slice 1
changes CI, adds a tool to the Nx workspace, and touches both plans.

[Planning index](../plans.md) · [Engineering principles](../engineering-principles.md)

**Goal** Keep planning in Markdown, but make slice status reliable for agents
and people: one place per fact, tables that cannot go stale, and a query for
what is ready to start.

## Why

Markdown plans in the repo stay. A GitHub issues pilot for the Meetups slices
(PR #188) was reverted in PR #193. Plan edits were not causing conflicts once
parallel slices stopped editing shared status tables, and issues added a
second tracking system, hand-maintained labels, and duplicated status.

Three problems remain:

| Problem | Evidence on `master` at `524147c` |
| --- | --- |
| Status is free text written in several places, so copies drift | [Community Chat](community-chat.md#message-bubbles-and-actions) says "authorized and in progress" for the message bubbles, which merged in PR #91. [Communities Dashboard](communities-dashboard.md) Slice 4 says "implemented in this PR, pending merge"; it merged in PR #141. Meeting slot discovery said "Implemented" for a slice merged in PR #109 until PR #193 |
| Slice tables are edited by hand | Parallel slices conflict on adjacent rows, so `AGENTS.md` now defers table edits to one coordinator PR. Until that PR lands, the tables are stale by design |
| Shipped slices crowd open ones | The four largest plans are 1,311, 863, 715, and 669 lines, much of it slices that have already shipped. An agent working on one open slice reads all of it |

Status words also vary: "Implemented", "implemented in #151", "merged in PR
#24", "Status —", and prose such as "Option B implemented in #159".
`AGENTS.md` keeps a separate prose list of which plans are approved for
implementation.

## Proposal

### 1. Status as data, tables generated

Each slice section starts with a status line from a fixed set of words:

```
Status: merged in #141.
Status: authorized. Gates: mockup review.
Status: proposed. Depends on: Slice 8.
```

- **States:** `proposed`, `authorized`, `in progress`, `merged in #N`,
  `not kept`, and `superseded by <link>`. Free text may follow the first
  sentence.
- **Optional fields** on the same line: `Depends on:` (slices in this plan or
  linked slices in another), `Gates:` (steps that must pass before
  implementation, such as a mockup review or a decision), and `Parity:` (row
  ids in the [Virtue Crew parity plan](virtue-crew-parity.md)).
- **Authorization** is the `authorized` state, written with its date and
  recorded through a reviewed PR like any other decision. The prose list of
  approved plans in `AGENTS.md` is replaced by a pointer to these lines.

A strict TypeScript tool in `tools/`, with tests, reads every plan and:

- rewrites each plan's slice table between marker comments from its slice
  sections, so nobody edits a table by hand;
- fails CI when a status line is malformed, a `merged` slice names no PR, a
  dependency does not exist, or a generated table is out of date;
- prints the slices that are ready to start (`authorized`, no open gates,
  dependencies merged), which replaces reading plans to work that out.

The check runs in the Hygiene job, because docs-only pull requests skip the
application jobs.

A plan keeps its top Status line for the plan as a whole (proposed, active,
complete, or superseded), written by hand. It no longer lists slices; the
generated table does that.

### 2. Condense slices when they ship

When a slice merges, its section shrinks to the outcome, the PR, any decision
that still constrains later work, and any follow-up. The code, tests, and git
history hold the rest. This is a writing rule, applied in the slice's own PR
or the coordinator's status PR. Existing plans are condensed when work next
touches them, not in one pass.

### 3. One decision log per plan

Each plan gets a numbered **Decisions** section, as the
[parity decisions](virtue-crew-parity.md#confirmed-decisions) already do.
Slices refer to decisions by number instead of restating them, so a decision
changes in one place. Superseded decisions stay, marked with what replaced
them.

## What does not change

- Plans stay in `docs/plans/` and change only through reviewed pull requests.
- [The planning index](../plans.md) stays a table of contents with no status.
- Slices keep their outcome, reference findings, decisions, and verification.
- Parallel slices record status only in their own section, which is what keeps
  slice PRs from conflicting.

## Slices

| Slice | Outcome | Depends on |
| --- | --- | --- |
| 1. Status tool and conversion | The tool and its CI check land, and every plan's slice sections and tables are converted in the same PR | The CI and React reuse runs have finished |
| 2. Writing rules | `AGENTS.md`, the [slice coordination skill](../../.agents/skills/folkstead-implement-plan-slices/SKILL.md), and a slice template describe the status line, condensing at merge, and decision numbers | 1 |

Condensing existing plans and adding decision logs then happen plan by plan,
with no slice of their own.

## Considered and set aside

- **GitHub issues for slice status.** Piloted and reverted (PRs #188 and
  #193); see [Why](#why).
- **One file per slice**, for example `plans/meetups/09-welcome-buddies.md`.
  Parallel slices would never share a file, and an agent would load one slice.
  Deferred: it reverses the rule of adding slices to the area's existing plan,
  and items 1 and 2 cover most of the benefit. Revisit if plan conflicts
  return.
- **Front matter per plan.** YAML at the top of a file cannot describe
  individual slices, which is where status changes.

## Open questions

1. Should the generated table include each slice's outcome, taken from its
   `**Outcome**` line, or only the slice, status, and dependencies?
2. Should the ready list exist only as a command, or also as a generated
   section in a file such as `docs/plans/ready.md`? A file would change on
   every status change, which brings back a shared file that slices edit.

## Verification

- Tool tests cover each state, each field, malformed lines, a missing PR on a
  merged slice, an unknown dependency, and table regeneration.
- After conversion, the tool reports no errors on `master`, and the ready list
  matches a manual reading of the plans.
- A pull request that edits a generated table by hand fails CI with a message
  that says which command regenerates it.
