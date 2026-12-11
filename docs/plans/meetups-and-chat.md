# Meetups and Chat

Status: R1 Meetup Slice 1 merged in PR #3 (`0593a30`). The baseline below describes the original proposal. See [Meetup follow-up slices](meetup-follow-ups.md) for subsequent Meetup work.

[Index](../plans.md) · [Engineering principles](../engineering-principles.md) ·
[Reference findings](reference-findings.md) · [Product scope](product-scope.md) ·
[Account boundaries](accounts-and-owner-access.md) · [Architecture](architecture.md)

## Baseline and options

PR #2 merged as `c7fac4bf0fa06be0db35b224315f911a1772de44` after user testing and
approval. GitHub reports its required CI successful. The first-journey verification
record is 25 API tests, 17 UI tests, and two browser journeys; these were not rerun
for this planning-only inspection.

Current Folkstead provides scoped threads/replies, composite foreign keys,
membership authorization, shared fields/actions, cursor pagination, and scoped
creation operation keys. It has no Meetup tables, Chat timeline, unread tracking,
or live subscriptions. Keep existing conversation records, routes, and behavior.

Three viable sequences were considered:

1. **Meetups first (recommended):** complete propose/reply/confirm for all three
   participation modes; then add live Chat. This supplies the missing community
   activity and a stable resource for later Chat meetup cards.
2. Chat first: valuable for daily activity, but leaves Meetups absent and introduces
   delivery/reconnection and moderation concerns before scheduling is available.
3. Both together: produces a broader demo but couples two new persistence and
   interaction systems, making isolation and failure testing harder to review.

## Slice 1: propose, reply, confirm

Retain Virtue Crew's member-organized meetup flow, versioned replies, upcoming and
past views, local-time presentation, and clear organizer/member actions. Choose a
time manually initially. Availability matching is a later enhancement, not a hidden
prerequisite or a claim of reference parity.

Approved product defaults:

- Any active community member can propose a one-off meetup. The organizer edits,
  proposes replacement times, and confirms. A community owner can correct details
  or cancel for moderation, but cannot impersonate the organizer's confirmation.
- Creation collects title, optional plain-text description, date/time, IANA planning
  zone, duration, and in-person/online/hybrid mode. Require physical location for
  in-person, an external HTTPS meeting URL for online, and both for hybrid. Show
  explicitly that these details are visible to this community's members.
- A newly created meetup is **Proposed**. Other active members answer Yes, Maybe,
  or No, or clear their answer. Hybrid Yes/Maybe replies also select in-person or
  online; single-mode replies inherit the mode. The organizer is shown separately
  and does not RSVP. No minimum attendance is required to confirm.
- All active members can see response counts. A per-RSVP "Share my attendance with
  this community" choice defaults off. Show Yes/Maybe names and participation modes
  only when opted in; otherwise show anonymous counts. Do not expose a No/unanswered
  roster. The organizer sees an awaiting-reply count. Always use community names,
  never platform identity; no inferred reuse of consent from another community.
  Counts and named attendance exclude inactive memberships and suspended platform
  accounts even when a stored RSVP exists. Show the active organizer separately
  from respondent tallies, so attendee totals cannot silently double-count them.
- Confirming the current proposal preserves its replies. Changing time, duration,
  mode, location, or meeting URL creates a new proposal revision, returns the meetup
  to Proposed, and requires fresh replies. Explain this before saving. Title and
  description corrections do not reset replies. Older responses remain stored but
  do not count as current attendance.
- Cancellation retains a readable Cancelled record and disables RSVP/confirm/join
  actions. No hard deletion, organizer transfer, or reinstatement in this slice.
  Block schedule edits, confirmation, and RSVP once the current start has passed;
  owners/organizers may still cancel an ongoing meetup until its end. Past items
  remain readable, distinguishing unconfirmed proposals from completed meetups.
  If the organizer loses access, retain the record, deny their operations and allow
  owner cancellation; do not silently transfer confirmation powers or ownership.
- Confirmed online/hybrid details offer an external meeting link. No provider calls,
  URL fetching/embedding, generated rooms, or time-limited access claims. The URL is
  member-visible even before confirmation; cancellation disables the action but
  cannot revoke a third-party URL someone already copied.
- List Upcoming and Past using URL search state and bounded pagination. Include
  cancelled future items in Upcoming with clear status. Explicit refresh, focus
  revalidation, and successful writes update server data without replacing drafts.
  No live Meetup subscription or background notifications in this slice.

Routes: `/c/:slug/meetups`, `/c/:slug/meetups/new`,
`/c/:slug/meetups/:meetupId`, and its edit screen. Add working Meetups navigation;
keep Conversations. Show Chat navigation only when Chat is implemented.

Use the current compact shell, theme tokens, shared fields/buttons/notices and
inline failures. Compose `MeetupList`, `MeetupCard`, `MeetupDetails`, `MeetupForm`,
and `RsvpControls` within the feature. Mobile uses one column; RSVP controls remain
visible, labeled and keyboard accessible. The R1 mockup is illustrative, not a
running application or approval of future Chat functionality.

## Data, boundaries, and failure behavior

- Add a Meetups Nest module with a thin controller and one authoritative service;
  reuse session/origin protection and `MembershipGuard`. Do not refactor unrelated
  first-journey features. Share Zod requests and projections in
  `libs/contracts/src/meetup.ts`; keep database rows private.
- Meetup: ID, community ID, organizer membership ID, content/mode/location/URL,
  UTC start, duration, planning zone, proposed/confirmed/cancelled state,
  proposal revision, row version, creation operation key, timestamps. Composite
  community/organizer foreign key and scoped creation-key uniqueness are required.
- RSVP: community ID, meetup ID, membership ID, proposal revision, answer,
  participation mode, attendance-sharing consent, row version. Composite foreign
  keys and uniqueness on community/meetup/member/proposal-revision prevent foreign
  references and duplicate responses. Prior revision rows remain stored; count only
  rows matching the Meetup's current proposal revision. There is no second history
  table or duplicate current-attendance store.
- All requests use community-scoped paths, including individual resources and
  cursors. Resolve the actor from the current session/membership. Recheck status
  for reads and writes. Non-members and foreign IDs disclose no resource existence.
- Create uses the existing stable operation-key pattern and rejects changed-payload
  replay. Updates, confirmation, cancellation, and RSVP carry expected versions and
  run short immediate transactions. Retain a scoped mutation key/result for retries
  of accepted transitions: replaying a lost response must not reset replies twice
  or overwrite a newer RSVP. Mismatched payloads conflict. No generic command bus.
- Row versions protect concurrent edits; proposal revisions bind replies to a
  schedule. A stale mutation returns a conflict with refresh/review guidance and
  preserves the local draft. Reload current authorized data before retrying a newly
  intended edit. Refresh failures after a successful write must not offer to create
  the same meetup again.
- Store instants in UTC with the organizer's IANA zone. Default entry zone to the
  browser's zone, allow changing it, and display viewer-local time with an explicit
  zone plus the planning-zone time. Reject nonexistent DST wall times; explicitly
  disambiguate repeated wall times. Validate conversion on the server. Do not use
  browser-local parsing as a substitute for zone validation. Check the installed
  runtime's time-zone support before choosing a narrowly scoped conversion helper.
- Persisted data belongs to the server; URL owns filters; form drafts stay local.
  Clear community state on switch/sign-out and ignore late responses from the old
  context. No second Hookstate copy of route-loaded server records.
- Use additive migrations only. Existing conversations and operator data must survive;
  development checks use isolated fixture databases, never the operator's database.

## Implementation sequence after approval

One routine worker, selected as `gpt-6.1-sol` at medium effort from the available
models, owns each coupled red/green cycle. Astra owns architecture, design, review,
and integration. Preferred older worker models are unavailable. Work is sequential
where schema, contracts, or router ownership overlaps.

| Task | Owned areas and dependencies | Evidence |
| --- | --- | --- |
| 1. Meetup contracts and persistence | `libs/contracts/src/meetup.ts`, API `meetups/`, schema/migrations, module registration; reuse guards | Failing then passing service/API tests for roles, all modes, versions, retries, and constraints |
| 2. Meetup UI | Web `features/meetups/`, thin routes, router/login-return allowlist, community navigation; depends on 1 | UI tests for mode fields, zone errors, draft preservation, conflicts, refresh races and keyboard operation |
| 3. Integrated journeys | E2E fixtures/journeys, relevant docs; depends on 1–2 | Propose, reply, confirm, revise, reconfirm, cancel; cross-community denial; existing journey regression |
| 4. Review and delivery | Coordinator integration and independent review of persistence/auth/concurrency | Full local gates, verified isolated preview, current-head green CI, user test checklist |

Extend shared UI only where the feature actually needs it (for example a labeled
select); preserve the established accessible field contract. Tests/fixtures,
contracts, schema exports, module wiring, API paths, router types, login redirects,
navigation and planning status are all in scope. No new Nx library or dependency
unless a demonstrated requirement cannot be met by the existing stack/platform.

Acceptance includes concurrent RSVP versus reschedule/cancel, repeated confirmations,
lost responses, stale tabs, same-login/different-community identity, outsiders,
suspended/revoked memberships, foreign cursors/IDs, database FK rejection, escaped
text and unsafe URL rejection, DST gap/fold and different viewer zones, and cancelled/
past states. Revoke/suspend a member after RSVP and verify counts/names disappear;
remove organizer access and verify retained records and owner cancellation.
Existing records must remain readable after migration. Run focused
red/green tests, then `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and
`pnpm e2e`; required CI already runs these application gates.

Before PR/CI, run and inspect an isolated local UI/API preview with fake data,
desktop/mobile and keyboard checks. Keep it running through CI and hands-on testing,
reporting its actual lifetime. Deliver a reviewed green PR, preview URL, and short
test checklist. New user testing and explicit merge approval are required;
PR #2's approval does not carry to this feature. Deployment is separate.

## Subsequent slices: sequence, not approved implementation

2. **Community Chat and announcements.** Dedicated chronological message timeline,
   bounded older history, a stable composer, sending/sent/failed states and safe retry,
   quoted replies, own-message editing/removal and owner moderation, unread position,
   and reconnect recovery. Community Chat permits active members to post;
   announcements are owner-posted. Keep titled Conversations accessible without
   rewriting their data into chat messages. Decide any eventual retirement separately.
   Default candidate is HTTP mutations plus community-authorized SSE invalidation
   and cursor catch-up, rather than adding a socket framework. The accepted detailed
   Chat plan must define durable change ordering/tombstones, duplicate reconciliation,
   read-position updates only when visible, scroll preservation, stream revocation,
   reconnect after missed events, and membership revalidation before delivery.
3. **Direct messages and safety.** Community-local member picker and 1:1 conversations,
   explicit participant authorization on every read/write/subscription, block/mute/
   report behavior, and safe notification preferences. Owners have no blanket access
   to DMs. Decide report evidence and retention before implementing this slice.
4. **Meetups/Chat connection and richer participation.** Share a scoped Meetup card,
   show current status rather than copied stale details, and support safe in-chat
   RSVP through the same Meetup rules. Then separately prioritize reference features:
   free-time matching, suggested times, weekly series/exception handling, calendar
   export, welcome support, photos, feedback, reactions, mentions and polls.
   These are candidates, not a commitment to clone every reference feature.
5. **Launch prerequisites.** Retention/deletion, operational moderation and abuse
   controls, backup/restore, delivery/support policies and consent-safe notifications.

Capacity/waitlists, arbitrary channels, presence/typing, provider integrations,
built-in video, push delivery and infrastructure for future scale are excluded from
Slice 1. The inspected reference does not establish a capacity/waitlist requirement.

## Authorization

The user approved Slice 1's propose/reply/confirm scope and defaults, with Meetups
before Chat. Approval covers implementation, local preview, review, feature branch,
PR, and CI. Subsequent slices, merge, and deployment require separate authorization.
