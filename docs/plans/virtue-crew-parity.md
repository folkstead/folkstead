# Virtue Crew parity

**Status:** active

Delivery plan and capability checklist for hosting Virtue Crew as a community
on Folkstead. The [build order](#build-order) points to the slices in each
product area's plan. The tables preserve the original audit and confirmed
decisions. Implementation, real-data migration, and cutover each require
their own authorization.

[Planning index](../plans.md)

## Goal

Virtue Crew members can sign in, find their history, talk, make plans, and
manage what they share. The operator and admins can run the community on a
shared Folkstead service. A row closes when the member, admin, or operator can
achieve its outcome in Folkstead, or when the user approves a different outcome.

Use Folkstead's platform login, independent community profiles, shared app
shell, and existing community settings. Configure Virtue Crew's name, logo,
theme, profile fields, and feature switches through the same tools available to
other communities. Community roles, permissions, content, uploads, queued work,
and notification preferences stay scoped to their community. Verify new flows
with a second community and with an account that belongs to both.

An existing control, owner configuration, or simpler workflow can satisfy a
row if its acceptance check demonstrates the same outcome. Record the evidence
and any meaningful tradeoff. If the outcome itself would change or be deferred,
record the proposed difference for explicit approval before closing the row.
A new recorded decision is also needed to change a form already specified in a
confirmed decision, such as dedicated quick-invite and activity-idea pages.
Decision 14 still applies to the live move.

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
| 53 | Direct member creation without an invitation? | Keep with Folkstead's deviation: an admin enters a display name and shares a single-use 7-day link; the person chooses their own username and password. Confirmed Dec 18, 2026 | Admin creates the account | J2 |
| 54 | Guided setup wizard? | Keep: provide a resumable setup wizard on both account creation and joining a community, plus an admin action to re-prompt a member. Confirmed Dec 18, 2026 | Joining prompts only | J3 |
| 55 | Optional Daily video rooms? | Keep as an optional per-community feature, gated on the cost decision. Confirmed Dec 18, 2026 | Organizer-pasted links | M4 |
| 56 | Recent activity feed on Home? | Keep: add the bounded recent activity feed on Home. Confirmed Dec 18, 2026 | Home summary cards only | H4 |
| 57 | Community-scoped vs. global blocking? | Strictly community-scoped only (no global cross-community block, to avoid linking identities across communities), with a full verification pass across affected features. Confirmed Dec 18, 2026 | Single community in Virtue Crew | D7 |
| 58 | Carrying over `Yes` replies after a Meetup time change? | Keep for now; can revisit later. Confirmed Dec 18, 2026 | None | M8 |
| 59 | Live updates on open Meetup pages? | Keep: deliver rich live updates on open Meetup pages and across the site. Confirmed Dec 18, 2026 | None | M14 |
| 60 | Saved member time zone and travel mismatch prompt? | Not carried: rely on browser local time, Meetup planning zones, and the community time zone with no member time zone setting or mismatch prompt. Confirmed Dec 18, 2026 | Saved member zone + prompt | P2 |
| 61 | Admin users list columns? | Keep scoped: keep the community-local last-active date, add community setup/usual-times status and community notification reachability, and omit platform terms acceptance from community admins. Confirmed Dec 18, 2026 | Exact sign-in, schedule, terms, notification settings | AD2 |
| 62 | Virtue Crew visual identity? | Keep: confirm or add a matching curated theme and configure Virtue Crew's logo. Confirmed Dec 18, 2026 | Custom app skin | X5 |

The sign-in answer selected every option offered, including keeping email only.
It is recorded here as every method being available, with email and password
remaining one of them.

Open details these decisions leave for their own plans:

- What happens to the installed Virtue Crew Android app at
  cutover, since members move to the Folkstead app.
- Whether reports older than 30 days are left behind on migration.
- How to verify a member's identity and give them a one-time setup link if
  password carry-over cannot work, including accounts with no verified email.
  An owner- or admin-issued link after identity verification is an option to
  evaluate for eligible single-community accounts under decision 42.
- How to resolve username or Google identity collisions with pre-existing
  Folkstead accounts, including the incoming owner, without automatic linking.

## Accounts and sign-in

Source: `server/src/auth.ts`, `server/src/google-auth.ts`, `client/src/auth.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| A1 | Sign in with a username and password; email is optional | Username and password from an email-optional invitation, plus optional verified email and browser passkeys | Done | [Username and password without an email](community-email-policy.md#slice-1--username-and-password-without-an-email) |
| A2 | Sign in with Google; register from an invitation; connect Google to an existing account | None | Missing | [Sign-in options](community-email-policy.md#sign-in-options) Slice 3 |
| A3 | An admin generates a 24-hour password reset link | An owner or admin can issue a single-use link to an eligible email-free member of one community | Done | [Community password recovery](community-email-policy.md#slice-2--reset-link-from-an-owner-or-admin) (decision 42) |
| A4 | Sign-in attempts are rate limited | Rate limited outside local runs | Done | |
| A5 | Explicit activity reporting gives admins a last-active time | Last active calendar date for the current community in Member Access | Done | [Last Active](community-admin.md#slice-15--last-active) (decision 51) |
| A6 | Versioned terms that every member must accept | Guidelines accepted on joining | Partial | [Accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion) Slice 2 |
| A7 | Delete my own account with my password or a fresh Google proof | Lifecycle defaults confirmed; no flow | Missing | [Accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion) Slice 3 |
| A8 | A stale tab cannot act as a newly signed-in account | Every request names its account; a stale tab is refused and reloads | Done | [Sign-in options](community-email-policy.md#slice-4--a-stale-tab-cannot-act-as-someone-else) Slice 4. [Continue to Join](phone-playtest-follow-ups.md#slice-7--continue-to-join-after-verification-j2) never replaces a session from a signup link. |

## Joining and onboarding

Source: `server/src/members.ts`, `client/src/setup.tsx`, `client/src/crew-information.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| J1 | Single-use invitation links that expire after seven days, with the recipient's name kept for admins | Email-bound invitations and unbound links with seven-day expiry and an optional admin-only label. Inviters choose email, open an external text composer, or copy the invitation message with its full link. Signed-out recipients can create an account or sign in before confirming a separate Join when direct enrollment is unavailable. | Done | [Slice 7](community-email-policy.md#slice-7--unbound-invitation-links) adds the internal path. [Slice 1](community-email-policy.md#slice-1--username-and-password-without-an-email) exposes unbound creation with the owner control. [Phone invitation delivery](phone-playtest-follow-ups.md#slice-4--choose-delivery-and-text-an-invitation-i1-i2) adds phone handoff and keeps recipient email binding. [Phone invitation entry](phone-playtest-follow-ups.md#slice-5--start-at-account-creation-from-a-link-j1) adds account creation first and generic recovery. [Continue to Join](phone-playtest-follow-ups.md#slice-7--continue-to-join-after-verification-j2) signs in the browser that signed up once it verifies the address. |
| J2 | An admin creates a member without an invitation | An owner or delegated admin enters a display name and shares a single-use 7-day link; the person chooses their own username and password. Only where no email is required | Done | [Add a Member Directly](community-admin.md#slice-12--add-a-member-directly) (decisions 22 and 53) |
| J3 | Guided setup for name, profile, free time, and notifications; an admin can ask a member to repeat it | Resumable account and membership walk-through with one step at a time, progress based on saved data, and repeat requests scoped to one member and community | Done | [Guided setup](accounts-and-owner-access.md#slice-4--guided-setup-wizard-and-admin-re-prompt) (decision 54), [Walk through setup](phone-playtest-follow-ups.md#slice-8--walk-through-setup-s1) ([#475](https://github.com/folkstead/folkstead/pull/475)), [owner next steps after creation](phone-playtest-follow-ups.md#slice-11--confirm-creation-and-offer-the-next-steps-s1-owner-path-c3-c4) |
| J4 | About pages: welcome, Crew Code, and commitment | Purpose and guidelines alongside titled, ordered members-only pages in About. Creators can start their guidelines from an editable suggestion. | Done | [Community pages](help-and-community-pages.md#slice-3--community-pages), [step through community creation](phone-playtest-follow-ups.md#slice-10--step-through-community-creation-c1-c2) |
| J5 | A notice in Crew Chat when someone joins | Join notices in Community Chat (PR #91), with the owner's switch (decision 7) | Done | [Chat follow-ups](chat-follow-ups.md#slice-9--community-time-zone-and-notice-switches) Slice 9, PR #131 |
| J6 | Display names unique across case and Unicode spelling | Unique names | Done | [Members directory](members-directory.md) and [Community profile overrides](phone-playtest-follow-ups.md#slice-21--override-a-community-profile-p3) |
| J7 | Deactivate and reactivate a member | Suspend and restore access | Done | [Community Admin](community-admin.md) Slice 2 |

## Home

Source: `server/src/home.ts`, `client/src/home.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| H1 | Next Meetup or an invitation awaiting a reply | Meetup priorities and first reply in place | Done | [Mobile redesign, Slice 6](mobile-redesign.md#slice-6-community-home) |
| H2 | Updates to your Meetups, showing what changed | Dismissible changes on Home with in-place expansion. The Meetups agenda shows status on the affected row when it is listed. | Done | [Mobile redesign, Slice 6](mobile-redesign.md#slice-6-community-home) and [Slice 7](mobile-redesign.md#slice-7-meetups-page) |
| H3 | Unread Chat and Announcements | Positive unread counts on Home | Done | [Mobile redesign, Slice 6](mobile-redesign.md#slice-6-community-home) |
| H4 | Around the crew: recent public activity, 30 rows within 30 days | Recent Activity on Home: up to 30 announcements, new members, celebrations, new Meetups, open Quick Invites and Activity Ideas, and consented replies from the last 30 days, newest first, with a four-row preview | Done | [Mobile redesign, Slice 6](mobile-redesign.md#slice-6-community-home) |
| H5 | Ideas gaining interest | Home links to up to three open ideas ranked by interest, with anonymous counts | Done | [Activity ideas](meetup-follow-ups.md#12-activity-ideas), PR #320 |
| H6 | Active quick invites | Home shows active invites. New quick invite opens the form, and Quick Invites opens the list when Meetups is on. | Done | [Meetup follow-ups, Slice 11](meetup-follow-ups.md#11-quick-invites) and [Mobile follow-ups, Slice 3](https://github.com/folkstead/folkstead/pull/445) |
| H7 | Personal reminders | Private Home card with links to the requested tasks and dismissal | Done | [Community Admin](community-admin.md#slice-14--reminders-to-members) Slice 14 |

## Meetups

Source: `server/src/meetups.ts`, `server/src/meetup-series.ts`, `client/src/meetups.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| M1 | Propose, reply Yes, Maybe, or No, and confirm; replies bound to the proposal revision | Reply from Your Week, with a shared sheet for changing or explicitly removing a reply | Done | [Meetups and Chat](meetups-and-chat.md), [Reply from Your Week](mobile-follow-ups.md#slice-10-reply-from-your-week), [Find, change and remove a reply](phone-playtest-follow-ups.md#slice-12--find-change-and-remove-a-reply-m1) |
| M2 | Organizer or admin edits and removes a Meetup | Organizers, owners, and admins can edit and cancel. Only organizers can reschedule | Done | [Community Admin](community-admin.md#slice-10--admin-role) Slice 10 |
| M3 | In person or virtual | In person, online, or hybrid | Done | |
| M4 | A private video room per Meetup that opens 15 minutes early | Organizer pastes a meeting link | Missing | [Meetup follow-ups](meetup-follow-ups.md) Slice 14 (decisions 2, 25, 41, and 55) |
| M5 | Optional description and a location name and address | Description and location | Done | |
| M6 | Attendee names shown only with consent | One per-community privacy setting, on by default, applied to Yes and Maybe ([Meetup follow-ups](meetup-follow-ups.md#17-attendance-sharing-from-privacy-settings) Slice 17). A No is unnamed unless the member chooses, per reply, to show the organizer alone ([Phone playtest follow-ups](phone-playtest-follow-ups.md) Slice 22) | Done | |
| M7 | Suggested times from saved free time, nearby days, and a fit for each invitee | Usual times, suggested starts with whole-meetup counts, decline reasons with totals for the organizer, and private time suggestions from members | Partial | [Meeting slot discovery](meeting-slot-discovery.md) Slices 2–3 and [Phone playtest follow-ups](phone-playtest-follow-ups.md#slice-13--pick-and-refine-a-time-m3) Slices 13 and [16](phone-playtest-follow-ups.md#slice-16--suggest-another-time-privately-m5). Counts use private day parts in each saved zone. Exact hours and individual fits remain outside scope (decision 3) |
| M8 | Propose another time and keep the Yes replies that still fit | A new time or length on the same day keeps a Yes that the member’s usual times still cover and asks everyone else again, with a change notice for each. A member can privately suggest the time, and the organizer decides | Done | [Carry over Yes replies](meetup-follow-ups.md#slice-24--carry-over-yes-replies-on-same-day-time-change) (decision 58) and [private time suggestions](phone-playtest-follow-ups.md#slice-16--suggest-another-time-privately-m5). Uses day parts, not exact hours (decision 3) |
| M9 | Weekly and daily series with this-date or future changes | Members can review and propose daily, weekly or monthly standing schedules, browse their dates and history, and RSVP separately. Organizers can confirm each date and review edits to one date or following dates. Organizers and admins can cancel one date or stop the series from a selected date. The offline fixture reconciles series, saved dates, replies, and old-to-new links. | Done | [Standing schedules](meetup-follow-ups.md#standing-meetup-schedules), [series proposals](meetup-follow-ups.md#slice-22--create-a-standing-schedule), [following-date edits](meetup-follow-ups.md#slice-21--review-changes-to-following-dates), [synthetic series import](meetup-follow-ups.md#slice-23--import-synthetic-series), and [monthly projection and legacy schedule checks](phone-playtest-follow-ups.md#slice-14--project-monthly-dates-safely-m4), and [monthly proposals](phone-playtest-follow-ups.md#slice-15--review-and-create-a-monthly-series-m4). |
| M10 | Add to Google Calendar or download a calendar file | Calendar download and phone calendar | Done | *Check* the Google Calendar link |
| M11 | Shared Meetup photos with consent, removal, and reporting | An invitation-scoped gallery after the confirmed start, protected uploads with consent, organizer upload controls, and community photo settings | Done | [Meetup follow-ups](meetup-follow-ups.md#13-shared-meetup-photos) Slice 13 |
| M12 | Welcome buddies: an arrival note, a volunteer, and requests | Arrival note on in-person and hybrid Meetups, and private greetings for confirmed in-person Meetups | Done | [Arrival note](meetup-follow-ups.md#8-arrival-note) (PR #128) and [Welcome buddies](meetup-follow-ups.md#9-welcome-buddies) (PR #315) |
| M13 | Private feedback to the organizer after a Meetup | A private note to the organizer once a confirmed Meetup starts | Done | [Meetup follow-ups](meetup-follow-ups.md#10-private-feedback) Slice 10 (PR #133) |
| M14 | Open Meetup pages update live | Open Meetup, Home, Quick Invites, Activity Ideas, and Discussions pages update without a reload through a shared community stream, and never replace unsaved work | Done | [Live Meetup pages](meetup-follow-ups.md#slice-25--community-live-updates-stream-and-meetup-pages) (Slice 25) and [live Home, Quick Invites, Activity Ideas, and Discussions](meetup-follow-ups.md#slice-26--live-updates-on-home-quick-invites-activity-ideas-and-discussions) (Slice 26, decision 59) |

Folkstead also has a time ballot. Both apps offer Meet again.

## Making plans

Source: `server/src/availability.ts`, `server/src/spontaneous.ts`,
`server/src/activity-ideas.ts`, `server/src/connection-reminders.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| P1 | My Free Time: weekly hours, specific dates, and one-time exceptions | Usual times by day part, one grid per account | Different by design | Usual times only (decision 3). Specific dates and exceptions are not carried. [Explain Usual Times](phone-playtest-follow-ups.md#slice-9--explain-usual-times-s2) explains which blocks to include. |
| P2 | A saved time zone, and a prompt when the device zone differs | A planning zone per Meetup, a community time zone for scheduled posts, and a device zone saved with usual times for the Available to call badge (PR #215) and [whole-meetup counts](phone-playtest-follow-ups.md#slice-13--pick-and-refine-a-time-m3) | Different by design | No member time zone setting or mismatch prompt (decision 60) |
| P3 | Anyone Free: a quick invite for the next 24 hours with interest, edits, cancellation, and history | Quick Invites under Meetups, with interest, organizer controls, and history | Done | [Meetup follow-ups](meetup-follow-ups.md#11-quick-invites) Slice 11 (decision 18) |
| P4 | Activity ideas: suggest, show interest, volunteer to organize, and turn into a Meetup | Community-scoped ideas under Meetups, private interest, one volunteer, and a linked proposal with separate RSVPs | Done | [Activity ideas](meetup-follow-ups.md#12-activity-ideas), PR #320. The author can close an idea early. |
| P5 | An Available to call badge during saved free time, by opt-in | An Available to call badge in Members and on profiles during usual times, turned on per community | Done | [Meeting slot discovery](meeting-slot-discovery.md#slice-4-available-to-call) Slice 4 (decision 4), PR #215. Follows usual times by day part, not exact hours. An owner can turn it off for the community, and a new community starts with it off ([Community features](community-features.md#slice-2-member-badges-and-member-settings) Slice 2, PR #235) |
| P6 | Private reminders to check in with a member | None | Different by design | Not carried (decision 19) |

## Chat

Source: `server/src/chat.ts`, `client/src/chat.tsx`, `server/src/chat-polls.ts`,
`server/src/chat-roundup.ts`, `server/src/daily.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| C1 | Crew Chat with paged history, safe retries, and live updates | Community Chat | Done | [Community Chat](community-chat.md) |
| C2 | Announcements written by the operator | The owner and admins with permission can post announcements | Done | [Community Admin](community-admin.md#slice-10--admin-role) Slice 10 |
| C3 | Direct messages with mute and block | Same. An owner can turn Direct Messages off, which hides conversations and keeps them | Done | Slice 5; the switch in [Community features](community-features.md#slice-10-chat-sub-features) Slice 10, [PR #243](https://github.com/folkstead/folkstead/pull/243) |
| C4 | Edit and remove your own messages; admins remove others | Same in shared Chat feeds | Done | [Community Admin](community-admin.md#slice-10--admin-role) Slice 10 |
| C5 | Quoted replies | Same | Done | |
| C6 | Six reactions: thumbs up, heart, laugh, celebrate, surprised, and folded hands | Like, love, laugh, celebrate, surprised, and folded hands | Done | [Chat follow-ups](chat-follow-ups.md#slice-8--three-more-reactions) Slice 8 (decision 31), PR #136; its photo double tap follows Slice 1 |
| C7 | Resume at the first unread message; unread counts | Same | Done | |
| C8 | Photos, including photo-only messages, captions, and a full-size view | Photos in Community Chat, direct messages, Announcements, and Discussions, with captions, a full-size view, and owner's switches on the Features page, which hide photos while off and keep them | Done | [Chat follow-ups](chat-follow-ups.md#slice-2--photos-in-direct-messages-announcements-and-discussions) Slices 1 and 2, [PR #223](https://github.com/folkstead/folkstead/pull/223); the switches in [Community features](community-features.md#slice-10-chat-sub-features) Slices 7 and 10, [PR #243](https://github.com/folkstead/folkstead/pull/243) |
| C9 | Mentions of a member or of everyone | Mentions of a member in Community Chat, Announcements, and Discussions, with suggestions and highlighting; **@everyone** for owners and admins in Chat | Partial | [Chat follow-ups](chat-follow-ups.md#slice-5--mentions) Slice 5 and [Community Admin](community-admin.md#slice-10--admin-role) Slice 10. The Mentions notification category arrives with notifications |
| C10 | Polls with private votes and closing | Community Chat, Announcements, and Direct Messages support single-choice polls, vote changes, live or close-only aggregate totals, and closing by the author or an eligible administrator | Done | [Chat follow-ups](chat-follow-ups.md#slice-6--polls) Slice 6, [PR #322](https://github.com/folkstead/folkstead/pull/322) |
| C11 | Markdown formatting | Markdown in Chat, direct messages, Announcements, and Discussions, with plain-text summaries | Done | [Chat follow-ups](chat-follow-ups.md#slice-4--formatting) Slice 4, [PR #132](https://github.com/folkstead/folkstead/pull/132) |
| C12 | Meetup cards in Chat with in-place replies | Community Chat shows a calendar tile, current Meetup status, and the viewer's own reply with Change | Done | [Mobile redesign](mobile-redesign.md#slice-13-reply-from-a-meetup-shared-in-chat) Slice 13 |
| C13 | Quick invite cards and shared Meetup photos in Chat | Live Quick Invite cards and protected photo cards in Community Chat. Only invited members can open the photo | Done | [Quick invites](meetup-follow-ups.md#11-quick-invites) and [Shared Meetup photos](meetup-follow-ups.md#13-shared-meetup-photos) |
| C14 | Mute Crew Chat or Announcements | Independent Community Chat and Announcements mutes in each community, shared across the member’s devices. Direct messages keep their conversation mute | Done | [Notifications](notifications.md#slice-2--chat-announcements-and-reactions) Slice 2 |
| C15 | Automated posts: daily tip, daily roundup, milestone celebrations, attendance, and joins | Owner switches for join and attendance notices (PRs #91 and #131). Profile Date celebrations with member consent (PR #221). Owner-enabled Daily Tip with community replacements (PR #312). Owner-scheduled Daily Roundup with proposed and confirmed Meetups, eligible Quick Invites, and one featured Activity Idea. | Done | [Daily Roundup](chat-follow-ups.md#slice-10--daily-roundup) posts one edition per community day and archives the agenda at local midnight. |
| C16 | Chat sounds | A tone for new messages while Folkstead is open, one tab plays, with a switch for each device on the Notifications page (PR #134) | Partial | [Chat follow-ups](chat-follow-ups.md#slice-7--chat-sounds) Slice 7: one sound, not two, when a push arrives for the same message, after [Notifications](notifications.md) Slice 2 |

Folkstead also has message search, pins, and Discussions.

## Notifications

Source: `server/src/notifications.ts`, `server/src/fcm.ts`,
`client/src/notifications.tsx`, `client/worker/notification-worker.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| N1 | Web Push, opted in per device | Direct-message alerts opt in on the current browser session | Done | [Notifications](notifications.md#slice-1--notifications-on-this-device-for-direct-messages) Slice 1 |
| N2 | Android push, and a tap opens the right page | Android app without push | Missing | [Notifications](notifications.md) Slice 6 |
| N3 | Categories for Chat, mentions, direct messages, reactions, Announcements, Meetup invitations and reminders, quick invites, check-ins, and personal reminders | Direct messages, Quick Invites, Community Chat, Announcements, Reactions, Daily Check-ins, and [Meetup invitations, changes, replies, and reminders](notifications.md#slice-3--meetups) | Partial | [Notifications](notifications.md) Slices 1–3 and 7. Quick invites joined in [Meetup follow-ups](meetup-follow-ups.md#11-quick-invites) Slice 11. Mentions and personal reminders join with their features |
| N4 | Quiet hours, pause, and timing per device | Quiet hours use the device clock; pause alerts for one or 24 hours | Done | [Notifications](notifications.md#slice-4--quiet-hours-and-pause) Slice 4 ([#331](https://github.com/folkstead/folkstead/pull/331)) |
| N5 | Grouped alerts, no message text in the payload, and no alert for the conversation in focus | Direct messages stay quiet on the device in focus. Detail defaults to Full and the owner or member can reduce it to Names or Private | Partial | [Notifications](notifications.md) Slice 2 adds grouping for Community Chat |
| N6 | Prompts to turn on notifications and to install the app | Weekly Home prompt across devices, browser install action, and iPhone and iPad Home Screen guidance | Done | [Notifications](notifications.md#slice-5--prompts-and-owner-tools) |
| N7 | An admin sends a test notification or a reminder to a member | Community-scoped reachability and synthetic test notifications for owners and admins. Admin-requested reminders appear on the recipient’s Home. | Partial | [Notifications](notifications.md#slice-5--prompts-and-owner-tools) covers tests. [Community Admin](community-admin.md#slice-14--reminders-to-members) Slice 14 covers Home reminders. The device category remains in [Notifications](notifications.md). |

## Profiles and directory

Source: `server/src/members.ts`, `client/src/profile.tsx`, `client/src/crew-profile.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| D1 | A directory and a profile page for each member | A switchable directory and a profile page for each member. Profile opens your own shared view, with an Edit Profile action. | Done | [Mobile follow-ups Slice 5](mobile-follow-ups.md#slice-5-open-my-community-profile-before-editing) |
| D2 | Profile photo and bio | A profile photo for each community membership, cropped to a square, plus owner-defined Text fields such as a multiline About Me, and Link and Choice fields | Done | Text fields shipped in [profile fields](profile-fields.md#additional-widgets) PR 1. Photos are [Chat follow-ups](chat-follow-ups.md#slice-3--profile-photos) Slice 3. [Edit Profile](mobile-follow-ups.md#slice-14-shorten-edit-profile-without-changing-consent) shows saved and pending audiences per field. [Community profile overrides](phone-playtest-follow-ups.md#slice-21--override-a-community-profile-p3) explains fixed audiences. A [private account photo](phone-playtest-follow-ups.md#slice-19--add-a-private-account-photo-p1) stays apart from membership photos. Join and Create offer a [reviewed copy](phone-playtest-follow-ups.md#slice-20--review-a-copy-at-join-or-creation-p2) of it and of matching details |
| D3 | Optional phone and email, shared with the crew or with chosen members | Phone and Email profile fields with member-chosen audiences, including Selected Members ([Slice B](profile-fields.md#slice-b--phone-and-email)) | Done | *Check* that an owner has added the fields |
| D4 | Preferred Meetup areas | Choice fields | Partial | Likely configuration, once confirmed |
| D5 | A sobriety date with separate choices for showing it and celebrating it | Profile Dates with per-field sharing, and a separate consent to celebrate the date field the owner chooses ([Chat follow-ups](chat-follow-ups.md#slice-12--profile-date-celebrations) Slice 12, PR #221) | Done | [Community profile overrides](phone-playtest-follow-ups.md#slice-21--override-a-community-profile-p3) preserves separate consent and rechecks sharing on edits. A [copied Birthday](phone-playtest-follow-ups.md#slice-20--review-a-copy-at-join-or-creation-p2) stays private |
| D6 | Send a private message from a profile | Profile action when direct messaging is enabled | Done | |
| D7 | Block a member: no new messages, and contact details, call availability, grants, and reminders withdrawn | Strictly community-scoped blocking from direct conversations and member profiles (even while Direct Messages is off); hides phone and email both ways while blocked, permanently withdraws Selected Members grants both ways, hides call availability and blocked organizers’ Home Meetups, ends Welcome Buddies, blocks private feedback, and suppresses push alerts | Done | [Community-scoped blocking verification and profile block](community-admin.md#slice-17--community-scoped-blocking-verification-and-profile-block) (decision 57); private connection reminders are excluded under P6; push suppression also covers cancellations and reminders from blocked organizers |

## Safety and moderation

Source: `server/src/message-reports.ts`, `server/src/admin-activity.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| S1 | Report a message; admins review a snapshot | Current community reviewers see reports disclosed to them. Staff review reports about the only owner | Done | Chat Slice 4 and [Community Admin](community-admin.md#slice-10--admin-role) Slice 10 |
| S2 | Report a Meetup photo | Photo reports in the existing moderation queue, with protected evidence for 30 days | Done | [Meetup follow-ups](meetup-follow-ups.md#13-shared-meetup-photos) Slice 13 |
| S3 | Evidence kept for 90 days | 30 days | Different by design | 30 days stays (decision 10) |
| S4 | An admin activity log, searchable, kept 90 days | Admin activity for membership, profile changes, roles, suspensions, permanent member removal, Chat, Announcement, and Meetup photo removals, and admin Meetup cancellations. Exact current or former name search with 90-day retention | Done | [Activity Log](community-admin.md#slice-11--activity-log), [permanent member removal](community-admin.md#slice-13--remove-a-member-for-good), and [Shared Meetup photos](meetup-follow-ups.md#13-shared-meetup-photos). |

## Administration

Source: `client/src/admin.tsx`, `server/src/members.ts`, `server/src/root-admin.ts`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| AD1 | Several admins, plus one operator | One owner can appoint several community admins and configure their delegated permissions | Done | [Community Admin](community-admin.md#slice-10--admin-role) Slice 10 (decisions 5 and 21). [Synthetic migration](virtue-crew-migration.md#slice-1--offline-synthetic-identities-and-reconciliation) verifies operator and admin mapping (decision 29). Community Admin Slice 11 adds the Activity Log |
| AD2 | Users list with last sign-in, schedule status, terms acceptance, and notification settings | Member Access shows each member’s community-local last active date, community setup status, whether usual times are set, and whether the community can notify them. Platform terms acceptance is left out | Done | [Member Access Status Columns](community-admin.md#slice-18--member-access-status-columns) and [Last Active](community-admin.md#slice-15--last-active) (decisions 51 and 61) |
| AD3 | The operator permanently deletes a member | The owner or a delegated admin permanently removes a membership, local profile, and settings. The account and other memberships stay, and shared posts show “Former member.” | Done | [Community Admin](community-admin.md#slice-13--remove-a-member-for-good) Slice 13 (decisions 22 and 50) |
| AD4 | Manage and revoke invitations | Same | Done | |
| AD5 | Review reports | Same | Done | |
| AD6 | Send a member a reminder, such as to add a bio | Owner-controlled delegation for fixed profile photo and usual times reminders | Done | [Community Admin](community-admin.md#slice-14--reminders-to-members) Slice 14 (decision 22) |
| AD7 | Changelog, and a prompt when a new version is available | Same | Done | |
| AD8 | Demo scenarios and database reset | Hosted demo mode | Not needed | |

## Content, help, and legal

Source: `client/src/help-content.tsx`, `client/src/privacy-policy.tsx`,
`client/src/terms-of-service.tsx`, `client/src/expenses.tsx`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| L1 | Help and FAQ by topic | Shared signed-in FAQ with six topics and permanent answer links, plus community-authored questions for active members | Done | [Shared Help](help-and-community-pages.md#slice-1--help) and [community questions](help-and-community-pages.md#slice-2--questions-from-the-owner) (decision 9) |
| L2 | Privacy policy, terms, and account deletion pages, readable signed out | Public Terms, Privacy Policy, and account deletion instructions from sign-in, signup, and the Account menu | Done | [Accounts](accounts-and-owner-access.md#slice-1--terms-privacy-and-deletion-pages) Slice 1 |
| L3 | A page showing the crew's expenses | Owners can publish expenses as a members-only plain-text page | Done | [Community pages](help-and-community-pages.md#slice-3--community-pages) (decision 9) |
| L4 | Beta notice and tagline | None | Not needed | Community wording, if wanted |

## App shell, install, and native

Source: `client/src/main.tsx`, `client/src/native.ts`, `client/android/`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| X1 | Responsive shell, phone bottom bar, skip link, and save confirmation | Same, with community switching from the phone place bar and More | Done | [Reference findings](reference-findings.md), [phone community switching](phone-playtest-follow-ups.md#slice-1--make-switching-visible-and-reachable-n1-n2) |
| X2 | Installable web app | Manifest, notification service worker, browser install action, and iPhone and iPad Home Screen guidance | Done | [Notifications](notifications.md#slice-5--prompts-and-owner-tools) |
| X3 | Android app with Google sign-in, push, app links, and the back button | Android foundation and phone calendar | Partial | [Native app](native-app-and-calendar.md) |
| X4 | The crew's own app name and icon | Folkstead's | Different by design | A community inside Folkstead (decision 8) |
| X5 | The crew's visual identity | Curated **Amber** palette matching Virtue Crew’s warm amber accent in dark mode with an accessible light variant, configured in the synthetic importer alongside community logo upload | Done | [Amber palette and Virtue Crew identity](community-admin.md#slice-16--amber-palette-and-virtue-crew-identity) (decision 62); real logo upload runs at cutover |

## Operations and cutover

Source: `deploy/gce/`, `docs/operations.md`.

| ID | Virtue Crew capability | Folkstead today | State | Gap or next step |
| --- | --- | --- | --- | --- |
| O1 | Hosting, hourly backups, and a restore check | Production VPS with 15-minute SQLite replication to R2, hourly file sync, and a daily restore check | Done | [VPS backups](../../deploy/vps/README.md#production-backups) |
| O2 | Existing members, messages, Meetups, and photos | Offline synthetic identities, scoped profiles and profile photos, Chat history with protected photos, Meetup references and shared feed mutes, and ordinary and recurring Meetups with replies. Accounts stay locked and the importer reconciles each domain | Partial | [Synthetic identities](virtue-crew-migration.md#slice-1--offline-synthetic-identities-and-reconciliation), [profiles and privacy](virtue-crew-migration.md#slice-1b--profiles-and-privacy), [Chat history](virtue-crew-migration.md#slice-2--chat-and-direct-history), [protected attachments and Meetup references](virtue-crew-migration.md#slice-2a--protected-message-attachments-and-meetup-references), [shared feed mutes](virtue-crew-migration.md#slice-2b--shared-feed-mutes), [ordinary Meetups and replies](virtue-crew-migration.md#slice-3--ordinary-meetups-and-replies), and [synthetic series import](meetup-follow-ups.md#slice-23--import-synthetic-series). Account claims, additional history, real-data rehearsal, and cutover remain separate |
| O3 | Its own domain, Android package, and push keys | One Folkstead origin | Different by design | Decision 8. Redirecting the old domain and retiring the old app are cutover details |
| O4 | A live production service | Prod is live in ordinary mode at `folkstead.app`. The demo stays at `dev.folkstead.app` | Done | [Deployment Slice 6](deployment.md#slice-6-prod-live-on-folksteadapp). Before inviting real users, finish [Accounts Slice 2](accounts-and-owner-access.md#slice-2--accepting-the-terms), [Slice 3](accounts-and-owner-access.md#slice-3--delete-my-account), and [#411](https://github.com/folkstead/folkstead/issues/411) |

## Build order

Feature plans own slice status, dependencies, and review gates. The order below
groups the outstanding work by what it unlocks. Within each group, work can
proceed independently where the linked plans allow it. Use the capability tables
to track completion. Develop mappings and importer coverage for later features
alongside their receiving slices, using synthetic fixtures. Treat decisions
about production data handling as part of readiness for a real-data rehearsal.

| Order | Work | Exit evidence |
| --- | --- | --- |
| 1. Access, roles, and delivery | Review the admin and Notifications mockups and draft Terms, Privacy, and Help. The [synthetic username and credential probe](community-email-policy.md#username-and-password-spike) is complete. Build [sign-in foundations](community-email-policy.md#implementation-sequence) 5–7 before [username sign-in](community-email-policy.md#slice-1--username-and-password-without-an-email). Start [Community Admin](community-admin.md#slice-10--admin-role) 10, [recovery and Google sign-in](community-email-policy.md#sign-in-options) 2–3, [Notifications](notifications.md#slices) 1, and [public account policies and lifecycle](accounts-and-owner-access.md#terms-privacy-and-account-deletion) 1–3 as each prerequisite clears. Start synthetic [migration](virtue-crew-migration.md#slices) Slice 1 with locked identities once its role and enrollment foundations are in place. Slice 1a adds claims after its sign-in and terms prerequisites clear. Google project access and push egress follow their feature plans. | A test account imported from a synthetic fixture can claim access, accept terms, and enter its community. An admin can manage only the community that appointed them. A test device receives an authorized direct-message alert. |
| 2. Everyday member and admin use | Extend [notifications](notifications.md#slices) to Chat, Meetups, quiet hours, prompts, check-ins, and Android. Respect the Firebase and egress approvals. Complete [admin tools](community-admin.md#slices-10-to-15--admins-and-admin-tools) 11–15, [Help and community pages](help-and-community-pages.md), and the remaining [Chat work](chat-follow-ups.md) on polls, admin mentions, sound deduplication, roundup, and tips. Resolve invitation labels alongside unbound links. Close guided setup and verify profile configuration and blocking. Build synthetic migration Slice 2 for Chat and direct messages, adding mappings for later capabilities alongside their feature work. | A member can complete setup, find Help, take part in Chat and polls, and manage alerts. An admin can run member and moderation tasks with scoped permissions and an audit trail. The synthetic import preserves private conversations and read positions. |
| 3. Planning and Meetup continuity | Complete [Meetup follow-ups](meetup-follow-ups.md) 9 and 11–14, including quick invites, ideas, photos, welcome buddies, and optional video. The recurring Meetup work starts with [PR #284](https://github.com/folkstead/folkstead/pull/284). Resolve standing schedules and import of their rules and exceptions separately from the one-date suggestion. Build synthetic migration Slice 3 for Meetups and replies, and Slice 3a for usual times. Verify the existing scheduling flow and settle the [recent activity](community-dashboard.md#slice-4--recent-community-activity) decision. | A member can carry a quick invite or idea into a Meetup. Organizers can manage upcoming plans and receive private feedback. Rehearsal fixtures demonstrate a converted series with its next occurrence, replies, and an exception. |
| 4. Verify parity and rehearse | Close the capability checklist and run a clean rehearsal on an authorized server-side copy in isolated ordinary mode. Prepare production email, backups and restore, migration communications, and the fallback procedures. | The rehearsal report reconciles counts, verifies privacy, and lists each intentional omission or conversion with its governing decision. Restore, account claim across the source credential types, and abort all pass. |
| 5. Cut over | After full parity and separate approval, follow the [migration runbook plan](virtue-crew-migration.md#cutover) and [ordinary-mode procedure](../../deploy/gce/README.md#switch-to-ordinary-mode). Prepare fresh production storage and keep access restricted through import and validation. Resolve the installed Android app's transition before announcing a date. Freeze source writes, import the final backup, validate, then open production access and redirect the old address. | The operator signs off before releasing production access, outbound work, and member writes. Old links resolve to the appropriate Folkstead destination and members can claim access. |

### Scope and verification checkpoints

- **J1, invitation labels.** In [Sign-in and email](community-email-policy.md#implementation-sequence),
  specify a recipient label or a verified equivalent alongside unbound links.
  Check what an admin can see on outstanding links and that the information
  stays in that community.
- **J3, guided setup.** [Accounts Slice 4](accounts-and-owner-access.md#slice-4--guided-setup-wizard-and-admin-re-prompt)
  added resumable account and membership setup (decision 54).
  [Phone playtest Slice 8](phone-playtest-follow-ups.md#slice-8--walk-through-setup-s1)
  sequences the editors and preserves the step count when saved steps disappear.
  Check saving, skipping, and refreshing during setup and verify that an admin's
  request starts a fresh sequence only for the selected member in that community.
- **D4 and X5, community configuration.** Set up Virtue Crew's Meetup areas
  using a Choice field and apply its logo and theme. Verify that imported
  values appear on the intended member profiles and that the configuration
  leaves a second community untouched.
- **D7, blocking.** Start with a verification pass on shipped features in
  [Community Admin](community-admin.md), keeping blocks strictly
  community-scoped (decision 57). Give any required repair a slice in
  the plan for the affected feature. Test existing and imported blocks across messages,
  selected-member contact sharing, call availability, and new interactions
  that depend on a relationship, including welcome requests and notifications.
  A revoked contact grant should stay revoked after unblock. Check permissions
  while affected features are off as well as on.
- **M7, M10, and M14, Meetup verification.** In [Meeting slot discovery](meeting-slot-discovery.md),
  keep the approved day-part approach to availability (`P2` is closed as
  Different by design per decision 60). In [Meetup follow-ups](meetup-follow-ups.md),
  check live updates (decision 59) and verify that existing calendar file and
  phone-calendar flows cover Google Calendar users.
- **AD2, member list.** Built in [Community Admin Slice 18](community-admin.md#slice-18--member-access-status-columns)
  with coarse, community-scoped statuses. Quiet hours, pauses, and platform
  terms acceptance stay out of it (decision 61).
- **X3, end-to-end checks.** Verify Android sign-in, app links, and back navigation in the [native app](native-app-and-calendar.md)
  with the sign-in and push slices.
- **M4, optional video.** Keep organizer-supplied links as the default. Take
  the cost decision before enabling Daily rooms (decisions 25 and 41).
  Optional managed rooms remain in scope for cutover. For existing virtual
  Meetups, verify how members will join after cutover.
- **Evidence for verified rows.** Link the source and passing regression
  test for each capability closed by verification. Add the focused test if
  existing coverage cannot demonstrate the outcome.

### Cutover acceptance

- Every feature row is Done or has an approved difference. Rows marked Not
  needed remain documented exclusions. O2 through O4 record the import, old
  app transition, and production launch; their completion is recorded during
  cutover. Run
  member and admin journeys on phone and desktop, and verify Android sign-in,
  push delivery and the destination after tapping an alert. Use a second
  community to check that redirects, roles, notifications, private data, and
  background work cannot cross community boundaries.
- Reconcile accounts and roles, messages and read positions, Meetups and
  replies, and photos. Check restricted content with the intended viewer and
  an unauthorized viewer. Verify password retention or the agreed one-time
  setup fallback, including delivery to members without email. Verify Google
  sign-in for Google-only accounts, first-sign-in terms, confirmation of the
  converted usual times on first visit, and the treatment of accounts that
  decline or remain unclaimed. Resolve account collisions before import. An
  unverified source address alone cannot establish the identity of a claimant.
- Rehearse in a separate non-public ordinary-mode instance with its own data
  directory. Suppress mail, push, scheduled posts, reminders, and claim expiry.
  Remove the rehearsal copy after verification under the approved data-handling
  plan. Hold outbound and scheduled work in the final import until sign-off.
  Imported history generates no alerts.
- Verify ordinary mode independently of the import, with fresh storage, demo
  access disabled, production email and recovery, and abuse controls. Exercise
  account deletion and reapply expiry and deletion rules after a restore.
  Verify backup retention and restore, old-link mappings,
  and the Android transition. Check authorization on old deep links and ask
  members to opt into notifications on the new origin. Rehearse discarding a
  failed import and reopening Virtue Crew before any redirect. After redirect and new writes,
  follow the agreed incident procedure so reversal cannot silently discard
  member activity.


## Audit history

| Date | Virtue Crew | Folkstead | Notes |
| --- | --- | --- | --- |
| Dec 11, 2026 | `129cfe1` | `8bb5ac6` | First audit, from routes, contracts, test names, help content, and plans. Source inspected, not run |
| Dec 11, 2026 | `129cfe1` | `8bb5ac6` | Ten parity decisions confirmed and applied to the rows |
| Dec 12, 2026 | `129cfe1` | `0a63848` | Every gap given a slice in the plan for its area, and one build order. Chat content merged into Chat follow-ups. No new audit of Folkstead's source |
| Dec 13, 2026 | [`71c6764`](https://github.com/octadecimal/virtue-crew/tree/71c6764517b55f441280e99d41a2d116b75b2beb) | `2dfa539f` | Rechecked selected rows and the [changes since the source audit](https://github.com/octadecimal/virtue-crew/compare/129cfe19776d396367aba4bea42b42416d7152ee...71c6764517b55f441280e99d41a2d116b75b2beb). Virtue Crew adjusted how an empty ideas section appears in the roundup, already covered by C15. Checked [invitation recipient names](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts#L957-L967), [two-way grant revocation on block](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts#L547-L566), and [Meet again](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L1160). |
