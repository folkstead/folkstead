# UI hierarchy and consistency

**Status:** complete

This app-wide review follows the [visual foundation](visual-foundation.md).
The approved Home study set the direction for the first eight slices.
The [community-switching follow-up](https://github.com/folkstead/folkstead/pull/356)
completed the plan.

[Planning index](../plans.md)

**Goal** At a glance, members can identify the page, find the most important
content, see the next action and distinguish instructions from incidental details.

## Why

A source review at `23bcfa04` found several competing cues. On Home the 18px
bold “Next Meetup” heading gets a 32px icon tile and a strong top rule, while
the 20px bold event name competes with it. The start time uses the same muted
14px style as an empty state. In shared controls, linking an h2 drops its
weight from 700 to 600. An item is 16px in shared styles, 17px in Meetup cards
and 20px when featured. The distinctions are useful when they reflect purpose.

The [guide](../ui-style-guide.md) defines roles, but shared CSS hardcodes the
sizes. Profile date headings range from 14 to 18px. Dashboard counts and Chat
dividers use a 12px caption missing from the type table. A discussion excerpt
and a form hint can look identical even when one is the main content preview.
These are source observations. Capture a running baseline in each slice before
changing its screens.

## Decisions

1. On 2026-12-13 the user chose the Proposed Home study. Keep the warm canvas
   and serif page identity, quiet the category label and give the featured
   event and its start time greater prominence.
2. Choose heading levels for the document outline. Use shared type roles
   for emphasis and let links inherit the heading's size and weight. Give
   loading titles the same role as loaded titles. Keep field-specific
   instructions and errors with the input. [Shared type and spacing #297](https://github.com/folkstead/folkstead/pull/297)

## Proposed visual rules

Use the same reading order across screens. Choose HTML levels for the document
outline and visual roles for emphasis. Sizes below are targets in rem at a
16px base. Keep the existing font stacks, palette ownership and light/dark modes.

| Role | Size / line height / weight | Where the eye should land |
| --- | --- | --- |
| Page | 28–34 / 1.15 / 700 | One serif h1, with the community name above when applicable |
| Featured title | 24 / 1.3 / 700 | One featured item within a tinted surface |
| Section | 20 / 1.3 / 700 | A group of related tasks, including linked headings |
| Item | 17 / 1.35 / 600 | A list destination, event or topic |
| Body | 16 / 1.55 / 400 | Messages, prose and essential facts such as the featured time |
| Label | 14 / 1.4 / 600 | Field name or compact category with a small icon |
| Support | 14 / 1.5 / 400 | Muted explanation close to its subject |
| Metadata | 13 / 1.5 / 400 | Timestamps and attribution, aligned digits in time columns |
| Caption | 12 / 1.4 / 600 | Short counts and dividers |

Amend the guide's matching rows and retain all unlisted roles. Keep eyebrows
and notice status at 13px/600, buttons and back links at 15px/600, and compact
status and count chips at 12px/600 with their existing line height.

Keep 4px between a title and its detail, 8–12px within a group, 16px between
panels or fields and 24px after the page header. Retain the documented 6px
label gap, 10px control radius, 16px panel radius and safe-area gutters. Use
dividers for peers and space for groups. Avoid nested cards and repeated accent
stripes. Keep one filled action per panel, quiet secondary actions and visible
link and focus cues. Instructions needed to complete a task, errors and consent
consequences must stay legible, even if space is tight.

## Reference and boundaries

Read-only source comparison with Virtue Crew, using no member data.

- [Home](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/home.tsx#L190-L219)
  and [Meetups](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L321-L395)
  put a short category above the event. Keep the event dominant and retain
  Folkstead's existing Title Case section labels and all member-supplied casing.
- [Shell and directory](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L403-L547)
  and [shared controls](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/ui.tsx#L40-L110)
  separate navigation, introductions and field help. Keep that separation
  with Folkstead's community switcher, sticky breadcrumbs and independent profiles.
- [Chat](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L521-L550),
  [Profile](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx),
  [Help](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/help.tsx#L50)
  and [Admin](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/admin.tsx#L111-L136)
  keep conversations compact, related fields together and sections addressable.
  Keep those patterns. Separate discussion topics, cross-community dashboards
  and platform Staff have no direct counterpart in the inspected navigation.

No route, permission, data, API, scheduling, navigation order or parity change.
Keep private fields private, including in loading and community-switch states.
Use synthetic fixtures only. Leave developer-only tools outside this review.

## Verification for every slice

Capture matching before and after views at 390 and 1280px in both modes.
Check 320px, 440/441px, 620/621px, 200% zoom, long names and unbroken text.
Check for page overflow, hidden actions, clipped focus and sticky controls
obscuring content. Resolve any of these regressions before merging.
Check headings and accessible names by keyboard and accessibility tree. Keep
44px action targets, 16px inputs, reduced motion and stable pending controls.
Check normal text at 4.5:1 and large text, focus and control boundaries at 3:1
on actual surfaces across all nine palettes in both modes for shared changes.

Cover loading, empty, loaded, denied and failed states where supported. Keep
retry and persistent guidance inline and transient saves in the shared toast.
Add focused regression checks for changed behavior. Run lint, typecheck, touched
unit tests, build and the named affected browser journeys. Full journeys run in CI.
Record results and any deliberate exceptions in each PR.

## Slices

### Slice 1: Shared type and spacing

- **Status:** merged in #297
- **Merge:** on green

Shared controls and the [style guide](../ui-style-guide.md#typography) now
use the same type scale and spacing. A browser journey checks the featured
event titles, section headings, linked community names and row spacing.

Rules:

- Choose heading levels for the document outline. Use shared type roles
  for emphasis and let links inherit the heading's size and weight.
- Give loading titles the same role as the loaded content. Keep field-specific
  instructions and errors with the input.
- Superseded in part by the [mobile redesign](mobile-redesign.md), Slice 1: the
  section role for groups is now a 12px uppercase label.
- Keep 4px between a row title and its detail. See the
  [mobile redesign type and surface audit](mobile-redesign.md#slice-17-retire-the-old-patterns)
  for the current featured and heading roles.

### Slice 2: Home and community dashboards

- **Status:** merged in #306
- **Depends on:** Slice 1
- **Merge:** on green

Home now emphasizes the event name and start time. Meetups
and the Appearance sample share the same featured treatment. Dashboard rows
and community cards keep community names visible alongside their details.

Rules:

- Superseded in part by the [mobile redesign](mobile-redesign.md), Slice 1:
  `.featured-surface` has a hairline edge and a 22px radius with no top edge,
  `SectionHeading` replaces `.featured-label`, and the Next Meetup heading has
  no calendar icon.
- Use `.featured-surface` for the secondary fill and 1px primary top edge,
  `.featured-label` for the category and `.featured-title` for the event name.
- Keep Home's Next Meetup h2 as the focus target after the last dismissal.
  [Mobile redesign, Slice 6](mobile-redesign.md#slice-6-community-home) removes
  the heading's calendar icon and uses a date tile with the event. Next Confirmed Meetup stays
  text only. Use an h3 for a loaded event and match both loading lines to
  the title and body-sized time.
- Keep the community name and mark on cross-community rows, tabular times
  in the agenda and 4px between titles and details.

### Slice 3: Shell and account journeys

- **Status:** merged in #307
- **Depends on:** Slice 1
- **Merge:** on green

The shell now uses consistent type for navigation, menus and breadcrumbs.
Account pages use the shared page header, keep guidance beside each field
and show progress inside the active button. Long community names wrap when
creating or joining a community.

Rules:

- Use 15px/600 for menu destinations and resting tabs, 14px for docked tabs
  and a 17px bold serif title when the page heading scrolls off a phone.
  Superseded in part by the [mobile redesign](mobile-redesign.md#slice-3-phone-bars-and-masthead):
  a phone's bar title is 1rem and shows only on pages with a way back.
- Keep the shared page header spacing. Leave 4px between a preview title
  and its detail. Show invitation consequences in body text.
- Keep the account menu scrollable on short screens. Keep focus on Try again
  while the switcher retries or fails again. When the list loads, return
  focus to the trigger only if Try again still had focus.

### Slice 4: Meetups and scheduling

- **Status:** merged in #313
- **Depends on:** Slice 2
- **Merge:** on green

Meetup details and ballots now put the time or duration before the
description. Saved replies stand out from organizer credits. Usual Times
explains who can see availability before the grid.

Rules:

- Keep ordinary event titles and times 4px apart, even when status wraps.
  The [mobile redesign](mobile-redesign.md#slice-17-retire-the-old-patterns)
  uses the same first reply card on Home and Meetups. Next Meetup is featured
  on Home when there is no reply card. Meetups uses its agenda for those events.
- Use tabular digits for times on ordinary cards, in details, in ballots
  and in schedule comparisons.
- Show the saved reply in foreground body text before organizer metadata.
  Keep it distinct from the event status chip. On the Meetup page a reply saves
  when tapped, so there is no unsaved selection
  ([mobile redesign](mobile-redesign.md) Slice 5).
- Keep account-wide scope and privacy guidance together above Usual Times.
  Give day and time buttons the same visible control edge as individual slots.

### Slice 5: Chat and discussions

- **Status:** merged in #310
- **Depends on:** Slice 1
- **Merge:** on green

Chat now distinguishes senders, messages, quotes, shared items and timestamps
while keeping its compact header and composer. The whole discussion row opens
the topic, with activity just below the title and a two-line excerpt.
[Mobile redesign Slice 11](mobile-redesign.md#slice-11-chat-band-bubbles-and-composer)
supersedes the type roles for Chat senders, quotes, and times.

Rules:

- Use label type for Chat senders and shared item kinds, item type for linked
  titles, support type for quotes, metadata for times and captions for dividers.
- Keep discussion activity 4px below the title. Use body type for excerpts,
  messages, topics, outcomes and replies. Limit lines only in previews.
- Keep sender and quote targets at least 44px tall and failed sends readable
  alongside Retry and Discard.

### Slice 6: Members and profiles

- **Status:** merged in #308
- **Depends on:** Slice 1
- **Merge:** on green

Directory names now lead each row and long badges wrap on phones. Profiles
group photos, field values and sharing choices with their controls. Both date
selectors point to the same validation error.

Rules:

- Use item type for directory names and supporting text for “(You)”. Leave
  24px between the complete profile header, including badges, and the first panel.
- Keep the audience explanation with its selector and the save action with
  its field. Keep celebration consent separate from date visibility.

### Slice 7: Administration and reading pages

- **Status:** merged in #305
- **Depends on:** Slice 1
- **Merge:** on green

Admin settings and reports distinguish consequences from hints and dates.
Owners confirm invitation revocation in the recipient's row. The changelog
and update dialog share version headings and readable release notes.

Rules:

- Keep member names and invitation addresses in foreground item type. Let long
  names, addresses and actions wrap. On cancellation, return focus to Revoke
  or to Refresh invitations when the list is stale.
- Show the community and feed on Staff reports. Keep dates on a separate
  metadata line and explain what resolving a report does beside the controls.
- Use an h2 for each release dialog and an h3 for each version. Keep release
  notes in body type up to 65ch wide and match their loading placeholders.

### Slice 8: Cross-screen review

- **Status:** merged in #317
- **Depends on:** Slice 3, Slice 4, Slice 5, Slice 6, Slice 7
- **Merge:** on green

The [style guide](../ui-style-guide.md#cross-screen-review) records the
screens reviewed and where compact layouts help. Keyboard focus stays visible
in the community switcher and Chat. Long names no longer push the New Message
search field beyond the edge of the picker.

Rules:

- Inset the 3px focus ring on community choices, Chat header icons and phone
  conversation rows so the surrounding panel cannot clip it.
- Let the recipient picker shrink to the available width. Keep the full
  accessible name when a long name is shortened on screen.

### Slice 9: Chat update during community switching

- **Status:** merged in #356
- **Merge:** after testing

Chat clears the previous community's draft and direct-message inbox before
the new community's Chat mounts. Switching communities from Chat still opens
the destination's Community Chat. The desktop and phone browser journey checks
that unsent drafts stay isolated and catches the React render-phase warning
seen in the earlier [shell verification #307](https://github.com/folkstead/folkstead/pull/307)
and [cross-screen review #317](https://github.com/folkstead/folkstead/pull/317).

Rules:

- Reset Chat state after React commits the community change and before the
  destination's Chat reads drafts or subscribes to the inbox.

## Considered and set aside

A wholesale rebrand would discard the approved identity. Increasing every
heading equally would preserve competition within featured panels. A blanket
ban on literal dimensions would also catch optical corrections and hit areas.
Prefer shared defaults, documented exceptions and checks on rendered results.
