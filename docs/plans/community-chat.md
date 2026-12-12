# Community Chat implementation plan

Status: Slice 1 merged in PR #18. Slice 2 merged in PR #25. Slice 3 merged in
PR #28. Member reporting is deferred. Slice 4 remains proposed.

[Planning index](../plans.md) · [Meetups and Chat roadmap](meetups-and-chat.md) ·
[Account boundaries](accounts-and-owner-access.md) ·
[Engineering principles](../engineering-principles.md) ·
[Reference findings](reference-findings.md)

## Goal and baseline

An active member can open Chat in a Folkstead community, catch up where they
left off, and exchange messages with other members. Community owners can post
announcements and moderate shared messages. Members can still use titled
Conversations for longer topics. Existing records, routes, and Meetups carry
forward without a data migration between features.

Virtue Crew was inspected at `59f08a4f1139973cdc8a1db63acb170598594282`.
Carry forward the stable composer, quoted replies, message links, visible
unread resume, scroll anchoring, safe retries, and accessible message actions.
In the reference, reconnect can reread the previously loaded history, old links
walk backward page by page, and an old editor can overwrite a newer edit.
Folkstead will use a change cursor, direct lookup around a message, and versioned
edits. Virtue Crew uses one global membership space. Folkstead will authorize
every operation and delivery against the active community membership.

Use the existing Nx, strict TypeScript, React/TanStack Router, NestJS, Drizzle,
SQLite, Better Auth, and Zod stack. After implementation approval, use
`waypoint:executing-plans` for the coupled tasks. One implementation worker owns
each task's red/green cycle. The coordinator owns integration, Git, preview,
PR, and CI.

## Slice 1 — Community Chat and Announcements

### Member experience and permissions

- Add **Chat** to community navigation. Keep **Community Chat** first and
  **Announcements** second in a feed list to the left of the conversation on
  desktop and above it on mobile. Any active member
  can read both feeds and post in Community Chat. Only a current community
  owner can post or reply in Announcements. Owners can remove messages from
  either shared feed and cannot edit another member's text.
- Show the community and posting display name near the composer (revised in
  [Compact Chat layout](#compact-chat-layout)). Use a labeled,
  multiline plain-text input with a 2,000-character limit and visible Send button.
  Enforce the same limit on the server. Preserve keyboard access
  to message actions without requiring gestures. Give the timeline its own
  scroll area and keep the composer in view when the viewport has room. Keep
  controls stable while sending, loading older history, or reconnecting. Show sending,
  sent, and failed states. Preserve a failed send for retry and keep any later
  draft when an earlier send resolves. Drafts survive in-app feed switches in
  memory, keyed by membership and feed. Clear them on community switch or sign-out.
- Open at the first unread message with limited surrounding context, or at the
  latest messages when caught up. Preserve the viewport when prepending history,
  receiving new messages, or applying edits while the reader is away from the
  bottom. Offer a jump to new messages. Only advance the private read position
  when an unread message from another member is visible in the active, focused,
  unobscured timeline. Keep a permalink's context view separate from unread resume
  until the member returns to the live timeline. Read position advances
  monotonically across devices. Removed messages and one's own sends do not
  count toward unread totals.
- Members can browse retained history from before they joined.
  Explain this on invitation acceptance and initialize their unread positions at
  each feed's latest message in the transaction that creates the membership.
  A newly created community starts with empty feeds and a zero read baseline.
  At Chat rollout, existing memberships start at the existing feed tail. A
  reactivated membership keeps its existing position.
- Reply with a quote from the same feed. Render a bounded excerpt of the current
  authorized source, with an indication when it was edited. After removal, the
  row keeps its place and the quote shows an unavailable placeholder without
  the removed text. A message link opens a bounded window around its target
  directly. Foreign or unavailable targets reveal no content or membership.
- Members can edit or remove their own messages, subject to posting permission
  for edits. Display edited state. A stale edit conflicts and keeps the draft.
  Owner removal of another member's message requires a reason and records who
  acted and when. Keep owner removal audit entries to scoped actor, target,
  reason, and time. Normal reads show only a removal placeholder. Preserve
  shared history on departure and follow the account-deletion attribution rule.

### Deferred member reporting and retention

- Include a report action on another member's message. Before submission, show
  what will be shared with current owners, including the reported version, the
  reporter's community identity, and their optional reason. A changed or removed
  message requires review before submitting. Deduplicate reports by reporter and
  message and enforce a server-side rate limit. Owners can review and resolve
  reports within the community. Reporting does not remove the message or notify
  its author automatically.
- Store the reported text separately from the live message. Only the reporting
  and owner review flows may use report records. Removal clears the live text
  and quotes while preserving already-submitted evidence until its expiry.
  Exclude report evidence from the timeline and live events. When reporting is
  approved, test disclosure, duplicate and rate-limited reports, edit and removal
  races, cross-community denial, expiry, and review access after role changes.
- Before authorizing reporting, confirm the report policy. The proposed pilot
  policy is a 30-day evidence window from submission, with
  expired evidence unavailable to reviewers and purged from active storage.
  Confirm backup handling, visibility for reports about an owner, and the
  process for personal-information removal before enabling reports for members.
  Review those decisions against the existing account and retention plan. Virtue
  Crew's 90-day policy is reference evidence.

### Data, routes, and live updates

- Add an additive migration for messages, feed ordering and changes, private
  read positions, and moderation actions. Each row uses the stable
  community ID, with feed and membership identity wherever applicable. Use
  composite foreign keys for authors, quote sources, and other
  references. Keep database rows private and share Zod request and response
  contracts in `libs/contracts/src/chat.ts`. Serve only scoped display names
  and member references under the established profile access rules.
- Use `/c/:slug/chat` and `/c/:slug/chat/announcements` with a validated
  `message` query parameter for permalinks. Extend the sign-in return allowlist
  for those exact routes and query shape. The API base is
  `/api/communities/:id/chat/:feed`, where `:feed` is `community` or `announcements`.
  `GET messages` provides the initial snapshot and older or around-target pages
  of up to 50 rows. `POST messages`, `PATCH messages/:id`, and
  `DELETE messages/:id` create, edit, and remove. Use `GET changes`, `GET/PUT read`,
  and `GET events` for catch-up, private read state, and live wakeups.
- Use the existing creation-operation key for sends. Scope it to community,
  feed, and author. Store a fingerprint of the original validated request so
  replay can reject a changed payload even after an edit or removal. Replay
  returns the current projection of the same message, including its tombstone.
  Validate read-position updates against the current membership and feed. Edits
  and removals carry the expected message version. Use an operation receipt for
  accepted edit and removal retries, and record a moderation action once. Check
  membership and role inside the write
  transaction, and publish only after commit. Reconcile the write response and
  catch-up response by message ID and version so either can arrive first.
- Allocate a monotonically increasing sequence per feed in the message write
  transaction. Use the create sequence as the immutable timeline position and
  a separate current version for each message's latest change. Record creates,
  edits, and removals in sequence with IDs and versions. Keep removed bodies
  out of that history. Return a page plus its initial change watermark from a
  consistent snapshot. Catch-up pages advance by the last change consumed and
  merge current projections by version while preserving the timeline anchor.
  Apply quote-source changes to any loaded reply quoting that source, even when
  the original is outside the loaded window. Merge quote projections by the
  source message version independently from the reply version. A delayed page
  cannot resurrect a removed body or quote.
  Keep the change log for the initial slice. If a previously issued cursor falls
  outside available history, reload a bounded window
  around the reader's anchor, or the unread/latest window if it is unavailable.
- Use HTTP writes and reads plus same-origin SSE as an invalidation signal.
  Pure interval polling would refresh idle open tabs, and a bidirectional socket
  would add a second application protocol. SSE carries no message bodies or
  report data. Authenticate on connect, revalidate the original session and
  membership before delivery and on a 15-second heartbeat. Close on revocation
  or expiry. The heartbeat also checks the durable feed head, so a commit followed
  by a lost wakeup still reaches connected readers. After the stream opens on
  connect or reconnect, read a bounded range of changes through a captured
  server watermark. Buffer any wakeup during catch-up and check for newer
  changes before returning to idle. Coalesce signals while a fetch is in flight
  and recheck on focus. Abort old
  requests and ignore late responses after a feed or membership change. Refresh
  private read state on reconnect and focus. Keep read positions out of shared
  feed events and present a retry action if catch-up fails.

### Implementation order after approval

Each task starts with the listed behavior failing for the intended reason, then
implements the smallest change, reruns its focused check, and reviews the diff.

| Task | Ownership and dependency | Focused evidence |
| --- | --- | --- |
| 1. Shared timeline and writes | `libs/contracts/src/chat.ts`, `apps/api/src/chat/`, module wiring in `apps/api/src/app.module.ts`, `apps/api/src/db/schema.ts`, additive `apps/api/migrations/`. Reuse session, membership, origin, and operation-key behavior. | `apps/api/src/chat/chat.spec.ts` proves two-feed permissions, foreign references and cursors, retry after lost response, stale edit conflict, removal and quote behavior, stable ordering and bounded target lookup. |
| 2. Catch-up and private reads | Extend the Chat API and persistence from task 1. Reuse fresh session reads and membership authorization. Update `apps/api/src/invitations/invitations.service.ts` for initial read positions. | API and stream checks cover snapshot/write races, multi-page catch-up, missed edits/removals, repeat notices, stale cursors, multi-device monotonic reads, and logout, expiry, and revocation on open streams. |
| 3. Shared-feed UI | `apps/web/src/features/chat/`, `apps/web/src/router.tsx`, `apps/web/src/routes/communities.tsx`, and `apps/web/src/routes/join.tsx`. Consume tasks 1–2 and use shared theme tokens and controls. | `apps/web/src/features/chat/chat.spec.tsx` covers drafts, stable pending controls, hidden or covered timeline, scroll anchoring, scoped switch, quote/link navigation, and accessible errors and actions. |
| 4. End-to-end verification | `apps/web-e2e/src/chat.spec.ts` and existing fixtures. Depends on tasks 1–3. | Two members exchange messages live, recover from a lost send response and disconnect, resume unread with scroll preserved, and exercise owner removal. The same login uses distinct profiles in two communities. An outsider or revoked member cannot read or receive live activity. |

Use `pnpm exec vitest run --config apps/api/vitest.config.ts apps/api/src/chat/chat.spec.ts`
and `pnpm exec vitest run --config apps/web/vite.config.ts apps/web/src/features/chat/chat.spec.tsx`
for the focused API and UI checks. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm build`, and `pnpm e2e` before delivery. All commands must exit successfully
and required `CI` must pass on the current PR head. Start the isolated demo
preview using the [repository instructions](../../README.md#local-demo) before
PR/CI. Verify desktop, mobile, keyboard, and API behavior and keep the preview
running for the user's hands-on check.

## Planned follow-up — Community history access setting

Add an owner-managed setting under **Admin → Privacy & Access** to control whether
members can see retained messages from before they joined. Preserve Slice 1's
visibility rule as the default for existing communities. Apply the selected rule
on the server to both shared feeds, including timeline pages, message links,
quoted excerpts, and live catch-up. Reflect the setting in the invitation preview
and confirm what happens to existing memberships, cached messages, and open
timelines when an owner changes it. Test tenant isolation and the visibility
boundary on every read path.

## Slice 2 — Meetup links and reactions

Virtue Crew renders current Meetup data from a shared Meetup ID and tracks
reaction revisions independently from text edits. Folkstead carries these
behaviors forward with community-scoped references, aggregate counts and the
viewer’s own selection, and the existing durable Chat change cursor. Verify
that another active member sees a Meetup revision and a reaction in an already
open feed, including at phone width.
[Shared Meetup rendering](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L1765)
· [Reaction writes](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L963)

- From an authorized Meetup’s detail page, members can open the Community Chat
  composer with that Meetup attached. They can add an optional caption, remove
  the attachment, or send it. Chat stores the scoped Meetup ID and uses the
  Meetup service to show its current title, viewer-local time, status, and detail
  link. RSVP stays on the detail page. Discussion shares use the same handoff,
  retry, and removal behavior; see
  [Discussions Slice 2](discussions.md#slice-2--share-a-discussion-in-community-chat).
- Readers of either shared feed can add or remove Like, Love, and Celebrate
  reactions. A membership has at most one reaction per message and emoji.
  Show each count and the viewer’s selection. Reuse the change cursor for
  reactions and updates to shared Meetups. These changes preserve message order,
  edit state, and unread positions.
- Verify current Meetup revisions and cancellations, foreign attachment
  rejection, repeated share and reaction requests, and removal after a missed
  change. A removed message retains its timeline position and exposes neither
  its Meetup attachment nor its reactions.

## Slice 3 — Finding messages and keeping key information visible

Virtue Crew at `59f08a4f1139973cdc8a1db63acb170598594282` has a labeled
member search with keyboard focus and an empty state, keyboard-accessible
message actions, and a jump to the source of a quoted message. Its Chat client
and server have no equivalent message-body search or message pins. Folkstead
uses a dedicated results page with server-side search across the current
community's shared feeds, links that open the message in context, and a
per-feed pin list so the timeline and composer stay available on phones.
[Search and results](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L538-L561)
· [Message actions and source navigation](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L2249-L2284)
· [Phone-width feed layout](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/styles.css#L2142-L2158)

- Members can search current message text, including Meetup captions, across
  Community Chat and Announcements. Results show the feed and an excerpt and
  open in context through the existing message links. Search matches literal
  substrings and folds ASCII case. Results are paginated
  in a stable newest-first order. The server checks active membership and
  excludes removed messages, quoted text, and report evidence.
- The search URL keeps the submitted query and page addressable. Search and
  pins read a bounded page and its change watermark from one snapshot. The
  client refreshes that page when the corresponding feed changes and drops
  results when access ends or the member switches communities.
- Owners can pin and unpin messages through message actions. Active members
  can open the feed's pinned messages and jump to their source. Removal clears
  the pin in the same write. Pin updates reuse the durable feed change cursor
  and preserve text edit state, timeline order, and unread positions. A pin
  has its own revision, and retries of accepted owner writes return the
  current message without replaying the earlier pin state.
- Verify both feeds, literal search and pagination, edits and removals, revoked
  memberships, same-login community isolation, owner-only writes, and pin
  removal in an already open feed. At phone width, use the keyboard to open
  search, follow a result, and access pinned messages and the composer.

## Compact Chat layout

Status: implemented. This supersedes the Slice 1 composer labeling and the
Slice 3 always-visible pin row where they differ.

The chat page spent about a third of a phone screen above the first message.
The timeline and composer now get that space on phones and desktop.

- The page title block is hidden visually on the feed page and kept for the
  document title, the skip link, and assistive technology. The active
  navigation item and the feed tabs or panel heading already name the page.
- The community name sits above the feed list on desktop. On phones the top
  bar shows it in place of the wordmark on every community page, the version
  control is hidden there, and the page eyebrow is hidden visually.
- Pinned Messages is a one-line strip with the newest pin's preview. It is
  absent while loading and when nothing is pinned, and stays for errors so the
  retry is reachable. On desktop it shares a row with the feed heading.
- Search Messages is one icon link: at the end of the feed tabs on phones and
  of the panel header on desktop.
- The composer is one row. The Message label is kept for assistive technology,
  the placeholder reads "Message as" plus the posting display name, and Send
  sits beside the field. The community name moved to the top bar or the rail.
- On phones the panel runs to the screen edges.

Reference: Virtue Crew's composer at
[`client/src/chat.tsx#L2705-L2756`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L2705-L2756)
is a single row with an unlabeled field named "Message" for assistive
technology, which Folkstead now follows. It has no pins, message search, or
community name to place, since it serves one crew; those placements are
Folkstead's own. Its one-row header is unchanged here apart from the phone
wordmark, which differs because a member can belong to several communities.

Verify with the layout journey in `apps/web-e2e/src/chat.spec.ts` at 320px and
1024px, and by hand at phone width: the first message starts under the tab row,
the pin strip appears only after a message is pinned, and the top bar names the
community without wrapping.

## Slice 4 — Community-local direct messages

- Add 1:1 messages and a current-community member picker. Require participant
  authorization on every operation, including links, read state, and live
  updates. Community owners receive no general access to private conversations.
- Follow the [Compact Chat layout](#compact-chat-layout) for direct messages
  and for starting a new one, on phones and desktop: no visible page title
  block, conversations listed in the desktop rail and the phone tab row, the
  start-a-chat action as an icon beside search, and the one-row composer.
- Before approval, establish who can review submitted evidence, blocking and
  unblocking behavior, retention, and what happens to history on departure or
  account deletion. Explain that blocking DMs leaves shared-feed posts visible.
  Include private mute settings and decide notification preferences before adding
  delivery. Test third-party and owner denial, revoked participants, and limits
  on report access and evidence.

## Later candidates and launch decisions

Prioritize mentions, protected photo uploads, polls, in-chat RSVP, and opt-in
notification delivery individually. Decide on automated welcome, attendance,
milestone, and roundup posts separately. Attendance and milestones require
explicit community-local consent. Presence, typing indicators, arbitrary channels,
and group DMs sit outside the proposed slices.

Before external launch, confirm retention and deletion, moderation operations,
abuse limits, backup and restore behavior, and support access with the
[account and owner-access plan](accounts-and-owner-access.md).
