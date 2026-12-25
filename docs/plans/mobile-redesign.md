# Mobile redesign

**Status:** active

Slices 1–25 shipped. Slices 26 and 27 are proposals for review.

Proposed on Dec 19, 2026, from a design study the user approved that day over three rounds. The mockups linked from the slices come from that study.

[Planning index](../plans.md) · [UI style guide](../ui-style-guide.md) · [Visual foundation](visual-foundation.md) · [Reference
findings](reference-findings.md)

**Goal** Make Folkstead on a phone calm to read and quick to act on: each page says where you are, puts the one thing that needs you first, and lets
you answer it in a tap.

## Why

At `d6300cf`, the phone header spends its width on the brand, switcher, display mode, and account buttons, then rearranges itself as the page scrolls.
Most groups on Home sit in a bordered panel under an icon heading, so nothing stands out, and titles, links, counts, and status all share the accent
color. Replying to a Meetup takes two steps in a form below the details it asks about. Dates spell out the year even for tomorrow.

## Decisions

The user confirmed all of these on Dec 19, 2026.

1. **Masthead.** Every page opens with a band in the community's `secondary` that fades into the canvas and holds one display line in the heading
   face. The top bar shares the tint until the page scrolls.
2. **Three surfaces:** canvas, card, and feature. A screen has at most one feature surface, for the most urgent thing. Notices become rows with a
   status label.
3. **Section labels** replace headings with icon tiles: uppercase, tracked, muted, with an optional accent count and one link at the right. The markup
   stays an `h2`. Icon tiles stay on settings rows.
4. **Titles are ink** (`foreground`). Accent is for actions and status.
5. **Date tile or day heading, never both.** One event gets a date tile. A list of events gets day headings with a time gutter.
6. **Near time.** A weekday and "in 3 days" within a week, a short date beyond it, and a year only when it differs. Posted times are relative for 7
   days.
7. **Tint means a place; canvas means a job.** Forms and settings use a plain masthead and bar.
8. **The page's one decision floats** in a tray above the tab bar: the reply on a Meetup, the create action on a list, the submit with a summary on a
   form.
9. **Tokens and type.** `--radius-xl` is 22px. New Display role (heading face, 1.75rem/1.15, 700, -0.015em) and Section label role (0.75rem/1.4, 700,
   +0.08em, uppercase). `.item-title` uses `foreground`. Buttons have a 12px radius. The calendar tile has a filled `primary` month band. The phone
   top bar stays 52px and does not shrink.
10. **Two phone bars.** The place bar has the community's mark, name, and chevron as one borderless button that opens the switcher, then the account
    avatar. The detail bar has an accent back link, a title that fades in on scroll, and one icon action or a "more" menu with Refresh, Edit, and
    Cancel. Detail pages drop the switcher and the avatar.
11. **Account menu and sheets.** Display mode moves into the account menu. The switcher sheet lists communities with a supporting line and an unread
    count, then Dashboard, Your Communities, and Create a community. More opens the same kind of sheet, not a popover.
12. **Home** opens with a greeting and a summary sentence, then: needs your reply (the feature), next meetup, changes, start something, unread, recent
    activity (four collapsed rows with See all), and about. "Home" stays a visually hidden `h1`. Home takes Yes, Maybe, and No in place.
13. **Meetup page.** A masthead with chips, a large tile, title, and community; a facts card; a plain description; and who's coming as one bar, one
    sentence, and people rows.
14. **One-tap reply** replaces choosing and then saving. Yes and Maybe save at once for in-person and online Meetups. A hybrid Meetup opens a sheet
    that asks how you'll join. No saves, then offers the optional reasons. After a reply, the tray is one row with Change.
15. **Dashboard.** "Your week" merges Upcoming Meetups and Needs Your Reply into one agenda with a segmented filter. Unread is one row per community.
    The masthead is Grove, like Your Communities.
16. **Chat** keeps its full-height layout with no masthead. One tinted band holds the place bar and three short feed tabs. Bubbles are grouped on the
    canvas, your own on the right and tinted. A shared Meetup is a card, jump is a round button with a count, and the composer is a pill.
    Announcements are post cards and Messages is a row list. Press and hold opens message actions in a sheet, and the "more" button stays for keyboard
    and pointer use.
17. **Meetups.** A masthead, a pill row (Quick Invites, Find a time, Activity Ideas), a floating Propose, then needs your reply, choosing a time, and
    an agenda. The Meetup Changes block goes: cancelled and rescheduled Meetups stay in their day with a chip. Home keeps the changes a member can
    dismiss. [Mobile follow-ups decision 1](mobile-follow-ups.md#decisions) replaces the floating Propose pill with a full-width tray.
18. **Forms.** Suggested times are selectable cards, duration is option pills, mode is a segmented switch, and Repeat and Time zone are rows that open
    a sheet with zones named by city. Submit sits in the tray with a one-line summary.
19. **Your Communities** stays separate from the dashboard. It opens with a "Your week" preview that links there, then one row per community with
    replies needed, next meetup, and unread count. "Your name here is…" shows only when names differ. Create a community moves to the end.
20. **Wider screens** keep the docked tabs and two-column layouts and take the same language. The tray is an inline panel above 620px.

### Rules from the merged slices

**Shared controls and navigation**

- Use `SectionHeading` for product labels. Give member and owner text plain headings. Use a labeled `Notice` for a row and an unlabeled danger
  notice for confirmation. Set `--badge-behind` when an unread badge sits on a different surface. [#388](https://github.com/folkstead/folkstead/pull/388)
- Use `NearTime` with the shared minute clock from `useNow`. Keep a full date in the title. Use the viewer's time zone and the same clock for
  `groupByDay` and countdowns. The Meetup page extends the countdown from six days to fourteen. [#387](https://github.com/folkstead/folkstead/pull/387)
- Give `PageHeader` the path back and the page actions. The phone bar uses the closest ancestor. Use `usePhone()` for behavior at 620px and
  media queries for layout. Use `PageUnavailable` or `RouteFailure` to offer a way out. [#391](https://github.com/folkstead/folkstead/pull/391)
- Mount a `Sheet` only while open. Close it on page, community or account changes, handle dialog cancellation and return focus to the opener.
  Keep submit actions in `dialog-actions`. Put one `Tray` after its subject, outside transformed or filtered ancestors. Other fixed controls
  account for both `--bottom-bar` and `--tray-room`. [#402](https://github.com/folkstead/folkstead/pull/402)

**Meetups and community summaries**

- Give each card its own `ReplyControl`. Keep its identity when a series date gets a saved ID. Use the latest Meetup from `onRead`, serialize
  changes to it and guard against a second tap for half a second when controls move. [#418](https://github.com/folkstead/folkstead/pull/418)
- Count replies from the same filtered query as the rows. Keep an answered Home card for the visit while access remains valid and the reply
  stays open. Defer replacements during a sheet or uncertain retry. Restore focus when expanding activity. [#425](https://github.com/folkstead/folkstead/pull/425)
- Group Meetups by the viewer's day, with one row per Meetup. Keep pending replies and retries in place. Show the next active series date in
  Upcoming and keep cancelled dates reachable through the series. Move focus when a control disappears. [#426](https://github.com/folkstead/folkstead/pull/426)
- Reuse `DurationField`, `SheetRow`, `splitStart` and `joinStart`. Render `TimeZoneSheet` outside the form and compare names with `sameTimeZone`.
  Keep submit available beside its summary and focus the first error on each attempt. [#415](https://github.com/folkstead/folkstead/pull/415)
- Use `Agenda` for full lists, `AgendaSkeleton` while loading and `ReplyChip` for reply labels. See the [UI style guide](../ui-style-guide.md#components)
  for the row link and reply button. Stop a merged preview
  at the earliest cutoff of its sources and tell the reader about the limit. [#401](https://github.com/folkstead/folkstead/pull/401)
- Use `PageHeader.headline` to retain the accessible page title behind a greeting. Share `AgendaPreview`, `greeting` and `repliesNeeded`.
  Supply community summaries through `AreaSource.overview` using the queries behind the lists. [#416](https://github.com/folkstead/folkstead/pull/416)
- Keep ballot choices, errors and retries together with one save tray. Count only choices the save will send. Give each series link its full
  date and show cancellation ahead of a saved reply. Keep full dates in reviews. [#423](https://github.com/folkstead/folkstead/pull/423)
- A screen that uses a zone sent by the server must work when the browser does not know it. [#507](https://github.com/folkstead/folkstead/pull/507)

**Conversations and profiles**

- Use `placeActions` on a main page and `actions` on a detail page. Let `groupsWithPrevious` determine message groups. Preserve sender and time
  on every row. Put interactive cards in the bubble's `cards` slot and changing content above the scroll anchor. [#403](https://github.com/folkstead/folkstead/pull/403)
- Only Announcements requests the newest page without another anchor. Keep readers in place on arrival and use `addSent` for their own sends.
  Keep `DirectConversation.lastMessage` exclusive to the Messages list. Confirm copies with the shared notice and keep failures in the sheet.
  [#417](https://github.com/folkstead/folkstead/pull/417)
- Reserve room for replies on shared cards and open longer steps in sheets. Load each viewer's reply separately. Keep joining mode, reasons
  and name visibility out of messages and change records. [#424](https://github.com/folkstead/folkstead/pull/424)
- Reserve space for Message while loading. Use plain headings for owner-named profile groups. Use `PageAction.inMenu` to keep a lone action
  in More. Hide a Discussion tray that points to the active form while the keyboard is open. [#419](https://github.com/folkstead/folkstead/pull/419)

**Regression coverage**

- Load shared agenda styles from the app stylesheet and read cross-community unread counts from the communities overview. Cover every new
  rendered route at 320px. Wait for real content and require the expected tray before measuring. [#427](https://github.com/folkstead/folkstead/pull/427)

## Proposed defaults

The user has not confirmed these. Approving the plan approves them. Slices cite them as "default N".

1. **Greeting.** "Good morning" from 5:00 AM, "Good afternoon" from noon, and "Good evening" from 5:00 PM to 5:00 AM on the device's clock. Inside a
   community the full display name follows: "Good morning, Dylan H." Platform pages omit the name, because an account has none outside a community.
2. **Home's summary** is the first that fits: "1 meetup is waiting for your reply." plus "The next one is Tuesday." when a Meetup is confirmed; "The
   next meetup is Tuesday."; "You have 6 unread messages."; "You’re all caught up." It never says "your next one", because the member may have
   declined it, and it is left out when its data failed to load.
3. **Section labels** are Title Case in the markup and uppercased by CSS. They never contain text a member wrote.
4. **Unread on Home** shows a count sentence for each feed, never the text of a message.
5. **Recent Activity collapses** neighboring items of one kind from one local day for new members, new Meetups, Quick Invites, and Activity Ideas ("3
   new meetups"). Announcements, celebrations, and attendance never collapse. See all expands the list in place.
6. **Near time.** Today, Tomorrow, and weekday names through 6 days ahead, then "Mon, Dec 28". Countdowns run through 6 days in lists and 14 days on
   the Meetup page, which always shows the date. Posted times read "Just now", "5 min ago", "3 hr ago", "Yesterday", "3 days ago", then "Dec 3".
7. **Reply wording.** Chips say Going, Maybe, Can’t go, or, for the organizer, Organizing. The tray says "You’re going", "You said maybe", or "You
   can’t go".
8. **Undoing a tap.** Change reopens the answers and offers Clear my reply. Tapping the saved answer again does not clear it. An answered card on Home
   stays until the member leaves the page. The card in Chat offers Change too.
9. **The organizer's tray** holds Confirm meetup on an upcoming proposal they cannot reply to themselves. With nothing to decide there is no tray.
10. **Display mode** keeps its two choices, Light and Dark. The study drew three, but by an earlier decision in [Community Admin](community-admin.md)
    the device's setting does not choose the mode.
11. **Announcements** show newest first. The feed has one read position, so seeing the newest post marks the older ones read too. Unread dots are set
    when the page opens and stay until the member leaves.
12. **Messages** rows show the last message's first line to its two participants. Today the list has no message text.
13. **Dashboard lists** hold the next 20 confirmed and 20 unanswered Meetups instead of 5 each, with true totals. Like Home today, they leave out
    Meetups organized by someone the member has blocked or who blocked them, and so do Your Communities and the switcher. The Meetups page still lists
    them.
14. **Detail pages show the community's name** in the masthead, because their bar no longer does. Top-level pages keep it for assistive technology
    only.
15. **Pages the study did not draw** take the new shell, masthead, labels, and controls as soon as Slices 1, 3, and 4 land. Slices 14–16 finish them
    with no new features or data.

## Where the build differs from the study

The frames show a few things the app has no data for, or that an existing rule forbids. The slices leave them out, and this list wins over a mockup:

- **Who replied on Home's card** ("Amber, Tina and Gloria replied") and **how many are going on a Meetups row** ("8 going"). Home and the Meetups list
  carry neither.
- **"9 haven't replied"** on the Meetup page shows only to the organizer, as today. Other attendees have initials, not photos.
- **Add to calendar** on a proposal. It still needs a confirmed, upcoming Meetup.
- **The Meetup card in Chat** gains a Change button its frame lacks, so a reply can be undone where it was made.
- **The Owner chip** on announcements. The response has no author role.
- **A name in the platform greeting**, which default 1 omits, and **three display modes**, which default 10 keeps at two.
- **Targets under 44px, text under 0.75rem, and sentence-case section names.** The style guide wins.
- **The plain masthead on the dashboard frame.** The study's own notes replace it with the Grove tint, and the mockups here show that.

## How the slices fit together

| Can run at the same time | Starts after |
| --- | --- |
| 1 Shared language, 2 Near time | The plan is approved |
| 3 Bars and masthead | 1 |
| 4 Sheets and tray; 9 Dashboard and 11 Chat feed | 3; 9 and 11 also need 2 |
| 5 Meetup page, 8 Forms, 14 Member pages, 16 Admin and account | 4; all but 16 also need 2 |
| 10 Your Communities, 12 Rest of Chat | 4, with 9 and 11 respectively |
| 6 Home, 13 Meetup card in Chat | 5; 13 also needs 11 |
| 15 Meetup side pages | 5, 8, and 9 |
| 7 Meetups | 6 and 9 |
| 17 Retire the old patterns | Everything else |

Slices that change the same file merge in the order given here, which is never a reason to wait to start. Other slices only use it:

| Surface | Owner |
| --- | --- |
| `tokens.css`, `controls.css`, `controls.tsx`, and `icons.tsx` in `libs/ui/src` | Slice 1, then 3 (page header) and 4 (sheet, tray) |
| `libs/platform/web/src` | Each slice in its own file: 2 dates and `groupByDay`, 3 `route-failure.tsx`, 4 `native.ts`, 8 the zone picker, 9 the agenda |
| `communities-dashboard.tsx`, `recent-activity.tsx`, and `home-cards.tsx` in Meetups | Slice 1 (headings), then 2 (dates) |
| `styles.css`, `router.tsx`, and `community-frame.tsx` in `apps/web/src` | Slice 3, then 4. Page slices style their own feature's CSS file |
| `libs/contracts/src/meetup.ts` | Slices 5, 6, 13, and 7, merged in that order |
| `meetups.service.ts` and `meetups-area-source.ts` in `libs/meetups/api/src` | Slices 5, 6, 7, 9, and 10 each change a different read. The later one rebases |
| `libs/communities/contracts` and `libs/communities/api` | Slice 9, then 10 |
| `libs/communities/web/src/about.tsx` | Slice 14, which keeps `CommunityBasics` working on Home until Slice 6 stops using it |
| `libs/community-admin/web/src/community-settings.tsx` | Slice 8 (moves the zone list out), then 16 |
| `libs/meetups/web/src/meetups.css` | Each slice edits its own page's block. The later one rebases |
| `libs/chat/web/src` | Slice 11, then 12 and 13 |
| `docs/ui-style-guide.md` | The sections each slice names under Documents |
| Demo seed in `apps/api/src/demo` | Slice 5 gives one demo member an unanswered hybrid and in-person proposal, an organized proposal, and four change notices. Later slices add only what is missing |

**Between merges.** Slices 1, 3, and 4 change shared controls, so every page changes together. Until its own slice lands, a page keeps its order and
content inside the new bars, masthead, labels, and buttons. Three old patterns stay on purpose beside the new ones: the RSVP form until Slice 5, the
dashboard's panels until Slice 9, and Chat's bubbles until Slice 11. Each slice deletes what it replaces. Slice 17 removes what several pages shared.
No slice needs a migration.

## Rules for every slice

- Update the named style guide sections in the same pull request, and mark each replaced rule in an older plan as superseded with a link here. The
  guide never contradicts the code.
- Check new color pairs in all twenty palette and mode combinations. Text meets 4.5:1 on `secondary`, on the tile's month band, and anywhere in the
  masthead's fade.
- Targets are at least 44px and text at least 0.75rem outside the tab bar. Where a mockup and the style guide disagree on size or capitals, the guide
  wins.
- Skeletons take the new shapes after the loading delay and never move content. Sections keep their current error and retry. Motion follows the
  reduced-motion rules. Nothing scrolls sideways at 320px, and long names wrap or truncate.
- Data and open sheets belong to one community and are dropped on switching or signing out.
- Run the fast checks, the build, and the named browser journeys. Preview the local demo at 320px and 390px, light and dark, then at 1280px, and put
  the steps and expected results in the pull request. Update the named parity rows when their text or link changes.

## Virtue Crew reference

Virtue Crew is read only. This plan checked these flows at commit `129cfe1`. Each slice that uses one compares its preview with it and records the
result in [Reference findings](reference-findings.md).

| Flow | Carried forward | Different, and why |
| --- | --- | --- |
| [Top bar and bottom tabs](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L2031-L2099) | A pinned bar and a labelled bottom bar | Two bar types, because Folkstead has many communities and deeper pages |
| [Home](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/home.tsx#L195-L313) | Next meetup, replies, updates, and activity on one page | Replies come first, on one feature surface, and activity collapses to four rows |
| [RSVP controls](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L1509-L1597) | One tap saves, a conflict refreshes, and one control serves pages and lists | Tapping the saved answer does not clear it, hybrid asks how you'll join, and No offers reasons |
| [Meetup card in Chat](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L1828-L1871) | Title, time, status, and reply in the message | A date tile and the answer in words |
| [Date and duration fields](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L941-L951) | A date separate from its duration | Duration pills and a zone sheet |
| [Chat bubbles](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L457-L800) and [jump button](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L1791) | Bubbles and a jump button that says how many are new | One name and one avatar for each group |

## Slices

### Slice 1: Shared visual language

- **Status:** merged in #388
- **Merge:** on green

Every page uses ink titles, small section labels, rounder buttons and fields, and the new feature surface, date tile, notices, badges, and initials.
The [UI style guide](../ui-style-guide.md) documents them.

Rules:

- Use `SectionHeading` for each section the product names, with a `count` and one `link` when needed. Text a member or owner wrote never goes in it,
  so profile sections keep a plain heading and the icon their owner chose.
- A `Notice` with a `label` is an open row. A `danger` notice without one is a confirmation and keeps a surface.
- An `UnreadCount` on anything but a card sets `--badge-behind` to the color behind it.
- One event gets a `.calendar-tile`. A list of events gets day headings and no tile.
- Text stays at 0.75rem or larger, including a tile's month and a notice's status, where the mockups drew it smaller.

### Slice 2: Near-time dates

- **Status:** merged in #387
- **Merge:** on green

Lists, cards, and posts show near time, such as "Tomorrow, 7:00 PM" and "5 min ago", with the full date as the title. They stay right while a page is open.
Home's Meetup cards add a countdown from 2 to 6 days ahead.

Rules:

- Show near time with `NearTime` from `#platform/web` and one of its formats: `formatNearStart`, `formatNearDay`, `formatNearPosted`, or
  `formatNearPostedInline` after other words. Add `formatCountdown` where a countdown helps, with a limit of 14 days on the Meetup page.
- Near-time functions and `groupByDay` take the viewer's zone and the current time. Tests pass both.
- `useNow` is the only clock for near time: one shared timer that stops when nothing reads it or the page is hidden.
- Full dates stay in the Activity Log, reports, Meetup change comparisons, series dates and reviews, ballot options, the cancellation review, the
  latest-version panel when editing, a Quick Invite's own page, and a photo button's accessible name. Use `formatPostedAt` or `formatMeetupStart`
  there.

### Slice 3: Phone bars and masthead

- **Status:** merged in #391
- **Depends on:** Slice 1
- **Parity:** X1
- **Merge:** on green

Every page opens with a masthead. On phones the bar above it holds the community and the account on main pages, and the way back, the title, and the
page's actions on deeper pages. Every deeper page now names its parent, and Light and Dark are in the account menu. The
[UI style guide](../ui-style-guide.md#platform-header) documents both.

Rules:

- `PageHeader` draws the masthead and fills the bar. A page passes `plain` when it is a job, and its way back as `ancestors` or `back`.
- Declare a page's actions once, as data in `actions`. They are buttons in the masthead, and move into the bar on a phone page with a way back.
- A page without `ancestors` or `back` gets the place bar, so every new deeper page names its parent. The `page-bars` journey walks every route.
- A page that cannot be shown renders `PageUnavailable`, which goes to Home or Your Communities and names nothing that was there.
- The phone bar is 52px, grows with enlarged text, and keeps room for the title, so nothing moves on scroll. Give it no `filter`, `backdrop-filter`,
  `transform`, or `will-change`.
- On phones the bar wears the community's palette, like the masthead. Text in the fade is checked in all twenty palette and mode combinations.

### Slice 4: Sheets, tray, and tab bar

- **Status:** merged in #402
- **Depends on:** Slice 3
- **Parity:** X1
- **Merge:** on green

On phones More and the community switcher open the same sheet, and Save changes floats as a card above an opaque tab bar. Android's Back closes an open
dialog before it leaves the page. The [UI style guide](../ui-style-guide.md#components) documents both.

Rules:

- Use `Sheet` for a short list of choices over the page, with its rows in a `sheet-rows` list. Render it only while it is open, and stop when its page,
  community, or account changes. In the shell, `useOpen` does that.
- Use `Tray` for the page's one decision. Render at most one, right after the facts it asks about, and never inside an element with a `transform` or a
  `filter`.
- A page adds no spacing for the tray or the tab bar. Anything else fixed to the bottom of the screen keeps clear of `--bottom-bar` and `--tray-room`.
- The tab bar grows with enlarged text, so nothing assumes its height.
- Android's Back cancels the open `dialog` as Escape does, so every dialog handles `cancel`.
- The line under a community's name in the switcher starts with "Current community" where it applies. `detail` adds to it.

### Slice 5: Meetup page and one-tap reply

- **Status:** merged in #418
- **Depends on:** Slice 2, Slice 4
- **Parity:** M1, M6, M7
- **Merge:** on green

A Meetup's page shows what, when, and where, then one reply that saves when tapped and shrinks to the saved answer. A hybrid Meetup first asks how the
member will join, and No offers reasons that also save in one tap. Who's Coming leads with the member's own row.

Rules:

- Use `ReplyControl` for a reply anywhere. It owns the write and no layout. Give back what `onRead` hands over as `meetup`, because the next reply is
  sent against it.
- Show only a saved reply as saved. An uncertain one says so, and Try again repeats the same operation. A reply refused because something changed is
  never sent again for the member.
- When a tap swaps what is under the finger, the new controls ignore presses for half a second, with `data-settling`.
- A Meetup takes one change at a time. A reply waits while Confirm or Cancel is on its way, they wait for a reply, and all wait while a series date
  moves to its own address. Give each Meetup in a list its own `ReplyControl`, and do not remount it when a series date's id changes.
- Who is listed depends only on the API. `isViewer` marks the viewer's own row and adds nobody.
- A pending or uncertain reply, or an open sheet, holds back live updates and release reloads. An answer that is only open for a change does not.
- The organizer confirms in the tray. In a series, where the organizer also replies, Confirm is in the pills.

### Slice 6: Community Home

- **Status:** merged in #425
- **Depends on:** Slice 5
- **Parity:** H1, H2, H3, H4, H5, H6, H7
- **Merge:** on green

Home greets the member, shows what needs their attention, and lets them answer the first Meetup invitation in place.
Meetup changes and the four-row Recent Activity preview expand on Home.

Rules:

- Use `NeedsReplyFeature` for the first invitation and `AgendaPreview` with `ReplyChip` for the other invitations. Next Meetup takes the feature
  surface when there is no invitation.
- Derive `needsReplyTotal` from the same filtered query as its three rows. Home, the dashboard, and the switcher share the series and block rules.
- Keep the reply card's component key stable when a series date gets its saved id. Keep an answered card for the visit, including live refresh and
  access rechecks. An access recheck closes any unsaved reply sheet.
- On Home, change notices expand and dismiss in place. Recent Activity groups adjacent items of selected types from the same local day. Focus the
  first newly visible row on expansion.
- Unread shows only positive counts. Announcement activity links to the post and includes its author and a bounded public excerpt.

### Slice 7: Meetups page

- **Status:** merged in #426
- **Depends on:** Slice 6, Slice 9
- **Parity:** H2, M9
- **Merge:** on green

Meetups opens with planning links, the first reply, open time ballots, and a day-grouped agenda. Upcoming keeps Propose within reach and shows changes
on the affected Meetup. Home keeps the change comparisons and dismissal.

Rules:

- Use the same reply card and stable Meetup identity on Home and Meetups. On the list, keep pending replies and retries in place while new data arrives.
- Group the Meetups list by the viewer’s day in either direction. Keep one visible entry per Meetup, with its reply and change status on the item.
- Upcoming still represents a series by one active date. A superseded cancelled occurrence is reachable on Home and the series dates.
- Keep the Upcoming and Past links stable and move focus when a retry or pagination control goes away.
- Count the full set of proposals the member can answer before pagination and use the same filter to choose the first replies. Keep ballots and their
  retry independent from the agenda.

### Slice 8: Propose and edit forms

- **Status:** merged in #415
- **Depends on:** Slice 2, Slice 4
- **Parity:** M1, M7, M9
- **Merge:** on green

Proposing and editing a Meetup is an open form under What, When, and Where. Suggested times are cards, Date and Starts are separate, common lengths are
buttons, and Repeat and Time zone open sheets. The tray says what will be created, or what is still missing. The values sent, limits, and validation did
not change. The [UI style guide](../ui-style-guide.md#components) documents the choices under Fields and Choosing in a form.

Rules:

- `DurationField`, `SheetRow`, `splitStart`, and `joinStart` in `libs/meetups/web/src/form-parts.tsx` are for any form that plans a time.
- Use `TimeZoneSheet` from `#platform/web` to choose a time zone, rendered outside the form. It returns the name this browser accepts, so compare with
  `sameTimeZone` before treating a choice as a change: a new zone asks members to reply again.
- List zones with `timeZoneChoices` and show a saved one with `usableTimeZone`, because some browsers know only a zone's older name.
- Name a zone with `timeZoneCity`. The stored value stays the full zone name.
- A form that is the page's one job keeps its submit enabled in the tray. Every press with problems shows all of them and focuses the first.
- Only the choice in the form says Both. The stored value and every other page say Hybrid.

### Slice 9: Communities Dashboard

- **Status:** merged in #401
- **Depends on:** Slice 2, Slice 3
- **Merge:** on green

The dashboard is one agenda across communities called Your Week, with the member's answer on each row, a switch for what needs a reply, and one unread
row per community. Its totals count every Meetup, and it leaves out organizers who have a block with the member. The
[UI style guide](../ui-style-guide.md#components) documents the agenda.

Rules:

- Draw a list of events with `Agenda` from `#platform/web`, and its loading state with `AgendaSkeleton`. A row names its community where rows come
  from several. `ReplyChip` supplies the labels Reply, Organizing, Going, Maybe, and Can’t go.
- [Phone playtest follow-ups, Slice 12](phone-playtest-follow-ups.md#slice-12--find-change-and-remove-a-reply-m1) places an eligible confirmed
  Meetup’s reply button beside its detail link. The Reply button remains available after removing an answer. An unanswered proposal’s Reply chip
  goes with its detail link in Agenda.
- A list merged from several that a limit cut short ends where the first was cut, and says so.
- A total comes from the same query as its list, so it follows the same block and access rules.
- New fields in the dashboard response stay optional to the page, for a release in progress.

### Slice 10: Your Communities and switcher details

- **Status:** merged in #416
- **Depends on:** Slice 4, Slice 9
- **Merge:** on green

Your Communities opens with a greeting and a preview of Your Week, then one row per community with its replies needed, next Meetup, and unread count. The
switcher shows replies needed too, with their sum under Communities Dashboard. Both read `GET /api/me/communities/overview`. The [UI style
guide](../ui-style-guide.md#visual-hierarchy-and-layout) documents the rows.

Rules:

- An area adds to these rows through `overview` on its `AreaSource`. A number shown there uses the same query and block rule as the list it counts, so it
  agrees with the dashboard.
- The overview holds ids, counts, and a start, never a name or a title, and is never cached.
- A failed overview or week leaves the rows with their purpose and links. Only a failed list fails the page.
- `PageHeader` takes a `headline` that stands in for its title on screen. The title stays the page's `h1`. Use `greeting` from `#platform/web` for the
  greeting.
- `AgendaPreview` shows the first few agenda rows in a featured surface. [Mobile follow-ups, Slice 8](mobile-follow-ups.md#slice-8-explain-when-a-changed-meetup-needs-another-reply)
  gives `repliesNeeded` proposal-specific wording for the community rows and switcher.
- The old unread route stays until Slice 17. Nothing in the app reads it now.

### Slice 11: Chat band, bubbles, and composer

- **Status:** merged in #403
- **Depends on:** Slice 2, Slice 3
- **Parity:** C1, C7
- **Merge:** on green

Chat opens with one tinted band of place bar and feed tabs, and messages sent close together share one name, time, and avatar. The composer is a pill with a
round send button, and the round jump button counts every message that arrives while the reader is further up. The
[UI style guide](../ui-style-guide.md#spacing-and-layout) documents the sizes.

Rules:

- A main page that hides its masthead gives the place bar its icon actions with `PageHeader`'s `placeActions`. A page with a way back uses `actions`.
- `groupsWithPrevious` alone decides groups. A row takes `grouped` and `last` from it, and every row gives its sender and time to assistive technology.
- Words, quotes, and photos are `MessageBubble`'s children. Anything with its own controls goes in `cards`, under the bubble, as a `.chat-card` or
  `.chat-poll`.
- The reader's place is held on `.chat-message-body`. Whatever comes and goes above the words stays outside it.
- Arrivals join the timeline whenever it reaches the newest message, also while the reader is further up. Only a window that stops short leaves them out.
- The feed tabs read their counts from `useFeedUnread`, which shares the navigation badge's request.

### Slice 12: Announcements, Messages, and message actions

- **Status:** merged in #417
- **Depends on:** Slice 4, Slice 11
- **Parity:** C2, C3, C5, C6
- **Merge:** on green

Announcements are post cards with the newest first and a dot on each post that was unread when the page opened. Messages shows each conversation's last
line and time, a conversation has the detail bar on phones, and message actions are rows in the shared sheet with Copy text.

Rules:

- `newest=true` on the message read returns the newest page. Only Announcements asks for it, through `ThreadSource.newestFirst`.
- Newest first, an arrival never moves the reader. Only their own post or the jump button takes them to the top.
- Show a message the viewer just sent with `addSent` from `useThreadSync`. It keeps newer messages that are not loaded within reach.
- Unread dots come from the read position the page opened with. A linked post marks nothing read.
- A conversation's `lastMessage` goes to its two participants, for the Messages list only. Never put it in notifications, Home, or logs.
- A thread with `ThreadSource.detail` has the detail bar on phones, with its own title, way back, and actions.
- A sheet about one thing shows that thing under the title, then its choices as `sheet-rows`. A copy is confirmed by the shared notice, and a failure
  stays in the sheet.
- Hidden text inside a clipped line needs a positioned parent, or it widens a phone page.

### Slice 13: Reply from a Meetup shared in Chat

- **Status:** merged in #424
- **Depends on:** Slice 5, Slice 11
- **Parity:** C12, M1
- **Merge:** on green

Community Chat shows a calendar tile, local near time, and the viewer's reply on a shared Meetup. Members can answer, change, or clear their reply from
the card. Hybrid joining and optional No reasons open in sheets. Every copy of the card follows the same reply.

Rules:

- Meetups projects each reader's own answer through the shareable interface. Store only the scoped Meetup reference and send only a change signal.
  Joining mode, decline reason, and name visibility stay in the member's Meetup detail read.
- Reserve the reply slot and load `ReplyControl` when an eligible card needs it. Longer steps open in sheets, keeping the surrounding messages in place.
- Keep one control per card and serialize requests for the same Meetup. Keep the card mounted when a series date gets a saved ID. Change reads the
  current Meetup before offering edits.
- When replies close, keep the member's saved answer and move focus to the Meetup link if the reply control had it. A card whose source is unavailable
  keeps its type and an unavailable sentence.

### Slice 14: Members, profiles, Discussions, and About

- **Status:** merged in #419
- **Depends on:** Slice 2, Slice 4
- **Parity:** D1, D2
- **Merge:** on green

Members and Discussions use divided lists. Profiles open with a larger portrait and a facts card, Discussions has a create tray and separate post cards,
and About puts the purpose and guidelines before the community page links.

Rules:

- Put directory badges beneath the member name so each one can wrap.
- Put Message or Edit Profile below the masthead. Use `PageAction.inMenu` for an action that belongs in the phone bar's More actions menu even when
  it stands alone.
- Keep owner-named profile groups in plain headings and keep consent and shared values in their existing contexts. Milestone dates stay out of the
  masthead, directory and summaries.
- The phone Discussions tray and desktop masthead action jump to the inline form and keep its draft. Hide the tray while the keyboard is open.
  Replies and outcomes stay in the page, with text that identifies an outcome.

### Slice 15: Quick Invites, Find a Time, Activity Ideas, and series

- **Status:** merged in #423
- **Depends on:** Slice 5, Slice 8, Slice 9
- **Parity:** H5, H6, M9
- **Merge:** on green

Quick Invites and Activity Ideas have row lists and create trays, with shared form controls and save trays. Find a Time uses full-date choices and saves multiple votes together. Series dates use an agenda with each occurrence’s reply, and reviews retain complete dates.

Rules:

- Use one create tray after the list. The create or edit form has its own submit tray.
- For a ballot, keep save, clear, conflicts, and retries with the vote tray. Keep the full date visible on each selectable row and preserve the existing vote visibility rules.
- Use the shared agenda for series dates, with full dates in headings and link names. Show each reply on its own date. Cancelled takes priority in the chip, and a confirmed date without a reply gives its status in the supporting line. Keep complete dates in every series review.

### Slice 16: Admin, account, sign-in, and Help

- **Status:** merged in #420
- **Depends on:** Slice 4
- **Merge:** on green

Admin groups its destinations under section labels. Single settings forms use the shared save bar with Discard and a navigation guard. The Appearance sample displays
a masthead and Meetup date tile in the selected mode. Help, Notifications, and invitation content wraps at narrow widths with enlarged text.

Rules:

- Keep the icon tile and chevron on Admin setting links. Give each group a section label.
- Use the shared save bar and navigation guard for a single settings form. Keep saves beside their fields when several independent forms share the page.
- Choose a community time zone in `TimeZoneSheet`. Name the zone by city and send the original stored zone as the expected value.
- The Appearance sample scopes the draft palette and mode to itself. Its sample controls stay out of the tab order.
- Put sign-in feedback beside the password. Keep the original field order, autocomplete, and account and invitation access rules.

### Slice 17: Retire the old patterns

- **Status:** merged in #427
- **Depends on:** Slice 5, Slice 6, Slice 7, Slice 8, Slice 9, Slice 10, Slice 11, Slice 12, Slice 13, Slice 14, Slice 15, Slice 16
- **Parity:** X1
- **Merge:** on green

The current shell and controls are documented in the UI style guide. This slice supersedes Slice 10's temporary rule for older tabs by removing the
unread-only endpoint. The communities overview remains. The shared agenda styles load with the app. The phone route journey checks one heading, at
most one feature surface and tray, room above the bottom bar, and 44px action targets.

Rules:

- Use the communities overview for cross-community unread counts. It preserves the shared counting rules and returns a row per active membership.
- Load shared agenda CSS from the app stylesheet so every agenda has its styles on a direct visit.
- Add new routed layouts to the 320px journey, and check that a keyboard or the bottom bar leaves the page's action reachable.

### Slice 18: Demo Login

- **Status:** merged in #502
- **Merge:** on green

Demo Login is on the signed-out Sign in and Create account pages of every web build.

Rules:

- The phone app shows no demo entry, so a new demo entry checks `isNative`.

### Slice 19: Photos in direct conversations

- **Status:** merged in #499
- **Merge:** on green

The conversation response carries the other member's community photo version, and direct conversations show that photo beside their messages and on
the phone's Messages rows.

Rules:

- Draw the other member’s name and photo on loaded direct messages from the current conversation header (`ThreadSource.present`), never from what was
  stamped when a message was parsed.
- A direct conversation's `otherMember` name and photo version are both null once that member is no longer active. Take the photo only from the
  community's own membership photo, never the account photo.

### Slice 20: Editing a Meetup with an unsupported time zone

- **Status:** merged in #498
- **Merge:** on green

The Meetup editor no longer goes blank for a saved time zone the browser does not know. It opens with the server's reading of the start, keeps the
start, zone, and offset through unrelated edits, including "this and following", and asks for another zone before it moves the start.

Rules:

- A form that edits a saved start must not assume the browser knows its planning zone. Meetup details give editors `planningStart` for that case.

### Slice 21: Refreshing a link to a Chat post

- **Status:** merged in #501
- **Merge:** on green

A refresh keeps the known ends of a timeline when the refreshed page stops short of them. It also stops a false "newer" flag from holding back a
missed post during catch-up.

Rules:

- A page's `hasOlder` and `hasNewer` describe that page's ends. Apply `true` to a loaded window only when the page reaches that end. `false` holds
  from further in, but do not clear `hasNewer` from a page older than the changes already caught up.

### Slice 22: Keep Chat confirmations clear of the composer

- **Status:** merged in #500
- **Merge:** on green

The confirmation clears the composer on every screen size, and goes back to its usual place on pages without one.

Rules:

- A fixed or floating control that must clear the Chat composer reads `--composer-top`, which exists only while the composer is mounted.

### Slice 23: Community pages when the browser lacks the time zone

- **Status:** merged in #507
- **Merge:** on green

A browser that lacks a saved time zone can use community pages, Meet Again, new meetups and ballots, time suggestions and the daily roundup.

Rules:

- Never format or compute with a zone from the server without first checking that the browser knows it. Show the device's zone and name it, or ask for
  another; never guess a saved value.

### Slice 24: Messages skipped when a conversation refreshes far behind

- **Status:** merged in #506
- **Merge:** on green

A conversation tracks where its loaded messages end without a gap. Refreshes, catch-up, sends, resets, and late pages never join messages across a
hole. Community Chat and direct conversations fill what they missed through catch-up. Announcements still offer it.

Rules:

- Join a page to a loaded thread only when it meets the window. Record the new end in `windowEnd`, never from the last message shown, which can be the
  member's own.
- Change `hasNewer` only through `noteNewer`, after setting `windowEnd` and the cursor and before changing the messages. Close it only from a page at
  least as recent as the change cursor, because catch-up holds back new messages while it is set.
- Follow the bottom only when `hasNewer` is false. The end of a short window is a reading position.

### Slice 25: Chat stops updating while a request hangs

- **Status:** merged in #511
- **Merge:** after testing

Each request made for catch-up is cancelled after 30 seconds, its body included. Chat then tries again when anything asked meanwhile, or shows the
existing retry, which stays until something arrives or the member presses it. A return after longer than that starts over at once. Messages, the
draft, and the reading position hold.

Rules:

- Make requests for catch-up through `ask` in `use-thread-sync.ts`, which gives each its own deadline. Never put one deadline on a whole catch-up,
  because each page that arrives is progress to keep.
- Take the catch-up error away only after changes are in place, after a reset's reload succeeds, or when the member presses the retry. Never when an
  automatic try starts.
- Give no deadline to a send or an upload. The server can have accepted it.
- Timers can stand still in the background. Compare the clock as well when the page returns.

### Slice 26: Message lists that stay stuck on a hung request

- **Status:** authorized on Dec 25, 2026
- **Merge:** after testing

Picked for a build by the user on Dec 25, 2026.

Found while building Slice 25 in [#511](https://github.com/folkstead/folkstead/pull/511), and there before it. Read in the code, not reproduced. Two
more places in Chat wait forever for a request that neither answers nor fails:

- **The Messages list and its unread count.** `loadDirectInbox` in `direct-inbox.ts` reads one at a time without a time limit. While one read hangs,
  live updates, focus, and coming back online only ask for another behind it. The list and count stay old until the page reloads or the member
  changes community.
- **Load earlier messages, Load earlier announcements, and Load newer announcements.** The button stays disabled until the browser reports that it is
  back online or the conversation is reopened.

Give up on these requests as Slice 25 does for catch-up. The list then reads again when anything asked meanwhile, and keeps what it shows until an
answer comes. A load button works again and the existing error says so.

**Verify** Hold each request open in turn. The list and its count recover without a reload once requests answer again. Each load button can be
pressed again and loads the messages. The draft and reading position hold.

### Slice 27: A message that hangs while sending

- **Status:** authorized on Dec 25, 2026
- **Merge:** after testing

Picked for a build by the user on Dec 25, 2026.

Found while building Slice 25 in [#511](https://github.com/folkstead/folkstead/pull/511), and there before it. Read in the code, not reproduced. When
a send or a photo upload neither answers nor fails, the message keeps showing "Sending message". The member cannot retry or discard it, or send
another, until the page reloads.

After a while, offer the existing **Retry** beside the message without saying that it failed, because the server may have accepted it. A retry keeps
the same idempotency key, so the message is posted once. Decide what **Discard** says when the message may already be posted. Large photos on a slow
connection must not be interrupted while they still make progress. This refines Slice 25's rule that sends and uploads get no deadline.

**Verify** Hold a text send and a photo upload open in each kind of conversation, once before the server gets it and once after. The member can retry,
the message appears once, and the next one can be sent. A slow upload that still moves is left alone.

## Considered and set aside

- **Keeping the switcher or avatar on detail bars.** The quieter bar won; both are one step back.
- **Merging Your Communities and the dashboard.** A preview and a link keep both addresses and jobs.
- **Meetup Changes on both Home and Meetups.** It repeats the same notice.
- **A masthead in Chat.** Chat keeps its full height for the conversation.
- **Changing the two date functions for everyone.** Logs, comparisons, and reviews need exact dates.

## Risks

- **A reply by accident.** One tap writes, and a Yes can post an attendance notice. That notice already waits ten seconds, Change stays visible, the
  tray ignores taps while it swaps, and a second tap never clears a reply.
- **A reply to the wrong details.** Every write names the proposal it answers. The server refuses a reply to a changed Meetup, and the member is asked
  again on the page, on Home, and in Chat.
- **The tray in the way.** Keyboards, home indicators, and large text differ by device. Slices 4, 5, and 8 also try the tray in the phone app.
- **Reading order and focus.** A floating tray is drawn last but read after the facts, and sheets and answered cards remove the control that had
  focus. Slices 4, 5, and 6 say what is read and where focus goes.
- **Old tabs after a release.** Home, dashboard, and direct message responses reject unknown fields, so a tab left open over a release can show a
  section's error until it reloads. New clients treat new fields as optional, and the release prompt brings old tabs forward.
- **Content crossing communities.** New counts, answers, and sheets are dropped on switching, and tests cover the overview and card fields.
- **Contrast and stale words.** Twenty palette and mode combinations cannot be judged by eye, so the theme journeys check each pair. One clock updates
  every near-time label.
- **Journeys that select old labels.** Save RSVP, Refresh, and "Back to" are in many journeys. The slice that changes a label changes its selectors,
  and no old label stays only for a test.
