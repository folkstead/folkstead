# UI hierarchy and consistency

**Status:** proposed

This app-wide review follows the [visual foundation](visual-foundation.md).
The Home study sets the direction. All implementation remains proposed.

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
| Caption | 12 / 1.4 / 600 | Short counts and dividers only |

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
  put a short category above the event. Keep the event dominant and use
  Folkstead's sentence-style visual treatment without recasing member content.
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
Check 320px, 620/621px, 200% zoom, long names and unbroken text. Require no
page overflow, hidden actions, clipped focus or overlap with sticky controls.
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

- **Status:** proposed

**Outcome** Encode the table in `libs/ui/src/tokens.css`, apply it in
`controls.css` and update the guide together. Preserve heading weight through
links. Map shared headings, rows, labels, dialogs, notices, hints, metadata and
skeletons to roles. Provide a featured treatment for Decision 1. Preserve compact
navigation exceptions. Document when helper text belongs beside the input.

**Changes for members** Sections stand apart from list items, and a heading
keeps its emphasis when it opens a link.

**Verify** Compare linked and plain headings, a long field error and a loading
panel. Check computed sizes and contrast in community-themes and display-mode.
Smoke-test Home, a detail page, Chat and a form for shared regressions.

### Slice 2: Home and community dashboards

- **Status:** proposed
- **Depends on:** Slice 1

Mockup: [Home comparison, Proposed selected](mockups/ui-hierarchy/2.html)

**Outcome** Apply Decision 1 to Community Home. Keep the focusable Next Meetup
heading with a small bare calendar, remove its top stripe, promote the event and
time and keep the existing actions. Keep the regular tile on Needs Your Reply.
Align title, time and count in dashboard rows and Your Communities cards.
Retain community identity on every cross-community result.

**Changes for members** The next event is easy to spot. Reply and unread rows
remain compact and show which community they belong to where needed.

**Verify** Run home-meetup-updates and dashboard journeys. Dismiss the final
update and check focus. Compare no event, a long event and several communities
with similar names. Keep the mockup's comparison controls out of the app.

### Slice 3: Shell and account journeys

- **Status:** proposed
- **Depends on:** Slice 1

**Outcome** Align shell, switcher, menus, sticky title, breadcrumbs, tabs and
phone bar in the web app. Apply shared page and form roles to sign-in, recovery,
invitations, onboarding, community creation, account and notification settings.
Keep compact chrome distinct from page content and errors beside their fields.

**Changes for members** Location and primary action remain clear through sign-in,
joining and switching communities.

**Verify** Run first-community, sticky-header and mobile-nav. Scroll a wrapped
title past the header and back, follow a parent, open More and return focus.
Check a failed invitation and a slow submit without releasing stale actions.

### Slice 4: Meetups and scheduling

- **Status:** proposed
- **Depends on:** Slice 2

**Outcome** Reuse the featured treatment on the next confirmed meetup. Align
ordinary cards, detail, organizer, time zone, location, status, reply controls,
editor, ballots, availability and feedback in Meetups and Usual Times. Keep
time and response state readable above ancillary notes. Preserve current defaults.

**Changes for members** The same event has consistent emphasis on Home and
Meetups. People can distinguish when it starts from who organized it.

**Verify** Run meetups, meetup-ballots and usual-times. Check a long hybrid
location, changed proposal, selected reply and organizer view across time zones.

### Slice 5: Chat and discussions

- **Status:** proposed
- **Depends on:** Slice 1

**Outcome** Keep Chat's dedicated header, timeline and composer compact.
Separate sender, message, quoted text, attachment, time and delivery state.
Apply item, excerpt and attribution roles to discussion lists and full body
type to topics and replies. Keep existing preview clamps confined to previews.

**Changes for members** Messages lead over timestamps. An unread marker, failed
send or topic outcome remains distinguishable without relying on color.

**Verify** Run Chat and discussion journeys. Check a long quote, photo, unread
boundary, retry, keyboard-open phone composer and return to the scroll position.
Switch community with a draft and check isolation.

### Slice 6: Members and profiles

- **Status:** proposed
- **Depends on:** Slice 1

**Outcome** Align directory names, avatars and badges, profile sections, photos,
contact details, custom fields and date editors. Separate value, visibility,
consent and validation. Keep field groups and their save controls together.

**Changes for members** Names lead each row. People can tell what they are
sharing and with whom before saving.

**Verify** Run member-names, profile-contacts and profile-dates. Compare self,
another member and a hidden field, long badges at 320px and a failed save.

### Slice 7: Administration and reading pages

- **Status:** proposed
- **Depends on:** Slice 1

**Outcome** Align Admin landing rows, settings, invitations, moderation,
appearance samples and Staff reports. Keep platform and community scope explicit.
Use shared confirmation and danger treatments. Give Help, community pages and
release notes ordered headings, anchored sections and prose up to 65ch.

**Changes for members** Guidance is easier to skim. Administrators can
distinguish a setting's current value, consequences and destructive actions.

**Verify** Run affected admin, access and help journeys. Check a translated
or long owner-supplied heading, deep link, dialog cancellation and focus return.
Compare administrator and ordinary member access without exposing private data.

### Slice 8: Cross-screen review

- **Status:** proposed
- **Depends on:** Slice 3, Slice 4, Slice 5, Slice 6, Slice 7

**Outcome** Walk the production route list against the earlier captures.
Record coverage and justified exceptions in the guide. Reconcile remaining
shared inconsistencies in spacing, radii, action ordering, focus and typography.
Keep intentional density differences for Chat and phone navigation.

**Changes for members** Repeated controls and states behave consistently when
moving between features.

**Verify** Follow invitation → Home → meetup → Chat → profile and dashboard →
Admin → Help by phone and keyboard. Check a second community and both modes.
Compare each role side by side, including loading and failure. Run affected
journeys and record any out-of-scope issues separately.

## Considered and set aside

A wholesale rebrand would discard the approved identity. Increasing every
heading equally would preserve competition within featured panels. A blanket
ban on literal dimensions would also catch optical corrections and hit areas.
Prefer shared defaults, documented exceptions and checks on rendered results.
