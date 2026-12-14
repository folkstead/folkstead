# Virtue Crew parity

**Status:** active

Tracking plan with fifty-two parity decisions confirmed on Dec 11 and 12, 2026.
Every gap now has a slice in the plan for its product area; see [Build
order](#build-order). First audit on Dec 11, 2026 compared Virtue Crew at
`129cfe1` with Folkstead `master` at `8bb5ac6`. This document records gaps and
decisions. It does not authorize implementation, data migration, or a cutover;
each gap needs its own plan, slice, and authorization.

[Planning index](../plans.md)

## Goal

Track what Folkstead still needs before the Virtue Crew community could run on
it without its members, admins, or operator losing anything they can do today.

Parity means capability, not identical screens. A row is done when a Virtue Crew
member can achieve the same outcome in a Folkstead community, in Folkstead's own
design and within community isolation and independent profiles. Where the user
confirmed a different approach, the row is different by design, not a defect.

## How to read and maintain this plan

| State | Meaning |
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
| 40 | What is built first? | [Chat follow-ups](chat-follow-ups.md) Slice 1, photos in Community Chat. Authorized for implementation on Dec 12, 2026, paused the same day until the plans were complete (decision 49), then implemented | None | C8 |
| 41 | Video provider? | Daily, as in Virtue Crew: a private room for each Meetup that opens 15 minutes early | None | M4 |
| 42 | Recovery for an account with no email? | A community owner or admin issues a one-time reset link, only while the account has no email and belongs to that one community. A member who joins a second community must add an email or passkey for recovery, so no owner can reach another community through a reset | Self-service reset by email | A3 |
| 43 | What clock do scheduled posts use? | A community time zone set by the owner, also the default when planning Meetups | None | C15, P2 |
| 44 | Who writes terms, privacy, and Help wording? | The planner drafts from Virtue Crew's text for the user's review. Nothing is published before approval, and legal text still needs proper review | None | L1, L2 |
| 45 | Which areas get detailed plans next? | All remaining ones. Amended by decision 49: slices go in the existing plan for their area. The areas: the admin role and tools, sign-in options, owner pages and Help, terms and account deletion, quick invites and activity ideas, Meetup extras, automated Chat posts, and video rooms | None | Several |
| 46 | The full-size photo view? | Approved as mocked up on Dec 12, 2026, with a Save button added | None | C8 |
| 47 | Photo upload limit? | 30 photos an hour for each member in a community | None | C8 |
| 48 | Sign-in without an email? | A username and password, as in Virtue Crew, so migrated members sign in as they do today. A passkey is an option | Passkey first ([sign-in and email](community-email-policy.md#sign-in-options)) | A1 |
| 49 | Where do plans live, and when does building start? | Slices go in the existing plan for their product area, so each area has one list of slices whether or not they come from parity. A new plan is created only where none exists. All plans are written and ordered before building resumes | One new plan for each parity area | All |
| 50 | A removed member's posts? | Kept, shown as "Former member", as when someone leaves. Single messages can still be removed | None | AD3 |
| 51 | Can admins see when a member was last active? | Yes, as a date. Members are told in the Privacy Policy and cannot turn it off | None | A5, AD2 |
| 52 | Does a Google address count as a verified email? | Yes, for communities that require one | None | A2 |

The sign-in answer selected every option offered, including keeping email only.
It is recorded here as every method being available, with email and password
remaining one of them.

Open details these decisions leave for their own plans:

- What happens to the installed Virtue Crew Android app at
  cutover, since members move to the Folkstead app.
- Whether reports older than 30 days are left behind on migration.

## Accounts and sign-in

Source: `server/src/auth.ts`, `server/src/google-auth.ts`, `client/src/auth.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| A1 | Sign in with a username and password; email is optional | Email and password with a verified email | Partial | [Sign-in options](community-email-policy.md#sign-in-options) Slice 1: a username and password with no email (decisions 6 and 48) |
| A2 | Sign in with Google; register from an invitation; connect Google to an existing account | None | Missing | [Sign-in options](community-email-policy.md#sign-in-options) Slice 3 |
| A3 | An admin generates a 24-hour password reset link | Self-service reset by email | Partial | [Sign-in options](community-email-policy.md#sign-in-options) Slice 2: a reset link from an owner or admin, in one narrow case (decision 42) |
| A4 | Sign-in attempts are rate limited | Rate limited outside local runs | Done | |
| A5 | Explicit activity reporting gives admins a last-active time | None | Missing | [Community Admin](community-admin.md) Slice 15 |
| A6 | Versioned terms that every member must accept | Guidelines accepted on joining | Partial | [Accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion) Slice 2 |
| A7 | Delete my own account with my password or a fresh Google proof | Lifecycle defaults confirmed; no flow | Missing | [Accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion) Slice 3 |
| A8 | A stale tab cannot act as a newly signed-in account | Every request names its account; a stale tab is refused and reloads | Done | [Sign-in options](community-email-policy.md#slice-4--a-stale-tab-cannot-act-as-someone-else) Slice 4 |

## Joining and onboarding

Source: `server/src/members.ts`, `client/src/setup.tsx`, `client/src/crew-information.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| J1 | Single-use invitation links that expire after seven days, with the recipient's name kept for admins | Email invitations and copyable links with expiry | Done | *Check* that the recipient name stays in the list |
| J2 | An admin creates a member without an invitation | None | Missing | [Community Admin](community-admin.md) Slice 12 (decision 22) |
| J3 | Guided setup for name, profile, free time, and notifications; an admin can ask a member to repeat it | Display name and guidelines on joining; a usual-times reminder; a Home card and profile prompts for [required profile fields](profile-fields.md#slice-c--required) | Partial | A guided setup, once profile fields and notifications exist |
| J4 | About pages: welcome, Crew Code, and commitment | Purpose, guidelines, and a welcome page | Partial | [Help and community pages](help-and-community-pages.md) Slice 3 |
| J5 | A notice in Crew Chat when someone joins | Join notices in Community Chat (PR #91), with the owner's switch (decision 7) | Done | [Chat follow-ups](chat-follow-ups.md#slice-9--community-time-zone-and-notice-switches) Slice 9, PR #131 |
| J6 | Display names unique across case and Unicode spelling | Unique names | Done | [Members directory](members-directory.md) |
| J7 | Deactivate and reactivate a member | Suspend and restore access | Done | [Community Admin](community-admin.md) Slice 2 |

## Home

Source: `server/src/home.ts`, `client/src/home.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| H1 | Next Meetup or an invitation awaiting a reply | Meetup priorities | Done | [Community Dashboard](community-dashboard.md) Slice 1 |
| H2 | Updates to your Meetups, showing what changed | Updates on Home with change notices | Done | Slice 3 |
| H3 | Unread Chat and Announcements | Unread counts on Home | Done | Slice 2 |
| H4 | Around the crew: recent public activity, 30 rows within 30 days | None | Missing | Community Dashboard Slice 4, proposed |
| H5 | Ideas gaining interest | None | Missing | [Meetup follow-ups](meetup-follow-ups.md) Slice 12 |
| H6 | Active quick invites | None | Missing | [Meetup follow-ups](meetup-follow-ups.md) Slice 11 |
| H7 | Personal reminders | None | Missing | [Community Admin](community-admin.md) Slice 14 |

## Meetups

Source: `server/src/meetups.ts`, `server/src/meetup-series.ts`, `client/src/meetups.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| M1 | Propose, reply Yes, Maybe, or No, and confirm; replies bound to the proposal revision | Same | Done | [Meetups and Chat](meetups-and-chat.md) |
| M2 | Organizer or admin edits and removes a Meetup | Edit and cancel | Done | *Check* that an owner can manage another member's Meetup |
| M3 | In person or virtual | In person, online, or hybrid | Done | |
| M4 | A private video room per Meetup that opens 15 minutes early | Organizer pastes a meeting link | Missing | [Meetup follow-ups](meetup-follow-ups.md) Slice 14 (decisions 2, 25, and 41) |
| M5 | Optional description and a location name and address | Description and location | Done | |
| M6 | Attendee names shown only with consent | One per-community privacy setting, on by default, applied to every reply ([Meetup follow-ups](meetup-follow-ups.md#17-attendance-sharing-from-privacy-settings) Slice 17) | Done | |
| M7 | Suggested times from saved free time, nearby days, and a fit for each invitee | Usual times, suggested times with counts, and decline reasons with totals for the organizer | Partial | [Meeting slot discovery](meeting-slot-discovery.md) Slices 2–3. Suggestions use usual times, not exact hours (decision 3) |
| M8 | Propose another time and keep the Yes replies that still fit | Edit with change notices | Partial | *Check* how replies carry over a time change |
| M9 | Weekly and daily series with this-date or future changes | Meet again suggests one editable date a week later for the organizer | Partial | [Meetup follow-ups, Slice 15](meetup-follow-ups.md#15-recurring-meetups) covers one proposal. Standing schedules, changes to one or all following dates, and [importing series, rules and cancellations](virtue-crew-migration.md#meetups-and-plans) remain open (decision 17). |
| M10 | Add to Google Calendar or download a calendar file | Calendar download and phone calendar | Done | *Check* the Google Calendar link |
| M11 | Shared Meetup photos with consent, removal, and reporting | None | Missing | [Meetup follow-ups](meetup-follow-ups.md) Slice 13 |
| M12 | Welcome buddies: an arrival note, a volunteer, and requests | Arrival note on in-person and hybrid Meetups | Partial | Arrival note done in [Meetup follow-ups](meetup-follow-ups.md#8-arrival-note) Slice 8 (PR #128). Volunteers and requests remain: Slice 9 |
| M13 | Private feedback to the organizer after a Meetup | A private note to the organizer once a confirmed Meetup starts | Done | [Meetup follow-ups](meetup-follow-ups.md#10-private-feedback) Slice 10 (PR #133) |
| M14 | Open Meetup pages update live | *Check* | Partial | Confirm what refreshes without a reload |

Folkstead also has a time ballot. Both apps offer [Meet Again](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L1158-L1160).

## Making plans

Source: `server/src/availability.ts`, `server/src/spontaneous.ts`,
`server/src/activity-ideas.ts`, `server/src/connection-reminders.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| P1 | My Free Time: weekly hours, specific dates, and one-time exceptions | Usual times by day part, one grid per account | Different by design | Usual times only (decision 3). Specific dates and exceptions are not carried |
| P2 | A saved time zone, and a prompt when the device zone differs | A planning zone per Meetup; the device zone is recorded with usual times for the Available to call badge (PR #215), with no setting or prompt | Partial | *Check* whether a member zone setting is needed |
| P3 | Anyone Free: a quick invite for the next 24 hours with interest, edits, cancellation, and history | None | Missing | [Meetup follow-ups](meetup-follow-ups.md) Slice 11 (decision 18) |
| P4 | Activity ideas: suggest, show interest, volunteer to organize, and turn into a Meetup | None | Missing | [Meetup follow-ups](meetup-follow-ups.md) Slice 12 (decision 18) |
| P5 | An Available to call badge during saved free time, by opt-in | An Available to call badge in Members and on profiles during usual times, turned on per community | Done | [Meeting slot discovery](meeting-slot-discovery.md#slice-4-available-to-call) Slice 4 (decision 4), PR #215. Follows usual times by day part, not exact hours. An owner can turn it off for the community, and a new community starts with it off ([Community features](community-features.md#slice-2-member-badges-and-member-settings) Slice 2, PR #235) |
| P6 | Private reminders to check in with a member | None | Different by design | Not carried (decision 19) |

## Chat

Source: `server/src/chat.ts`, `client/src/chat.tsx`, `server/src/chat-polls.ts`,
`server/src/chat-roundup.ts`, `server/src/daily.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| C1 | Crew Chat with paged history, safe retries, and live updates | Community Chat | Done | [Community Chat](community-chat.md) |
| C2 | Announcements written by the operator | Announcements written by the owner | Done | |
| C3 | Direct messages with mute and block | Same. An owner can turn Direct Messages off, which hides conversations and keeps them | Done | Slice 5; the switch in [Community features](community-features.md#slice-10-chat-sub-features) Slice 10, [PR #243](https://github.com/folkstead/folkstead/pull/243) |
| C4 | Edit and remove your own messages; admins remove others | Same | Done | |
| C5 | Quoted replies | Same | Done | |
| C6 | Six reactions: thumbs up, heart, laugh, celebrate, surprised, and folded hands | Like, love, laugh, celebrate, surprised, and folded hands | Done | [Chat follow-ups](chat-follow-ups.md#slice-8--three-more-reactions) Slice 8 (decision 31), PR #136; its photo double tap follows Slice 1 |
| C7 | Resume at the first unread message; unread counts | Same | Done | |
| C8 | Photos, including photo-only messages, captions, and a full-size view | Photos in Community Chat, direct messages, Announcements, and Discussions, with captions, a full-size view, and owner's switches on the Features page, which hide photos while off and keep them | Done | [Chat follow-ups](chat-follow-ups.md#slice-2--photos-in-direct-messages-announcements-and-discussions) Slices 1 and 2, [PR #223](https://github.com/folkstead/folkstead/pull/223); the switches in [Community features](community-features.md#slice-10-chat-sub-features) Slices 7 and 10, [PR #243](https://github.com/folkstead/folkstead/pull/243) |
| C9 | Mentions of a member or of everyone | Mentions of a member in Community Chat, Announcements, and Discussions, with suggestions and highlighting; **@everyone** for the owner | Partial | [Chat follow-ups](chat-follow-ups.md#slice-5--mentions) Slice 5. Admins gain **@everyone** with the admin role; the Mentions notification category arrives with notifications |
| C10 | Polls with private votes and closing | None | Missing | [Chat follow-ups](chat-follow-ups.md) Slice 6 |
| C11 | Markdown formatting | Markdown in Chat, direct messages, Announcements, and Discussions, with plain-text summaries | Done | [Chat follow-ups](chat-follow-ups.md#slice-4--formatting) Slice 4, [PR #132](https://github.com/folkstead/folkstead/pull/132) |
| C12 | Meetup cards in Chat | Same | Done | Slice 2 |
| C13 | Quick invite cards and shared Meetup photos in Chat | None | Missing | [Meetup follow-ups](meetup-follow-ups.md) Slices 11 and 13 |
| C14 | Mute Crew Chat or Announcements | Mute for direct messages | Partial | [Notifications](notifications.md) Slice 2 |
| C15 | Automated posts: daily tip, daily roundup, milestone celebrations, attendance, and joins | Join and attendance notices (PR #91) with owner switches (Slice 9, PR #131); Profile Date celebrations with member consent ([Slice 12](chat-follow-ups.md#slice-12--profile-date-celebrations), PR #221) | Partial | [Chat follow-ups](chat-follow-ups.md) Slices 10 and 11: the roundup and the tip |
| C16 | Chat sounds | A tone for new messages while Folkstead is open, one tab plays, with a switch for each device on the Notifications page (PR #134) | Partial | [Chat follow-ups](chat-follow-ups.md#slice-7--chat-sounds) Slice 7: one sound, not two, when a push arrives for the same message, after [Notifications](notifications.md) Slice 2 |

Folkstead also has message search, pins, and Discussions.

## Notifications

Source: `server/src/notifications.ts`, `server/src/fcm.ts`,
`client/src/notifications.tsx`, `client/worker/notification-worker.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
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

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| D1 | A directory and a profile page for each member | Same | Done | |
| D2 | Profile photo and bio | A profile photo for each community membership, cropped to a square, plus owner-defined Text fields such as a multiline About Me, and Link and Choice fields | Done | Text fields shipped in [profile fields](profile-fields.md#additional-widgets) PR 1. Photos are [Chat follow-ups](chat-follow-ups.md#slice-3--profile-photos) Slice 3 |
| D3 | Optional phone and email, shared with the crew or with chosen members | Phone and Email profile fields with member-chosen audiences, including Selected Members ([Slice B](profile-fields.md#slice-b--phone-and-email)) | Done | *Check* that an owner has added the fields |
| D4 | Preferred Meetup areas | Choice fields | Partial | Likely configuration, once confirmed |
| D5 | A sobriety date with separate choices for showing it and celebrating it | Profile Dates with per-field sharing, and a separate consent to celebrate the date field the owner chooses ([Chat follow-ups](chat-follow-ups.md#slice-12--profile-date-celebrations) Slice 12, PR #221) | Done | |
| D6 | Send a private message from a profile | Direct messages | Done | *Check* the entry point on the profile |
| D7 | Block a member: no new messages, and contact details, call availability, grants, and reminders withdrawn | Block inside a direct conversation; it also hides the Available to call badge both ways (PR #215) | Partial | Extend as D3 and P6 arrive |

## Safety and moderation

Source: `server/src/message-reports.ts`, `server/src/admin-activity.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| S1 | Report a message; admins review a snapshot | Same, plus platform staff review | Done | Chat Slice 4 |
| S2 | Report a Meetup photo | None | Missing | [Meetup follow-ups](meetup-follow-ups.md) Slice 13 |
| S3 | Evidence kept for 90 days | 30 days | Different by design | 30 days stays (decision 10) |
| S4 | An admin activity log, searchable, kept 90 days | None | Missing | [Community Admin](community-admin.md) Slice 11 (decision 38) |

## Administration

Source: `client/src/admin.tsx`, `server/src/members.ts`, `server/src/root-admin.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| AD1 | Several admins, plus one operator | One owner | Missing | [Community Admin](community-admin.md) Slice 10 (decisions 5 and 21) |
| AD2 | Users list with last sign-in, schedule status, terms acceptance, and notification settings | Member access list | Partial | [Community Admin](community-admin.md) Slice 15, [Accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion) Slice 2, and notifications |
| AD3 | The operator permanently deletes a member | None | Missing | [Community Admin](community-admin.md) Slice 13 (decision 22) |
| AD4 | Manage and revoke invitations | Same | Done | |
| AD5 | Review reports | Same | Done | |
| AD6 | Send a member a reminder, such as to add a bio | None | Missing | [Community Admin](community-admin.md) Slice 14 (decision 22) |
| AD7 | Changelog, and a prompt when a new version is available | Same | Done | |
| AD8 | Demo scenarios and database reset | Hosted demo mode | Not needed | |

## Content, help, and legal

Source: `client/src/help-content.tsx`, `client/src/privacy-policy.tsx`,
`client/src/terms-of-service.tsx`, `client/src/expenses.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| L1 | Help and FAQ by topic | None | Missing | [Help and community pages](help-and-community-pages.md) Slices 1 and 2 (decision 9) |
| L2 | Privacy policy, terms, and account deletion pages, readable signed out | None | Missing | [Accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion) Slice 1. A launch prerequisite in any case |
| L3 | A page showing the crew's expenses | None | Missing | [Help and community pages](help-and-community-pages.md) Slice 3 (decision 9) |
| L4 | Beta notice and tagline | None | Not needed | Community wording, if wanted |

## App shell, install, and native

Source: `client/src/main.tsx`, `client/src/native.ts`, `client/android/`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| X1 | Responsive shell, phone bottom bar, skip link, and save confirmation | Same | Done | [Reference findings](reference-findings.md) |
| X2 | Installable web app | Manifest | Partial | The install prompt, and a service worker for push |
| X3 | Android app with Google sign-in, push, app links, and the back button | Android foundation and phone calendar | Partial | [Native app](native-app-and-calendar.md) |
| X4 | The crew's own app name and icon | Folkstead's | Different by design | A community inside Folkstead (decision 8) |
| X5 | The crew's visual identity | Curated themes and a logo | Partial | Confirm a theme is close enough |

## Operations and cutover

Source: `deploy/gce/`, `docs/operations.md`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| O1 | Hosting, hourly backups, and a restore check | Same pattern on the shared VM | Done | [Deployment](deployment.md) |
| O2 | Existing members, messages, Meetups, and photos | No migration path | Missing | Migrate everything (decision 1). [Migration](virtue-crew-migration.md), proposed |
| O3 | Its own domain, Android package, and push keys | One Folkstead origin | Different by design | Decision 8. Redirecting the old domain and retiring the old app are cutover details |
| O4 | A live production service | Public demo mode | Missing | Leaving demo mode and the launch prerequisites in [accounts](accounts-and-owner-access.md) |

## Build order

A proposal made on Dec 12, 2026, once every area had slices. It is not a
commitment and authorizes nothing: each slice still needs the user's go-ahead,
which its Status line records. The Waits on column orders steps across plans;
each slice's own `Depends on:` and `Gates:` fields stay authoritative. Each line is one PR unless its plan says
otherwise. Within a phase, lines that wait on nothing can run side by side.

### Phase 1 · What other slices wait on

| Step | Slice | Waits on | Rows |
| --- | --- | --- | --- |
| 1 | [Chat follow-ups](chat-follow-ups.md) 1, photos in Community Chat | Nothing | C8 |
| 2 | [Community Admin](community-admin.md) 10, admin role | Mockup review | AD1 |
| 3 | [Notifications](notifications.md) 1, alerts for direct messages on this device | Mockup review; an outbound network rule | N1, N5 |
| 4 | [Chat follow-ups](chat-follow-ups.md) 9, community time zone and notice switches | Nothing | J5 |
| 5 | [Sign-in and email](community-email-policy.md#implementation-sequence) steps 1 and 2, then [Sign-in options](community-email-policy.md#sign-in-options) 1, usernames | A repeat of the spike | A1 |
| 6 | Wording for the Terms, the Privacy Policy, and Help, for the user's review | Nothing. No code | L1, L2 |

### Phase 2 · Chat and profiles

| Step | Slice | Waits on | Rows |
| --- | --- | --- | --- |
| 7 | [Chat follow-ups](chat-follow-ups.md) 2, photos in direct messages, Announcements, and Discussions | Step 1 | C8 |
| 8 | [Chat follow-ups](chat-follow-ups.md) 3, profile photos | Step 1 | D2 |
| 9 | [Profile fields](profile-fields.md#additional-widgets): Text, Link, Phone, and Email | Its own plan | D2, D3 |
| 10 | [Chat follow-ups](chat-follow-ups.md) 4, formatting | Nothing | C11 |
| 11 | [Chat follow-ups](chat-follow-ups.md#slice-5--mentions) 5, mentions; **@everyone** for admins follows step 2 | Step 10 | C9 |
| 12 | [Chat follow-ups](chat-follow-ups.md) 6, polls | Mockup review | C10 |
| 13 | [Chat follow-ups](chat-follow-ups.md) 8, three more reactions; the photo double tap follows step 1 | Nothing | C6 |
| 14 | [Notifications](notifications.md) 2, Chat, Announcements, and reactions | Step 3 | C14, N3 |
| 15 | [Chat follow-ups](chat-follow-ups.md) 7, Chat sounds | The push part after step 14 | C16 |
| 16 | [Chat follow-ups](chat-follow-ups.md#slice-13--sender-profile-card) 13, sender profile card | The photo after step 8 | None |

### Phase 3 · Meetups and making plans

| Step | Slice | Waits on | Rows |
| --- | --- | --- | --- |
| 17 | [Meeting slot discovery](meeting-slot-discovery.md) 3, decline reasons | Nothing | M7 |
| 18 | [Meetup follow-ups](meetup-follow-ups.md) 8, arrival note | Nothing | M12 |
| 19 | [Meetup follow-ups](meetup-follow-ups.md) 9, welcome buddies | Step 18 | M12 |
| 20 | [Meetup follow-ups](meetup-follow-ups.md) 10, private feedback | Nothing | M13 |
| 21 | [Meetup follow-ups](meetup-follow-ups.md) 11, quick invites | Mockup review | P3, H6, C13 |
| 22 | [Meetup follow-ups](meetup-follow-ups.md) 12, activity ideas | Mockup review | P4, H5 |
| 23 | [Meetup follow-ups](meetup-follow-ups.md) 13, shared Meetup photos | Step 1 | M11, S2, C13 |
| 24 | [Notifications](notifications.md) 3, Meetups | Step 3 | N3 |
| 25 | [Meeting slot discovery](meeting-slot-discovery.md#slice-4-available-to-call) 4, available to call | Step 9 | P5 |
| 26 | [Meetup follow-ups](meetup-follow-ups.md) 15, recurring Meetups | A design the user has asked to explore later | M9 |
| 27 | [Meetup follow-ups](meetup-follow-ups.md) 14, video rooms | The cost decision; a provider account and network rule | M4 |

### Phase 4 · Admin tools, accounts, and Help

| Step | Slice | Waits on | Rows |
| --- | --- | --- | --- |
| 28 | [Community Admin](community-admin.md) 11, activity log | Step 2 | S4 |
| 29 | [Community Admin](community-admin.md) 13, remove a member for good | Step 28 | AD3 |
| 30 | [Community Admin](community-admin.md) 14, reminders to members | Step 2 | AD6, H7, N7 |
| 31 | [Community Admin](community-admin.md) 15, last active | Step 2 | A5, AD2 |
| 32 | [Community Admin](community-admin.md) 12, add a member directly | Steps 2 and 5 | J2 |
| 33 | [Sign-in options](community-email-policy.md#sign-in-options) 2, reset link from an owner or admin | Steps 2 and 5 | A3 |
| 34 | [Sign-in options](community-email-policy.md#sign-in-options) 3, sign in with Google | A Google project and network rule | A2, X3 |
| 35 | [Sign-in options](community-email-policy.md#sign-in-options) 4, stale tab check | Nothing | A8 |
| 36 | [Accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion) 1, Terms, privacy, and deletion pages | Step 6 | L2 |
| 37 | [Accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion) 2, accepting the terms | Step 36 | A6 |
| 38 | [Accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion) 3, delete my account | Step 36 | A7 |
| 39 | [Help and community pages](help-and-community-pages.md) 1, Help | Step 6 | L1 |
| 40 | [Help and community pages](help-and-community-pages.md) 2, questions from the owner | Step 39 | L1 |
| 41 | [Help and community pages](help-and-community-pages.md) 3, community pages | Mockup review | J4, L3 |

### Phase 5 · Automated posts and the rest of notifications

| Step | Slice | Waits on | Rows |
| --- | --- | --- | --- |
| 42 | [Chat follow-ups](chat-follow-ups.md) 10, daily roundup | Step 4; mockup review | C15 |
| 43 | [Chat follow-ups](chat-follow-ups.md) 11, daily tip | Step 4; tip wording | C15 |
| 44 | [Chat follow-ups](chat-follow-ups.md) 12, Profile Date celebrations | Step 4 | C15, D5 |
| 45 | [Notifications](notifications.md) 4, quiet hours and pause | Step 3 | N4 |
| 46 | [Notifications](notifications.md) 5, prompts and owner tools | Step 3 | N6, N7, X2 |
| 47 | [Notifications](notifications.md) 6, Android push | Separate authorization | N2, X3 |
| 48 | [Notifications](notifications.md) 7, daily check-ins | Step 4 | N3 |
| 49 | [Community Dashboard](community-dashboard.md) 4, recent community activity | Review of Home in use | H4 |

### Phase 6 · Migration and cutover

| Step | Slice | Waits on | Rows |
| --- | --- | --- | --- |
| 50 | [Migration](virtue-crew-migration.md#slices) Slices 1 to 6 | Every row above Done or Different by design (decision 14); separate authorization to copy data | O2 |
| 51 | Cutover: leave demo mode, redirect the old address, retire the old app | Step 50; separate authorization | O3, O4 |

### Rows with no slice yet

- **J3, guided setup.** Worth planning once profile fields and notifications
  exist, since it walks through both.
- **D4, preferred Meetup areas.** Likely a Choice field the owner configures;
  confirm at migration.
- **D7, block.** Each slice that adds something a block must withdraw (contact
  details, the call badge, welcome requests, feedback) covers it in its own
  checks.
- **X5, visual identity.** Confirm one of the themes is close enough at
  cutover.
- **Rows marked *check*** (J1, M2, M8, M10, M14, P2, D6). One verification
  pass against Folkstead's source, with a regression test for each that
  holds, before Phase 6.

## Audit history

| Date | Virtue Crew | Folkstead | Notes |
| --- | --- | --- | --- |
| Dec 11, 2026 | `129cfe1` | `8bb5ac6` | First audit, from routes, contracts, test names, help content, and plans. Source inspected, not run |
| Dec 11, 2026 | `129cfe1` | `8bb5ac6` | Ten parity decisions confirmed and applied to the rows |
| Dec 12, 2026 | `129cfe1` | `0a63848` | Every gap given a slice in the plan for its area, and one build order. Chat content merged into Chat follow-ups. No new audit of Folkstead's source |
