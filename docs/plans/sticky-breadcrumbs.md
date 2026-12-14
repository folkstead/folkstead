# Sticky breadcrumbs

**Status:** proposed

The approved header mockup informs this proposal. The implementation slice is
awaiting authorization.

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
   (user, Dec 13, 2026).
3. Use the Folkstead wordmark's font family throughout the breadcrumb, including
   the current page label (user, Dec 13, 2026).

## Slices

### Slice 1: Parent navigation in the sticky header

- **Status:** proposed

Mockup: [Sticky breadcrumbs, design 02](mockups/sticky-breadcrumbs/1.html)

**Outcome** The shared header shows a breadcrumb on supported nested community
pages using links supplied by the feature that owns the page.

**Changes for members** The desktop header keeps the ancestors visible as the
page scrolls. The phone header leads with a labeled parent, such as **‹ Meetups**.
On both, the current page label appears in the trail when the page heading
passes beneath the sticky header and, on desktop, the docked tabs.

- On desktop, place ancestor links after the community switcher. On phones,
  show the nearest eligible parent in the brand slot and compact the switcher
  as the current title comes into the header. Keep **Your Communities**
  reachable through the switcher. Use `--font-sans` for the full trail and keep
  the full page heading as the document's single `h1`. Apply Decisions 1–3.
- Adopt the trail for Meetup details, edit and proposal flows, Discussion
  topics, member profiles, and nested Community Admin. For example, **Meetups ›
  A Walk by the River › Edit Meetup** and **Admin › Features › Discussions**
  show useful ancestors at desktop width. The phone edit flow can label its
  parent **Meetup** when the actual meetup title is too long, with an accessible
  link name that identifies the destination.
- Use each feature's canonical parent links from the authorized page and its
  existing route and resource state. A proposal linked to a source meetup uses
  that parent only when the source was resolved in the current community. Keep
  existing parent destinations and their intentional search state. Omit
  unavailable links such as **Members** when the directory is disabled.
  Clear old context on route, community, or account changes and when the page
  becomes unavailable. Titles and links should come from the content the
  member can see. Breadcrumbs work after a direct load with empty history.
- Keep the parent link mounted and focusable through the scroll transition.
  Use a breadcrumb landmark with ordinary links and a current-page label.
  Let long text truncate within the row and keep the full accessible name.
  Use the occupied sticky height for the heading handoff and anchor clearance,
  including wrapped desktop tabs. First verify the one-row design at narrow
  widths and zoom. Use a second sticky row only where needed to preserve a
  recognizable parent, usable title, and 44px touch targets for the controls.
- Replace an in-page **Back to** link only when the sticky link offers the same
  destination and purpose. Preserve form cancel actions, navigation guards,
  browser history, route announcements, and the account and community menus.
  The slice covers the community shell and the listed pages. Chat and the
  title and action handoff on top-level pages retain their existing layouts.

**Verify** Extend the existing sticky-header browser journeys and exercise the
affected features. Open a Meetup edit and a nested Admin page directly, follow
each desktop ancestor and the nearest phone parent, then check browser Back.
At 320 and 390px, compare top and scrolled states with a long title and
community name. Test the 620px breakpoint and desktop zoom with wrapped tabs.
Check touch targets, keyboard focus without scroll jumps, switcher and account
menus, and anchors landing below the header. Turn off the directory and open
an accessible member profile to confirm the **Members** link is absent. Switch
communities and visit an unavailable page to confirm the old trail clears.
Run the affected Chat and top-level header regressions as well as the fast
checks and build.
