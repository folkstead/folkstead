# Loading States

**Status:** complete

App-wide audit and shared controls are implemented.

## Decisions

Confirmed by the product owner on Dec 11, 2026:

- The interface never shows loading text such as "Loading…", "Checking…", or
  "Searching…". Loading is shown with a spinner, or with a skeleton when the
  content's shape is known.
- Indicators appear only after a short delay, `--loading-delay` (200ms), so
  fast responses do not flash.
- Loading never shifts or overflows content: placeholders and pending controls
  hold the space and dimensions of what they stand for.

The rules live in the [UI style guide](../ui-style-guide.md#feedback-and-states)
and the [engineering principles](../engineering-principles.md#interaction-failure-and-concurrency).

## Shared controls

- `Spinner` (`libs/ui`): a 16px or 24px ring in the current text color with an
  accessible label and no visible text. It becomes visible after the loading
  delay and holds still under reduced motion.
- `Button pending`: disables the button, sets `aria-busy`, keeps the label in
  layout, and covers it with a spinner after the delay, so the button keeps its
  size.
- `Skeleton` (`libs/ui`): `muted` placeholder blocks sized by the caller to
  match the loaded content, revealed after the delay, with a shimmer only when
  motion is allowed.
- A lint rule rejects JSX text that starts with Loading, Checking, Searching,
  or Opening and ends with an ellipsis.

## Reference

Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/ui.tsx#L34-L48)
provides the pattern carried forward: a `Spinner`, a `Button pending` prop that
hides the label with opacity and centers the spinner over it, a page-loading
spinner with screen-reader-only text, and an
[instruction](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/AGENTS.md)
to show pending work with a spinner inside the existing control or a fixed
slot. Intentional differences: Folkstead delays every indicator to avoid
flashes, and adds skeletons for list-shaped content, which Virtue Crew does not
have.

## Audit

Sites that showed loading text before this change, and what replaces each:

| Site | Replacement |
| --- | --- |
| Changelog | Skeleton of release entries |
| Report message: what will be shared | Skeleton lines |
| Chat search results | Skeleton rows |
| Chat pinned messages | Skeleton rows |
| Chat status line: earlier messages | Spinner in the status slot |
| Chat status line: sending a message | Spinner in the status slot; the pending message stays in the timeline |
| Direct messages: conversations | Skeleton rows |
| Direct messages: opening a conversation | Spinner in the row's status slot |
| Unread feeds: Checking… | Skeleton in the count slot |
| Recipient picker: members | Skeleton rows |
| Profile fields (lazy panel) | Centered spinner |
| Communities Dashboard: dashboard and sections | Skeleton panels and rows |
| Community Home: access check | Centered spinner |
| Community Home: Meetups and Checking… | Skeleton rows and count slot |
| Community switcher: communities | Skeleton rows |
| Buttons with `aria-busy` | `Button pending` |

## Verification

- Unit tests cover the delayed reveal, accessible labels, and that a pending
  button keeps its label and is disabled.
- Throttle the network at 320, 390, and 1280px and visit each site above: a
  spinner or skeleton appears after a short delay, no loading text appears,
  and nothing moves when the content arrives.
