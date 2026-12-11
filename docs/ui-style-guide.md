# UI Style Guide

## Community Navigation

On phones, keep primary community destinations in a bottom bar with visible
labels, a current-page indicator, and space for the device's home indicator.
Keep page content and keyboard focus clear of the bar. Put secondary
destinations behind More, with the same role-based visibility as on desktop.
See the [reference decision](plans/reference-findings.md#mobile-community-navigation)
for the Virtue Crew source and Folkstead's destination choices.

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
