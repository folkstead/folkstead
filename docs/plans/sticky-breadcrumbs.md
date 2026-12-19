# Sticky breadcrumbs

**Status:** complete

The sticky header now shows parent navigation on supported nested community pages.

[Planning index](../plans.md)

**Goal** Members can see where they are and open a parent page from the sticky
header, including when they land directly on a detail page or scroll past its
heading.

## Why

Meetup details, discussion topics, member profiles and Admin pages have parent
links inside the page. Those links scroll away. The current header already
shrinks on scroll, and on phones it takes over the page title when the heading
passes beneath it. The same header can keep the parent destination reachable.

Virtue Crew gives members explicit parent links on its [Meetup details](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/meetups.tsx#L1067-L1069)
and [member profiles](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L539-L547).
Its [shell](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L403-L443)
keeps section navigation separate from those links. Folkstead carries forward
explicit destinations and separate section navigation, and puts the parent links
in its [existing sticky header](visual-foundation.md). Verify against a direct
link and from the bottom of a long page at desktop and phone widths.

## Decisions

1. Keep the breadcrumbs sticky and integrate them into the flexible header.
   Add a second sticky row only as a last resort if the required information
   and controls cannot fit in one row (user, Dec 13, 2026).
2. On nested phone pages, use the labeled parent link in the logo's slot
   (user, Dec 13, 2026). Superseded by the
   [mobile redesign](mobile-redesign.md#slice-3-phone-bars-and-masthead):
   the parent link now has a bar of its own, with the page's title and actions
   and no switcher or account menu, and every page with a parent has one.
3. Use the Folkstead wordmark's font family throughout the breadcrumb, including
   the current page label (user, Dec 13, 2026). Superseded on phones by the
   [mobile redesign](mobile-redesign.md#slice-3-phone-bars-and-masthead):
   the way back uses the interface font in the accent color, and the title the
   heading font.
4. Pages with sticky breadcrumbs supply canonical parent links from the
   currently visible resource and feature state ([PR #285](https://github.com/folkstead/folkstead/pull/285)).

## Slices

### Slice 1: Parent navigation in the sticky header

- **Status:** merged in #285
- **Merge:** on green

Added sticky parent navigation for Meetup details and forms, Find a Time,
Discussion topics, member profiles, and nested Community Admin. At phone
widths, the named parent takes the brand slot. The current label enters the
trail after the page heading scrolls under the header and docked tabs.

Rules:

- Pages with sticky breadcrumbs supply canonical parent links from the
  currently visible resource and feature state.
- Keep the parent link mounted through the title handoff and use the
  occupied header and tab height for scroll clearance.
- When no parent is available, keep the regular brand link and the standard
  phone title handoff.
