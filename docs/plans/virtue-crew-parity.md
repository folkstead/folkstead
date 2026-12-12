# Virtue Crew parity

Status: Tracking plan with forty-five parity decisions confirmed on Dec 11 and 12, 2026.
First audit on Dec 11, 2026 compared Virtue Crew at `129cfe1` with Folkstead
`master` at `8bb5ac6`. This document records gaps and decisions. It does not
authorize implementation, data migration, or a cutover; each gap needs its own
plan, slice, and authorization.

[Planning index](../plans.md)

## Goal

Track what Folkstead still needs before the Virtue Crew community could run on
it without its members, admins, or operator losing anything they can do today.

Parity means capability, not identical screens. A row is done when a Virtue Crew
member can achieve the same outcome in a Folkstead community, in Folkstead's own
design and within community isolation and independent profiles. Where the user
confirmed a different approach, the row is different by design, not a defect.

## How to read and maintain this plan

| Status | Meaning |
| --- | --- |
| Done | Folkstead covers the capability |
| Partial | Some of it exists; the gap column says what is left |
| Missing | Nothing equivalent exists |
| Different by design | The user confirmed Folkstead's approach in place of Virtue Crew's; nothing to build |
| Decision | Parity needs a product choice first |
| Not needed | Internal to Virtue Crew's own operation; no member loses anything |

- Virtue Crew paths are relative to the
  [pinned revision](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee).
- The Folkstead column comes from routes, shared contracts, browser journeys,
  and the linked plans. Rows marked *check* were not confirmed in source and
  need a closer look before work is planned from them.
- When a slice merges, update its row's status and link the plan or PR. Keep the
  row; a finished table is the evidence of parity.
- When Virtue Crew gains a feature, add a row and move the pinned revision. Note
  the new revision and date under [Audit history](#audit-history).
- Detailed design belongs in the feature's own plan. This document links to it.

## Largest gaps

1. **Notifications.** Folkstead sends no push at all. Virtue Crew has Web Push,
   Android push, ten or so categories, quiet hours, pause, and per-device timing.
   Many other rows depend on this.
2. **Chat content.** Photos, mentions, polls, Markdown, and the automated daily
   tip, roundup, celebration, attendance, and join posts.
3. **Planning beyond a Meetup.** Quick invites (Anyone Free), activity ideas,
   recurring series, and available-to-call.
4. **Profile contact details.** Photo, bio, phone, and email with per-member
   sharing, plus preferred Meetup areas.
5. **Meetup extras.** Shared photos, welcome buddies, private feedback, and
   optional built-in video rooms.
6. **Account and admin.** Username and Google sign-in, sign-in without email,
   terms acceptance, account deletion, an admin role, and the admin activity
   log.
7. **Help and owner pages.** Help with a community FAQ, owner-written pages,
   privacy policy, terms, and the account deletion page.
8. **Migration.** Moving Virtue Crew's members and history across.

## Confirmed decisions

The user confirmed these on Dec 11 and 12, 2026. They set the scope of parity and
supersede the earlier position named in each row. They do not authorize
implementation.

| # | Question | Decision | Earlier position | Rows |
| --- | --- | --- | --- | --- |
| 1 | Does parity include Virtue Crew's members and history? | Yes. Migrate everything: accounts, profiles, Chat, Meetups, and photos | Virtue Crew was not a migration source | O2 |
| 2 | Built-in video rooms? | Optional per community. Organizer-supplied links stay the default | External links only ([product scope](product-scope.md#events)) | M4, P3 |
| 3 | Exact free-time hours and exceptions? | No. Usual times only | Unchanged ([meeting slot discovery](meeting-slot-discovery.md#why-not-a-weekly-schedule)) | M7, P1 |
| 4 | Available to call without exact hours? | The badge follows a member's usual times, by opt-in | None | P5 |
| 5 | Several admins? | Add an admin role. Owners appoint admins who manage members, invitations, reports, and Meetups; the owner keeps settings and ownership | Owner and member only ([Community Admin](community-admin.md)) | AD1 |
| 6 | Sign-in options? | Email and password stays. Add sign-in without email, usernames, and Google | Email and password ([email requirements](community-email-policy.md)) | A1, A2, A3 |
| 7 | Automated Chat posts? | A community can turn on milestone celebrations, a daily roundup, join and attendance notices, and a daily tip. Celebrations and attendance need each member's consent | Undecided ([Community Chat](community-chat.md#later-candidates-and-launch-decisions)) | C15, D5, J5 |
| 8 | Its own app name, icon, domain, and push identity? | No. Virtue Crew is a community inside Folkstead, with its logo and theme | Unchanged | X4, O3 |
| 9 | Owner-written pages? | Simple titled text pages, plus owner questions on a shared Help page. No page builder | Purpose and guidelines only ([product scope](product-scope.md)) | J4, L1, L3 |
| 10 | Report evidence window? | 30 days | Unchanged ([accounts](accounts-and-owner-access.md)) | S3 |
| 11 | Who can mention everyone? | The owner and admins. Any member can mention an individual | None | C9 |
| 12 | Where can members post photos? | Community Chat, direct messages, Announcements, and Discussions | None | C8 |
| 13 | How do migrated members sign in? | Keep their passwords if the two password formats are compatible; otherwise a one-time link to set a new one | None | O2 |
| 14 | When does Virtue Crew move? | After full parity: every row Done or Different by design. Migration is the last step | None | O2, O4 |
| 15 | What happens to the old app? | Its address redirects to the Folkstead community at cutover. No read-only period | None | O3 |
| 16 | Saved free-time hours on migration? | Convert each member's weekly hours to usual times and ask them to confirm on first visit | None | O2, P1 |
| 17 | Which Meetup extras are carried? | Recurring series, shared photos, welcome buddies, and private feedback. The user wants to explore a more elegant approach to series than Virtue Crew's, later | Deferred ([Meetup follow-ups](meetup-follow-ups.md#later-candidates-and-boundaries)) | M9, M11–M13 |
| 18 | Quick invites and activity ideas? | Carried, with their own pages as in Virtue Crew | Try them in Chat first | P3, P4 |
| 19 | Connection reminders? | Not carried | None | P6 |
| 20 | Chat formatting and sounds? | Markdown as in Virtue Crew; Chat sounds carried | Plain text | C11, C16 |
| 21 | What else can admins do? | Post announcements, edit community settings, manage profile fields, and see the activity log. Each is on by default and the owner can turn it off | None | AD1 |
| 22 | Which admin tools are carried? | The activity log, reminders to members, adding a member directly, and removing a member for good. Each is on by default for admins and the owner can turn it off | None | S4, AD6, J2, AD3 |
| 23 | Who reads owner-written pages? | Members only | None | J4, L3 |
| 24 | Meetup reminder lead time? | Each member chooses | None | N3 |
| 25 | Who pays for video rooms? | Decided in the [monetization plan](monetization.md) before rooms launch | None | M4 |
| 26 | How are members told about migration? | Their data moves, and each member must accept Folkstead's terms on first sign-in before seeing any of it. Declining deletes their migrated account | None | O2 |
| 27 | The old Android app? | Decided when cutover is planned | None | O3 |
| 28 | Terms? | Everyone accepts Folkstead's terms and privacy policy once, and again when they change. Community guidelines stay as today | Guidelines only | A6, L2 |
| 29 | Roles after migration? | The Virtue Crew operator becomes the community owner; its admins get the admin role | None | O2, AD1 |
| 30 | Profile photos? | Carried, planned with Chat photos because they share protected uploads | None | D2 |
| 31 | Reactions? | Add laugh, surprised, and folded hands to Folkstead's three, so all six Virtue Crew reactions exist. Confirmed Dec 12, 2026 | Three reactions | C6 |
| 32 | Photo limits? | Uploads up to 8 MB, stored at 1600 px on the longest side, one photo for each message | None | C8 |
| 33 | Can an owner turn photos off? | Yes, separately for Community Chat, direct messages, and Discussions | None | C8 |
| 34 | Polls in Discussions? | Not now | None | C10 |
| 35 | Unclaimed migrated accounts? | Kept locked for 90 days, then deleted | None | O2 |
| 36 | Posts by a migrated member who declines or never claims? | Kept without their name. Direct messages they sent are removed for them and kept for the other person | None | O2 |
| 37 | Combining a migrated account with an existing one? | Not planned. Every Virtue Crew member is expected to arrive through migration | None | O2 |
| 38 | Activity log retention? | 90 days | None | S4 |
| 39 | Keeping this plan current? | A PR that changes a row's status updates this plan in the same PR | None | All |
| 40 | What is built first? | [Chat content](chat-content.md) Slice 1, photos in Community Chat. Authorized for implementation on Dec 12, 2026 | None | C8 |
| 41 | Video provider? | Daily, as in Virtue Crew: a private room for each Meetup that opens 15 minutes early | None | M4 |
| 42 | Recovery for an account with no email? | A community owner or admin issues a one-time reset link, only while the account has no email and belongs to that one community. A member who joins a second community must add an email or passkey for recovery, so no owner can reach another community through a reset | Self-service reset by email | A3 |
| 43 | What clock do scheduled posts use? | A community time zone set by the owner, also the default when planning Meetups | None | C15, P2 |
| 44 | Who writes terms, privacy, and Help wording? | The planner drafts from Virtue Crew's text for the user's review. Nothing is published before approval, and legal text still needs proper review | None | L1, L2 |
| 45 | Which areas get detailed plans next? | All remaining ones, each its own plan and PR: the admin role and tools, sign-in options, owner pages and Help, terms and account deletion, quick invites and activity ideas, Meetup extras, automated Chat posts, and video rooms | None | Several |

The sign-in answer selected every option offered, including keeping email only.
It is recorded here as every method being available, with email and password
remaining one of them.

Open details these decisions leave for their own plans:

- How a community turns video rooms on.
- What happens to the installed Virtue Crew Android app at
  cutover, since members move to the Folkstead app.
- Whether reports older than 30 days are left behind on migration.

## Accounts and sign-in

Source: `server/src/auth.ts`, `server/src/google-auth.ts`, `client/src/auth.tsx`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| A1 | Sign in with a username and password; email is optional | Email and password with a verified email | Partial | Add usernames and sign-in without email (decision 6). Email-free sign-in is spiked, not integrated |
| A2 | Sign in with Google; register from an invitation; connect Google to an existing account | None | Missing | Confirmed in scope (decision 6) |
| A3 | An admin generates a 24-hour password reset link | Self-service reset by email | Partial | Recovery for members without email, with email-free sign-in (decision 6) |
| A4 | Sign-in attempts are rate limited | Rate limited outside local runs | Done | |
| A5 | Explicit activity reporting gives admins a last-active time | None | Missing | Belongs with AD2 |
| A6 | Versioned terms that every member must accept | Guidelines accepted on joining | Partial | Platform terms and re-acceptance on change |
| A7 | Delete my own account with my password or a fresh Google proof | Lifecycle defaults confirmed; no flow | Missing | [Accounts](accounts-and-owner-access.md) owns the design |
| A8 | A stale tab cannot act as a newly signed-in account | *Check* | Partial | Confirm and add a regression test |

## Joining and onboarding

Source: `server/src/members.ts`, `client/src/setup.tsx`, `client/src/crew-information.tsx`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| J1 | Single-use invitation links that expire after seven days, with the recipient's name kept for admins | Email invitations and copyable links with expiry | Done | *Check* that the recipient name stays in the list |
| J2 | An admin creates a member without an invitation | None | Missing | Decide whether owners need it |
| J3 | Guided setup for name, profile, free time, and notifications; an admin can ask a member to repeat it | Display name and guidelines on joining; a usual-times reminder | Partial | A guided setup, once profile fields and notifications exist |
| J4 | About pages: welcome, Crew Code, and commitment | Purpose, guidelines, and a welcome page | Partial | Owner-written pages (decision 9) |
| J5 | A notice in Crew Chat when someone joins | Join notices in Community Chat (PR #91) | Partial | The owner's switch to turn them off (decision 7) |
| J6 | Display names unique across case and Unicode spelling | Unique names | Done | [Members directory](members-directory.md) |
| J7 | Deactivate and reactivate a member | Suspend and restore access | Done | [Community Admin](community-admin.md) Slice 2 |

## Home

Source: `server/src/home.ts`, `client/src/home.tsx`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| H1 | Next Meetup or an invitation awaiting a reply | Meetup priorities | Done | [Community Dashboard](community-dashboard.md) Slice 1 |
| H2 | Updates to your Meetups, showing what changed | Updates on Home with change notices | Done | Slice 3 |
| H3 | Unread Chat and Announcements | Unread counts on Home | Done | Slice 2 |
| H4 | Around the crew: recent public activity, 30 rows within 30 days | None | Missing | Community Dashboard Slice 4, proposed |
| H5 | Ideas gaining interest | None | Missing | Follows P4 |
| H6 | Active quick invites | None | Missing | Follows P3 |
| H7 | Personal reminders | None | Missing | Follows AD6 |

## Meetups

Source: `server/src/meetups.ts`, `server/src/meetup-series.ts`, `client/src/meetups.tsx`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| M1 | Propose, reply Yes, Maybe, or No, and confirm; replies bound to the proposal revision | Same | Done | [Meetups and Chat](meetups-and-chat.md) |
| M2 | Organizer or admin edits and removes a Meetup | Edit and cancel | Done | *Check* that an owner can manage another member's Meetup |
| M3 | In person or virtual | In person, online, or hybrid | Done | |
| M4 | A private video room per Meetup that opens 15 minutes early | Organizer pastes a meeting link | Missing | Optional rooms a community turns on; links stay the default (decision 2) |
| M5 | Optional description and a location name and address | Description and location | Done | |
| M6 | Attendee names shown only with consent | Opt-in per reply | Done | |
| M7 | Suggested times from saved free time, nearby days, and a fit for each invitee | Usual times saved; suggestions authorized | Partial | [Meeting slot discovery](meeting-slot-discovery.md) Slices 2–3. Suggestions use usual times, not exact hours (decision 3) |
| M8 | Propose another time and keep the Yes replies that still fit | Edit with change notices | Partial | *Check* how replies carry over a time change |
| M9 | Weekly and daily series with this-date or future changes | None | Missing | A later candidate in [Meetup follow-ups](meetup-follow-ups.md#later-candidates-and-boundaries) |
| M10 | Add to Google Calendar or download a calendar file | Calendar download and phone calendar | Done | *Check* the Google Calendar link |
| M11 | Shared Meetup photos with consent, removal, and reporting | None | Missing | Deferred in Meetup follow-ups |
| M12 | Welcome buddies: an arrival note, a volunteer, and requests | None | Missing | An arrival note is the suggested first step |
| M13 | Private feedback to the organizer after a Meetup | None | Missing | Deferred |
| M14 | Open Meetup pages update live | *Check* | Partial | Confirm what refreshes without a reload |

Folkstead also has a time ballot and Meet again, which Virtue Crew lacks.

## Making plans

Source: `server/src/availability.ts`, `server/src/spontaneous.ts`,
`server/src/activity-ideas.ts`, `server/src/connection-reminders.ts`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| P1 | My Free Time: weekly hours, specific dates, and one-time exceptions | Usual times by day part, one grid per account | Different by design | Usual times only (decision 3). Specific dates and exceptions are not carried |
| P2 | A saved time zone, and a prompt when the device zone differs | A planning zone per Meetup | Partial | *Check* whether a member zone is stored |
| P3 | Anyone Free: a quick invite for the next 24 hours with interest, edits, cancellation, and history | None | Missing | Meetup follow-ups suggests trying it in Chat first |
| P4 | Activity ideas: suggest, show interest, volunteer to organize, and turn into a Meetup | None | Missing | Same |
| P5 | An Available to call badge during saved free time, by opt-in | None | Missing | The badge follows usual times, by opt-in (decision 4). Needs a phone field (D3) |
| P6 | Private reminders to check in with a member | None | Different by design | Not carried (decision 19) |

## Chat

Source: `server/src/chat.ts`, `client/src/chat.tsx`, `server/src/chat-polls.ts`,
`server/src/chat-roundup.ts`, `server/src/daily.ts`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| C1 | Crew Chat with paged history, safe retries, and live updates | Community Chat | Done | [Community Chat](community-chat.md) |
| C2 | Announcements written by the operator | Announcements written by the owner | Done | |
| C3 | Direct messages with mute and block | Same | Done | Slice 5 |
| C4 | Edit and remove your own messages; admins remove others | Same | Done | |
| C5 | Quoted replies | Same | Done | |
| C6 | Six reactions: thumbs up, heart, laugh, celebrate, surprised, and folded hands | Like, love, and celebrate | Partial | Add the three missing (decision 31); [Chat content](chat-content.md) Slice 8 |
| C7 | Resume at the first unread message; unread counts | Same | Done | |
| C8 | Photos, including photo-only messages, captions, and a full-size view | None | Missing | [Chat content](chat-content.md) Slices 1–2, proposed |
| C9 | Mentions of a member or of everyone | None | Missing | [Chat content](chat-content.md) Slice 5 |
| C10 | Polls with private votes and closing | None | Missing | [Chat content](chat-content.md) Slice 6 |
| C11 | Markdown formatting | Plain text | Missing | [Chat content](chat-content.md) Slice 4 |
| C12 | Meetup cards in Chat | Same | Done | Slice 2 |
| C13 | Quick invite cards and shared Meetup photos in Chat | None | Missing | Follows P3 and M11 |
| C14 | Mute Crew Chat or Announcements | Mute for direct messages | Partial | [Notifications](notifications.md) Slice 2 |
| C15 | Automated posts: daily tip, daily roundup, milestone celebrations, attendance, and joins | Join and attendance notices (PR #91) | Partial | The daily tip, roundup, and celebrations, and an owner switch for each; celebrations and attendance need member consent (decision 7) |
| C16 | Chat sounds | None | Missing | [Chat content](chat-content.md) Slice 7 |

Folkstead also has message search, pins, and Discussions.

## Notifications

Source: `server/src/notifications.ts`, `server/src/fcm.ts`,
`client/src/notifications.tsx`, `client/worker/notification-worker.ts`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| N1 | Web Push, opted in per device | None | Missing | [Notifications](notifications.md) Slice 1, proposed |
| N2 | Android push, and a tap opens the right page | Android app without push | Missing | [Notifications](notifications.md) Slice 6 |
| N3 | Categories for Chat, mentions, direct messages, reactions, Announcements, Meetup invitations and reminders, quick invites, check-ins, and personal reminders | None | Missing | [Notifications](notifications.md) Slices 1–3 and 7. Mentions, quick invites, and personal reminders join with their features |
| N4 | Quiet hours, pause, and timing per device | None | Missing | [Notifications](notifications.md) Slice 4 |
| N5 | Grouped alerts, no message text in the payload, and no alert for the conversation in focus | None | Missing | [Notifications](notifications.md) Slices 1–2. Detail is full by default and the owner or member can reduce it, by the user's decision |
| N6 | Prompts to turn on notifications and to install the app | None | Missing | [Notifications](notifications.md) Slice 5 |
| N7 | An admin sends a test notification or a reminder to a member | None | Missing | Test notification in [Notifications](notifications.md) Slice 5; reminders with AD6 |

## Profiles and directory

Source: `server/src/members.ts`, `client/src/profile.tsx`, `client/src/crew-profile.tsx`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| D1 | A directory and a profile page for each member | Same | Done | |
| D2 | Profile photo and bio | Display name only | Missing | A bio is a Text field, decided in [profile fields](profile-fields.md#additional-widgets). A photo is [Chat content](chat-content.md) Slice 3 |
| D3 | Optional phone and email, shared with the crew or with chosen members | Date and choice fields; Selected Members sharing for dates | Partial | Phone and Email widgets with member-chosen audiences, decided in [profile fields](profile-fields.md#additional-widgets); implementation pending |
| D4 | Preferred Meetup areas | Choice fields | Partial | Likely configuration, once confirmed |
| D5 | A sobriety date with separate choices for showing it and celebrating it | Profile Dates with per-field sharing | Partial | Opt-in celebrations (decision 7) |
| D6 | Send a private message from a profile | Direct messages | Done | *Check* the entry point on the profile |
| D7 | Block a member: no new messages, and contact details, call availability, grants, and reminders withdrawn | Block inside a direct conversation | Partial | Extend as D3, P5, and P6 arrive |

## Safety and moderation

Source: `server/src/message-reports.ts`, `server/src/admin-activity.ts`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| S1 | Report a message; admins review a snapshot | Same, plus platform staff review | Done | Chat Slice 4 |
| S2 | Report a Meetup photo | None | Missing | Follows M11 |
| S3 | Evidence kept for 90 days | 30 days | Different by design | 30 days stays (decision 10) |
| S4 | An admin activity log, searchable, kept 90 days | None | Missing | |

## Administration

Source: `client/src/admin.tsx`, `server/src/members.ts`, `server/src/root-admin.ts`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| AD1 | Several admins, plus one operator | One owner | Missing | Add an admin role (decision 5) |
| AD2 | Users list with last sign-in, schedule status, terms acceptance, and notification settings | Member access list | Partial | Follows A5, A6, and notifications |
| AD3 | The operator permanently deletes a member | None | Missing | [Accounts](accounts-and-owner-access.md) |
| AD4 | Manage and revoke invitations | Same | Done | |
| AD5 | Review reports | Same | Done | |
| AD6 | Send a member a reminder, such as to add a bio | None | Missing | |
| AD7 | Changelog, and a prompt when a new version is available | Same | Done | |
| AD8 | Demo scenarios and database reset | Hosted demo mode | Not needed | |

## Content, help, and legal

Source: `client/src/help-content.tsx`, `client/src/privacy-policy.tsx`,
`client/src/terms-of-service.tsx`, `client/src/expenses.tsx`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| L1 | Help and FAQ by topic | None | Missing | A shared Help page that owners add questions to (decision 9) |
| L2 | Privacy policy, terms, and account deletion pages, readable signed out | None | Missing | A launch prerequisite in any case |
| L3 | A page showing the crew's expenses | None | Missing | An owner-written page (decision 9) |
| L4 | Beta notice and tagline | None | Not needed | Community wording, if wanted |

## App shell, install, and native

Source: `client/src/main.tsx`, `client/src/native.ts`, `client/android/`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| X1 | Responsive shell, phone bottom bar, skip link, and save confirmation | Same | Done | [Reference findings](reference-findings.md) |
| X2 | Installable web app | Manifest | Partial | The install prompt, and a service worker for push |
| X3 | Android app with Google sign-in, push, app links, and the back button | Android foundation and phone calendar | Partial | [Native app](native-app-and-calendar.md) |
| X4 | The crew's own app name and icon | Folkstead's | Different by design | A community inside Folkstead (decision 8) |
| X5 | The crew's visual identity | Curated themes and a logo | Partial | Confirm a theme is close enough |

## Operations and cutover

Source: `deploy/gce/`, `docs/operations.md`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| O1 | Hosting, hourly backups, and a restore check | Same pattern on the shared VM | Done | [Deployment](deployment.md) |
| O2 | Existing members, messages, Meetups, and photos | No migration path | Missing | Migrate everything (decision 1). [Migration](virtue-crew-migration.md), proposed |
| O3 | Its own domain, Android package, and push keys | One Folkstead origin | Different by design | Decision 8. Redirecting the old domain and retiring the old app are cutover details |
| O4 | A live production service | Public demo mode | Missing | Leaving demo mode and the launch prerequisites in [accounts](accounts-and-owner-access.md) |

## Suggested order

A proposal, not a commitment. Each step is one or more slices in its own plan.

The user asked on Dec 11, 2026 for the first four to be planned next, each as
its own plan divided into slices where that fits:

1. Notifications: Web Push first, then categories, timing, and Android.
2. Profile fields: text, phone, and email are decided in [profile fields](profile-fields.md#additional-widgets). A profile photo remains, and shares protected uploads with Chat photos.
3. Chat content: planned in [Chat content](chat-content.md).
4. Migration design: map Virtue Crew's data onto Folkstead's model early, so
   later slices are built to receive it.

Then:

5. Meetups: suggested times and decline reasons (authorized), then series and
   optional video rooms.
6. Quick invites, activity ideas, and available to call.
7. Admin: the admin role, activity log, and member reminders.
8. Owner pages, Help, terms, privacy, and account deletion.
9. Sign-in options.
10. Automated Chat posts.
11. Cutover.

## Audit history

| Date | Virtue Crew | Folkstead | Notes |
| --- | --- | --- | --- |
| Dec 11, 2026 | `129cfe1` | `8bb5ac6` | First audit, from routes, contracts, test names, help content, and plans. Source inspected, not run |
| Dec 11, 2026 | `129cfe1` | `8bb5ac6` | Ten parity decisions confirmed and applied to the rows |
