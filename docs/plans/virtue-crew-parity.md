# Virtue Crew parity

Status: Proposed tracking plan. First audit on Dec 11, 2026 compared Virtue Crew
at `129cfe1` with Folkstead `master` at `8bb5ac6`. This document records gaps
and open decisions. It does not authorize implementation, data migration, or a
cutover; each gap needs its own plan, slice, and authorization.

[Planning index](../plans.md)

## Goal

Track what Folkstead still needs before the Virtue Crew community could run on
it without its members, admins, or operator losing anything they can do today.

Parity means capability, not identical screens. A row is done when a Virtue Crew
member can achieve the same outcome in a Folkstead community, in Folkstead's own
design and within community isolation and independent profiles. Where Folkstead
has confirmed a different approach, the row is a decision, not a defect.

## How to read and maintain this plan

| Status | Meaning |
| --- | --- |
| Done | Folkstead covers the capability |
| Partial | Some of it exists; the gap column says what is left |
| Missing | Nothing equivalent exists |
| Decision | Folkstead confirmed a different approach, or parity needs a product choice first |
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
   recurring series, exact free-time hours, exceptions, and available-to-call.
4. **Profile contact details.** Photo, bio, phone, and email with per-member
   sharing, plus preferred Meetup areas.
5. **Meetup extras.** Shared photos, welcome buddies, private feedback, and
   built-in video rooms.
6. **Account and admin.** Username and Google sign-in, sign-in without email,
   terms acceptance, account deletion, several admins, and the admin activity
   log.
7. **Help and legal pages.** Help and FAQ, privacy policy, terms, and the
   account deletion page.

## Decisions needed

These conflict with a confirmed Folkstead decision or need a product choice.
Resolve them before planning the rows that depend on them.

| # | Decision | Current Folkstead position | Rows |
| --- | --- | --- | --- |
| 1 | Does parity include moving Virtue Crew's members and history? | Virtue Crew is not a migration source ([AGENTS.md](../../AGENTS.md)) | O2 |
| 2 | Built-in video rooms, or organizer-supplied links only? | External links only; no provider integration ([product scope](product-scope.md#events)) | M4, P3 |
| 3 | Exact free-time hours and exceptions, or usual times only? | A weekly schedule was set aside for a day-part grid ([meeting slot discovery](meeting-slot-discovery.md#why-not-a-weekly-schedule)) | M7, P1, P5 |
| 4 | Can a community have several admins? | Owner and member only; ownership transfer is paused ([Community Admin](community-admin.md)) | AD1 |
| 5 | Sign-in by username with no email, and Google sign-in? | Email and password; email-free joining confirmed, integration proposed ([email requirements](community-email-policy.md)) | A1, A2, A3 |
| 6 | Which automated Chat posts does Folkstead offer, and who turns them on? | To be decided one at a time, with consent ([Community Chat](community-chat.md#later-candidates-and-launch-decisions)) | C15, D5, J5 |
| 7 | Does a community get its own app name, icon, domain, and push identity? | One Folkstead app and origin | X4, O3 |
| 8 | Owner-written pages such as About, Help, and Expenses? | Purpose and guidelines only; no page builder ([product scope](product-scope.md)) | J4, L1, L3 |
| 9 | Report evidence kept 90 days or 30? | 30 days ([accounts](accounts-and-owner-access.md)) | S3 |

## Accounts and sign-in

Source: `server/src/auth.ts`, `server/src/google-auth.ts`, `client/src/auth.tsx`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| A1 | Sign in with a username and password; email is optional | Email and password with a verified email | Decision | Decision 5. Email-free sign-in is spiked, not integrated |
| A2 | Sign in with Google; register from an invitation; connect Google to an existing account | None | Missing | Decision 5 |
| A3 | An admin generates a 24-hour password reset link | Self-service reset by email | Partial | Members without email have no recovery until Decision 5 is settled |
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
| J4 | About pages: welcome, Crew Code, and commitment | Purpose, guidelines, and a welcome page | Partial | Decision 8 |
| J5 | A notice in Crew Chat when someone joins | None | Missing | Decision 6 |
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
| H7 | Personal reminders | None | Missing | Follows P6 and AD6 |

## Meetups

Source: `server/src/meetups.ts`, `server/src/meetup-series.ts`, `client/src/meetups.tsx`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| M1 | Propose, reply Yes, Maybe, or No, and confirm; replies bound to the proposal revision | Same | Done | [Meetups and Chat](meetups-and-chat.md) |
| M2 | Organizer or admin edits and removes a Meetup | Edit and cancel | Done | *Check* that an owner can manage another member's Meetup |
| M3 | In person or virtual | In person, online, or hybrid | Done | |
| M4 | A private video room per Meetup that opens 15 minutes early | Organizer pastes a meeting link | Decision | Decision 2 |
| M5 | Optional description and a location name and address | Description and location | Done | |
| M6 | Attendee names shown only with consent | Opt-in per reply | Done | |
| M7 | Suggested times from saved free time, nearby days, and a fit for each invitee | Usual times saved; suggestions authorized | Partial | [Meeting slot discovery](meeting-slot-discovery.md) Slices 2–3; Decision 3 for exact hours |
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
| P1 | My Free Time: weekly hours, specific dates, and one-time exceptions | Usual times by day part, one grid per account | Decision | Decision 3 |
| P2 | A saved time zone, and a prompt when the device zone differs | A planning zone per Meetup | Partial | *Check* whether a member zone is stored |
| P3 | Anyone Free: a quick invite for the next 24 hours with interest, edits, cancellation, and history | None | Missing | Meetup follow-ups suggests trying it in Chat first |
| P4 | Activity ideas: suggest, show interest, volunteer to organize, and turn into a Meetup | None | Missing | Same |
| P5 | An Available to call badge during saved free time, by opt-in | None | Missing | Needs P1 and a phone field (D3) |
| P6 | Private reminders to check in with a member | None | Missing | Delivery needs notifications |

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
| C6 | Reactions | Like, love, and celebrate | Done | |
| C7 | Resume at the first unread message; unread counts | Same | Done | |
| C8 | Photos, including photo-only messages, captions, and a full-size view | None | Missing | A later candidate |
| C9 | Mentions of a member or of everyone | None | Missing | A later candidate |
| C10 | Polls with private votes and closing | None | Missing | A later candidate |
| C11 | Markdown formatting | Plain text | Missing | |
| C12 | Meetup cards in Chat | Same | Done | Slice 2 |
| C13 | Quick invite cards and shared Meetup photos in Chat | None | Missing | Follows P3 and M11 |
| C14 | Mute Crew Chat or Announcements | Mute for direct messages | Partial | Matters once notifications exist |
| C15 | Automated posts: daily tip, daily roundup, milestone celebrations, attendance, and joins | None | Missing | Decision 6 |
| C16 | Chat sounds | None | Missing | |

Folkstead also has message search, pins, and Discussions.

## Notifications

Source: `server/src/notifications.ts`, `server/src/fcm.ts`,
`client/src/notifications.tsx`, `client/worker/notification-worker.ts`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| N1 | Web Push, opted in per device | None | Missing | Needs its own plan; excluded from every slice so far |
| N2 | Android push, and a tap opens the right page | Android app without push | Missing | [Native app](native-app-and-calendar.md) |
| N3 | Categories for Chat, mentions, direct messages, reactions, Announcements, Meetup invitations and reminders, quick invites, check-ins, and personal reminders | None | Missing | |
| N4 | Quiet hours, pause, and timing per device | None | Missing | |
| N5 | Grouped alerts, no message text in the payload, and no alert for the conversation in focus | None | Missing | |
| N6 | Prompts to turn on notifications and to install the app | None | Missing | |
| N7 | An admin sends a test notification or a reminder to a member | None | Missing | |

## Profiles and directory

Source: `server/src/members.ts`, `client/src/profile.tsx`, `client/src/crew-profile.tsx`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| D1 | A directory and a profile page for each member | Same | Done | |
| D2 | Profile photo and bio | Display name only | Missing | Text is in the [field baseline](profile-fields.md#field-baseline); photos need protected uploads |
| D3 | Optional phone and email, shared with the crew or with chosen members | Date and choice fields; Selected Members sharing for dates | Partial | Phone and Email field types |
| D4 | Preferred Meetup areas | Choice fields | Partial | Likely configuration, once confirmed |
| D5 | A sobriety date with separate choices for showing it and celebrating it | Profile Dates with per-field sharing | Partial | Celebrations; Decision 6 |
| D6 | Send a private message from a profile | Direct messages | Done | *Check* the entry point on the profile |
| D7 | Block a member: no new messages, and contact details, call availability, grants, and reminders withdrawn | Block inside a direct conversation | Partial | Extend as D3, P5, and P6 arrive |

## Safety and moderation

Source: `server/src/message-reports.ts`, `server/src/admin-activity.ts`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| S1 | Report a message; admins review a snapshot | Same, plus platform staff review | Done | Chat Slice 4 |
| S2 | Report a Meetup photo | None | Missing | Follows M11 |
| S3 | Evidence kept for 90 days | 30 days | Decision | Decision 9 |
| S4 | An admin activity log, searchable, kept 90 days | None | Missing | |

## Administration

Source: `client/src/admin.tsx`, `server/src/members.ts`, `server/src/root-admin.ts`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| AD1 | Several admins, plus one operator | One owner | Decision | Decision 4 |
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
| L1 | Help and FAQ by topic | None | Missing | Decision 8 for community-specific answers |
| L2 | Privacy policy, terms, and account deletion pages, readable signed out | None | Missing | A launch prerequisite in any case |
| L3 | A page showing the crew's expenses | None | Missing | Decision 8 |
| L4 | Beta notice and tagline | None | Not needed | Community wording, if wanted |

## App shell, install, and native

Source: `client/src/main.tsx`, `client/src/native.ts`, `client/android/`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| X1 | Responsive shell, phone bottom bar, skip link, and save confirmation | Same | Done | [Reference findings](reference-findings.md) |
| X2 | Installable web app | Manifest | Partial | The install prompt, and a service worker for push |
| X3 | Android app with Google sign-in, push, app links, and the back button | Android foundation and phone calendar | Partial | [Native app](native-app-and-calendar.md) |
| X4 | The crew's own app name and icon | Folkstead's | Decision | Decision 7 |
| X5 | The crew's visual identity | Curated themes and a logo | Partial | Confirm a theme is close enough |

## Operations and cutover

Source: `deploy/gce/`, `docs/operations.md`.

| ID | Virtue Crew capability | Folkstead today | Status | Gap or next step |
| --- | --- | --- | --- | --- |
| O1 | Hosting, hourly backups, and a restore check | Same pattern on the shared VM | Done | [Deployment](deployment.md) |
| O2 | Existing members, messages, Meetups, and photos | No migration path | Decision | Decision 1 |
| O3 | Its own domain, Android package, and push keys | One Folkstead origin | Decision | Decision 7 |
| O4 | A live production service | Public demo mode | Missing | Leaving demo mode and the launch prerequisites in [accounts](accounts-and-owner-access.md) |

## Suggested order

A proposal, not a commitment. Each step is one or more slices in its own plan.

1. Settle the decisions above; several remove or reshape whole rows.
2. Notifications: Web Push first, then categories, timing, and Android.
3. Profile fields: text, photo, phone, and email.
4. Chat content: photos, mentions, then polls and formatting.
5. Meetups: suggested times and decline reasons (authorized), then series.
6. Quick invites and activity ideas.
7. Admin: roles, activity log, and member reminders.
8. Terms, privacy, help, and account deletion.
9. Sign-in options.
10. Cutover planning, if Decision 1 calls for it.

## Audit history

| Date | Virtue Crew | Folkstead | Notes |
| --- | --- | --- | --- |
| Dec 11, 2026 | `129cfe1` | `8bb5ac6` | First audit, from routes, contracts, test names, help content, and plans. Source inspected, not run |
