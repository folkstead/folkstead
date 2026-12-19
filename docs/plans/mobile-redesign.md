# Mobile redesign

**Status:** proposed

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
    dismiss.
18. **Forms.** Suggested times are selectable cards, duration is option pills, mode is a segmented switch, and Repeat and Time zone are rows that open
    a sheet with zones named by city. Submit sits in the tray with a one-line summary.
19. **Your Communities** stays separate from the dashboard. It opens with a "Your week" preview that links there, then one row per community with
    replies needed, next meetup, and unread count. "Your name here is…" shows only when names differ. Create a community moves to the end.
20. **Wider screens** keep the docked tabs and two-column layouts and take the same language. The tray is an inline panel above 620px.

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

- **Status:** in progress
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Shared visual language](mockups/mobile-redesign/1.html)

**Outcome** The tokens, type roles, and shared controls of the new language are documented, and every page uses them.

**Changes for members** Titles turn from accent to ink, section headings become small labels without icons, buttons and fields are rounder, and date
tiles look like a calendar.

The slice covers:

- Decisions 3, 4, 5, and 9 at every width, except the top bar. `PanelHeading` becomes `SectionHeading`, with slots for a count and one link (default
  3). `IconTile` stays for settings rows and facts.
- `.featured-surface` becomes the feature surface. An `info` `Notice` becomes an unboxed row with a status label; a `danger` confirmation keeps its
  surface.
- Fields: 48px control, 12px radius, hint, then an error with an icon and a 2px destructive edge that does not move the text. The unread badge is
  18px, ringed in the color behind it. `Avatar` shows two initials, or one for a single word.
- Documents: Visual Language, Color and Themes, Typography, Surfaces and Elevation, and the Fields, Notices, Icon tiles, Badges, and Avatars
  components. Supersede Card icons in [Visual foundation](visual-foundation.md) and the featured roles in [UI hierarchy](ui-hierarchy.md) Slices 1 and
  2.

**Verify** Extend `controls.spec.tsx` for the heading, notice, and initials, including an emoji and a non-Latin name. Extend `expectReadable` with any
missing pair and run `community-themes` and `display-mode`. At 390px, Home, a Meetup, Members, and Admin show ink titles and labels without icons. At
320px a field error keeps the next field in line.

### Slice 2: Near-time dates

- **Status:** in progress
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

**Outcome** Dates read the way people say them wherever the exact date is not the point.

**Changes for members** "Tomorrow, 7:00 PM" and "5 min ago" replace full dates in lists and posts.

It shares no control with Slice 1, so both can start at once. They edit three of the same page files, where Slice 1 merges first. The slice covers:

- Near-time functions in `libs/platform/web` that take the current time and the viewer's zone, a `useNow` hook, and one `<time>` component with the
  full date as its title. The dashboard's `groupByDay` moves there. `formatPostedAt` and `formatMeetupStart` stay as they are, and callers change one
  at a time, because some need the exact date.
- Near time for Discussions, Chat pins, Search Messages, photo captions, Recent Activity's posted items, Home's Meetup cards, and Quick Invites in
  lists, on Home, and in Chat.
- Full dates stay in the Activity Log, reports, Meetup change comparisons, series dates and reviews, ballot options, the cancellation review, the
  latest-version panel when editing, and a photo button's accessible name.
- `useNow` is one shared timer: each minute while visible, at local midnight, and when the page returns to view, so an open tab never says "Tomorrow"
  a day late.
- Documents: the date rules in Visual Hierarchy and Layout, and the note in [React reuse cleanup](react-reuse-cleanup.md).

**Verify** Table tests beside `posted-at.spec.ts` cover every threshold in default 6, midnight, a daylight saving change, New Year, and a clock that
advances an open page. Run `recent-activity`, `discussion-activity`, `quick-invites`, and `community-home`. At 390px a Meetup tomorrow reads
"Tomorrow, …" on Home and keeps its full date in a change notice.

### Slice 3: Phone bars and masthead

- **Status:** in progress
- **Depends on:** Slice 1
- **Parity:** X1
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Phone bars and masthead](mockups/mobile-redesign/3.html)

**Outcome** Every page opens with a masthead under a calm bar that says where you are.

**Changes for members** On phones the header shows only the community and your account on main pages, and only the way back on deeper pages. Light and
Dark move into the account menu.

The masthead is built from Slice 1's Display role and tint. The bar and the masthead ship together because they share that tint. The slice covers:

- `PageHeader` draws the masthead for every page. A page passes `plain` when it is a job (decision 7): create and edit forms, account pages, Admin,
  sign-in, and errors. Above 620px the band sits inside the content column with a 22px radius.
- Place bar on Home, Meetups, Discussions, Members, Profile, and Admin, and above Chat's current header until Slice 11. Your Communities shows the
  brand and the account button. Signed-out pages and an opened invitation keep the brand, version, and display mode button.
- Detail bar everywhere else. Its link is the page's `BackLink` or else its nearest breadcrumb, and appears once: in the bar on phones ("Meetups",
  read as "Back to Meetups") and above the header on wider screens, where breadcrumbs stay. The title that fades in is hidden from assistive
  technology, because the `h1` already says it.
- Page actions are declared once. On phones one action is an icon button and several go in a More actions menu; on wider screens they stay buttons.
  This replaces `.page-toolbar` and `barAction`.
- The bar grows with enlarged text. It still uses no `filter`, `backdrop-filter`, `transform`, or `will-change`, because the switcher sheet is fixed
  inside it.
- The account button shows the member's initials inside a community and the person icon elsewhere, always named "Account menu". The menu gains Light
  and Dark (default 10) at every width, and the saved choice still applies before first paint.
- Every page with a detail bar names its parent, because the bar is the only way out where there are no tabs. These name none today. Notifications,
  Usual Times, Sign-in Methods, Account Setup, platform Help, and the two Staff lists go back to Your Communities. Community Help and Community Setup
  go to Home, Edit Profile to Profile, and Search Messages and Daily Tips to Chat. A page opened from a setup checklist goes back to the checklist. A
  failed, offline, or unavailable page goes to Home inside a community that loaded, or else to Your Communities, and names nothing that was there.
- Documents: Platform Header, the top bar rule in Spacing and Layout, and the Back link, Page toolbar, and Page header components. Supersede the
  shrinking bar in [Visual foundation](visual-foundation.md), the phone rules in [Sticky breadcrumbs](sticky-breadcrumbs.md) decisions 2 and 3, the
  bar title in [UI hierarchy](ui-hierarchy.md) Slice 3, and the phone brand link in [Open your last community on launch](last-community-on-launch.md).

**Verify** Update the `page-title`, `scroll-state`, and `community-switcher` specs, the `sticky-header`, `mobile-nav`, `community-switcher`,
`display-mode`, `community-themes`, `last-community`, and `community-navigation` journeys, `chooseDisplayMode` in their shared `theme.ts`, and those
that select Refresh or "Back to". A test walks every route and finds a place bar, the brand, or a back link, including on a failed and an unavailable
page. At 320px a long community name truncates and both controls stay 44px. On a Meetup, Tab goes skip link, back, actions, page. Scroll: the title
appears and nothing moves.

### Slice 4: Sheets, tray, and tab bar

- **Status:** in progress
- **Depends on:** Slice 3
- **Parity:** X1
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Sheets, tray, and tab bar](mockups/mobile-redesign/4.html)

**Outcome** One sheet and one tray that later slices reuse, first in the switcher, More, and the save bar.

**Changes for members** More slides up as a sheet like the switcher, and Save changes floats as a card above the tabs.

Slice 3's place bar opens the sheet, and both slices change the same frame. The slice covers:

- `Sheet`, built on `ModalDialog`: a title, a visible Close button, and the page behind it inert. Escape, the backdrop, and the Android app's back
  button close it. For that, `libs/platform/web/src/native.ts`, which today always goes back or minimizes the app, first cancels an open `dialog` as
  Escape does, without importing `libs/ui`. Focus returns to its opener, or to the `h1` when the opener is gone.
- The switcher uses it on phones and stays a menu on wider screens. Rows have the mark, name, count, and a slot for the line Slice 10 adds; the
  current community says so in text. More lists the remaining tabs and Help, with the current page marked.
- `Tray`: above the tab bar and safe area, at most one per page. In the document it is a labelled region right after the facts it asks about, so
  assistive technology does not reach it last. It reserves its own height at the end of the page and for focus scrolling, and toasts rise above it.
  While the on-screen keyboard is open it returns to the page flow, so it never covers a field.
- `SaveBar` becomes the tray's first user, with its Discard, errors, and leave guard unchanged. The tab bar is opaque `card` with the ringed badge.
- Documents: Community Navigation, Saving Changes, and new Sheets and Trays components. Supersede the popover in [Reference
  findings](reference-findings.md), the sheet in [Community switcher](community-switcher.md), and the translucent tab bar in [Visual
  foundation](visual-foundation.md).

**Verify** Add sheet and tray tests to `controls.spec.tsx` for focus return, a missing opener, Escape, and the keyboard, and the back button with and
without an open dialog to `native-shell.spec.tsx`. Update `community-switcher`, `mobile-nav`, `community-areas`, `help`, `profile-dates`, and the
other journeys that open More. At 320px with every tab on, More scrolls and its last row clears the home indicator. Edit a profile: the tray clears
the tabs, and typing in the last field never hides it.

### Slice 5: Meetup page and one-tap reply

- **Status:** in progress
- **Depends on:** Slice 2, Slice 4
- **Parity:** M1, M6, M7
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Meetup page and one-tap reply](mockups/mobile-redesign/5.html)

**Outcome** A member reads what, when, and where, and answers with one tap that they can change.

**Changes for members** Yes, Maybe, and No save as soon as you tap them, except on a hybrid Meetup, which first asks how you'll join. There is no Save
RSVP button.

It needs Slice 4's tray and sheet and Slice 2's countdown. The slice covers:

- Page order from decision 13. Facts show the date, time, place, meeting link, arrival note, and organizer. Share in Community Chat, View series
  dates, Meet again, and the calendar actions are pills under today's conditions, so calendar actions still need a confirmed, upcoming Meetup.
  Refresh, Edit meetup, and Cancel meetup go in the bar's menu.
- A reply control that owns the write and no layout, so Home and Chat can reuse it. A tap disables all three answers, marks one pending, and sends the
  proposal revision, reply version, and one operation key. A second tap does nothing. The write returns only an id, so after a save or a refused reply
  the control reads that Meetup's existing detail response. It gives the reply version that Change and a No reason send next, and tells a changed
  proposal from a reply changed elsewhere or closed replies. If that read fails after a save, the reply still shows as saved and Change waits for Try
  again.
- Hybrid: Yes or Maybe opens a sheet with In person, Online, and Save. Closing it saves nothing.
- No saves, then offers the reasons as chips that save in one tap, with "The organizer sees how many chose each reason, never who."
- **Saved:** the tray shows default 7's line, Change (default 8), and, after Yes or Maybe while Attendee Names is on, how your name appears with the
  Privacy link. It ignores taps for half a second after it swaps, so a double tap cannot reach Change. The toast says "Reply saved." and focus moves
  to the tray's status line.
- **Uncertain or offline:** the tray says the reply may not have been saved and offers Try again with the same key. It does not show the answer as
  saved.
- **Stale:** the page refreshes and the tray asks again: "This meetup changed. Check the details, then reply." It never resends for the member. If
  only their reply changed elsewhere, it shows that reply. An open hybrid sheet stops accepting Save.
- **Closed:** a cancelled, past, or lost-access Meetup has no tray, and the page says why where it does today. A series organizer replies in the tray
  and finds Confirm in the pills.
- **Confirm and Cancel** keep today's wording, stale acknowledgement, and retry. Confirm's messages show where its button is: in the tray, or under
  the pills for a series organizer. Choosing Cancel meetup opens the review inline below the masthead, scrolled clear of the bar, with focus on its
  first control. Its errors and retry stay inside it, Confirm stays disabled while it is open, and Keep meetup returns focus to More actions. After
  either change, focus moves to the `h1`.
- The unsaved-changes guard no longer covers replies. A pending or uncertain write, or an open sheet, still holds back live updates and release
  reloads.
- Who's coming counts going, maybe, and can't. "Haven't replied" appears only when the API sends it, to the organizer. Attendees gain an optional
  `isViewer`, so your own row leads, tinted, as "You". Who is listed does not change: a member who hides their name has no row, even for themselves,
  and nobody has one while Attendee Names is off. Others have initials, because the response carries no member id or photo. Mode shows only on hybrid.
  Decline totals stay in a second card for those who see them now.
- The usual-times reminder sits under the facts after a reply. Above 620px the reply opens the second column.
- Documents: Saving Changes. Supersede the explicit save in [Meetup follow-ups](meetup-follow-ups.md) (RSVP and attendance rules, section 16),
  [Meetups and Chat](meetups-and-chat.md), [Community Dashboard](community-dashboard.md) Slice 3, and [UI hierarchy](ui-hierarchy.md) Slice 4.

**Verify** Update the `meetup-details`, `decline-reasons`, `meetup-live`, and `attendance-privacy` specs for a double tap, uncertain then retry, a
stale proposal, a reply changed in another tab, closing the hybrid sheet, a hidden name, a series date, and a stale and an uncertain confirm and
cancel. Replace Save RSVP in the ten journeys that use it, `meetups` and `meetup-decline-reasons` first. At 320px reply Yes: the tray becomes one row
and your row leads the list. Reply No: the chips wrap. Go offline and tap: Try again appears. A screen reader reads the question after the facts and
the result once.

### Slice 6: Community Home

- **Status:** in progress
- **Depends on:** Slice 5
- **Parity:** H1, H2, H3, H4, H5, H6, H7
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Community Home](mockups/mobile-redesign/6.html)

**Outcome** Home greets you, says what is waiting, and lets you answer the first invitation there.

**Changes for members** Home has a new order, replies in place, and a shorter Recent Activity.

It reuses Slice 5's reply control and write. The slice covers:

- Each needs-reply entry gains mode, place, duration, organizer, proposal revision, and reply version. The next Meetup gains the member's answer and
  duration. The response gains the total needing a reply, since its list stops at three.
- Masthead from defaults 1 and 2. The first invitation is the feature, with Yes, Maybe, and No; others are rows with a Reply chip. An answered card
  stays, with Change and the No reasons (default 8), and live updates do not remove it. A refused reply updates the card from Slice 5's read before
  asking again. With no invitations the next Meetup is the feature, and its empty state keeps Propose a meetup.
- Changes are rows with New time, Updated, or Cancelled, the old and new time, and Dismiss. Home shows three and expands the rest in place, because
  Slice 7 removes the list its link opens today.
- Start Something has Anyone free?, Propose a meetup, and, for those who can invite, Invite someone. Unread follows default 4 and is absent when there
  is none.
- Cards the study did not draw keep a place, never on the feature surface: Required Profile comes first; setup, reminders, and open Quick Invites
  follow changes; the notification prompt follows Unread; Ideas Gaining Interest comes before Recent Activity.
- Recent Activity follows default 5, and expanding moves focus to the first new row. Attendance and Quick Invites show when the event starts, because
  the response treats the moment someone acted as inexact.
- About is one row to the About page. The Discussions link goes, since its tab covers it, with its `homeCards` entry in
  `libs/contracts/src/features.ts` and its card in `apps/web/src/areas.tsx`.
- Home still hides its content while access is rechecked, so an open reply sheet closes unsaved. Above 620px, replies, next meetup, changes, and
  activity are the main column.
- Documents: the Home rules in Typography and Visual Hierarchy and Layout. Supersede the order and the link to all updates in [Community
  Dashboard](community-dashboard.md), and Home's calendar icon in [UI hierarchy](ui-hierarchy.md) Slice 2.

**Verify** Cover the greeting hours, summary rules, collapsing, and answered card in `community-home.journey.spec.tsx`, the new fields and isolation
in `meetups.spec.ts`, and the removed card in `areas.spec.ts`. Update `community-home`, `home-meetup-updates`, `recent-activity`,
`community-live-updates`, `activity-ideas`, and `quick-invites`. At 390px with two invitations, answer the first: it reads "You’re going" and stays.
Leave and return: the second is the feature. At 320px an empty community shows the greeting, the empty next Meetup, the pills, and About.

### Slice 7: Meetups page

- **Status:** in progress
- **Depends on:** Slice 6, Slice 9
- **Parity:** H2, M9
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Meetups page](mockups/mobile-redesign/7.html)

**Outcome** Meetups is one agenda, with what needs you above it and Propose always in reach.

**Changes for members** The Meetup Changes and Next Confirmed Meetup blocks go. Changes show on the Meetup's own row.

Slice 6 keeps every change reachable on Home and owns the reply card. Slice 9 owns the agenda rows. The slice covers:

- Masthead sentence: "1 needs your reply · 1 is choosing a time · next is Tuesday", leaving out empty parts. The response gains the total and entry
  fields Slice 6 added to Home.
- The pill row, with Find a time only while that feature is on, then a full-width Upcoming and Past switch that keeps its links, instant switch, and
  focus rules.
- Needs Your Reply uses Home's card, then rows. Choosing a Time lists open ballots, with a Choose chip only when the member can vote and has not, and
  keeps its own retry.
- Coming Up is the agenda: time, title, mode and organizer, then the answer, Organizing, or Cancelled. A Meetup shown above is not repeated. A change
  notice for a new time adds New time and, when the reply was lost, Reply again. The row does not count who is going, because the list does not carry
  it.
- Past uses the same rows, newest first.
- Propose is a pill in the tray, hidden on Past, and an ordinary button above 620px.
- Documents: the Meetups rules in Visual Hierarchy and Layout. Supersede the order and change block in [Meetup follow-ups](meetup-follow-ups.md)
  sections 1 and 3.

**Verify** Update `meetups.spec.ts` and the `meetups`, `meetups-switch`, `meetup-series`, `meetup-ballots`, `home-meetup-updates`, and
`meetup-live-updates` journeys. At 390px a cancelled Meetup sits in its day with a chip, and its notice can still be dismissed on Home. At 320px the
last row scrolls clear of Propose.

### Slice 8: Propose and edit forms

- **Status:** in progress
- **Depends on:** Slice 2, Slice 4
- **Parity:** M1, M7, M9
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Propose and edit forms](mockups/mobile-redesign/8.html)

**Outcome** Proposing a Meetup is mostly tapping, and the submit always says what you are about to create.

**Changes for members** Date and time are separate, durations are buttons, and time zones have city names.

It needs Slice 4's tray and sheets and Slice 2's short dates. Propose and Edit both change; the values sent, limits, and validation do not. The slice
covers:

- What, When, and Where as section labels with no outer card.
- Suggested times as one-choice cards that fill the date and time, with "Suits 6 of 9", the sharing boundaries, and the empty explanation as now.
- Native date and time inputs that together make the current start value. A missing half puts the error on that half. The question about a repeated or
  skipped hour stays under them.
- Duration pills for 1, 1½, 2, and 3 hours, and Other, which reveals the minutes field.
- Mode as In person, Online, or Both, keeping what was typed in hidden fields. The stored value and the label elsewhere stay Hybrid.
- Repeat and Time zone sheets. Zones are searchable by city and region, show the current offset, and start with the community's and the device's. The
  zone list moves from Admin settings into a shared control in `libs/platform/web`, because `libs/ui` cannot import the zone names from contracts.
- The tray says "Sat, Jan 9 · 2:00 – 3:30 PM · In person", or "Add a date and time.", beside Propose meetup or Save changes. It stays enabled;
  submitting with problems reports all of them and focuses the first. Series review, conflicts, and uncertain saves behave as now, with their buttons
  in the tray.
- Documents: Fields, and the inline-submit rule in Saving Changes. Update the layout in [Meeting slot discovery](meeting-slot-discovery.md) Slice 2.

**Verify** Test joining date and time, a skipped and a repeated hour, an odd saved duration, zone search and renamed zones, and first-error focus.
Update `meetups`, `suggested-times`, `usual-times`, `meetup-series`, `meetup-arrival-note`, `home-meetup-updates`, and `username-sign-in`. At 320px
with the keyboard open, the tray leaves the bottom and the field being typed in stays visible. Submit empty: every problem shows and focus is on
Title.

### Slice 9: Communities Dashboard

- **Status:** in progress
- **Depends on:** Slice 2, Slice 3
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Communities Dashboard](mockups/mobile-redesign/9.html)

**Outcome** The dashboard is one agenda across communities, with a filter for what needs a reply.

**Changes for members** Upcoming Meetups and Needs Your Reply become one list called Your Week.

It needs Slice 3's platform masthead and Slice 2's day headings, but no sheet or tray. The slice covers:

- Each Meetup in the response gains the member's answer, duration, and whether they organize it, and both lists gain totals (default 13). It stays one
  read over active memberships with Meetups on, and gains Home's block rule for each community.
- Display line "Your Week", the counts as a sentence, and a hidden `h1` of Communities Dashboard.
- A shared agenda in `libs/platform/web`, beside `groupByDay`, which `libs/ui` cannot import: day heading, time gutter, title, supporting line, and
  one chip. Rows here add the community's mark and name. The lists merge by start with no Meetup twice. If one was cut short, the agenda ends there
  and says so, so a day never looks emptier than it is.
- Agenda, Needs reply, and Unread as the segmented switch, with the server's totals. Unread has one row per community that names its feeds and links
  to the first, Announcements before Community Chat. Above 620px it is the second column instead.
- A confirmed Meetup with no answer has no chip.
- Documents: the agenda component. Supersede the panels, count pills, and unread lists in [Communities Dashboard](communities-dashboard.md) Slice 4.

**Verify** Cover totals, answers, a blocked organizer, and isolation between two accounts in the communities contract and API specs, and merging,
cut-off, and filters in `communities-dashboard.journey.spec.tsx`. Update `communities-dashboard` and `community-live-updates`. At 320px with long
names the time gutter stays aligned and no row has a date tile. Choose Needs reply: only Reply rows remain, and the count matches.

### Slice 10: Your Communities and switcher details

- **Status:** in progress
- **Depends on:** Slice 4, Slice 9
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Your Communities and switcher details](mockups/mobile-redesign/10.html)

**Outcome** Both places that list your communities say what is waiting in each.

**Changes for members** Community rows show replies needed, the next meetup, and unread messages.

It needs Slice 9's agenda rows and dashboard data and Slice 4's sheet rows. The slice covers:

- `GET /api/me/communities/overview`: unread count, replies needed, and next confirmed start for each of the caller's active memberships, never
  cached. The dashboard cannot supply this, because its lists run across all communities up to a limit. Communities cannot import Meetups, so
  `AreaSource` gains an optional `overview` beside `dashboard`, and Meetups supplies the replies and next start under default 13's block rule. Areas
  that are off contribute nothing. The old unread route stays until Slice 17 for tabs still open.
- The page, with a hidden `h1` of Your Communities: the greeting and a sentence; a Your Week feature with the first two agenda rows and a dashboard
  link; one row per community with its replies needed and next meetup, or else its purpose, and its count in its own color; and a dashed Create a
  community row last.
- "Your name here is…" shows on every row when the member's names differ, and on none when they match.
- Finish Account Setup stays first while setup is open. With no communities the page keeps today's empty state and has no feature. If the overview
  fails, rows show the purpose and every link still works.
- In the switcher sheet the supporting line shows replies needed only, and the dashboard row gives their sum.
- Documents: the community list rules in Typography and Visual Hierarchy and Layout. Supersede the counts and rows in [Community
  switcher](community-switcher.md).

**Verify** Test the endpoint for two accounts, a suspended membership, a blocked organizer, a feature that is off, and a series. Update
`communities.journey.spec.tsx`, `community-switcher.spec.tsx`, and the `community-switcher`, `first-community`, `guided-setup`, `isolation`, and
`last-community` journeys. At 390px the replies needed agree here, in the switcher, and on the dashboard. At 320px with nine communities the page and
sheet scroll and long names truncate.

### Slice 11: Chat band, bubbles, and composer

- **Status:** in progress
- **Depends on:** Slice 2, Slice 3
- **Parity:** C1, C7
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Chat band, bubbles, and composer](mockups/mobile-redesign/11.html)

**Outcome** Chat reads as a conversation, with one compact band above it.

**Changes for members** Each group of messages has one name and one avatar, yours sit on the right, and the feed tabs join the header.

It extends Slice 3's place bar and uses Slice 2's days. The slice covers:

- One band with the place bar, Search Messages as an icon, and the tabs Community, Announcements, and Messages, which keep their full accessible names
  and appear only for features that are on. Pins stay in a strip under them. The page keeps its hidden `h1`.
- Bubbles up to 88% wide: others in `card`, yours in `secondary` at the right. The existing five-minute grouping now also puts the avatar on the last
  bubble and the name and time above the first. Every message keeps its sender and time for assistive technology, and the name still opens the
  sender's card.
- Reactions overlap the bubble's lower edge with a full target. Polls, photos, quotes, notices, and Quick Invite cards keep their behavior and take
  the new card shape.
- Day chips in near time, and an unread line that reads New, named "New messages".
- A round jump button, still named "Jump to bottom". A pill composer with add inside it and a round send button that fills when there is something to
  send. Drafts, replies, attachments, mentions, failed sends, and Enter work as now.
- Loading older messages, resuming at the first unread, and live updates never shift the reader. Above 620px the feed list stays.
- Documents: the Chat rules in Cross-Screen Review and Spacing and Layout. Supersede the header and composer in [Community Chat](community-chat.md)
  Slice 3a, the width, author line, and dividers in its Slice 6, and the type roles in [UI hierarchy](ui-hierarchy.md) Slice 5.

**Verify** Extend `chat.spec.tsx` for grouping across senders, five minutes, midnight, the unread line, removed messages, and notices. Run every
`chat` journey, `direct-messages`, and `discussion-share`. At 320px a long unbroken word wraps. Scroll up and receive a message from a second account:
the view holds while the jump count rises.

### Slice 12: Announcements, Messages, and message actions

- **Status:** in progress
- **Depends on:** Slice 4, Slice 11
- **Parity:** C2, C3, C5, C6
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Announcements, Messages, and message actions](mockups/mobile-redesign/12.html)

**Outcome** Announcements read like a noticeboard, Messages like a list of people, and message actions use the shared sheet.

**Changes for members** The newest announcement is at the top, Messages shows the last line of each conversation, and you can copy a message's text.

It builds on Slice 11's band and bubbles and Slice 4's sheet. The slice covers:

- Announcements as post cards (default 11) with author, near time, body, reactions, and a dot with "Unread" in text. The author's role is not in the
  response, so it is not shown. Earlier divides off the posts already read. Those who can post keep the composer at the bottom; others see who posts.
- Newest first changes how Announcements loads, and only Announcements. Today it opens around the first unread post, so many unread posts can leave
  the newest unloaded. The message read gains an option for the newest page, and older pages load at the end. Dots, on older pages too, come from the
  read position the page opened with, which then moves to the newest post seen (default 11). A new post joins at the top without moving the reader,
  and the jump button goes up. A linked post opens the posts around it in the same order, with newer ones loading above, and as now marks nothing
  read.
- Messages rows: avatar, name, last line, near time, and unread or muted, with a New message link. Each conversation gains an optional last message:
  whose it is, and its first line as plain text or that it was a photo, a poll, or removed. While the community has photos in direct messages off, a
  photo without text reads "This photo is no longer available.", as it does in the conversation. It goes only to the two participants, never to
  notifications, Home, or logs.
- A conversation uses a detail bar with its actions menu.
- Message actions: an excerpt; the six reactions; then Reply, Edit, Copy text, Copy link, Pin for everyone, Report, and Remove as rows, each only when
  allowed. Press and hold and the "more" button work as now.
- Documents: the post card component. Supersede the tile grid in [Community Chat](community-chat.md) Slice 6 and the conversation row in its Slice 5.

**Verify** Extend `chat.spec.tsx` for order, dots, actions by role, more unread posts than one page, older pages, and a linked post, and the direct
message API spec for who receives the last line, including after removal, a block, and switching photos off. Update `chat`, `direct-messages`,
`chat-reports`, `notifications`, and `discussion-share`. At 390px two unread dots stay while you scroll and are gone when you return. Hold a message
at 320px: the sheet opens once, and closing it returns focus to the message.

### Slice 13: Reply from a Meetup shared in Chat

- **Status:** in progress
- **Depends on:** Slice 5, Slice 11
- **Parity:** C12, M1
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Reply from a Meetup shared in Chat](mockups/mobile-redesign/13.html)

**Outcome** A Meetup shared in Chat shows your answer, and you can reply there.

**Changes for members** The shared card has a date tile, your reply, and Yes, Maybe, and No.

It puts Slice 5's reply control in Slice 11's bubbles. The slice covers:

- The shared Meetup gains optional viewer fields: own answer, whether they can reply or organize it, reply version, proposal revision, and how many
  are going. Meetups supplies them through its existing shareable interface, so Chat holds no reply rules.
- The card: tile, status, title, near time, then "You’re going · with 7 others" with Change, or Yes, Maybe, and No. Once replies are closed, only an
  answer already given shows. The control loads when needed in reserved space, so Chat's first download does not grow.
- It is Slice 5's whole control, with the hybrid sheet, No reasons, Clear my reply, and, just after a Yes or Maybe, the name line. Change first reads
  the Meetup's detail response, so how the member joins, their reason, and whether their name shows stay out of the message.
- A reply updates every copy on screen. Pressing an answer never starts press and hold. A reply made elsewhere reaches an open card when Chat next
  reads that message, and tapping before then is a conflict the control already handles.
- Documents: Shared Content Previews. Supersede the card in [Community Chat](community-chat.md) Slice 2.

**Verify** Test the fields for two members, the organizer, a closed Meetup, and a switched-off feature, and that one member's answer never reaches
another. Update `chat` and `meetups-switch`. At 320px, reply Yes in the card, then Change to No and give a reason: the messages around it do not move,
and the Meetup page agrees.

### Slice 14: Members, profiles, Discussions, and About

- **Status:** in progress
- **Depends on:** Slice 2, Slice 4
- **Parity:** D1, D2
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Nearest approved frames](mockups/mobile-redesign/14.html); these pages themselves were not drawn.

**Outcome** The other community pages follow the new language in full.

**Changes for members** People and topics appear as clean rows, and profiles open with a larger photo.

It needs Slice 4's tray and Slice 2's dates. The study did not draw these pages, so it applies the rules only (default 15). The slice covers:

- Members as one list of people rows. Profile: the large avatar, name, and badges in the masthead; actions as pills; details in a facts card; report
  and block in the bar's menu. Edit Profile and Profile Fields: plain masthead, labelled groups, no nested cards.
- Private dates keep their consent controls and wording, and never appear in a masthead or summary.
- Discussions: topic rows with near time, and Start a discussion in the tray. Topic: posts as cards, the reply box in the page, and outcomes with
  their text labels. About: purpose and guidelines as reading text, then community pages as rows.
- Documents: People rows, and the affected rows in Cross-Screen Review.

**Verify** Update the member, profile, and Discussions specs, and the `member-names`, `profile-dates`, `profile-photos`, `discussion-activity`,
`discussion-share`, `community-pages`, and `available-to-call` journeys. At 320px a long name and two badges wrap without covering anything. Switch
communities from a profile: nothing from the first one remains.

### Slice 15: Quick Invites, Find a Time, Activity Ideas, and series

- **Status:** in progress
- **Depends on:** Slice 5, Slice 8, Slice 9
- **Parity:** H5, H6, M9
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Nearest approved frames](mockups/mobile-redesign/15.html); these pages themselves were not drawn.

**Outcome** The smaller Meetup pages match the main ones.

**Changes for members** These pages use the same rows, pickers, and floating action as Meetups.

It needs Slice 5's page parts, Slice 8's form controls, and Slice 9's agenda rows, and applies the rules only (default 15). The slice covers:

- Lists with one create action in the tray, details in the Meetup page's shape, and forms with Slice 8's controls.
- A ballot's times are selectable rows with full dates. A member can choose several, so it keeps its explicit save, in the tray.
- Series dates are an agenda with each date's answer. Reviews keep full dates.
- Documents: the affected rows in Cross-Screen Review.

**Verify** Update `quick-invites`, `meetup-ballots`, `activity-ideas`, `meetup-series`, and the series review spec. At 320px, vote for two of three
times and save from the tray; reload and both are kept.

### Slice 16: Admin, account, sign-in, and Help

- **Status:** in progress
- **Depends on:** Slice 4
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

Mockup: [Nearest approved frames](mockups/mobile-redesign/16.html); these pages themselves were not drawn.

**Outcome** Every settings and account page is plain, grouped, and has one clear action.

**Changes for members** Settings pages lose nested boxes and share the floating Save changes.

It needs Slice 4's tray and applies the rules only (default 15). The slice covers:

- Admin, Staff, Notifications, Usual Times, Sign-in Methods, setup, Create a community, invitations, sign-in and recovery, and Help. Settings rows
  keep their icon tiles, and groups use section labels.
- A page with one settings form uses the tray. A page with several small forms keeps each save beside its fields, so it is clear what a save covers.
- The Appearance preview shows the new masthead, tile, and ink titles in both modes, and still changes neither the viewer's mode nor a saved setting.
- Staff and report pages still show nothing while access is checked. Signed-out pages keep Grove, their field order, and their password manager
  behavior.
- Documents: Settings lists, Previews, and the affected rows in Cross-Screen Review.

**Verify** Update `community-admin`, `community-features`, `community-themes`, `notifications`, `username-sign-in`, `guided-setup`, `first-community`,
and `help`. At 320px with the keyboard open on sign-in, the password field and its error are visible. Try all ten palettes in Appearance in both
modes: the sample stays readable and the page around it does not change.

### Slice 17: Retire the old patterns

- **Status:** in progress
- **Depends on:** Slice 5, Slice 6, Slice 7, Slice 8, Slice 9, Slice 10, Slice 11, Slice 12, Slice 13, Slice 14, Slice 15, Slice 16
- **Parity:** X1
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/385 (0c0b346cedaedfb279a6e3b25c0bb537fc4b6956) on
Dec 19, 2026.

**Outcome** One visual language in the code and the guide, checked on every screen.

It waits for the others because it deletes what their pages used until they changed. The slice covers:

- Remove what has no caller left, with its styles and props: the old featured classes, the compact phone bar, `barAction`, `.page-toolbar`, the More
  popover, the radio RSVP styles, the dashboard panels, Chat's tile grid, and the unread-only communities route.
- Read the style guide from start to end and remove rules that no longer hold. Confirm each plan named in these slices points here.
- Walk every row of Cross-Screen Review at 320px, 390px, and 1280px in both modes and fix small differences.

**Verify** A search finds none of the removed names. Add one journey that opens each top-level and drawn page at 320px and checks for one `h1`, at
most one feature surface and one tray, no sideways scroll, and 44px targets in the bars and tray.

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
