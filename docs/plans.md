# Planning index

Read this index first, then only the plans relevant to the task and their
explicit dependencies. Rules for writing plans and recording status live in
Upshot's [plan format](https://github.com/octadecimal/upshot/blob/main/references/plan-format.md).

## Foundations

| Document | Read when |
| --- | --- |
| [Engineering principles](engineering-principles.md) | Planning, implementing, or reviewing feature boundaries, reuse, state, and tests |
| [Product scope](plans/product-scope.md) | Checking goals, features, privacy, naming, or exclusions |
| [Architecture options](plans/architecture.md) | Choosing stack, routing, storage, or tenancy; also read account boundaries |
| [Implementation stages](plans/implementation-stages.md) | Planning sequencing, acceptance checks, or delivery |
| [Reference findings](plans/reference-findings.md) | Working on the community shell, shared UI, or member flows such as Meetups and Chat |
| [Virtue Crew parity](plans/virtue-crew-parity.md) | Sequencing work, verifying equivalent community workflows, updating capability evidence, or preparing for rehearsal and cutover |
| [Virtue Crew migration](plans/virtue-crew-migration.md) | Planning how Virtue Crew's accounts and history arrive in Folkstead, or adding a parity feature that must receive its data |
| [Monetization](plans/monetization.md) | Testing organizer pricing, defining billing prerequisites, or evaluating sponsorships |
| [Plan status format](plans/plan-status-format.md) | Tracing how Folkstead's slice status format began; for the rules, read Upshot's [plan format](https://github.com/octadecimal/upshot/blob/main/references/plan-format.md) |

## Platform and delivery

| Document | Read when |
| --- | --- |
| [CI conflicts and monorepo structure](plans/ci-and-monorepo-structure.md) | Reducing merge conflicts between slices, changing CI, splitting shared files or Nx projects, or adding a remote cache |
| [Folkstead on Upshot](plans/folkstead-on-upshot.md) | Changing how Folkstead uses Upshot's skills and plan tools, the plan-check pin, or the contributor instructions that defer to Upshot |
| [Deployment](plans/deployment.md) | Changing release packaging, the deploy or Promote jobs, the GCE or VPS runbooks, the shared VPS contract with Emotiona, or backups, or leaving demo mode |
| [React reuse cleanup](plans/react-reuse-cleanup.md) | Planning or reviewing import aliases, shared client loading, inline errors, date formats, or the Chat thread and Profile Fields settings splits |
| [Loading states](plans/loading-states.md) | Showing loading or pending state, or reviewing spinners, skeletons, and layout stability |
| [Visual foundation](plans/visual-foundation.md) | Changing tokens, shared controls, the shell, or planning a screen’s aesthetics pass |
| [UI hierarchy and consistency](plans/ui-hierarchy.md) | Distinguishing headings, content, actions and supporting text across screens |
| [Mobile redesign](plans/mobile-redesign.md) | Changing a phone layout, the masthead, top bars, sheets, the floating tray, near-time dates, or one-tap replies |
| [Mobile follow-ups](plans/mobile-follow-ups.md) | Planning the phone fixes after the redesign, including the fifth tab, create trays, replies across communities, Profile, and Notifications |
| [Phone playtest follow-ups](plans/phone-playtest-follow-ups.md) | Working on phone community switching, texting invitations, joining, guided setup, creation, Meetup replies and scheduling, Chat taps, or private account profile defaults |
| [Mobile critique findings](plans/mobile-critique-findings.md) | Planning phone follow-ups after the redesign, or checking a known problem on Profile, Notifications, the dashboard, Meetups, or Discussions |
| [Native app and phone calendar](plans/native-app-and-calendar.md) | Working on the Capacitor app, native origins, or putting Meetups in a phone calendar |
| [iOS App Store readiness](plans/ios-app-store.md) | Preparing the iOS Capacitor app for Apple App Review, APNs push, native polish, Sign in with Apple, or store submission |
| [Notifications](plans/notifications.md) | Planning push notifications, notification privacy, quiet hours, or Android push |

## Accounts, sign-in, and invitations

| Document | Read when |
| --- | --- |
| [Accounts and owner access](plans/accounts-and-owner-access.md) | Designing identity, permissions, onboarding, account lifecycle, terms acceptance, or account deletion |
| [Community email requirements](plans/community-email-policy.md) | Designing owner email policies, sign-in with a username, passkey, or Google, recovery, or unbound invitation links |
| [Copyable community invitations](plans/copyable-community-invitations.md) | Reviewing owner-generated invitation links for verified recipients |
| [First community journey](plans/first-community-journey.md) | Understanding the create/invite/join/conversation baseline |
| [First journey review fixes](plans/first-journey-review-fixes.md) | Understanding refresh state, retry safety, invitation eligibility, and shared form behavior |

## Communities and navigation

| Document | Read when |
| --- | --- |
| [Communities Dashboard](plans/communities-dashboard.md) | Reviewing Meetup priorities, unread Announcements, or unread Community Chat across active memberships, or the dashboard layout |
| [Community Dashboard](plans/community-dashboard.md) | Reviewing Home, Meetup priorities, unread Announcements and Chat, Meetup updates, or Recent Activity on Home, or planning catch-up within one community |
| [Community switcher](plans/community-switcher.md) | Changing how members move between communities, the header switcher, or cross-community unread counts |
| [Sticky breadcrumbs](plans/sticky-breadcrumbs.md) | Adding or changing parent navigation in the sticky header on nested community pages |
| [Open your last community on launch](plans/last-community-on-launch.md) | Changing what opens on launch or after sign-in, the header brand link, or the remembered community |
| [Help and community pages](plans/help-and-community-pages.md) | Planning the Help page, an owner's own questions, or owner-written community pages |
| [Community Admin](plans/community-admin.md) | Planning member access, field privacy, ownership transfer, or appearance, including display mode |
| [Community features](plans/community-features.md) | Making a capability switchable for each community, adding an optional feature, connecting one feature to another, or changing the Features page, tab order, plans, or feature availability |
| [Community features follow-ups](plans/community-features-follow-ups.md) | Changing what members read when photos are off, the Community time zone list, or how the Communities Dashboard loads, or fixing the flaky header, logo, or migration tests |

## Members and profiles

| Document | Read when |
| --- | --- |
| [Profile fields and Profile Dates](plans/profile-fields.md) | Planning field types, community-defined dates, profile layout, and member sharing |
| [Members directory](plans/members-directory.md) | Browsing a community’s members and opening their shared profiles |

## Meetups

| Document | Read when |
| --- | --- |
| [Meetups and Chat](plans/meetups-and-chat.md) | Reviewing the Meetup baseline |
| [Meetup follow-up slices](plans/meetup-follow-ups.md) | Reviewing Meetup change notices or starting the next Meetup follow-up |
| [Meeting slot discovery](plans/meeting-slot-discovery.md) | Working on usual times, suggested Meetup times, or decline reasons |

## Chat and Discussions

| Document | Read when |
| --- | --- |
| [Community Chat](plans/community-chat.md) | Reviewing message search, pins, the compact layout, or the message bubbles and action sheet, or planning history access, member reporting, or direct messages |
| [Chat follow-up slices](plans/chat-follow-ups.md) | Planning the community time zone or Chat notice switches, photos, profile photos, formatting, mentions, polls, Chat sounds, reactions, the daily roundup and tip, Profile Date celebrations, or sender profile cards |
| [Discussions](plans/discussions.md) | Reviewing the Discussions experience, planning Chat sharing, or evaluating the pilot |

## Slice fields

- **Parity:** `^[A-Z]{1,2}\d+(, [A-Z]{1,2}\d+)*$`
