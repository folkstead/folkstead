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

- **Status:** in progress
- **Merge:** after testing

Picked for a build by the user on 2026-12-13.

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
- Adopt the trail for Meetup details, edits and proposals, the **Find a Time**
  form and ballot detail, Discussion topics, member profiles, and nested
  Community Admin. **Find a Time** and ballot detail both lead up to **Meetups**
  when Find a Time is available. On desktop, **Meetups › A Walk by the River ›
  Edit Meetup** and **Admin › Features › Discussions** show the full hierarchy.
  On phones, use **Meetup** as the visible parent label when the destination is
  a specific meetup, including proposals based on an existing meetup. Include
  the meetup's full title in the link's accessible name.
- Use each feature's canonical parent links from the authorized page and its
  existing route and resource state. A proposal linked to a source meetup uses
  that parent only when the source was resolved in the current community. Keep
  existing parent destinations and their intentional search state. Omit
  unavailable links such as **Members** when the directory is disabled. When
  no eligible parent remains, omit the breadcrumb landmark, show the regular
  brand link to **Your Communities**, and use the standard phone title handoff
  with the existing serif title. Clear old context on route, community, or
  account changes and when a refresh makes the current page unavailable in
  place. Titles and links come from the content the member can see. Breadcrumbs
  work after a direct load with empty history.
- Keep the parent link mounted and focusable through the scroll transition.
  Use a breadcrumb landmark with ordinary links and a current-page label.
  Keep the full accessible name when text truncates. On desktop, shorten the
  community switcher name and truncate any long resource ancestor before
  reducing the current label. On phones, compact the switcher to its mark and
  chevron and keep the short parent label visible before truncating the current
  label. Use the occupied sticky height for the heading handoff and anchor
  clearance, including wrapped desktop tabs. Use a second sticky row only at
  widths or zoom levels where these reductions still cannot fit the parent
  label, at least `8ch` for a longer current title, and 44px touch targets
  without horizontal overflow. If needed, verify the clearance with both rows
  present.
- Replace an in-page **Back to** link only when the sticky link offers the same
  destination and purpose. Preserve form cancel actions, navigation guards,
  browser history, route announcements, and the account and community menus.
  The slice covers the community shell and the listed pages. Chat and the
  title and action handoff on top-level pages retain their existing layouts.

**Verify** Extend the existing sticky-header browser journeys and exercise the
affected features. Open a Meetup edit and a nested Admin page directly, follow
each desktop ancestor and the nearest phone parent, then check browser Back.
At 320 and 390px, compare top and scrolled states with a long title and
community name. Open a long-title Meetup edit directly at 621px, 1280px and
under desktop zoom with wrapped tabs. Confirm both ancestors are operable and
the switcher and account controls fit. Check touch targets, keyboard focus
without scroll jumps, and anchors landing below the header. With Find a Time
enabled, open a ballot directly and follow **Meetups**. With it disabled,
confirm the unavailable ballot has no trail. Turn off the directory and open
an accessible member profile on desktop and phone. Confirm the regular brand
link and phone title treatment return, and the breadcrumb landmark is absent.
Refresh Meetup details and edit in place after their resource becomes
unavailable and confirm stale titles and links disappear on desktop and phone.
Check that switching communities clears the old trail too. Run the affected
Chat and top-level header regressions as well as the fast checks and build.
