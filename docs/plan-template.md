# Plan template

Copy this into `docs/plans/<descriptive-name>.md`, add one row for it to
[the planning index](plans.md), and delete these instructions. The status
format is defined in [plan status format](plans/plan-status-format.md);
`plans check`, with the pinned command in `AGENTS.md`, checks it.

```markdown
# <Plan title>

**Status:** proposed

<One or two sentences about the plan as a whole: where it came from and what
is authorized. No per-slice detail.>

[Planning index](../plans.md) · <links to the plans this one depends on>

**Goal** <What members or contributors can do when this plan is complete.>

## Why

<The problem, with evidence: reference findings, measurements, or user requests.>

## Decisions

1. <A confirmed decision, with its date. Slices cite decisions by number.>

## Slices

### Slice 1: <Short name>

- **Status:** proposed
- **Merge:** <on green or after testing, set when the slice is authorized>
- **Depends on:** <Slice N, a linked slice in another plan, or an external
  condition>
- **Gates:** <mockup review, a decision, or separate authorization>
- **Parity:** <parity row ids>

Reference: <commit-pinned Virtue Crew link, or what was checked when there is
no equivalent>.

Mockup: <docs/plans/mockups/<plan>/<slice-id>.html, when the user approved one>.

**Outcome** <The user-visible result of this one PR.>

**Changes for members** <Only when something members already see changes:
what they will notice. The PR states this at the top.>

- <Scope and behavior. Cite decisions by number instead of restating them.>

**Verify** <The behavior, authorization, isolation, and concurrency checks
that prove the outcome, and the browser journey that covers it.>
```

Give each slice the next unused number, or a letter suffix such as `3a` when it
belongs between two others, and never renumber slices: the reference
`<plan>/<id>`, such as `chat-follow-ups/3`, must keep pointing at the same
slice. Leave out fields a slice does not need, and keep `Status` first. A long value
may wrap onto indented continuation lines. Put any explanation in its own
paragraph after the list; if a bullet list follows the fields, put a lead-in
sentence between them. When a slice's PR opens, set its `Status` item to
`merged in #N` with that PR's number, so it is true once the PR merges and
needs no later edit. In the push that marks the PR ready, replace the slice's
text below its field list with one to three lines on what shipped and a
"Rules:" list of what later work relies on; the full detail stays in the PR
body. See [Slice 7 of the plan status format](plans/plan-status-format.md#slice-7-slices-summarize-themselves).
