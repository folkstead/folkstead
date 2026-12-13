# First community journey implementation plan

> **Execution:** Use `waypoint:executing-plans` for sequential, coupled tasks.
> Edit-only workers implement and test; the coordinator owns review, integration,
> commits, PRs, and CI.

**Status:** complete

User-tested and approved, and merged in [PR #2](https://github.com/folkstead/folkstead/pull/2)
at `d6d17850608c38f3cc2d60c44d7ed1db9630ed1c`; required CI passed. Visual
direction R1 approved. This approval does not cover subsequent feature work or
deployment.

**Goal:** A person creates a community, invites another person, and they join with
a community-specific profile and participate in a persisted conversation.
**Architecture:** One Nx workspace, a React browser client, and a NestJS API with
one shared SQLite database. Platform authentication is shared; community membership
and authorization are explicit. Serve browser and API through one origin.
**Tech stack:** Confirmed TypeScript, Tailwind, Hookstate, shadcn/ui with Radix,
TanStack Router, Zod, NestJS, SQLite. Approved additions for this slice: React with
Vite, pnpm, Drizzle, Better Auth, Vitest, and Playwright.
**Spec:** [Product scope](product-scope.md), [accounts](accounts-and-owner-access.md),
[architecture](architecture.md), and the user-approved R1 onboarding mockup.
**Mode:** Approved implementation through a green PR and local preview.
**Delivery target:** Green feature PR and verified local preview.
**Authorization:** The user approved this plan with “Yes” and requested a React/Hookstate
compatibility check. Implementation, local verification, and PR/CI delivery are
authorized for this slice; merge and deployment remain separate.

React compatibility: use React and React DOM 18.3.1 with matching React 18 types
for this slice. Registry metadata for Hookstate 4.3.2 permits React 18 and 19;
React 18 is a conservative baseline, not a claim that React 19 is unsupported.

## Approved visual direction

R1 was approved in conversation. Use a compact system-font shell, clear labeled
fields, restrained panels, a guided two-step creation flow, and an explicit
community display-name step when joining. Use shared shadcn/Radix components,
theme tokens, transient save confirmations, and inline errors. Preserve input
and control dimensions during pending operations.

Creation collects name, purpose, owner display name, guidelines, curated theme,
and optional logo. The invitation screen shows pending invitations. Joining shows
the invited community and guidelines before creating the community profile.
Conversations support topics and replies. The prototype's scene selector, sample
verification badges, and simulated identity switching are review aids, not product UI.
Welcome/Members labels in the prototype were not working navigation: do not ship
dead controls. Add a welcome view using the saved purpose and guidelines; the
full member directory belongs to a later slice.

Virtue Crew is read-only UI/code reference. Inspect its shared controls, onboarding,
and layout when implementing; adapt patterns without copying its account assumptions,
operator data, branding, or purpose-specific features. The R1 reference inspection
used revision `16c8215`; see [reference findings](reference-findings.md).

## Boundaries and proposed defaults

- Any verified platform account can create a community. All initial joins require
  invitations. No creator approval flow, public directory, subdomains, or open joining.
- Routes: `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`,
  `/communities`, `/communities/new`, `/invitations/:token`,
  `/c/:slug/welcome`, `/c/:slug/conversations`, and
  `/c/:slug/conversations/:threadId`. Community slugs are stable in this slice.
- Owner invitation management lives at `/c/:slug/invitations` and is linked only
  for owners; the API independently enforces that permission.
- Better Auth handles email/password authentication, verification, recovery, and
  database-backed sessions. Integrate its stable Node handler with Nest's Express
  adapter before JSON body parsing, using ESM. Do not add its organization plugin:
  application community memberships remain our authorization boundary.
- Use HttpOnly same-site cookies, secure cookies outside loopback development,
  trusted-origin checks, and CSRF/origin protection for state-changing application
  routes. Never store bearer tokens in browser storage. Re-read session/account
  and membership status for authorization; do not rely on stale role caches.
- Use one SMTP transport with a loopback-only local test inbox for delivery checks;
  no real recipients or paid service. Production email provider and hosting are
  separate launch work. Redact credentials, sessions, and invitation tokens from logs.
- Proposed invitation lifetime: seven days. Store token hashes, not raw tokens.
  Only owners can invite/revoke in this slice. Require the signed-in verified email
  to match the invited address. No automatic acceptance from viewing a link.
- Names, theme choice, and guidelines are validated by shared Zod schemas; authoritative
  checks run server-side. Keep platform identifiers and other memberships out of
  community responses. Client Hookstate is for UI/drafts, not permission authority.
- Logo files: PNG/JPEG/WebP, at most 2 MB, bounded decoded pixel dimensions,
  server-decoded and re-encoded before storage. Store under generated names outside
  public static roots; authorized reads only. No SVG or arbitrary attachments.
- Persist plain-text topics/replies with escaped rendering, bounded lengths, and
  bounded cursor pagination. No rich text, realtime delivery, reactions, or attachments.
- Events, directory, milestone features, moderation UI, ownership transfers,
  deletion/retention flows, and suspension management UI remain later slices.
  Their confirmed policy is preserved. Enforce stored suspension/revocation state
  now and test it through fixtures; expose no incomplete destructive UI.
- This is a local/test delivery, not readiness for public launch. Retention,
  backup/restore procedures, operational abuse controls, and support powers must
  be resolved and implemented before external launch.

## Data and interfaces

Auth-library tables hold platform credentials, sessions, and verification records.
Add a server-controlled active/suspended platform-account status using the library's
supported schema extension; clients cannot set it. Guards read it on each request.
Application tables: communities; memberships (unique community/account pair,
community display name, owner/member role, active/suspended/revoked status);
invitations (community, recipient, token hash, expiry, accepted/revoked timestamps,
delivery status);
threads; replies; and community logo metadata.

Use stable generated IDs, community IDs on owned rows, and composite foreign keys
to keep author memberships, threads, replies, and logos within the same community.
Enable SQLite foreign keys on every connection, WAL, bounded busy handling, and
short transactions. Community creation plus owner membership is atomic. Invitation
consumption plus membership creation is atomic and safe under concurrent requests.
Retain revoked membership rows for author references; revoke access by status rather
than deleting authors. No lifecycle management endpoint is exposed in this slice.
An invitation retry atomically revokes the previous pending invitation and generates
a fresh token/hash before attempting delivery. Raw tokens exist only during sending.
Record delivery success/failure after the SMTP attempt; failed sends remain visible
and retryable. A retry invalidates prior links even if a previous delivery outcome
was uncertain. Test acceptance racing with retry so only one valid transition wins.

Shared Zod contracts in `libs/contracts/src/community.ts`,
`invitation.ts`, and `conversation.ts` define requests and response projections.
API routes:
- `/api/auth/*`: library-owned platform authentication.
- `GET /api/me/communities`: only the caller's memberships.
- `POST /api/communities`: create community and owner membership.
- `GET /api/communities/:slug`: authorized community summary.
- `POST/GET /api/communities/:id/invitations` and
  `DELETE /api/communities/:id/invitations/:invitationId`: owner-only invitation management.
- `POST /api/communities/:id/invitations/:invitationId/retry`: owner-only retry
  with token rotation; reject retries of accepted invitations.
- `GET /api/invitations/:token`: authenticated, recipient-verified preview.
- `POST /api/invitations/:token/accept`: display name and guidelines acceptance.
- `POST/GET /api/communities/:id/threads` and
  `GET /api/communities/:id/threads/:threadId`.
- `POST/GET /api/communities/:id/threads/:threadId/replies`.
- `PUT/GET /api/communities/:id/logo`: owner write, member read.

Public validation failures use stable error codes and field errors; unauthorized
resource lookups reveal no existence or membership details. Account recovery gives
the same public response for known and unknown addresses. Invitation preview returns
only the minimum community information to the verified intended recipient.
A send failure remains an inline retryable error, never a false “sent” confirmation.

## Tasks and verification

The repository currently has no application commands. Commands below are targets
to establish in Task 1, not existing or already-passing checks. Pin mutually compatible
stable versions and record the Node/pnpm versions in the workspace; do not install
beta releases or weaken strictness to resolve compatibility.

For each behavior task, the same worker owns: add the named failing tests; run the
focused target and observe a failure caused by missing behavior (not broken setup);
implement the minimum behavior; rerun to green; run the regression target; self-review
and report paths and red/green evidence. No worker stages, commits, or pushes.

### Task 1: Working workspace and platform sign-in

Own `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `nx.json`,
`tsconfig.base.json`, `eslint.config.mjs`, `.gitignore`,
`apps/web/project.json`, `apps/api/project.json`,
`apps/web/src/main.tsx`, `apps/web/src/router.tsx`,
`apps/api/src/main.ts`, `apps/api/src/app.module.ts`,
`apps/api/src/auth/auth.ts`, `apps/api/src/auth/session.guard.ts`,
`apps/api/src/auth/auth.spec.ts`, `apps/api/src/mail/mail.service.ts`,
`apps/api/src/db/database.ts`, `apps/api/src/db/schema.ts`,
`apps/api/drizzle.config.ts`, `apps/api/migrations/`,
`apps/web/src/routes/auth.tsx`, and `.github/workflows/ci.yml`.

Configure strict TS/TSX and type-aware lint rules including no explicit any or unsafe
operations, plus the established assertion/suppression policy. Use real SQLite in
tests with one disposable database per test suite. Establish root commands:
`pnpm dev`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`,
and `pnpm e2e`. Nx projects expose `test`, `lint`, `typecheck`, and `build`.

Produces an authenticated platform session, session guard, database service, and
local mail delivery used by later tasks. Test signup, email verification, wrong
credentials, expired/used reset tokens, sign-out, revoked sessions, suspended
platform accounts, cookie settings, origin rejection, and non-enumerating recovery.
Test failures in local mail delivery without losing retryability.
Focused: `pnpm nx test api`; regression:
`pnpm lint && pnpm typecheck && pnpm test && pnpm build`.
Expected: all pass; required CI runs these meaningful application checks in this
same application PR. Verify native SQLite support on Windows and CI Linux.

### Task 2: Community creation and membership authorization

Depends on Task 1. Own `libs/contracts/src/community.ts`,
`apps/api/src/communities/communities.controller.ts`,
`communities.service.ts`, `communities.spec.ts`, and `membership.guard.ts`
in that same communities directory. Extend `schema.ts`, migrations, and
`app.module.ts` sequentially.

Produces community creation, membership guard, safe summary, and caller-only
community list. Test creation by an ordinary verified account, atomic owner
creation/rollback, slug collisions, invalid input, two concurrent creations,
suspended memberships, and outsiders. Test one login with different community
names, with no leaked platform identity or other memberships. Direct database tests
must reject cross-community references.
Focused: `pnpm nx test api`;
regression: `pnpm nx test api && pnpm typecheck`.

### Task 3: Invitations and joining

Depends on Task 2. Own `libs/contracts/src/invitation.ts`,
`apps/api/src/invitations/invitations.controller.ts`,
`invitations.service.ts`, and `invitations.spec.ts` in that directory.
Extend schema/migrations and consume the session, mail, and membership services.

Test owner-only issue/list/revoke, wrong-community invitation IDs, token hashing,
expired/used/revoked tokens, unverified or wrong recipient, required guidelines
acceptance, duplicate membership, concurrent acceptance, and revocation/acceptance
races, retry token rotation, and rejected retries of accepted invitations.
Check that invalid links disclose no membership list and mail failures do
not appear successful. Acceptance creates the requested community name, never
overwrites another community's profile, and commits exactly once.
Focused: `pnpm nx test api`;
regression: `pnpm nx test api && pnpm typecheck`.

### Task 4: Topics, replies, and protected logos

Depends on Task 3. Own `libs/contracts/src/conversation.ts`,
`apps/api/src/conversations/conversations.controller.ts`,
`conversations.service.ts`, `conversations.spec.ts` in that directory,
`apps/api/src/communities/logo.service.ts`, and `logo.spec.ts`.
Extend schema/migrations and community controller sequentially.

Test author identity comes from the current membership, not request-supplied account
IDs; foreign-community thread/reply IDs fail; suspended/revoked members lose access;
pagination is stable and bounded. Test script-like text remains text.
Logos: oversized/invalid files, deceptive MIME types, excessive dimensions, path
traversal, cross-community reads/writes, replacement cleanup, and failure cleanup.
Use a maintained image decoder; do not hand-write image parsing.
Focused: `pnpm nx test api` (conversation and logo suites);
regression: `pnpm nx test api && pnpm typecheck`.

### Task 5: Approved journey in the browser

Depends on Tasks 1–4. Own `libs/ui/src/` (only components actually used),
`apps/web/src/styles.css`, `apps/web/src/api.ts`,
`apps/web/src/state.ts`, `apps/web/src/routes/communities.tsx`,
`create-community.tsx`, `invitations.tsx`, `join.tsx`, `welcome.tsx`,
and `conversations.tsx` in that routes directory;
extend `router.tsx` and auth pages. Tests: `apps/web/src/journey.spec.tsx`.

Use R1's approved hierarchy and flows with live APIs; use a central shared success
notice and inline validation/retries. Keep drafts after failures. Disable dependent
actions while requests are pending without changing labels/dimensions. Clear
community-scoped client state on community switching/sign-out. Invitation links
return to the intended join flow after login/verification.
Test pending double-submit prevention, failed creation/retry, expired invite,
wrong-account guidance without leaked identity, keyboard navigation, field errors,
theme selection, and separation of draft/profile state across communities.
Focused: `pnpm nx test web`;
regression: `pnpm nx test web && pnpm lint && pnpm typecheck && pnpm build`.

### Task 6: End-to-end isolation and delivery

Depends on Task 5. Own `apps/web-e2e/playwright.config.ts`,
`apps/web-e2e/src/first-community.spec.ts`,
`apps/web-e2e/src/isolation.spec.ts`, `README.md`, `.env.example`,
and final CI integration. Document startup, local inbox, migrations, test fixtures,
data ownership, and how to stop only this stack.

Run the full journey through the UI, including real local email receipt, new-account
signup/verification, invitation acceptance, profile name, topic, reply, and reload.
Repeat in a second community with the same login and a different name; use a third
unrelated account for negative access checks. Exercise mobile width, keyboard/focus,
empty/error/retry states, and logout. Never weaken production password requirements
for a fixture; if a dev-only seeded account is supplied, its password is `test`
and the fixture path must be unavailable in production.
Before pushing, run `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
and the browser journeys for the features the change touches; expected all pass
with no missing required tests. CI runs the full journey suite as the source of
truth, and required `CI` includes all gates.
Inspect the running frontend/backend and browser console/network, then obtain
independent security/isolation review. Fix concrete findings before pushing.

Coordinator prepares and checks the local preview before PR/CI, keeps it running,
and delivers the green current-head PR, actual preview lifetime, and a short
creation/join/isolation checklist. User hands-on testing and explicit approval
are required before merge; deployment is not included.

## Routing and review

Use an available capable economical worker for each sequential implementation task;
proposed session-available default is `gpt-6.2-sol` at medium effort because the
older worker examples in the routing guide are unavailable. Keep each task's full
red/green cycle with the same worker. Reconfirm live model availability before
dispatch; do not claim price comparisons without evidence. Astra retains design,
plan review, integration, and security decisions. Independent read-only review
identified explicit revocation storage and SMTP retry/token rotation as gaps;
both are incorporated above. No application checks have run at planning time.

## Primary references

- [Nx technology support](https://nx.dev/docs/technologies)
- [Nx Vite](https://nx.dev/docs/technologies/build-tools/vite/introduction)
- [Better Auth Express handler](https://better-auth.com/docs/integrations/express)
- [Better Auth email/password](https://better-auth.com/docs/authentication/email-password)
- [Better Auth Drizzle adapter](https://better-auth.com/docs/adapters/drizzle)
- Existing [architecture references](architecture.md) cover Router, Tailwind,
  Hookstate, Zod, SQLite, Drizzle, shadcn, and NestJS.
