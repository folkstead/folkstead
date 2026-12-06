# Folkstead planning record

Status: collaborative planning. Application implementation is not approved.
Repository governance and initial CI are separately authorized. This document is
the durable product context; recommendations below are not accepted decisions.

## Confirmed direction

Folkstead is the working name for a shared platform on which independent
communities can eventually be created and operated by anyone. Each has its own
purpose, identity, membership, rules, branding, profiles, conversations, events,
guidelines, and administration. Online and in-person participation are equally
important and can coexist in one community; communities are not permanently
classified by participation mode.

Use one shared codebase, an Nx monorepo, and TypeScript for client and server.
Do not fork the application per community. Add libraries only for real boundaries.
The repository began with only a README on `master`; no Nx scaffold, application,
database, or runtime exists at this planning checkpoint.

## Account scopes

- A platform creator signs in to create and manage communities, eventually more
  than one. Creating a community establishes an owner membership.
- Member accounts belong to one community. Joining two communities means two
  independent member accounts, even when the same email address is used.
- Profiles, roles, permissions, messages, notification preferences, and account
  deletion are independent per community. Membership elsewhere must not leak.
- Invitations, authentication, password resets, and administrator actions must be
  community-scoped. A community administrator manages only that community.
- The link between platform creator login and owner membership is unresolved.
  A global member identity plus memberships is not an acceptable silent substitute.
- Platform administration is separate. Support access and powers must be designed
  explicitly, not inherited as unrestricted community access.

## Initial product scope

- Welcome page with purpose and guidelines.
- Member profiles and directory; profile location is optional.
- Community conversations.
- Events with in-person, online, and hybrid participation.
- Optional configurable date-based milestones.
- Owner invitation and moderation controls.
- Basic branding and a small curated theme selection over a shared accessible layout.

Community membership is **invite only** initially. Open registration and approval
applications are future possibilities. There is no initial public community
directory; owners share their links and invitations.

Creator access is a separate question from member access. Proposed rollout:
prove independence and isolation, then invite creators to use the real creation
flow, then open creation publicly with appropriate operational controls. The
first-release creator-access policy is not yet decided.

Owners can name the community, describe its purpose, upload a logo, select a theme,
and set guidelines. Themes should change personality without separate application
implementations. Exact themes, visual style, and layouts need design review.
Custom CSS, arbitrary layouts, a page builder, and a plugin system are excluded.

## Events

In-person events have a physical location; online events have a meeting URL;
hybrid events have both. Show times appropriately for each member's time zone.
Initially the organizer supplies an external meeting URL. Do not implement
provider OAuth, meeting creation integrations, or built-in video now.

Later integrations may let organizers connect a supported service and create or
attach a meeting, but generic external URLs must remain available. Keep the core
meeting information provider-neutral without speculative integration machinery.

## Milestones and privacy

A community can define named date-based milestones such as “Sobriety Date,”
“Started Learning,” or “Joined the Club,” with a date-entry label or prompt.
Members supply their own dates. Values are private by default; members control
sharing. Anniversary reminders or celebrations are optional and require opt-in.
Elapsed time and anniversaries can be derived from the date.

Treat dates as potentially sensitive. A duration or anniversary announcement can
reveal a date even if the raw date is hidden. Date sharing and announcement consent
must be distinct. Exact UI, reminder delivery, time-zone/leap-day behavior, and
handling of past announcements after consent withdrawal remain to be specified.
Do not add automated achievements, custom-field builders, or a rules engine.

## Reference findings

Virtue Crew is one example community, not the application to modify or migrate.
Selective source inspection at reference revision `ab93078` found:

- `client/src/ui.tsx`: shared transient save confirmations with accessible status
  output and dismissal, including a timer paused on hover/focus.
- `client/src/profile.tsx`: separate date-visibility and celebration choices,
  with a preview explaining disclosures and persistence of past posts.
- `server/src/auth.ts`: single-community accounts and sessions, including
  purpose-specific profile fields and root-administration assumptions.
- `server/src/database.ts`: a shared SQLite connection with serialized work and
  application timers; this is not proof of a multi-community architecture.

Preserve the interaction principles: inline errors/retries/instructions, pending
indicators in stable controls, preserved labels/dimensions/content, and disabled
actions when fresh data is required. Do not copy the whole app, its data, secrets,
credentials, provider integrations, or purpose-specific assumptions.

## Next decision: creator access to the owner account

Recommendation, pending approval: create a real community-scoped owner member
when creating the community, with a private explicit link from its creator account.
The creator dashboard can offer “Enter community,” issuing a session for that
specific member after checking the current link and membership permissions.

This avoids requiring another password for each community the creator owns while
preserving independent profiles, permissions, and sessions. It does not link
ordinary members by email, expose a cross-community member directory, or give
platform staff access. A platform login alone is not authorization to arbitrary
community content. The link is a privileged authentication path and needs its
own revocation, recovery, and audit rules.

Alternative: require separate community credentials for the owner too. This gives
the simplest conceptual separation but adds setup and recovery friction for every
community owned. A global member account is excluded by the confirmed model.

Pending question: should creators enter their community-scoped owner accounts
through their platform login, or maintain separate owner credentials?
An answer selects the design, not permission to implement the application.
Follow-up design must cover owner transfer/deletion, creator deletion, suspension,
session revocation, recovery, and whether standalone owner credentials are needed.

## Architecture decisions still open

Frameworks, database, package manager, hosting, authentication implementation,
community routing, and tenancy are not selected. A preliminary layout is
`apps/web`, `apps/api`, `libs/ui`, and `libs/contracts`; it is not final.

Compare these tenancy approaches after the account boundary is concrete:

- Shared database with explicit tenant-scoped access and database-enforced
  constraints/policies where supported: fewer provisioning units, but careful
  isolation and per-community restore/deletion design are essential.
- Separate community databases/storage scopes with a platform registry: clearer
  data boundaries and individual restore units, but provisioning, schema upgrades,
  backups, connection management, and jobs become fleet operations.
- Schema-per-community in a shared database: another separation boundary, with
  provisioning/migration and connection-context complexity to justify.

Evaluate self-service creation, independent accounts, operational simplicity,
backup/restore/export/deletion, tasks, chat delivery, notifications, uploads, and
a practical growth path. A `community_id` column alone does not prove isolation;
separate databases alone do not either. Every request, subscription, cache key,
upload path, job, and notification needs the correct authorization context.
Avoid speculative microservices, provider abstractions, and excess Nx libraries.

## Staged implementation outline (not yet authorized)

1. Resolve creator/owner access and initial creator admission. Define platform
   support powers and community routing. Compare tenancy and select the smallest
   complete stack against those boundaries using current primary documentation.
2. Preview creation and member onboarding: community name/purpose/guidelines,
   theme, owner entry, invite acceptance, and the member landing experience.
   Choose visual direction without treating mockup approval as implementation approval.
3. Present a concrete executable plan, meaningful checks, exclusions, and delivery
   slices. Obtain explicit application implementation approval.
4. Scaffold Nx and the chosen TypeScript stack with lint, type checking, tests,
   builds, and required CI. Implement community provisioning, owner membership,
   invitations, and community-specific sign-in/reset/session handling.
5. Complete the first useful slice: creator creates and themes a community,
   invites a member, member creates an account, then they start a conversation
   or participate in an event. Choose one interaction for the first slice;
   conversations and all three event modes remain part of the initial scope.
6. Repeat in a second community. Verify email reuse, isolated sessions and roles,
   scoped invites/resets, and rejection of cross-community content access. Include
   uploads, background jobs, notifications, and live delivery as each is introduced.
7. Complete the remaining initial experience: welcome/directory, conversations and
   events, moderation, privacy-preserving milestone configuration and consent.
   Exercise backup/restore/export/deletion and launch controls before inviting
   external creators. Public creator signup is a later release decision.

Acceptance must include two-community negative authorization tests, expired/used/
revoked invitation handling, reset scoping, concurrent provisioning/invite use,
member privacy, time-zone/event-mode behavior, and meaningful failure/retry paths.
Use safe fixtures; never reference-app or operator data. Expand checks with each
slice rather than building empty infrastructure for every future feature.

## Name and explicit exclusions

Folkstead remains the accepted working name. `folkstead.app` is only a domain
candidate; a prior registry lookup suggested availability, but neither ownership
nor current price/availability is established. Recheck before any purchase.
Known existing uses include a handmade clothing/textile brand at folkstead.com,
a FolkStead homesteading Telegram community, and “Moshi Folkstead” trading sites.
Prior research was preliminary, not trademark clearance. Do not restart naming
without a material new conflict.

No duplicate repository, reference-app renaming or modification, reference-data
migration, domain purchase, license selection, merge, or deployment is authorized
by this planning record. Repository governance work does not authorize the app.

## Delivery policy

All changes go through PRs with passing required CI on the current revision.
Protect `master` and `main` without admin bypass, force pushes, or branch deletion.
The initial documentation gate is not application validation; expand it when
introducing the application. Preserve explicit scope/authorization boundaries.

For approved implementation, local verification, feature-branch commits/pushes,
PR updates, and CI repair are authorized. Batch fixes, use Conventional Commits,
and follow host PR-linking/monitoring requirements. Prepare a verified local
preview before PR/CI for runtime changes and keep it available during testing.
Provide a short checklist and actual preview lifetime. Merge requires hands-on
testing and explicit approval of the tested revision; deployment is separate.
