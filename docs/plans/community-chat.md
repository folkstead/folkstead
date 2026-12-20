# Community Chat implementation plan

**Status:** complete

All slices and the follow-on sections (the history access setting, the [compact
Chat layout](#slice-3a--compact-chat-layout), and [message bubbles and
actions](#slice-6--message-bubbles-and-actions)) have shipped.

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

- **Status:** merged in #18

### Member experience and permissions

- Add **Chat** to community navigation. Keep **Community Chat** first and
  **Announcements** second in a feed list to the left of the conversation on
  desktop and above it on mobile. Any active member
  can read both feeds and post in Community Chat. Only a current community
  owner can post or reply in Announcements. Owners can remove messages from
  either shared feed and cannot edit another member's text.
- Show the community and posting display name near the composer (revised in
  [Compact Chat layout](#slice-3a--compact-chat-layout)). Use a labeled,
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

### Member reporting

Reporting did not ship with Slice 1. Its design and confirmed policy are in
[Slice 4](#slice-4--member-reporting).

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
`pnpm build`, and the browser journeys for the features the change touches
before pushing. All commands must exit successfully. CI runs the full journey
suite as the source of truth, and required `CI` must pass on the current PR head. Start the isolated demo
preview using the [repository instructions](../development.md#local-demo) before
PR/CI. Verify desktop, mobile, keyboard, and API behavior and keep the preview
running for the user's hands-on check.

## Slice 1a — Community history access setting

- **Status:** merged in #68

An owner chooses under **Admin → Privacy & Access** whether new members can
read **All messages** or **Only messages sent after they join**. Each feed's
boundary is stored with the membership when it joins, as a position in that
feed, so a member with a boundary cannot reach an earlier message through the
timeline, links, quotes, catch-up, search, pins, unread counts, or actions on
a message. Virtue Crew at `59f08a4f1139973cdc8a1db63acb170598594282` has no
equivalent: `server/src/chat.ts` filters history by thread and cursor only,
and its read baseline affects unread counts, not what a member can read.

Verify at phone width: switch the setting as an owner, join as a new member,
and confirm both feeds start empty, an old message link is unavailable, and a
member who joined earlier still sees the old messages.

The original requirement follows.

Add an owner-managed setting under **Admin → Privacy & Access** to control whether
members can see retained messages from before they joined. Preserve Slice 1's
visibility rule as the default for existing communities. Apply the selected rule
on the server to both shared feeds, including timeline pages, message links,
quoted excerpts, and live catch-up. Reflect the setting in the invitation preview.
Confirmed on Dec 11, 2026: a change applies to people who join after it.
Existing members keep the history they could already read, so their cached
messages and open timelines need no change. Record on each membership which
rule applied when it joined. Test tenant isolation and the visibility
boundary on every read path.

## Slice 2 — Meetup links and reactions

- **Status:** merged in #25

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
  link. The original preview layout and detail-page-only reply rule were superseded by
  [Reply from a Meetup shared in Chat](mobile-redesign.md#slice-13-reply-from-a-meetup-shared-in-chat). Discussion shares use the same handoff,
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

- **Status:** merged in #28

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

## Slice 3a — Compact Chat layout

- **Status:** merged in #59

This supersedes the Slice 1 composer labeling and the Slice 3 always-visible pin
row where they differ. [Mobile redesign Slice 11](mobile-redesign.md#slice-11-chat-band-bubbles-and-composer)
supersedes the phone header, the place of Search Messages on phones, and the
composer's shape here.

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

## Slice 4 — Member reporting

- **Status:** merged in #75

**Report message** is a message action in both shared feeds. Owners review
under **Admin → Reports**, and a member sees the status of their own reports
under **My Reports**. Platform staff review at `/staff/reports`. An account is
staff when its verified email is listed in `FOLKSTEAD_STAFF_EMAILS`, and each
staff view is recorded in an access log. While no staff are configured, a
report about a community's only owner cannot be submitted, and the member is
told nobody is available to review it.

The audience, owners or staff, is stored when the report is submitted and
never changes, so a report reaches only the people named in the disclosure
the reporter saw. Expired evidence is hidden from every reviewer by time and
purged when the API starts and whenever reports are read or submitted.

Virtue Crew at `59f08a4f1139973cdc8a1db63acb170598594282` snapshots the
reported text, returns an existing report, limits a member to 10 reports in
24 hours, and keeps evidence for 90 days. Folkstead carries the first three
forward. It differs by keeping evidence for 30 days, scoping reports to one
community, hiding a report from the owner it concerns, and sending a report
about the only owner to platform staff.
[Retention and limit](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/message-reports.ts#L6-L39)
· [Submission](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/message-reports.ts#L41-L67)
· [Report route](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L611-L618)

Verify at phone width: report another member's message, read the disclosure,
and confirm **Report sent.** As the owner, open **Admin → Reports**, read the
text and reason, and resolve it. Report the only owner's message and confirm
the disclosure names Folkstead staff and the owner cannot see the report.

A member can report another member's message so someone with authority in the
community can review it. Virtue Crew keeps report evidence for 90 days.
Folkstead keeps it for 30, as explained below.

### Reporting and review

- Include a report action on another member's message. Before submission, show
  what will be shared and with whom, including the reported version, the
  reporter's community identity, their optional reason, and the date the
  evidence expires. A changed or removed message requires review before
  submitting. Reporting does not remove the message or notify its author.
- Store the reported text separately from the live message. Only the reporting
  and review flows may use report records. Removal clears the live text and
  quotes while preserving already-submitted evidence until its expiry. Exclude
  report evidence from the timeline, search, and live events.
- Reviewers can read the evidence and resolve the report within the community.
  The reporter can see whether their report is open or resolved.
- Allow one open report per reporter and message. Start with a server-side
  limit of 10 reports per member, per community, per day, and adjust it from
  pilot evidence.

### Confirmed policy

- **Evidence window.** Evidence expires 30 days after submission, whether or
  not the report is resolved. Expired evidence is unavailable to reviewers and
  purged from active storage. The window is shorter than Virtue Crew's because
  reviewers belong to the same small community and can act within days, and
  the evidence can hold text its author has since removed.
- **After expiry.** Keep a record without message content: the scoped reporter
  and reported member, the feed, the outcome, who resolved it, and when. Treat
  it like an owner removal audit entry.
- **Backups.** Backups are kept for 30 days, so a backup can hold evidence for
  up to 30 days after it expires. The disclosure says so. Never restore a
  backup to recover expired evidence. After any restore, run the expiry purge
  before the app serves requests.
- **Who reviews.** Current owners of the community review reports. Access
  follows the current role, so a former owner loses it and a new owner gains
  unexpired reports. An owner who is the subject of a report cannot see that
  report, its reporter, or that it exists.
- **Reports about the only owner.** When the reported member is the community's
  only owner, the report goes to Folkstead platform staff, and the disclosure
  names that audience before submission. Staff see that report only: the
  reported version, the reporter's community identity, the reason, and the
  community name. They get no other access to the community. Staff can resolve
  the report and can act only through community or platform suspension. The
  same 30-day window applies. See the
  [account plan](accounts-and-owner-access.md#confirmed-support-access-for-reports).
- **Removing personal information.** An author can remove their own message at
  any time. A member named in someone else's message can report it, and an
  owner can remove it with a reason. Evidence of a removed message still
  expires on schedule and is never kept longer.
- **Account deletion.** Evidence expires on its original schedule. A deleted
  reporter or author appears as “Deleted member.” Explain this before the
  account is deleted.

### Before enabling

- Name the platform staff who review sole-owner reports by setting
  `FOLKSTEAD_STAFF_EMAILS` on the hosted server (operator). The review view
  and its access log are built.
- Apply the 30-day backup lifetime recorded in the
  [deployment plan](deployment.md#open-items).

### Verification

Test the disclosure, duplicate and rate-limited reports, edit and removal
races, cross-community denial, expiry and purge, and review access after role
changes. Test that a reported owner cannot see the report, that a sole-owner
report reaches staff and nobody in the community, and that staff cannot read
anything else in the community.

## Slice 5 — Community-local direct messages

- **Status:** merged in #87
- **Depends on:** Slice 4

Decisions confirmed on Dec 11, 2026.

[Mobile redesign Slice 12](mobile-redesign.md#slice-12-announcements-messages-and-message-actions)
supersedes the conversation row on phones, which now shows the last message and
its time, and the header of a conversation there, which is now the detail bar.

Conversations live at `/c/$slug/chat/messages`, with `/messages/new` for the
member picker and `/messages/$conversationId` for one conversation. A member's
profile has a **Message** action. A member can start 20 new conversations
in 24 hours. An owner's change to the **Direct Messages** setting reaches a
member's open page on its next load, not live. Chat search does not list
direct messages in its rail.

Virtue Crew was re-inspected at `59f08a4f1139973cdc8a1db63acb170598594282`.
Carried forward: one conversation per pair, participant checks on every
operation, the shared timeline, and blocking that stops sending both ways.
Intentional differences: a conversation belongs to one community and one pair
of memberships, owners and staff cannot read it, owners can turn the feature
off, a block looks the same to the blocked member as the other member
leaving, and a reported direct message shares only that one message.
[Conversation kinds](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L43)
· [Participant lookup](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L257-L264)
· [Opening a conversation](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L663-L668)
· [Sending checks](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L976-L983)
· [Member boundaries](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/member-boundaries.ts#L5-L28)

Verify at phone width: open **Chat → Messages**, start a conversation from
**New Message**, send and receive a message, and confirm the unread count on
the **Messages** tab and the Chat navigation item. Block the other member and
confirm they see only the neutral notice. As an owner, turn **Direct
Messages** off under **Admin → Privacy & Access** and confirm members can
read but not send.

Two active members of the same community can message each other privately.
Virtue Crew at `59f08a4f1139973cdc8a1db63acb170598594282` has 1:1 direct
messages with participant checks and blocking, as recorded in the
[reference findings](reference-findings.md). Folkstead differs in three ways.
Conversations belong to
one community and one pair of memberships, so nothing links a person's
identities across communities. Owners moderate shared feeds and have no access
to private conversations. Owners can turn direct messages off.
[Direct messages in the reference](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L669)
· [Participants and blocking](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L978)

### Member experience

- Add **Direct messages** below the shared feeds in the Chat feed list. **New
  message** opens a picker of the community's active members, the same people
  the Members directory lists. Each pair has one conversation, and picking a
  member with an existing conversation opens it. Group messages stay out of
  scope.
- Follow the [Compact Chat layout](#slice-3a--compact-chat-layout) on phones and desktop:
  no visible page title block, conversations listed in the desktop rail and the
  phone tab row, **New message** as an icon beside search, and the one-row
  composer.
- Reuse the shared timeline: the 2,000-character plain-text composer, quoted
  replies within the conversation, editing and removing your own messages,
  reactions, unread resume, and safe retries. Meetup and Discussion sharing,
  pins, and Announcements remain shared-feed features. Search never includes
  direct messages.
- Show unread counts in the conversation list and on the Chat navigation item.
  Home and the Communities Dashboard do not show direct messages in this slice.
  There is no email or push delivery. That waits for the separate decision on
  opt-in notifications.
- A member can mute a conversation. A muted conversation still shows as unread
  in the list and does not count toward the Chat navigation item. The other
  member is not told.

### Access

- Only the two participants can read or write a conversation, follow its links,
  update its read state, or receive its live updates. Check this on every
  operation. Owners and platform staff have no access. Anyone else gets the
  same response as for a conversation that does not exist.
- An owner can turn **Direct Messages** off under **Admin → Features**. It is
  on by default, including for existing communities. Since
  [Community features](community-features.md#slice-10-chat-sub-features)
  Slice 10, off hides conversations and keeps them: members see none and can
  send none, and everything returns when it is turned on again. Blocks stay in
  force, and reports already made stay open for review. Owners cannot see who
  messages whom.
- Limit how many new conversations a member can start per day. Set the number
  from pilot evidence.

### Blocking

- Either participant can block the other from the conversation. While a block
  is in place, neither can send. Both can still read the history.
- The blocked member is not notified. They see a neutral notice that messages
  cannot be sent in this conversation, the same notice shown when the other
  member is no longer active. The member who blocked sees that they did, with
  an **Unblock** action. Unblocking restores sending without a notification.
- A block applies in one community, is private to the member who set it, and
  is invisible to owners. Explain when blocking that the other member's posts
  in shared feeds stay visible.

### Retention and lifecycle

- Keep direct messages as long as the community exists, like shared feeds.
  There is no automatic expiry. Any future retention period is a launch
  decision in the [account plan](accounts-and-owner-access.md).
- Leaving or suspension ends access at once, including open live connections.
  The other participant keeps the history and cannot send. A restored
  membership regains its conversations and read positions.
- After account deletion, the other participant keeps the conversation. The
  deleted person appears as “Deleted member” with no profile link, matching
  shared conversations. Explain this before the account is deleted.

### Reporting

- A participant can report a message the other member sent. The evidence is
  that message only. Reviewers never receive the rest of the conversation.
  Reports follow [Slice 4](#slice-4--member-reporting), including the rule for
  reports about the only owner.
- Reviewers cannot remove a direct message. They act through
  [member access](community-admin.md#slice-2--suspend-and-restore-member-access).

### Verification

Test that a third member, an owner, and a member of another community are all
denied on reads, writes, links, read state, and live updates. Test revoked and
restored participants, both sides of a block and an unblock, the owner setting
in an open conversation, and mute. Test that the same login keeps separate
conversations in two communities, that a report shares one message and nothing
else, and that search and dashboards never show direct messages. At phone
width, start a conversation, send, block, and unblock using the keyboard.

## Later candidates and launch decisions

Prioritize mentions, protected photo uploads, polls, in-chat RSVP, and opt-in
notification delivery individually. Decide on automated welcome, attendance,
milestone, and roundup posts separately. Attendance and milestones require
explicit community-local consent. Presence, typing indicators, arbitrary channels,
and group DMs sit outside the proposed slices.

Before external launch, confirm retention and deletion, moderation operations,
abuse limits, backup and restore behavior, and support access with the
[account and owner-access plan](accounts-and-owner-access.md).

## Slice 6 — Message bubbles and actions

- **Status:** merged in #91

This supersedes the Slice 1 inline **Actions** disclosure and the flat, divided
message rows. [Mobile redesign Slice 11](mobile-redesign.md#slice-11-chat-band-bubbles-and-composer)
supersedes the bubble width and colors, the author line and time, the dividers,
and the look of the jump button here.
[Mobile redesign Slice 12](mobile-redesign.md#slice-12-announcements-messages-and-message-actions)
supersedes the grid of action tiles with rows in the shared sheet, and how
Announcements looks, loads, and follows new posts.

Virtue Crew was re-inspected at `129cfe19776d396367aba4bea42b42416d7152ee`:
[timeline dividers and notices](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L1720-L1760)
· [attendance notices](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L326-L350)
· [scroll following](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L845-L1011)
· [message row, hold gesture, and action sheet](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L2115-L2420)
· [bubble and sheet styles](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/styles.css#L457-L800)
· [press-and-hold hint](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx#L765-L771).

Carry forward:

- **Bubbles.** Each message is a rounded bubble at 90% of the timeline width
  with a small gap between bubbles and no divider lines. Other members'
  messages sit on the left on the secondary surface with a tight lower-left
  corner. The viewer's own messages sit on the right with a light primary tint
  and a tight lower-right corner. The author line (avatar and name) sits at the
  top of the bubble and a small muted time sits at the bottom. A linked
  message keeps a primary ring instead of a filled background.
- **Press and hold.** On touch, holding a message for 500 ms opens its action
  sheet. Moving more than 10 px, scrolling the timeline, a second finger, or
  starting on a link or button cancels the hold. Mouse presses never start it.
  The held message shows a ring while its sheet is open, the long-press
  callout is suppressed on actionable messages, and a release click on the
  new backdrop does not close the sheet.
- **Action sheet.** A modal sheet anchored to the bottom of the screen with a
  **Message actions** heading and a Close icon button. A row of reaction
  buttons comes first, then a grid of icon-over-label tiles: Reply, Edit, Copy
  link, Report, Pin or Unpin, and Remove (danger), shown only when allowed.
  Escape, Close, and the backdrop dismiss it, and focus returns to the message
  control that opened it.
- **Desktop toolbar.** With a fine hovering pointer, a compact icon toolbar
  appears at the top end of the bubble on hover or focus: Add reaction, Reply,
  Edit, Remove, and **Message actions** (opens the sheet). Add reaction opens
  a small reaction picker dialog.
- **Keyboard and touch access.** On touch devices the toolbar is hidden and a
  **Message actions** button is visually hidden until it receives keyboard
  focus, so actions never require the gesture.
- **Forms.** Edit opens inline in the bubble. Remove and Report open as
  dialogs with the message excerpt; remove uses an alert dialog.
- **Following the latest message.** The timeline follows the latest message
  while the reader is within 2 px of the bottom. When exactly one new message
  arrives while following, the timeline scrolls smoothly to it; otherwise, and
  under `prefers-reduced-motion: reduce`, it moves instantly. Scrolling up,
  the mouse wheel up, ArrowUp, or PageUp interrupts a smooth scroll and stops
  following. A resize of the timeline or its content (a keyboard opening, an
  edit, a card loading) keeps the bottom pinned while following and keeps the
  first visible message steady otherwise. Loading earlier messages stops
  following and keeps the reader's place.
- **Jump to bottom.** Whenever the reader is not following, a floating
  **Jump to bottom** button sits above the composer, with an "N new" badge
  when unread messages from others arrived. It loads any newer window first,
  then goes to the bottom and resumes following. In the focused timeline,
  End jumps to the bottom and Home goes to the top. Jumping to a quoted or
  linked message centers it instantly and focuses it.
- **Dividers.** A centered date divider (a label between two hairlines)
  precedes the first message of each local day: "Today", "Yesterday", or the
  full date such as "December 9, 2026". A primary-colored "New messages"
  divider in the same style precedes the first unread message. Dividers are
  separators for assistive technology and break message grouping.
- **Notices.** Community Chat shows small centered pill notices, not bubbles,
  for activity: "Name joined the community." when a membership becomes active,
  and "Name is attending Meetup title!" (the title links to the Meetup) when a
  member first answers Yes to a Meetup. A Yes that does not share attendance
  reads "A member is attending …". Changing the answer away from Yes removes
  the notice entirely (no tombstone); answering Yes again restores one. Each
  member has at most one attendance notice per Meetup. Notices take a place in
  the feed's order and arrive live like messages, but they have no actions or
  reactions, never count as unread, and are excluded from search, pins,
  reports, quotes, and dashboard previews. Announcements has no notices.
- **Hint.** On touch devices, a one-time "Press and hold a message for
  actions." line with **Got it** sits above the composer until dismissed.

Intentional differences: Folkstead keeps "Remove" wording and requires an
owner's reason when removing another member's message, keeps versioned edits
and conflict review, keeps grouped consecutive messages (author line hidden),
adds owner Pin or Unpin to the sheet, and keeps its three reactions. Virtue
Crew's photo double-tap, poll cards, daily tips, and roundups have no Folkstead
equivalent. Like Virtue Crew, Folkstead waits 10 seconds before an attendance notice
appears, so a quick change of mind posts nothing. The RSVP transaction records
when the Yes comes due, or clears it if the answer leaves Yes first; an
in-process publisher keeps one timer for the earliest due time, re-arms after
each RSVP write and publish, and publishes anything overdue at startup so a
restart loses nothing. It re-checks that the answer is still Yes for the
current time proposal and that the membership is active, then posts the
notice in one transaction. Withdrawal after posting removes the notice at
once, and a later Yes posts a new notice at the end of the feed. Folkstead
keeps an anonymized notice for unshared attendance, like Virtue Crew's "Crew
member".

Verify with `apps/web/src/features/chat/chat.spec.tsx` (alignment classes,
hold timing and cancellation, following and smooth scroll, jump to bottom, sheet contents and focus return, keyboard
access) and the Chat e2e journeys at 320px and 1024px. By hand at phone width:
own messages sit right and tinted, holding a message opens the sheet, and
scrolling while touching a message does not.
