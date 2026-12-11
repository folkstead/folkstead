# UI Style Guide

## Visual Hierarchy and Layout

- Name the page for its destination. Use a short subtitle when members need
  context, such as the community name. Make the item title easy to find and
  give the next useful action the strongest emphasis. Keep refresh and
  dismiss visually quiet with a usable touch target and visible keyboard focus.
- Group related information with consistent alignment, spacing, and type
  weight. Use shared controls and theme tokens. A border or tinted surface
  should mark a group that benefits from being read together. Pair status
  color with text, and give icon-only actions an accessible name.
- When the same visible link label leads to different destinations, include
  the destination in each accessible name. Start with the visible label so
  members can still use it to identify and activate the link.
- Put the save action with the controls it applies to, before any optional
  preview in the reading order. When a setting changes which choices another
  person will see, show those choices in the preview and label them distinctly
  from that person’s saved selection.
- Put values people need to compare next to each other in the reading order.
  In a reschedule notice, pair each start time with its time zone and duration
  under **Previously** and **Now**. A cancellation can fit in a compact row
  with its title and status. Use prose for additional context or an instruction.
- Keep content and control positions stable during background refreshes.
  Show an empty state after a successful load returns no items.

## Shared Content Previews

Identify the content type and use the title as the link to its source. Include
only the details that help members recognize the item. In a composer, group the
preview and its remove action together above or beside the editable message.
Let titles and controls wrap on narrow screens so members can read and act
without hovering. If the source becomes unavailable, show a concise message
in the preview's place.

## Visual Review

Inspect the rendered page at phone and desktop widths with realistic content.
Include a long title and any dates, status labels, or actions that can wrap.
At phone width, check for horizontal scrolling and make sure controls can
scroll clear of fixed navigation. At desktop width, check that related labels,
values, and actions still read together. At both sizes, verify that you can
identify the item, understand its status, and find the next action at a glance.

## Community Navigation

On phones, keep primary community destinations in a bottom bar with visible
labels, a current-page indicator, and space for the device's home indicator.
Keep page content and keyboard focus clear of the bar. Put secondary
destinations behind More, with the same role-based visibility as on desktop.
See the [reference decision](plans/reference-findings.md#mobile-community-navigation)
for the Virtue Crew source and Folkstead's destination choices.

Keep short sets of destinations within a section visible at phone width. Allow
their labels to wrap while preserving readable text and usable touch targets.

## Capitalization

Use Title Case for page titles, navigation items, tabs, and named sections.
Capitalize the first and last words, nouns, pronouns, verbs, adjectives, and
adverbs. Lowercase articles, coordinating conjunctions, and short prepositions
unless they start or end the title. Preserve official product and feature
names. Use the same wording and capitalization wherever a destination appears,
including its navigation label and heading.

| UI element | Examples |
| --- | --- |
| Page titles, navigation items, tabs, and section titles | Community Details, Members & Invitations, Privacy & Access, Profile Fields |
| Field labels, action buttons, help text, and messages | Community name, Save changes, Membership is invitation-only. |

Use sentence case for ordinary labels, actions, descriptions, and messages.
Preserve names and wording supplied by members and owners.

In code review, check new or renamed UI strings against these rules wherever
they render, including accessible names for navigation and settings sections.
Use the displayed label in tests that select a control by name.
