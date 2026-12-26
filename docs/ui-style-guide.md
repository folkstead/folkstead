# UI Style Guide

Folkstead should feel like a well-kept community room: warm, calm, and easy to
read. Use this guide when designing, building, or reviewing anything a member
sees. Token values live in `libs/ui/src/tokens.css` and shared controls live in
`libs/ui`. Change a value there, not in a feature stylesheet.

## Visual Language

- Use warm neutral surfaces and let the community palette supply the only
  color. Accent color belongs on actions and status: the main action, links
  in text, the current navigation item, counts, and status labels. The
  community mark, the eyebrow, and one feature surface carry it too.
- Titles are ink (`foreground`), also when they link. Show that a title links
  with its card or row and with an underline on hover and focus.
- Use a small section label for sections named by the product. Member-written
  headings retain their own text and styling.
- Keep chrome quiet. Navigation and account controls use text and spacing, not
  boxes. Content carries the emphasis.
- Prefer one clear action to several equal ones. A view or panel has at most
  one filled button.
- Use soft geometry: rounded controls, rounder panels, pill chips. Use hairline
  edges and the lowest elevation that separates a surface from the page.
- Reach for a shared control or token first. Add a feature class only for
  layout or content that no other feature has.

## Color and Themes

Use tokens by role. Do not write literal colors in feature styles.

| Token | Role |
| --- | --- |
| `background` | Page canvas |
| `card` | Panels and list containers |
| `field` | Text inputs, selects, and text areas |
| `muted` | Neutral hover, segmented tracks, chips, disabled fields |
| `popover` | Menus and other floating surfaces |
| `raised` | The current choice in a segmented switch, lifted above its `muted` track |
| `secondary` | Accent-tinted surface: feature surface, preview, current item |
| `foreground`, `muted-foreground` | Text and supporting text |
| `primary`, `primary-foreground` | Main action, links in text, current navigation, marks, status labels, counts, and the month on a date tile |
| `border`, `border-strong` | Dividers and panel edges; boundaries of controls |
| `destructive`, `destructive-surface` | Errors and destructive actions |
| `success`, `success-surface` | Confirmations |
| `ring` | Keyboard focus |

- A community's saved palette (Grove, Clay, Ink, Tide, Plum, Berry, Ochre, Amber, Olive, or Slate) sets `primary`,
  `primary-foreground`, `secondary`, and `ring` inside that community. Each
  palette has a light and a dark version. Neutrals are shared within a mode.
  The platform header and signed-out pages use Grove.
- The viewer's display mode chooses the version and the owner chooses the
  palette. `data-mode` on the page sets the mode and `data-theme` on a
  community surface sets the palette. Do not branch on either in a feature
  style; use the tokens.
- A dark version is a light tint of the palette's hue with dark text on
  filled controls. Keep the three dark accents at a similar lightness so no
  community looks louder than another.
- To show a palette in a mode other than the viewer's, as a preview does, put
  `data-mode` and `data-theme` on the same element and give that element its
  own `background` and `color`. Keep the control that switches it outside the
  element, in the page's mode.
- Hover and pressed states of neutral controls use `muted`. Reserve
  `secondary` for the current or selected item.
- Text meets 4.5:1 against its surface. Large text, control boundaries, and
  the focus ring meet 3:1. When a token changes, check all twenty palette and mode
  combinations; the community-themes and display-mode browser journeys enforce
  these pairs.
- Pair status color with text, and never use color as the only signal.

## Typography

Use the system sans for interface text and the brand wordmark, and the heading
face for page titles, display lines, date tiles, and mark initials only. Use weights 400, 600, and 700.

| Role | Element or class | Size / line height | Weight |
| --- | --- | --- | --- |
| Brand wordmark | `.brand` | 1.1875rem, system sans, tracking -0.025em | 700 |
| Page title | `h1` | 1.75–2.125rem / 1.15, heading face | 700 |
| Display | `.display`, one line that opens a page | 1.75rem / 1.15, heading face, tracking -0.015em | 700 |
| Featured title | First Meetup that needs a reply on Home or Meetups, or Next Meetup on Home without a reply card | 1.5rem / 1.3 | 700 |
| Section label | `SectionHeading` | 0.75rem / 1.4, muted, uppercase, tracking 0.08em | 700 |
| Section title | `h2` outside `SectionHeading`, such as a dialog title or an owner's section name | 1.25rem / 1.3 | 700 |
| Item title | `h3`, `.item-title` | 1.0625rem / 1.35, `foreground` | 600 |
| Body | `p`, prose and essential facts | 1rem / 1.55 | 400 |
| Label | Field name or compact category | 0.875rem / 1.4 | 600 |
| Supporting text | `.hint` | 0.875rem / 1.5, muted | 400 |
| Metadata | `.meta`, with tabular digits in time columns | 0.8125rem / 1.5, muted | 400 |
| Caption | `.caption` for short counts and dividers | 0.75rem / 1.4 | 600 |
| Eyebrow | `.eyebrow` | 0.8125rem, accent | 600 |
| Notice status | `Notice` with a `label` | 0.75rem / 1.4, accent or `destructive`, uppercase, tracking 0.08em | 700 |
| Button and back link | `.button`, `.back-link` | 0.9375rem | 600 |
| Compact status and count chips | `.chip`, `.unread-count` | 0.75rem / 1.2 and 1 respectively | 600 |
| Tab | Segmented switch or community navigation | 0.875–0.9375rem before the header shrinks | 600 |

- Use one `h1` per page and choose subsequent heading levels for the document
  outline. Links inherit the heading's size and weight.
- Choose the visual role for the content. The item title on a Your Communities
  row reads “Open {community}” and wraps for long names. The lines under it
  are metadata. On Home and Meetups, use a section label for
  the category `h2` and the event title for the `h3`. Home uses Display for
  the greeting. Use featured type for the first Meetup that needs a reply, or
  for Next Meetup on Home when it has the feature surface.
- Keep prose under about 65 characters per line.
- Do not transform the case of names or content supplied by members or owners.
  A section label and a notice status are uppercased by CSS, so write them in
  the usual case and never put such text in them.
- Keep text at 0.75rem or larger. Only bottom-bar labels may be smaller.
- Text inputs use 1rem so phones do not zoom on focus.

## Spacing and Layout

- Use the 4px scale: 4, 8, 12, 16, 20, 24, 32, 40, 48 (`--space-1` to
  `--space-12`).
- Page content is one centered column up to `--content-max`, with 20px
  gutters (14px on phones) that respect device safe areas.
- Leave 24px after the page header and 16px between panels or fields.
  Use 8–12px within a group, 8px between controls in a row, 6px between a
  label and its control, and 4px between an item title and its detail.
  Panels pad 20px (16px on narrow phones).
- Use two breakpoints. Phones are 620px wide or less: the bottom bar replaces
  the tabs, the header becomes one of the phone bars, and two columns become
  one. Narrow
  phones are 440px or less: panels tighten and rows stack. A feature may add
  its own breakpoint only for a layout no other page has, with a comment that
  says why. Design the phone layout first.
- The top bar stays at the top of the screen. On phones it is 52px tall, grows
  with enlarged text, and never shrinks. It shares the masthead's tint until
  the page scrolls, then takes the page's color and a hairline. Nothing in it
  or under it moves. On wider screens it shrinks to 44px once the page
  scrolls: the brand name folds into the mark, its controls look smaller while
  keeping 44px targets, and the community tabs dock under it. Chat keeps its
  own full-height layout and a header that scrolls away.
- On phones, Chat's place bar and feed tabs are one tinted band with no
  masthead. Tabs use short names, such as Community, and keep the full name for
  assistive technology. Pins are a 44px strip under the band.
- A Chat message takes up to 88% of the timeline: others at the start in
  `card`, the member's own at the end in `secondary`. Messages sent by one
  person within five minutes are one group, 3px apart, with one name and time
  above the first bubble and one avatar beside the last. The member's own have
  only a time, under the last. Every message still gives its sender and time to
  assistive technology. Groups are 13px apart.
- In Chat, words, quotes, and photos go in the bubble. Polls, Quick Invites, and
  shared items are cards under it, at most 28rem wide. Reactions overlap the
  lower edge of what they belong to.
- Never put `filter`, `backdrop-filter`, `transform`, or `will-change` on the
  bar. Anything fixed inside it would stop following the screen.
- A form reads best at 28rem or narrower. Do not stretch a short form to the
  page width.
- Interactive targets are at least 44px in both dimensions. A title that
  links to its item meets this by making the whole card or row the target.
- Let titles, names, and controls wrap. The page fits at 320px. The Meetups
  planning links and suggested time cards can scroll within their own
  strips, with each control reachable by touch and keyboard.

## Surfaces and Elevation

| Surface | Use | Treatment |
| --- | --- | --- |
| Canvas | The page | `background`, no edge |
| Panel | A group read together | `card`, hairline edge, `--elevation-1`, 16px radius |
| Feature surface | The first Meetup that needs a reply, Next Meetup on Home when there is no reply card, the Your Week preview on Your Communities, or the Highlight inside the Appearance sample | `.featured-surface`: `secondary`, hairline `primary` edge at 18%, 22px radius, no shadow |
| Preview container | Sign-in, community previews and the outer Appearance sample | 3px `primary` top edge, no shadow. Use `secondary` except in Appearance, where the sample uses the selected mode's `background`. |
| Inset | A sub-group inside a panel | `muted` or `secondary`, 10px radius, no edge |
| Notice | A change or a decision the member should not miss | With a status label, an open row with no surface. A `danger` confirmation has `destructive-surface`, a hairline tone edge, and 16px radius. An update notice that floats over the page has `card` and `--elevation-2`. |
| Floating | Menus and dialogs | `popover`, hairline edge, `--elevation-3` |
| Toast | A brief save confirmation | Inverted `foreground` fill, no edge, `--elevation-3` |

- Do not nest panels. Inside a panel, separate groups with a divider or an
  inset.
- A screen has at most one feature surface.
- Buttons and text fields have a 12px radius (`--radius-control`).
- `--elevation-2` is for surfaces that stay put while content moves under
  them, such as the Chat jump button, and for the hover state of a linked
  card.
- A list of similar items is one panel with divided rows, not a panel per
  short item. Give an item its own panel when it has several lines or actions.

## Motion

- Use `--duration-fast` (120ms) for hover, press, and focus changes,
  `--duration-base` (180ms) for menus, disclosures, and the toast, and
  `--duration-slow` (280ms) for a large surface entering. Use
  `--ease-standard`.
- Animate color, opacity, and small transforms. Do not animate layout, and do
  not move content during a background refresh.
- Show the route progress bar only when a navigation takes longer than 150ms.
  It is a fixed 3px accent line at the top edge and never moves content.
- Put every transition and animation inside
  `@media (prefers-reduced-motion: no-preference)`. The interface must be
  complete without motion.
  Under reduced motion a spinner holds still and a skeleton stops shimmering;
  both still read as loading. The one animation outside that block is the
  zero-length step that reveals a spinner or skeleton after `--loading-delay`;
  it moves nothing.

## Components

Shared controls come from `libs/ui`. Extend a shared control when two features
need the same thing.

- **Buttons.** `primary` for the single main action. `secondary` for
  supporting actions. `quiet` for refresh, dismiss, and toolbar actions.
  `danger` for destructive actions and their confirmation. A link that
  performs navigation but should look like a button uses `Button asChild`.
  Give icon-only buttons an accessible name and a 44px target.
  While a button's action is in flight, set `pending`: the button keeps its
  label, size, and variant, is disabled and busy, and after the loading delay
  a spinner covers the label. Do not change a button's label to say it is
  working.
- **Links.** Inline links are accent-colored and underlined. A title that
  links to its item drops the underline until hover or focus.
- **Fields.** Use `Field` so the label, hint, and error stay associated with
  the control. Put the label above the control and mark optional fields there.
  Put instructions needed to answer one field, such as a required format or
  who can see the answer, directly below that input. Put errors below the hint.
  The control is 48px tall. An error has an icon beside its message and a 2px
  `destructive` edge on the control, and neither moves the control's text.
  Keep guidance for the whole form in its introduction. A form that fills a
  page sits on the canvas, with a `SectionHeading` over each group and no card
  around it.
  Create a Community also marks required fields in their labels so creators
  can see what each step needs before continuing.
- **Choosing in a form.** Use `Segmented` for two or three short choices that
  are always worth showing. Use pills for a few common values, with Other when
  any value is allowed; Other shows an ordinary field. Put a setting most
  people leave alone in a row with its name and value, which opens a `Sheet` of
  choices. Ask for a date and a time in two native inputs, and put the error
  on the half that is missing. Use `TimeZoneSheet` from `#platform/web` to
  choose a time zone, and name a zone by its city.
- **Back link.** Every page below a main page names its parent, with
  `ancestors` or `back` on `PageHeader`. Name the destination in Title Case.
  On phones the link is in the bar: "Meetups", read as "Back to Meetups". On
  wider screens community pages have the breadcrumb, and other pages have the
  link above the title. Either is a 44px target, and a page shows it once. Top-level
  destinations do not have one. A step without its own address passes a button
  as `back`.
- **Page actions.** Declare a page's actions once, as data, with `actions` on
  `PageHeader`: a label, an icon, and a link or a handler. They are buttons
  beside the title. On a phone page with a way back they move into the bar:
  one is an icon button, and several go in a More actions menu. Set `inMenu`
  when a single action belongs in that menu. Mark refresh `quiet`, and pass
  `pending` so the spinner takes the icon's place. On the Messages list,
  New message is a place-bar action on phones and stays beside the
  conversation list heading on wider screens.
- **Page header.** Use `PageHeader` on every page. It draws the masthead: the
  community's `secondary` fading into the canvas, with an optional eyebrow, the
  title in the Display role, and an optional one-sentence description. Use
  `headline` when a greeting or section heading stands in for the title on
  screen. The title stays available as the single `h1` and supplies the title
  in the detail bar. Chat's conversation and feed layouts keep the heading
  available to assistive technology while the tinted band takes the visible
  space. Pass `plain`, which drops the tint, when the page is a job: create and edit forms,
  account pages, Admin, sign-in, and errors. On a community page the eyebrow is
  the community name; phones show it only on pages whose bar has the way back.
  `PageHeader` also sets the browser's page title to the title, the eyebrow,
  and Folkstead. Text anywhere in the fade meets 4.5:1 in every palette and
  mode.
- **Section headings.** Use `SectionHeading` around the `h2` or `h3` of every
  section the product names. Write it in Title Case. `count` adds an accent
  number with a label that says it in full, such as "3 meetups", and `link`
  adds one link at the end. The heading element keeps its own `id`, `ref`, and
  `tabIndex`, and its accessible name leaves out the count. Keep a plain
  heading for text a member or owner wrote, and for a dialog's title.
- **Date tiles.** Use `.calendar-tile` (46px, or 56px with
  `.calendar-tile--lg`) for one event: the month in a filled `primary` band
  over the day. Hide it from assistive technology beside a real `<time>`. A
  list of events gets day headings instead, never both.
- **Agenda.** Use `Agenda` from `#platform/web` for a list of events. Each day
  has a heading, "Today", "Tomorrow", or a weekday, with the date and a
  countdown beside it in muted text, over a card of rows. The row link has a
  time gutter of fixed width, the title, and one supporting line. Where rows
  come from several communities the supporting line is the community's mark
  and name, which truncates. Inside one community it is text. Each row has at
  most one chip. With little room the chip moves under the words. A row never has a date
  tile. Use `ReplyChip` for the member's reply: Reply, Organizing, Going, Maybe,
  or Can’t go. In Your Week’s Agenda, an eligible confirmed Meetup has a reply
  button beside the link. A saved answer opens Change Your Reply. An unanswered
  confirmed Meetup, including one whose reply was removed, has a Reply button
  that opens the answer sheet. In the preview on Your Communities, a chip is a
  status inside the detail link. An unanswered host’s preview chip says
  Organizing. An unanswered proposal’s Reply chip goes with its detail link in
  Agenda. One-tap answers are available in Needs reply and on the Meetup page.
  Where a server limit cuts the list short, say so under it, and end a list merged from several
  where the first of them was cut, so no day looks emptier than it is.
- **Panels and rows.** Use `.panel` for groups and divided rows for lists.
  A row has a title, one line of supporting text or meta, and at most one
  trailing action or status. Use `.item-rows` for a list of linked rows.
- **Linked cards.** When a card's title links to the item, add `linked-card`
  so the whole card is the target. The title stays the only link for
  assistive technology. Keyboard focus rings the card, and hover raises it
  one elevation step. Other controls inside the card stay separately
  clickable.
- **Settings lists.** Link a set of sections or destinations as divided rows
  with `.settings-list`: icon tile, title, short description, trailing chevron.
  Give each group a section label and let descriptions wrap at phone width. The
  link's accessible name is the title and the description is its accessible
  description.
- **People rows.** Start with the avatar and name, then one supporting line.
  In a linked directory, allow role and availability chips to wrap under the
  name and put the chevron last. On profiles, keep the portrait and badges in
  the masthead and put Edit Profile or Message in a pill below it. Put Block
  and Unblock in the phone bar's More actions menu. A destructive action uses
  `danger` and confirms in an inset under its own row.
- **Previews.** A preview is a labelled sample, not a working control. Keep
  sample controls out of the tab order and hidden from assistive technology,
  and give the sample a one-sentence text alternative. A preview never
  changes saved settings or the viewer's preferences, and it says so when
  that could be in doubt. The Appearance sample shows a tinted masthead,
  an event tile, and ink titles in the selected palette and preview mode.
- **Badges.** Use a chip for a short status or count, always with text.
  Neutral by default; use the accent, success, or danger tone only when the
  status needs it. Show unread items with an accent dot or count beside the
  title, plus text that says what is unread. Use `UnreadCount` for the
  count and show 99+ above 99. The badge is 18px with a ring in the color
  behind it: `card`, unless its container sets `--badge-behind`. Use `Chip` with `success` for a confirmed
  state, `danger` for a cancelled one, and `accent` for the member's own
  choice.
- **Post cards.** An Announcement is a `.chat-post` card the width of the
  timeline, not a bubble: the author's photo and name, the near time with Edited
  and Pinned, the words, then reactions. A 10px `primary` dot at the end of the
  first line marks a post that was unread when the page opened, with "Unread" as
  hidden text, and it stays until the member leaves. Posts run newest first, with
  no day labels, and an Earlier line divides off the read ones.
- **Notices.** Use `Notice` for an inline message about a change or a
  decision. Give it a `label`, a word or two that says what happened, such as
  "Schedule updated", then the item title as the link to its source. It is
  then an open row, with `tone="danger"` for a cancellation. To confirm a
  destructive action, use `tone="danger"` with no label, which keeps a
  surface. Do not nest notices.
- **View switches and tabs.** Use underlined tabs for destinations and a
  segmented switch for views of the same list. The current view is raised,
  not primary-filled. Use `Segmented` for a switch that changes a view in
  place; the current choice is marked with `aria-pressed`. When each view has
  its own URL, use links inside `nav.segmented` and mark the current one with
  `aria-current="page"`.
- **Icon tiles.** Use `IconTile` for a decorative icon in a tinted square
  beside a settings row (large) or a fact (small). A profile section keeps the
  small tile with the icon its owner chose. Section headings have none. Icons are `aria-hidden` and never replace the text. Do not add them
  to buttons, the desktop community tabs, member lists, or community cards. The
  community switcher's three platform links carry bare 20px muted icons.
- **Avatars and marks.** People are circles. Communities are rounded squares.
  Without a photo, a person shows the first letters of the first and last
  words of the name, or one letter for a single word, in capitals. Emoji and
  punctuation are skipped unless the name has nothing else. A community mark
  shows one letter. Use the large avatar beside a
  profile title.
- **Choosing people.** Use a list of checkbox rows with each person's avatar
  and name, in place, under the control that opens it. Show who is selected
  outside the list, with a way to remove each person, and say how many are
  selected. Add search when the list is long. When two people share a name,
  offer a link to each profile.
- **Spinners.** Use `Spinner` for a wait whose result has no predictable
  shape, such as a short status or a lazily loaded panel: in a button
  through `pending`, in a row's fixed status slot, or centered in a region
  that keeps the size of what it replaces. It gives assistive technology a
  label such as "Loading members" and shows no visible text.
- **Skeletons.** Use `Skeleton` when the loaded content has a known shape,
  such as a list of rows, a panel of cards, or a line of meta text. Match
  the count, height, and rhythm of the content it stands for, so nothing
  moves when the content arrives. Build it from the same row markup and type
  styles as the content, with each placeholder bar sitting in a real line of
  text, so heights match by construction rather than by a fixed size. Show
  as many rows as the list last showed; on a first load, use the list's
  limit or a typical count. Skeletons use `muted` blocks, never a
  copy of real text.
- **Empty states.** Use `EmptyState` with a sentence-case title that names
  what is missing, one sentence on what to do next, and the action when the
  member can take it. When the empty state carries the page's main action,
  leave it out of the header.
- **Menus.** Open from the control that owns them. Close on Escape, outside
  press, focus leaving the menu, and navigation, and return focus to the
  control on Escape. A menu of links and buttons is a disclosure: use
  `aria-expanded` on the control and ordinary links inside, not menu roles.
  Use `.menu-popover` for the surface. Mark the current page's link.
- **Sheets.** Use `Sheet` from `@folkstead/ui/sheet` for a short list of
  choices over the page. It slides up from the bottom on phones and is a
  centered dialog on wider screens. It has a title and a visible Close button,
  and the page behind it is inert and holds still. Close, Escape, a press on the
  dimmed page, and the Android app's Back button all close it, and focus returns
  to the control that opened it, or to the page title when that control is gone.
  Put the choices in a list with the `sheet-rows` class: rows are 52px tall, and
  the current one is tinted and bolder. Render a sheet only while it is open. It
  belongs to one page of one community, so close it when either changes.
- **Trays.** Use `Tray` from `@folkstead/ui/tray` for the page's one decision,
  such as a reply or the submit of a form. On phones it floats above the bottom
  bar. It returns to the page flow while the on-screen keyboard is open. On
  wider screens it is an inline panel, with the sticky `SaveBar` used for
  persisted settings. Render at most one, right after the facts it asks about, so
  assistive technology meets it there. Give it a `label` that names the
  decision. It keeps room for itself at the end of the page, when focus scrolls,
  and under the toast, above the bottom bar or the home indicator, so never add
  spacing for it. Do not put it inside
  anything with a `transform` or a `filter`.

## Feedback and States

- Confirm a successful save with the shared toast. It is one short sentence,
  never blocks a control, clears itself, and clears the bottom bar on phones.
  Where the Chat composer is on the page, it floats just above the composer
  instead, or above the jump button while that shows, so the draft, Send, and
  the button stay in view. It stays on the screen, and no lower than its usual
  place, when the composer is very tall or pushed out of view.
  It has no dismiss control and is never the only place a fact appears. Keep
  errors, retries, and persistent instructions inline, next to what they
  describe.
- Show a field error under its field, in words a member would use: say what
  to enter, such as "Enter a community name." Report every problem in a form
  on the same submit. Show a form or load error where the result would have
  appeared, with a retry when retrying can help.
- Show an inline error with `InlineError`, which announces it as an alert when
  it appears. A background refresh error is the exception: it stays polite in
  a live region so it does not interrupt what the member is doing.
- Show loading with a spinner or a skeleton, never with words. Do not write
  "Loading…", "Checking…", "Searching…", "Opening…", or any other
  working-on-it text on screen. Give the spinner or the busy region an
  accessible label instead.
- Wait `--loading-delay` (200ms) before a spinner or skeleton becomes
  visible, so a fast response never flashes an indicator. Reserve the space
  from the start; only the indicator's visibility is delayed.
- Loading never moves or overflows content. A loading state takes the same
  space as what it replaces, a pending control keeps its label and
  dimensions, and an indicator in a row sits in a fixed slot. When content
  arrives, it replaces the placeholder in place. Content already on screen
  stays during a refresh; mark its region `aria-busy` instead of replacing it
  with a placeholder.
- Choose a skeleton when the content's shape is known and a spinner when it
  is not. A whole page that is waiting uses the route progress bar or one
  centered spinner, not a page of text. Disable actions that depend on fresh
  data. A navigation that takes longer than a moment shows the route progress
  bar.
- A disabled control keeps its label and size. Say why nearby when the reason
  is not obvious.
- Ask for confirmation before a destructive action, in place, naming what
  will be affected.
- When a page cannot be shown, use the page header for a sentence headline
  and one sentence of explanation, then one way forward. Do not say whether
  the page exists.
- Keyboard focus is always visible: a 3px ring in the `ring` color. A skip
  link is the first stop on every page. After navigation, announce the new
  page title to assistive technology and leave focus where it is. If the
  control that had focus is gone, move focus to the page title. When a menu
  closes with Escape, return focus to its control.
- If a control meets the edge of a scrolling list or a clipped panel, draw
  the ring inside the target. Check all four sides on the first and last
  rows, including after scrolling. Keep the target the same size.

## Saving Changes

- A form that edits persisted settings, where a member may make several
  changes before saving, uses the shared `SaveBar` from
  `@folkstead/ui/unsaved-changes`. It appears only while there are unsaved
  changes, and offers Discard and the primary save action. It is the page's
  tray on phones, and sticks to the bottom of a wider screen, because the form
  it saves can be long. Label that action "Save changes" unless a more
  specific verb fits. It keeps save errors and conflicts inline in the bar,
  so they stay visible, and the save toast still confirms success.
- Leaving a page with unsaved changes asks first. `UnsavedChangesGuard`
  shows "Discard unsaved changes?" with Keep editing, which has the initial
  focus and is what Escape does, and Discard changes. Closing or reloading
  the tab uses the browser's own prompt. Switching views of the same page is
  not leaving.
- A short form with one action, such as composing a message or a form in a
  dialog, keeps its inline submit button and has no save bar.
- A page whose one job is a form, such as proposing or editing a Meetup, puts
  its submit in a `Tray` at the end of the form, beside a line that says what
  will be created or saved, or what is still missing. Keep the submit enabled:
  pressing it with problems shows all of them and focuses the first. Its
  errors, conflicts, and review buttons go in the tray too.
- A single choice that is easy to change back, such as a reply to a Meetup,
  saves as soon as it is tapped and has no save button. Mark the tapped choice
  as pending and ignore further taps until it finishes. Then show the saved
  choice with a way to change it, and confirm with the toast. If a choice
  needs one more answer first, ask in a sheet with its own Save, and save
  nothing when the sheet closes.
- When the result of a save is unknown, say that it may not have been saved
  and offer Try again, which repeats the same request. Never show the choice
  as saved. When something else changed first, show the latest version and ask
  again instead of sending the old choice.
- When a message has no answer yet, say beside it that this is taking longer
  than usual and offer Retry and Discard. Do not say that it failed, and do
  not cancel or repeat it until the member asks. An upload that still moves is
  not late. Say that it failed to send only when the server refused it or it
  never left. After any other failure, say that it may not have been sent. If
  the server may already have the message, Discard says that it may still
  appear.

## Visual Hierarchy and Layout

- Home leads with the greeting and summary, then Required Profile when it
  applies, the first reply, Next Meetup, and changes. On phones, setup,
  reminders, and open Quick Invites come before Start Something and Unread.
  Put notification prompts and Ideas Gaining Interest before Recent Activity,
  and finish with one About link. Place priorities and Recent Activity in the
  main column above 620px.
- Home uses one feature surface for the first invitation or Next Meetup, with
  a date tile. More invitations use agenda rows. Changes and activity expand
  in place and move focus to the first newly visible row. Show unread counts
  and keep public announcement excerpts in Recent Activity.
- Meetups puts planning links in a wrapping row, then a full-width Upcoming and
  Past switch. Upcoming shows the first unanswered proposal in the shared
  reply card, further invitations in rows, open ballots with their own retry,
  and the rest of the Meetups by day. Past starts with the newest day.
  Keep a Meetup in one place and show its own reply or change status beside
  it. Members can review and dismiss change notices on Home. On phones,
  Upcoming has a full-width Propose button in the measured tray above the
  navigation. The last row and focused controls can scroll clear of it.
  On desktop, Propose sits in the masthead.
  Upcoming represents a series by its next active date. Open the series dates
  or the member’s change notice on Home to find a cancelled occurrence that
  made way for the next date. In Past, mark an unconfirmed proposal even if
  the member had replied.
- Count unanswered future proposals in Needs Reply totals. A change to a
  confirmed meetup can ask someone to reply again in its own notice.
  On the Meetup page, show the member’s undismissed change and whether
  a reply is needed or still current. Use “New time” only when the start changes.
- Name the page for its destination. Put the community name in the eyebrow.
  Use the description for what the member can do on the page, not for
  content shown elsewhere. Make the item title easy to find and give the next
  useful action the strongest emphasis. Keep refresh and dismiss visually
  quiet with a usable touch target and visible keyboard focus.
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
  In a reschedule notice, pair each start time with its duration
  under **Previously** and **Now**. A cancellation can fit in a compact row
  with its title and status. Use prose for additional context or an instruction.
- Show times in the member’s local time without a time zone label. Name zones
  only to disambiguate a range that crosses a clock change; otherwise they
  appear only in profile and scheduling settings. Times computed in a named
  zone, such as `timeRange`, keep their
  own rule.
- Show near time wherever the exact date is not the point, such as lists,
  cards, and posts. Use `NearTime` from `#platform/web`, which carries the full
  date as its title and stays right while the page is open.
  - A start reads "Today", "Tomorrow", or a weekday through 6 days ahead, then
    "Mon, Dec 28", with its time (`formatNearStart`). A start from the day
    before reads "Yesterday".
  - A countdown such as "in 3 days" (`formatCountdown`) may follow from 2 days
    ahead, through 6 days in a list and 14 on the Meetup page, which always
    shows the date.
  - A posted time reads "Just now", "5 min ago", "3 hr ago", "Yesterday", or
    "3 days ago" through 6 days, then "Dec 3" (`formatNearPosted`). After other
    words, as in "Last reply yesterday", use `formatNearPostedInline`.
  - Add the year only when it differs from the current one.
- Show the full date where members compare dates, decide by them, or need a
  record: the Activity Log, reports, Meetup change comparisons, series dates
  and reviews, ballot options, the cancellation review, the latest-version
  panel when editing, a Quick Invite’s own page, and accessible names. Use
  `formatPostedAt` (`libs/platform/web/src/posted-at.ts`) for a posted time and
  `formatMeetupStart` (`libs/meetups/web/src/meetup-time.tsx`) for a start.
- In a list of the member's communities, each row says what waits there. On
  Your Communities that is replies needed, then the next confirmed Meetup, or
  else the community's purpose. The switcher shows replies needed only. Unread
  messages are a count at the end of the row.
  - Show "Your name here is…" on every row when the member's names differ
    between communities, and on none when they match.
  - When those details cannot be loaded, keep the rows and their links.
- On Your Week, group Upcoming and Needs Reply within one
  agenda and give Unread one row per community. On phones Unread has its own
  view. On wider screens it sits beside the agenda.
- Keep content and control positions stable during background refreshes.
  Show an empty state after a successful load returns no items.

## Shared Content Previews

Identify the content type and use the title as the link to its source. Include
only the details that help members recognize the item. In a composer, group the
preview and its remove action together above or beside the editable message.
Let titles and controls wrap on narrow screens so members can read and act
without hovering. If the source becomes unavailable, show a concise message
in the preview's place.

A message carries one shared item. Label the preview with its type (**Meetup**,
**Discussion**) and make the title the link to the source. When a second item
arrives in a draft, ask which to keep and leave the caption alone. When the
source cannot be opened, keep the type label and show a short unavailable
sentence without the title.

A shared Meetup shows one calendar tile, the Meetup's status, its
linked title, and the start in near time. Keep the reply in a reserved slot
below a divider. Yes, Maybe, and No follow the same rules as the Meetup page.
Show a saved answer with Change and ask longer questions in a sheet so the
messages around the card keep their places. When replies close, keep an
answer already given. The composer preview shows the Meetup's facts.

## Visual Review

Inspect the rendered page at 320, 390, and 1280px with realistic content.
Include a long title and any dates, status labels, or actions that can wrap.
At phone widths, check for horizontal scrolling and make sure controls can
scroll clear of fixed navigation. At desktop width, check that related labels,
values, and actions still read together. At every size, verify that you can
identify the item, understand its status, and find the next action at a glance.
Review light and dark modes, and all twenty palette and mode combinations when a
change touches color. Admin → Appearance shows each one.

Check each state, not only the loaded page: empty, loading, load failure,
validation errors, and a first-run account with no communities. Throttle
the network to see the loading state: it shows a spinner or skeleton, no
loading text, and nothing shifts, wraps, or overflows when the content
arrives. Walk the page
with the keyboard from the skip link, and once with reduced motion turned on.

### Cross-Screen Review

Use the [router](../apps/web/src/router.tsx) and its feature routes as the
checklist. Compare the same task across screens using synthetic accounts.
The [hierarchy review](plans/ui-hierarchy.md#slice-8-cross-screen-review)
compared earlier phone and desktop captures with the combined demo. It
used the account captures for signed-out forms and the browser journeys
for privileged Staff screens and report details that demo members cannot
see. Developer tools are outside this review.

The [phone route journey](../apps/web-e2e/src/page-bars.spec.ts) uses seeded
resources to visit each rendered route at 320px. It checks one page heading,
at most one feature surface and tray, no horizontal scroll, and bar and tray
targets of at least 44px. Use the rows below to check the interactions and
states inside those routes.

| Screens | What to compare |
| --- | --- |
| Sign-in, signup, password recovery and reset, invitations, community creation, Notifications | Keep instructions with the field, consequences before consent and progress inside the action. At 320px with the keyboard open, the password and sign-in error fit together. Check Notifications and both invitation forms with enlarged text. |
| Your Communities, Your Week, Home | Keep the community identifiable on each cross-community row. Compare the switcher, Your Week and Home while loading, after failure and during retry. |
| Meetups, proposal and edit forms, details, Usual Times | Compare the first reply card on Home and Meetups. With no reply card, check that Home emphasizes Next Meetup and Meetups puts the event in the agenda. Keep times easy to compare and saved replies distinct from edits. |
| Quick Invites, Find a Time, ballots, Activity Ideas, and series dates and reviews | At 320px, check the list’s create action and the form’s submit tray. Choose two full-date ballot rows, save, and reload to see both still selected. Check each series date’s own reply and compare both full dates in a schedule review. |
| Chat, Announcements, direct message list, picker and thread, Search Messages, My Reports | Tab through the header and conversation list. A long recipient name must leave the search field and its focus ring fully visible. At 320px the feed tabs and their counts stay on one line. |
| Discussions and topics | Open the topic from anywhere in its row. On a phone, open the create sheet from the tray, dismiss it, and check focus and draft recovery. On desktop, use the masthead or empty-state link to the inline form. Check that replies and outcomes are readable and that the composer sits above the phone bar or scrolls in the page while the keyboard is open. |
| Members, shared profiles, Edit Profile, and Profile Fields | At 320px, check a long name with two badges, then open the profile and check the facts card. Keep date values out of the masthead and preserve consent in the editor. After switching communities, check that the previous name and private drafts are absent. |
| About and community pages | Read the purpose and guidelines, then follow a page row. Check wrapping and visible focus at phone width. |
| Admin, Community Details, Appearance, Features and feature details, Navigation, Privacy & Access, Celebrations, Members & Invitations, Profile Fields | Group settings with section labels. Check that a single settings form uses one save tray and that pages with several forms keep each save beside its fields. Toggle both modes in the Appearance sample and verify the surrounding page stays the same. |
| Community and Staff report lists and details, Staff Communities and community details | Check restricted views with authorized test fixtures. An ordinary member should see no privileged content, even while access is checked. |
| Account and community Help, changelog and update dialogs | Open a linked answer at 320px with enlarged text. The question receives focus and the page fits without horizontal scrolling. Use a simulated newer release to exercise the update dialog. |

Walk from an invitation through Home, a meetup, Chat and a profile. Then
start at Your Week and open an owned community’s Admin → Appearance.
Repeat in both modes and switch communities. Check redirects at their
destinations. The launch route and old Welcome, Invitations, Profile Dates
settings and Automatic Posts links have no separate layout.

Chat keeps its band, conversation, and composer on one screen. Keep the page
heading available to assistive technology when the feed already names the view.
Compare a bubble of each kind with a quote, a link, a mention, and reactions.
Scroll up and receive a message: the words being read must not move, and the
round jump button counts what arrived. The send button fills only when there is
something to send. On phones, the bottom bar uses smaller
labels to keep four controls in one row. Inset the focus ring on Chat header
icons and on the full-width rows in the switcher and phone conversation list.
The smaller buttons in the Appearance sample are illustrations outside the
tab order.

## Platform Header

The header is one row at every width. Above 620px it holds the brand, the
community switcher, the breadcrumb on deeper community pages, and the account
menu. On phones it is one of three bars:

- **Place bar**, on a community's main pages: the community switcher and the
  account menu.
- **Detail bar**, on every page with a parent: the way back, the page's title
  once it has scrolled under the bar, and the page's actions. It has no
  switcher or account menu. The copy of the title is hidden from assistive
  technology, because the page's `h1` says it.
- **Brand**, on Your Communities, signed-out pages, and an opened invitation.

A failed, offline, or unavailable page goes back to Home in a community that
loaded, or else to Your Communities, and names nothing that was there.

The switcher shows the community's mark and name, and reads Communities on
platform pages. Use a bordered pill at least 44px tall. Truncate a long name
before the chevron. The desktop chevron points down when closed and up when
expanded. Use stacked up and down chevrons in the phone place bar and on
More’s Switch Community row. Reserve room in the pill for the dot that
signals unread items in another community, and describe it to assistive
technology. Keep the last successful overview during refresh and omit the
dot when the refresh fails or no totals are available.
The pill opens a menu under the header or a bottom sheet on phones. Both
list the member's communities with unread counts,
then Your Week, Your Communities, and Create a community, each
with a bare muted line icon and no tile.

The account button shows the member's initials inside a community and a person
icon elsewhere, and is always named "Account menu". The menu shows who is
signed in, then Profile as the first link inside a community. It also offers
Your Communities, Your Details, Usual Times, Notifications, Sign-in Methods, Help, the staff pages
for staff, Light and Dark, the Debug links in development builds and the hosted
demo (Local Demo, Local Test Inbox), Sign out, and the version, which is a
button that opens the changelog at every width. Signed-out pages show the
brand and a display mode button, with a Debug menu just before it in those
builds.

Keep community content out of the header apart from the switcher's mark and
name, the member's initials, and the current page's own title and parents.
Inside a community, the eyebrow on each page names the community, and the tabs
or bottom bar carry its navigation. On main pages a phone keeps the eyebrow for
assistive technology only, because the place bar shows the name. See the
[reference decision](plans/reference-findings.md#platform-header-and-wayfinding)
for the Virtue Crew source and Folkstead's differences.

## Community Navigation

On phones, keep primary community destinations in a bottom bar with visible
labels, a current-page indicator, and space for the device's home indicator.
Keep page content and keyboard focus clear of the bar. The bar is opaque `card`,
and an unread count on it has a ring in the same color. Enlarged text makes the
bar taller. The first four eligible tabs appear before More. The default order
starts with Home, Meetups, Chat, and Discussions. Put secondary destinations
behind More, with the same role-based
visibility as on desktop. The More sheet starts with the current community
and **Switch Community**, marks the current page, and ends with Help. Switch
Community closes More and opens the same switcher as the place bar, including
from detail pages. Closing that switcher returns focus to the More button.
See the [reference decision](plans/reference-findings.md#mobile-community-navigation)
for the Virtue Crew source and Folkstead's destination choices.

Keep short sets of destinations within a section visible at phone width. Allow
their labels to wrap while preserving readable text and usable touch targets.

Mark the current destination with the accent color and an indicator that does
not change the label's width.

Profile opens the shared profile for the active community membership, including
when Members Directory is off. Edit Profile, setup, and required-field links
open the editor directly. Mark the Profile destination current on the shared
self view.

## Capitalization

Use Title Case for page titles, navigation items, tabs, and named sections.
Capitalize the first and last words, nouns, pronouns, verbs, adjectives, and
adverbs. Lowercase articles, coordinating conjunctions, and short prepositions
unless they start or end the title. Preserve official product and feature
names. Use the same wording and capitalization wherever a destination appears,
including its navigation label, its heading, and a back link that points to it.

A page title is either a name or a sentence. A name is the destination or
task, in Title Case with no period: Meetups, Create a Community, Reset Your
Password. A sentence headline speaks to the member, in sentence case with its
period: a greeting ("Your people are here."), an invitation ("A seat at The
Sunday Table."), or a status ("This page is unavailable."). Do not mix the
two forms in one title.

| UI element | Examples |
| --- | --- |
| Page titles that name a place or task, navigation items, tabs, and section titles | Community Details, Members & Invitations, Create Your Account, Manage Saved Details |
| Sentence headlines | Your people are here. This invitation is unavailable. |
| Back links | Back to Meetups, Back to Your Communities |
| Empty-state titles, status chips, field labels, action buttons, help text, and messages | No discussions yet, Link generated, Community name, Save changes, Membership is invitation-only. |

Use sentence case for ordinary labels, actions, descriptions, and messages.
Write status text out in the interface; do not capitalize a stored value with
CSS. Preserve names and wording supplied by members and owners.
Demo Login is a feature name and keeps its capitals on its button.

In code review, check new or renamed UI strings against these rules wherever
they render, including accessible names for navigation and settings sections.
Use the displayed label in tests that select a control by name.
