# Visual foundation

**Status:** complete

The foundation merged in PR #47. All seven slices of the aesthetics sequence are
implemented (see the checklist below); 7a merged in PR #53 and 7b in PR #54.

Scope: design tokens, global base styles, shared controls in `libs/ui`, the app
shell (header, account links, display mode, toast), and community navigation.
No backend changes and no per-feature screen redesign. The rules live in the
[UI style guide](../ui-style-guide.md); token values live in
`libs/ui/src/tokens.css`, and shared control styles live in
`libs/ui/src/controls.css`.

## Direction: warm paper, community accent

- Warm neutral canvas and near-white panels with a hairline edge and a very low
  warm shadow.
- The community palette (one of nine, from Grove to Slate) is the only color: primary action,
  links, current navigation, the community mark, the eyebrow, and one featured
  surface.
- A system serif for `h1` and mark initials (`--font-heading`; point it at
  `var(--font-sans)` to revert). The brand wordmark keeps the original bold,
  tightly tracked system sans. Weights are 400, 600, and 700.
- Quiet chrome: a borderless header, text-only account controls, and navigation
  with an accent current-page indicator.
- Soft geometry, 10px controls and 16px panels, with 120ms and 180ms motion
  that only runs when the member allows motion.

## Decisions not taken in this slice

- No account menu in this slice. Added in Slice 7: the header is one row at
  every width and Sign out moved into the account menu.
- No community name or mark in the community frame; pages already show it.
  Each later slice applies the page-level eyebrow convention.
- No toast dismiss control. Confirmed in Slice 7 as the lasting decision: the
  toast is non-interactive so it can never take a tap meant for a control. It
  is one short sentence and never the only place a fact appears.
- No cascade layers. File order is the cascade contract: tokens, base and
  shared controls, shell, features.

## Card icons

Superseded by the [mobile redesign](mobile-redesign.md), Slice 1: section
headings are labels without icons, and `SectionHeading` replaces
`PanelHeading`. Settings rows, facts, and the owner-chosen icons of profile
sections keep their tiles. The rest of this section records the earlier rule.

Cards and panel headings carry a small decorative icon in a tinted tile:
`IconTile` and `PanelHeading` in `libs/ui/src/icons.tsx`. The tile is the
secondary color with a primary-color icon, so it follows each community theme and
display mode. Icons are hand-drawn 24px line icons with no new dependency, always
`aria-hidden` and beside visible text.

Exception: the community switcher's three platform links (Communities Dashboard,
Your Communities, Create a community) carry bare 20px muted icons with no tile,
at every width. Other navigation labels and actions stay text-only.

- Large tile (40px): the leading column of Admin landing rows, beside the title
  and description.
- Small tile (32px): beside panel headings on Community Home, the Communities
  Dashboard, Admin Privacy & Access, and member profile sections. Meetup
  details use bare 16px icons for time, location, and meeting link.
- Profile sections use an owner-chosen icon from a fixed set; see
  [Profile fields](profile-fields.md). A section with none shows the calendar.
- Deliberately without icons: the desktop community tabs, the Members list, the
  Your Communities cards, and buttons. Navigation labels and actions stay
  text-only on desktop; the phone bottom bar keeps its existing icons.

## Checklist for later slices

Each slice applies the guide to its screens, moves page actions into
`PageHeader`, uses the eyebrow convention, replaces one-off classes with shared
controls, and adds the shared control it is first to need.

- Slice 2, Community Dashboard (unread on Home): done on Home. `UnreadCount`
  and `.item-rows`; Home as `PageHeader` with the community eyebrow and mark;
  Next Meetup as the single featured panel; Needs Your Reply and
  Announcements & Chat as divided rows in one panel. Chip tones moved to
  Slice 3, where Meetup status chips first need them. Your Communities cards
  and the Communities Dashboard's one-line panels moved to Slice 7.
- Slice 3, Meetups and change notices: done. `Chip` tones and `Notice` (info
  and danger; a success tone waits for its first use); change notices on Home
  and Meetups; list header actions, title-first cards, and one featured next
  Meetup; detail actions in rows, a labelled list for location and meeting
  link, and the `danger` variant for Cancel; form groups and the two-column
  row fix; RSVP selected state; Title Case for the Propose a Meetup and Edit
  Meetup page titles.
- Slice 4, Discussions and Chat: done. Shared content preview with a type
  label; Chat header, grouped message rows, reaction pills, floating status, and
  auto-growing composer; Discussions list first as divided rows; confirmations
  moved to the toast.
- Slice 5, community dark themes and Admin (done): dark Grove, Clay, and Ink as
  per-palette accents on shared dark neutrals, with nested mode scopes for
  previews; the shared `Segmented` switch; Appearance swatches and Light/Dark
  preview; the Admin landing as linked rows; Members & Invitations rows, chips,
  and toast confirmations; Profile Fields hovers, menu surface, and motion
  tokens.
- Slice 6, Profile and Members (done in PR #52): the shared `Avatar` and a
  large size; Members as one divided list with a chevron; shared profile
  header, labelled facts, and empty states; Edit Profile header actions, field
  forms, recipient pills, and the member picker. Showing roles on Members and
  unique display names moved to Slice 7.
- Slice 7, final pass (done in two PRs). 7a, shell and wayfinding (done in PR
  #53): one-row header with an account menu; skip link; a browser title on
  every page; the new title announced after navigation, with focus moved only
  when it was lost; a route progress bar; `BackLink` and `.page-toolbar`;
  `theme-color`; one phone breakpoint at 620px. 7b, screens (done in PR #54): Your
  Communities as linked cards with a single header action; the Communities
  Dashboard as two grouped panels; signed-out and status pages on the shared
  page header; one `.segmented` style for buttons and links with a `raised`
  token; member-readable validation messages; the sentence-headline
  capitalization rule; `SaveNotice`, the `--radius` alias, and unused classes
  removed. Decided against: a community name in the frame (the eyebrow carries
  it) and a toast dismiss control. Left open: a shared name for the Appearance
  choice list (one feature uses it), role on the Members directory and unique
  display names (product decisions, see the Members directory plan), and
  converting the remaining off-scale spacing literals.

## Reference record

Virtue Crew, read-only, commit
`129cfe19776d396367aba4bea42b42416d7152ee`.

- [`client/src/styles.css` L5-L47](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L5-L47):
  system-font base, focus ring with offset, no outline on router-focused
  headings, accent `::selection`. Carried forward: the heading focus rule and
  selection color. Different: Folkstead keeps a 3px ring and adds a serif page
  title face.
- [L56-L102](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L56-L102):
  borderless top bar with a brand mark; underlined tabs with muted labels and an
  accent current tab. Carried forward. The header was first left static to keep
  phone height for content; that decision is superseded below.
- [L13-L15](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L13-L15),
  [L56-L57](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L56-L57),
  and [L2031-L2063](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L2031-L2063):
  a sticky top bar with a bottom edge, its desktop tabs inside it, and
  `scroll-padding-top` on the root so anchors and focus land below it. Carried
  forward: the sticky bar, tabs that stay reachable on desktop, and the root
  scroll padding. Different: Folkstead's bar shrinks to 44px once the page
  scrolls, keeping the full-size bar at the top of the page; on phones the bar
  takes over the page title (and, where a page opts in, its main action) once
  the title scrolls away, so the pinned height carries what the member is
  looking at. Controls in the bar and the docked tabs cancel that scroll
  padding, so moving keyboard focus onto one never scrolls the page (with
  Virtue Crew's padding alone, Chrome scrolls the window up to clear it, which
  could bring the title back and withdraw a focused bar action). Chat keeps its
  own fixed layout. Verify by scrolling a long community page at desktop width
  and at 390px and 320px: the bar stays pinned, the tabs dock on desktop, the
  title appears in the bar on phones, Tab through the bar leaves the page
  where it is, and nothing scrolls sideways. Superseded on phones by the
  [mobile redesign](mobile-redesign.md#slice-3-phone-bars-and-masthead):
  the bar stays 52px, main pages keep the community and account in it, and
  actions no longer move into it on scroll.
- [L211-L213](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L211-L213)
  and [L1006-L1009](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L1006-L1009):
  bordered card panels; quiet empty states. Carried forward. Different: light
  palettes, a low shadow, and a dashed empty-state edge.
- [L1024-L1027](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L1024-L1027)
  and [L1111-L1113](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L1111-L1113):
  44px semibold buttons; disabled by opacity with a not-allowed cursor. Carried
  forward.
- [L1244-L1252](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L1244-L1252),
  [L2208-L2214](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L2208-L2214),
  and [`client/src/ui.tsx` L162-L209](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/ui.tsx#L162-L209):
  floating save toast above the phone tab bar, with dismissal and a timer paused
  on hover and focus. Carried forward: floating placement and tab-bar clearance.
  Different for now: no dismiss control, a fixed 4 second timer, non-interactive,
  and centered.
- [L2081-L2099](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L2081-L2099):
  fixed bottom tab bar, muted semibold labels, accent current item. Carried
  forward. Different: a translucent blurred surface and an icon pill for the
  current item. The translucent surface is superseded by the
  [mobile redesign](mobile-redesign.md#slice-4-sheets-tray-and-tab-bar): the bar
  is opaque `card`, as it is in Virtue Crew.

## Verification

Run lint, typecheck, unit tests, build, and the browser suite. Then inspect the
seeded demo at 390px and 1280px, light and dark, including Clay:

- Sign-in: serif title, white fields with visible edges, a filled "Sign in"
  button that is not underlined.
- Your Communities: a one-row phone header, buttons that wrap under the title,
  cards with hairline edges.
- A community Home at phone width: opaque bottom bar, accent
  current item with an icon pill, and the last action scrolls clear of the bar.
- More opens as a sheet over the bar; Escape closes it and returns focus to More.
- Dark mode keeps the same structure, readable text, and a visible focus ring.
- A confirmation appears as a toast above the bottom bar and never blocks a tap.
- No horizontal scrolling at 320px.
