# Planning index

Folkstead's first community journey and review fixes were tested, approved, and
merged in PR #2 at `d6d1785`, with passing CI. The first Meetup slice merged in
PR #3 at `ecb4a2b`. See the follow-up plans for subsequent Meetup and Chat slices.

Read this index first, then only the documents relevant to the current task and
their explicit dependencies. Proposals are not accepted decisions or permission
to implement. Contributor and delivery rules live in [AGENTS.md](../AGENTS.md).

Divide implementation plans into independently reviewable slices. Give each
slice a user-visible outcome, prerequisites, and verification criteria. Run one
slice per implementation thread and leave the next slice for its own handoff.

| Document | Status | Read when |
| --- | --- | --- |
| [Engineering principles](engineering-principles.md) | Approved | Planning, implementing, or reviewing feature boundaries, reuse, state, and tests |
| [Community Admin](plans/community-admin.md) | Slices 1–2 and 5–8 merged; Slice 3 superseded; Slice 9 implemented; Slice 4 designed and paused; Slices 10–15 (admin role and admin tools) proposed | Planning member access, field privacy, ownership transfer, or appearance, including display mode |
| [Copyable community invitations](plans/copyable-community-invitations.md) | Approved | Reviewing owner-generated invitation links for verified recipients |
| [Community email requirements](plans/community-email-policy.md) | Email-free joining confirmed with two owner policies; passkey spike re-verified against `master` on Dec 11, 2026; integration proposed; sign-in options (usernames, owner reset link, Google) proposed Dec 12, 2026; stale-tab check (Sign-in Slice 4) implemented Dec 12, 2026 | Designing owner email policies, sign-in with a username, passkey, or Google, recovery, or unbound invitation links |
| [Meetups and Chat](plans/meetups-and-chat.md) | First Meetup slice merged | Reviewing the Meetup baseline |
| [Meetup follow-up slices](plans/meetup-follow-ups.md) | Upcoming priorities, calendar download, and change notices, Meet again, and time ballot merged; instant Upcoming and Past switching merged in PR #76; optional cross-fade tried and not kept; Slice 8 arrival note implemented in PR #128; Slice 10 private feedback implemented in PR #133; Slices 9 and 11–15 (welcome buddies, quick invites, activity ideas, photos, video rooms, recurring) proposed | Reviewing Meetup change notices or starting the next Meetup follow-up |
| [Meeting slot discovery](plans/meeting-slot-discovery.md) | Slice 1 (usual times) merged in PR #95; Slice 2 (suggested times) implemented; Slice 3 authorized; Slice 4 (available to call) proposed | Working on usual times, suggested Meetup times, or decline reasons |
| [Community Chat](plans/community-chat.md) | Slices 1–3 merged; compact layout, history setting, and Slices 4–5 implemented; message bubbles and actions authorized | Reviewing message search, pins, the compact layout, or the message bubbles and action sheet, or planning history access, member reporting, or direct messages |
| [Chat follow-up slices](plans/chat-follow-ups.md) | Slice 1 (photos in Community Chat) implemented; Slice 4 (formatting) implemented ([PR #132](https://github.com/folkstead/folkstead/pull/132)); Slice 5 (mentions) implemented, @everyone owner-only until the admin role; Slice 9 (community time zone and notice switches) implemented in PR #131; Slice 7 (Chat sounds) implemented in PR #134 without the push part; Slice 13 (sender profile card) implemented; Slice 8's three more reactions implemented in PR #136 (photo double tap follows Slice 1); Slices 2, 3, 6, and 10–12 proposed | Planning the community time zone or Chat notice switches, photos, profile photos, formatting, mentions, polls, Chat sounds, reactions, the daily roundup and tip, Profile Date celebrations, or sender profile cards |
| [Communities Dashboard](plans/communities-dashboard.md) | Slices 1–3 merged; Slice 4 in review | Reviewing Meetup priorities, unread Announcements, or unread Community Chat across active memberships, or the dashboard layout |
| [Community switcher](plans/community-switcher.md) | Merged in PR #90 | Changing how members move between communities, the header switcher, or cross-community unread counts |
| [Open your last community on launch](plans/last-community-on-launch.md) | Implemented | Changing what opens on launch or after sign-in, the header brand link, or the remembered community |
| [Community Dashboard](plans/community-dashboard.md) | Slices 1–3 merged; Slice 4 proposed | Reviewing Home, Meetup priorities, unread Announcements and Chat, or Meetup updates on Home, or planning catch-up within one community |
| [First journey review fixes](plans/first-journey-review-fixes.md) | Implemented; tested and merged in PR #2; CI passed | Understanding refresh state, retry safety, invitation eligibility, and shared form behavior |
| [Product scope](plans/product-scope.md) | Confirmed scope; some details open | Checking goals, features, privacy, naming, or exclusions |
| [Monetization](plans/monetization.md) | Pilot approved; billing proposed | Testing organizer pricing, defining billing prerequisites, or evaluating sponsorships |
| [Profile fields and Profile Dates](plans/profile-fields.md) | First slice, per-field sharing, and Selected Members merged; Choice (multiple selection) implemented; Text, Link, and single-select Choice (Slice A), Phone and Email (Slice B), and Required (Slice C) implemented | Planning field types, community-defined dates, profile layout, and member sharing |
| [Members directory](plans/members-directory.md) | Initial slice, Owner label, and unique names merged | Browsing a community’s members and opening their shared profiles |
| [Accounts and owner access](plans/accounts-and-owner-access.md) | Account model, lifecycle defaults, retention defaults, report support access, and optional profile copying direction confirmed; operational details open; terms, privacy, and account deletion slices proposed | Designing identity, permissions, onboarding, account lifecycle, terms acceptance, or account deletion |
| [Architecture options](plans/architecture.md) | Initial stack selected; operational decisions remain | Choosing stack, routing, storage, or tenancy; also read account boundaries |
| [Deployment](plans/deployment.md) | Approved; shared VM with Virtue Crew; public demo mode | Changing release packaging, the deploy job, the VM runbook, or backups, or leaving demo mode |
| [Virtue Crew migration](plans/virtue-crew-migration.md) | Proposed design; no data copy or cutover authorized | Planning how Virtue Crew's accounts and history arrive in Folkstead, or adding a parity feature that must receive its data |
| [Implementation stages](plans/implementation-stages.md) | Broader release proposed; first journey implemented | Planning sequencing, acceptance checks, or delivery |
| [First community journey](plans/first-community-journey.md) | Implemented; tested and merged in PR #2; CI passed | Understanding the create/invite/join/conversation baseline |
| [Discussions](plans/discussions.md) | Slices 1–2 merged; Slices 3–4 implemented | Reviewing the Discussions experience, planning Chat sharing, or evaluating the pilot |
| [Loading states](plans/loading-states.md) | Implemented | Showing loading or pending state, or reviewing spinners, skeletons, and layout stability |
| [Visual foundation](plans/visual-foundation.md) | Implemented | Changing tokens, shared controls, the shell, or planning a screen’s aesthetics pass |
| [React reuse cleanup](plans/react-reuse-cleanup.md) | All eight slices authorized Dec 12, 2026; Slices 1 (import aliases) and 2 (access checks and `useLoad`) implemented | Planning or reviewing import aliases, shared client loading, inline errors, date formats, or the Chat thread and Profile Fields settings splits |
| [CI conflicts and monorepo structure](plans/ci-and-monorepo-structure.md) | All slices authorized Dec 12, 2026; Slice 11 waits on the pilot review and the Slice 13 bucket on hosting authorization | Reducing merge conflicts between slices, changing CI, splitting shared files or Nx projects, or adding a remote cache |
| [Virtue Crew parity](plans/virtue-crew-parity.md) | Tracking plan; fifty-two decisions confirmed; every gap has a slice and a proposed build order, Dec 12, 2026 | Checking what Virtue Crew can do that Folkstead cannot yet, choosing the next slice, or updating a row after a slice merges |
| [Notifications](plans/notifications.md) | Proposed; four product decisions confirmed Dec 11, 2026 | Planning push notifications, notification privacy, quiet hours, or Android push |
| [Help and community pages](plans/help-and-community-pages.md) | Proposed Dec 12, 2026 | Planning the Help page, an owner's own questions, or owner-written community pages |
| [Reference findings](plans/reference-findings.md) | Product reference confirmed; source observations and design decisions | Working on the community shell, shared UI, or member flows such as Meetups and Chat |
| [Native app and phone calendar](plans/native-app-and-calendar.md) | Slice 1 (Android app foundation) merged in PR #65; Slice 2 (Add to phone calendar) merged in PR #73; Slices 3–4 proposed | Working on the Capacitor app, native origins, or putting Meetups in a phone calendar |

Current work, in order, each in its own PR with an aesthetics pass on the
screens it touches:

1. [Visual foundation](plans/visual-foundation.md): expand the [UI style guide](ui-style-guide.md) and refine shared tokens and controls. Merged in PR #47.
2. [Community Dashboard](plans/community-dashboard.md) Slice 2, unread Announcements and Chat on Home. Merged in PR #48.
3. [Community Dashboard](plans/community-dashboard.md) Slice 3, updates to your Meetups on Home. Merged in PR #49.
4. [Discussions](plans/discussions.md) Slice 2, share a discussion in Community Chat. Merged in PR #50.
5. [Community Admin](plans/community-admin.md) Slice 6, community dark themes and preview. Merged in PR #51.
6. [Community Admin](plans/community-admin.md) Slice 8, share with selected members. Merged in PR #52.
7. A full aesthetics and UI/UX pass across the app, recorded in the
   [visual foundation](plans/visual-foundation.md). Complete: 7a merged in PR
   #53; 7b merged in PR #54.
   1. Shell and wayfinding (7a): account menu, one-row header, page titles,
      back links. Merged in PR #53.
   2. Platform pages, copy, and shared controls (7b): Your Communities and
      Dashboard, signed-out and status pages, one segmented control,
      validation copy. Merged in PR #54.

8. [Meetup follow-ups](plans/meetup-follow-ups.md) 4, Meet again. Implemented.
9. [Meetup follow-ups](plans/meetup-follow-ups.md) 5, time ballot. Implemented.
10. [Meetup follow-ups](plans/meetup-follow-ups.md) 6, instant Upcoming and Past
    switching. Merged in PR #76. Slice 7, the optional cross-fade, was tried in
    PR #80 and removed.

The [Community Chat](plans/community-chat.md) history setting, Slice 4
(member reporting), and Slice 5 (direct messages) are implemented. Also
authorized on Dec 11, 2026:
[Discussions](plans/discussions.md) Slices 3 and 4 and
[Community Admin](plans/community-admin.md) Slice 9 (community-visible
Volunteer interests), each in its own PR. Community Admin Slice 9 is
implemented.

Also authorized on Dec 11, 2026:
[Meeting slot discovery](plans/meeting-slot-discovery.md) Slices 1 to 3, in
order, each in its own PR after the previous one merges. Slice 1 (usual times)
merged in PR #95 and Slice 2 (suggested times) is implemented. Slice 3 needs
a mockup review of the organizer's view before implementation.

Designed and paused: Community Admin Slice 4 (ownership transfer).

Deferred until their prerequisites exist: Community Dashboard Slice 4 (review
Home in use) and email-free sign-in integration (spike re-verified against
`master` on Dec 11, 2026; awaiting authorization).
Operational account details remain launch prerequisites in [accounts](plans/accounts-and-owner-access.md).
Creator access and initial versus future joining policies are confirmed in [product scope](plans/product-scope.md).
Keep this index short; detailed decisions belong in their individual documents.
