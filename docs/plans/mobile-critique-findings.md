# Mobile critique findings

**Status:** active

Findings from a design critique of the phone experience after the [mobile redesign](mobile-redesign.md) shipped. This is evidence for a plan, not a
plan: nothing here is approved, and a planner turns the findings it accepts into slices.

[Planning index](../plans.md) · [Mobile redesign](mobile-redesign.md) · [UI style guide](../ui-style-guide.md)

## How it was done

Reviewed on Dec 20, 2026 at `4d971984`, in the local demo as Dylan H in Social Group 1, at 390px wide. Spot checks at 320px, in dark mode, in a
second palette (Samba 1), signed out, and as an owner (Mary B in Rummikub). About 45 screens.

Not reviewed: Admin pages, a direct message thread, the hybrid "how will you join" sheet, the message actions sheet, and anything with the keyboard
open. The redesign's study mockups are no longer in the tree; they are at `docs/plans/mockups/mobile-redesign/` in commit `0c0b346c`.

Screenshots are in [`docs/assets/mobile-critique/`](../assets/mobile-critique/). A wide image shows one page scrolled, left to right. One reply was
answered during the review, so later shots show one fewer reply needed.

## What works

The masthead, type, date tiles, sheets, Chat, and the one-tap reply read as one calm system, in light and dark and across palettes. The Propose form
and the time zone sheet are strong. Most findings below are about density, repetition, and pages the redesign restyled without rethinking.

## Decisions a plan needs first

1. **Create actions.** A tray with a full-width button, or a floating pill. Recommended: the tray everywhere.
2. **A fifth tab.** Promote Members or Discussions out of More, or keep four.
3. **Profile.** Open on a view of the member's profile with Edit, or keep opening the edit form. Recommended: the view.
4. **Starting something.** Merge Propose, Quick Invite, Find a time, and Activity Ideas behind one sheet, or keep four entry points.

## Largest findings

### 1. Edit Profile repeats itself for every field

[Screenshot](../assets/mobile-critique/edit-profile.png)

Profile in More opens a 3,900px edit form. Each field has a "Community Visible" chip, a sentence that members "can see this once you confirm below",
a "Show this on my profile" checkbox, a "Leave this unchecked to save a draft" line, a draft status, its own Save button, and a Clear link.

- Open Profile on the profile as others see it, with one Edit action.
- Explain visibility once at the top, and give each field one "Shown to members" switch.
- Save the whole form from one tray.
- Milestone dates keep their separate consent. This finding does not ask to weaken it.

### 2. Notifications repeats one block per community

[Screenshot](../assets/mobile-critique/notifications.png)

The page is 4,400px for nine communities: three toggles, a select, and a sample notification each.

- One row per community showing its current state, which expands to edit.
- Set notification detail once, with a per-community override.
- Replace "Mute" toggles with positive ones, such as "Community Chat alerts". A switch that is on when alerts are off is hard to read.
- The community mark sits higher than the name beside it.

### 3. Replying across communities takes a visit per Meetup

[Screenshot](../assets/mobile-critique/your-week-needs-reply.png)

The dashboard's Needs reply filter lists rows with a "Reply ›" chip that looks like a button but only opens the Meetup. Seven replies take seven
page visits. Put Yes, Maybe, and No on those rows, as Home does.

### 4. Home's changes card has no row padding

[Screenshot](../assets/mobile-critique/home.png)

`.home-change-list .notice` computes to zero padding. "CANCELLED" touches the card's top edge, each title sits on its divider, and the next label is
jammed under it. It shows in light, dark, and every palette.

### 5. Propose covers the reply chips

[390px](../assets/mobile-critique/meetups.png) · [320px](../assets/mobile-critique/meetups-320.png)

On Meetups the floating Propose pill sits over the right column, where the Reply, Choose, and Organizing chips are. Quick Invites, Activity Ideas,
and Discussions use a full-width tray button for the same job. Use one pattern.

### 6. Agenda rows are tall

[Screenshot](../assets/mobile-critique/your-week.png)

- "11:00" over "AM" takes two lines. Put the time on one.
- Each day is a heading and a card, often around one row, so 20 Meetups take 3,000px. Tighten a day's rows or drop the card per day.
- The chip sits beside the title and forces wraps, such as "Game and craft / afternoon". Move it to the supporting line.

### 7. Discussions has two composers

[List](../assets/mobile-critique/discussions.png) · [Thread](../assets/mobile-critique/discussion.png)

The list ends in an inline form and also floats a "Start a discussion" tray that scrolls to it, so two primary buttons stack. A thread's reply box is
at the very bottom with no tray, and "Share in Community Chat" is the most prominent button in the first post. Each short reply is a full card.

- Open the new-discussion form in a sheet or on its own page.
- Pin the reply composer, as Chat does.
- Make replies lighter than the first post.

## Workflow and navigation

- **The avatar has no Profile link.** The account menu lists Usual Times, Notifications, Sign-in Methods, Help, and three legal pages. Profile is
  under More. Add Profile first and fold the legal links into one row. [Screenshot](../assets/mobile-critique/home-composer-sign-in.png) shows the
  same legal links on sign-in.
- **Account pages lose the member's place.** Notifications and Usual Times go back to Your Communities even when opened inside a community.
  "Usual Times" in the menu opens a page titled "When Are You Usually Free?".
- **One place has three names.** The link says "Open dashboard", the bar says "Communities Dash…", and the page says "Your Week".
- **Starting something has four entry points with different names.** Home says "Anyone free?" and Meetups says "Quick Invites" for the same thing.
  "Find a time" becomes "Find a Time".
- **"Reply again" Meetups are not counted.** Gallery visit and Bowling night need a new reply but sit outside "Needs your reply 2". Their pages do
  not say the time changed.
- **Refresh controls are everywhere.** A refresh icon holds the top-right of each detail page, and "Refresh" links sit under lists. Refresh on focus
  or on pull, and give that place to Share or More.
- **More holds four items.** Discussions, Members, Profile, and Help, plus Admin for owners. The tab bar has room for a fifth tab.
- **Chat search is off-system.** It has its own tab style, a large Search button, and a "My Reports" link.
  [Screenshot](../assets/mobile-critique/messages-and-search.png)
- **Messages has a bare empty state.** "No conversations yet. Use New message to start one." points at an unlabelled pencil icon. Give it a button.
- **The switcher sheet is short.** With nine communities, Your Communities and Create a community need a scroll. Let it grow taller.

## Meetup page and reply

[Proposed](../assets/mobile-critique/meetup-proposed.png) · [Confirmed](../assets/mobile-critique/meetup-confirmed.png) ·
[Saved](../assets/mobile-critique/reply-saved.png) · [Change](../assets/mobile-critique/reply-change.png) ·
[No](../assets/mobile-critique/reply-no.png)

- "Needs your reply", "Can you make it?", and "Awaiting your reply" say one thing three times. Keep the question.
- Yes is filled before the member answers and when it is the saved answer, so the Change tray cannot show which is selected. Start all three as
  outlines, or mark the saved one.
- The "Reply saved." toast lands on the attendee list while the tray already says "You’re going". Leave the toast out here.
- Nine attendees are nine rows with the same "Going" chip. Group them under Going 9, Maybe 1, and Can’t go 1, without chips.
- The bar is full width for one reply among 20 members. Scale it to the membership or hide it under a few replies.
- Gallery visit says "1 going" and lists nobody. Say why.
- "Download calendar file" and its caveat read as technical. "Add to calendar" is clearer.
- "Meetup photos" shows an empty card before the Meetup starts. Hide it until then.
- Durations read "180 min" and "240 minutes". Use "3 hr" and "4 hr", as the form does.
- The tile and the facts card both give the date. On Home's card the meta line repeats it too.

## Forms

[Propose](../assets/mobile-critique/propose.png) · [Quick Invite](../assets/mobile-critique/quick-invite-new.png) ·
[Usual Times](../assets/mobile-critique/usual-times.png) · [Sheets](../assets/mobile-critique/member-and-sheets.png)

- A Quick Invite's tray summary says only "In person" and offers Cancel beside the back link. A date picker is heavy for something within 24 hours.
  Offer times such as "In 30 min" and "Tonight".
- Quick Invite asks for Place name and Address. Propose asks for one Location.
- Find a Time labels the mode "Participation". Propose labels it "Where".
- The ballot uses small checkboxes where Propose uses selectable cards, and says "0 times selected" twice.
- Usual Times puts four paragraphs above the grid, and its button is inline, not in a tray.
- "From the usual times 15 of 20 members have shared." is hard to parse.
- The tray and the tab bar take about 190px of an 844px screen on every form. Check them with the keyboard open.

## Polish and wrapping

- Summary sentences break badly: "unread in / 6 communities", "next is / Friday". Some lines end on a "·". Use non-breaking joins or shorter
  wording. [Screenshot](../assets/mobile-critique/your-communities.png)
- Your Communities rows end in a chevron when nothing is unread and a badge when something is. Keep the chevron and add the badge.
- Every day heading after Dec 31 says "Jan 2, 2027". Show the year only beyond a few months.
- "New time" wraps to "New / time" on agenda rows. Cancelled rows keep full weight.
- Agenda rows show the mode and the organizer, not the place.
- Home's Recent Activity has its label and "See all" inside the card, unlike other sections. Its meta lines say "Recent activity · 5 days ago" and
  "Replies · Mon, Dec 28, 6:00 AM", which is the Meetup's time, not the reply's. Two rows are titled "Debbie N posted an announcement".
- Card padding varies. Unread is roomy and the changes card has none.
- The second invitation on Home sits 6px under the feature card on a different surface.
- The Meetups pill row clips "Activity Ideas" at 390px. Without icons all three fit.
- Segmented controls are full width on Meetups and compact on Quick Invites and Activity Ideas.
- Photos show in Chat and Members. Attendees, Discussions, and New Message show initials for the same people. Slice 19 of the redesign covers
  direct conversations only.
- Disabled buttons are pale green with white text and look enabled, as with Save on Profile and Search.
- Help uses the browser's ▶ markers and a ragged wrap of jump links.
- Sign-in and sign-up scatter five underlined links, with "How to Delete Your Account" as prominent as "Forgot your password?".
- An unread announcement's dot floats alone at the card's right edge, and "Yesterday  · Pinned" has uneven spacing.
- About shows "No community pages yet." to members.
- "Past Meetups" repeats the selected "Past" segment.
- At 320px the Chat hint drops "Got it" to its own line and the feed tabs shrink.
- Demo titles disagree with their days, such as "Thursday mahjong" on a Tuesday.

## Dark mode and palettes

[Screenshot](../assets/mobile-critique/dark-and-more.png)

No problems found beyond those above. The tile's month band, chips, and reply buttons hold up in dark mode and in Samba 1's palette.
