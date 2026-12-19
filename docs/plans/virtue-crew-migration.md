# Virtue Crew migration

**Status:** active

The implementation slices use synthetic fixtures and isolated test storage.
Reading or copying real Virtue Crew data, provider setup, rehearsal on a real
copy, and cutover each require separate authorization.

[Planning index](../plans.md) · [Virtue Crew parity](virtue-crew-parity.md#operations-and-cutover)

## Goal

Move the Virtue Crew community onto Folkstead once, completely, and without its
members losing their account, their history, or their place in the crew. The
plan is written early so that each parity feature is built able to receive
Virtue Crew's data, even though the move itself comes last.

## Confirmed decisions

Confirmed by the user on Dec 11 and 12, 2026 and recorded in the
[parity plan](virtue-crew-parity.md#confirmed-decisions).

| Parity decision | Outcome |
| --- | --- |
| 1 | Migrate everything: accounts, profiles, Chat, Meetups, and photos |
| 14 | Cutover happens after full parity, as the last step |
| 15 | The old address redirects to the Folkstead community at cutover, with no read-only period |
| 13 | Members keep their passwords if the formats allow; otherwise a one-time link to set a new one |
| 26 | Each migrated member accepts Folkstead's terms on first sign-in before seeing anything; declining deletes their migrated account |
| 29 | The Virtue Crew operator becomes the community owner; its admins get the admin role |
| 16 | Weekly free-time hours become usual times, which the member confirms on first visit |
| 10 | Report evidence follows Folkstead's 30-day window |
| 19 | Connection reminders are not carried |
| 27 | The old Android app is decided when cutover is planned |
| 31 | Folkstead gains Virtue Crew's three other reactions, so every reaction carries over |
| 35 | A migrated account nobody claims stays locked for 90 days, then is deleted |
| 36 | Posts by a member who declines or never claims are kept without their name; direct messages they sent are removed for them and kept for the other person |
| 37 | Combining a migrated account with an existing one is not planned |
| 38 | The activity log keeps 90 days |

## Principles

- **One direction, once.** Data moves from Virtue Crew to Folkstead. The two
  never run side by side with live writes.
- **Repeatable.** The import is a tool that turns a Virtue Crew database file
  into one Folkstead community. It can be run again from scratch, so it can be
  rehearsed until its report is clean.
- **Read from a copy.** The tool reads a backup of Virtue Crew's database and
  never connects to the running service. Both apps share one VM, and
  Folkstead's processes must not touch Virtue Crew's files or services.
- **Nobody reads the content.** The tool moves private messages without
  showing them. Its logs and reports hold counts and identifiers, never text.
- **Real data stays off development machines.** Development and CI use
  Virtue Crew's own seeded demo scenarios
  (`server/src/database-scenarios.ts`), which produce a complete crew with no
  real members. Real data is used only in an authorized rehearsal on the
  server.
- **Every feature plans its own arrival.** A parity slice is not done until it
  records how the matching Virtue Crew data maps into it, and the import tool
  covers it.

## Data mapping

Virtue Crew tables at the pinned revision, and where each lands. "Needs" names
the parity row that must exist first.

### People and access

| Virtue Crew | Folkstead | Notes |
| --- | --- | --- |
| `members` (login) | Platform account | Username, optional email, and password. Needs A1 |
| `members` (Google link) | Google sign-in on the account | Needs A2 |
| `members` (profile) | Community membership and profile | Display name carries over; display names are unique in both. Use a verified historical join date for Member since when available. Omit that fact if the date is unknown instead of displaying the import timestamp. Keep Last active unknown unless supported by community activity evidence. |
| `members` (operator, admin flags) | Owner and admin roles | Needs AD1 |
| `members` (inactive) | Suspended membership | |
| Bio, phone, email, Meetup areas | Profile fields | Text, Phone, Email, and Choice fields the import creates for the community. Needs D2 to D4 |
| Sobriety date and its two consents | A Profile Date with sharing and celebration choices | Needs D5 |
| `member_contact_grants` | Selected Members sharing | Per-member grants for phone and email |
| `member_photos` | Profile photos | Needs D2 |
| `member_blocks` | Blocks | Strictly community-scoped in Folkstead (decision 57), manageable from member profiles even when Direct Messages is off; revokes contact grants both ways permanently and hides phone/email both ways while blocked. Needs D7 |
| Terms acceptance | Not carried | Members accept Folkstead's terms on first sign-in |
| `sessions`, `google_challenges` | Not carried | Everyone signs in again |
| `access_links` | Not carried | Unused invitations are reissued by the owner |
| Mention handles | Not carried | Folkstead mentions by display name |

### Chat

| Virtue Crew | Folkstead | Notes |
| --- | --- | --- |
| `chat_messages` (crew) | Community Chat | Original times and order; edits and removed-message placeholders kept |
| `chat_messages` (announcements) | Announcements | |
| `chat_messages` (direct) | Direct conversations and messages | |
| Quoted replies, Markdown, mentions | Same | Needs C9, C11 |
| `chat_photos` | Message photos | Needs C8 |
| `chat_polls`, `chat_poll_votes` | Polls | Needs C10 |
| `chat_reactions` | Reactions | All six carry over once Folkstead has them. Needs C6 |
| `chat_read_cursors`, `announcement_read_cursors` | Read positions | So nobody arrives to thousands of unread messages |
| `chat_mutes`, `announcement_mutes` | Mutes | Needs C14 |
| Shared Meetup, photo, and quick invite cards | Same | Needs C13 |
| `chat_attendance_notices`, join notices | Activity notices | |
| `chat_daily_tips`, `chat_daily_roundups`, celebration posts | Automated posts | Needs C15 |
| `message_reports` | Reports from the last 30 days, proposed | Confirm the treatment of older reports before setting expected import counts |

### Meetups and plans

| Virtue Crew | Folkstead | Notes |
| --- | --- | --- |
| `meetups`, `meetup_rsvps` | Meetups and replies | Past and upcoming |
| `meetup_series` and its rules and cancellations | Recurring Meetups | [Meetup follow-ups](meetup-follow-ups.md#slice-23--import-synthetic-series) Slice 23 extends the ordinary Meetup and reply importer. Reconcile synthetic fixtures before considering real data. |
| Video rooms | Not carried | Upcoming virtual Meetups get a room or link when M4 exists |
| `meetup_photos` | Meetup photos | Needs M11 |
| `meetup_welcome_*` | Welcome buddies | Needs M12 |
| `meetup_feedback` | Private feedback | Needs M13 |
| `home_meetup_changes` | Not carried | Short-lived notices; members see current details |
| `availability`, `member_availability` | Usual times | Converted to day parts; the member confirms |
| `member_availability_exceptions` | Not carried | Different by design |
| `activity_ideas` and interests | Activity ideas | Needs P4 |
| `spontaneous_invitations` and interests | Quick invites | Needs P3. Only history; none can be live across a cutover |
| `connection_reminders` | Not carried | Decision 19 |
| `member_reminders` | Reminders to members | Pending ones only. Needs AD6 |

### Operations

| Virtue Crew | Folkstead | Notes |
| --- | --- | --- |
| `admin_activity` | Community Activity Log | Import still needs to map legacy actors and subjects to community memberships and apply the 90-day cutoff. |
| `push_*` | Not carried | A push subscription belongs to the old address. Members turn notifications on again |

## Accounts

### Signing in

Virtue Crew stores passwords as `scrypt$salt$key` with its own parameters
(`server/src/credentials.ts`). Folkstead's default password verifier uses a
different format. The [synthetic spike](community-email-policy.md#username-and-password-spike)
on Dec 13, 2026 verified legacy and native passwords through the configured
Better Auth verifier. It rejected wrong passwords and malformed legacy hashes.
The verifier receives the stored hash and candidate password, so account
selection and a safe rehash must happen in the integration.

- Import each hash unchanged and mark the account as migrated.
- On a migrated member's first sign-in, check the password against the old
  format. When it matches, replace only the credential that still has the
  verified old hash. An intervening reset must win over rehashing. Verify the
  new hash works and the old hash is removed.
- Keep one-time setup links for unsupported credentials under decision 13.
  Approve and rehearse a way to verify the member's identity when they lack a
  verified address before relying on this fallback.
- Members who signed in only with Google sign in with Google.

### Matching existing Folkstead accounts

A Virtue Crew member may already have a Folkstead account. The import never
joins two accounts by matching an email address, because Virtue Crew's emails
were not verified. It creates a migrated account. Combining two accounts is not
planned: every Virtue Crew member is expected to arrive through migration
(decision 37). If a rehearsal finds members with both, raise it then.

Usernames must be unique across Folkstead. The import reserves Virtue Crew's
usernames, and any clash is settled before cutover.

### The terms gate

A migrated account is locked on arrival. The first sign-in shows Folkstead's
terms and privacy policy and nothing else. Accepting unlocks the account.
Declining deletes the migrated account. An account nobody claims stays locked
for 90 days and is then deleted the same way (decision 35).

In both cases the member's posts in shared conversations stay, shown as from a
former member. Direct messages they sent are removed for them and kept for the
other person (decision 36).

## Identifiers and links

- Virtue Crew uses numbers; Folkstead uses random identifiers. The import
  keeps a table of old-to-new identifiers for members, messages, Meetups, and
  photos, so quotes, shared cards, and message links still point at the right
  thing.
- That table also serves the redirect: an old link to a Meetup or a
  conversation opens the matching Folkstead page.
- Times are preserved exactly. Sequence numbers are issued again in the
  original order.

## Cutover

1. Rehearse on a copy until the import report is clean and the checks below
   pass.
2. Tell members the date. Decision 26 means consent is collected at first
   sign-in, not beforehand.
3. Put Virtue Crew into maintenance so nothing changes.
4. Take a final backup, and run the import from it.
5. Run the checks. If they fail, lift maintenance and try another day.
6. Redirect the old address to the Folkstead community.
7. Keep the final backup for the 30-day backup lifetime, then delete it.

The redirect is the point of no return: once members write in Folkstead, going
back would lose their new messages.

Changes to the Virtue Crew app itself, such as maintenance mode, the redirect,
or a last Android update, are outside this repository and need their own
authorization.

## Checks

- **Counts.** Members, messages for each feed and conversation, Meetups,
  replies, and photos match between source and result, apart from rows the
  mapping says are not carried.
- **Isolation.** Folkstead's existing isolation tests pass against the imported
  community: no other community can see it, and it sees no other.
- **Privacy.** A direct conversation has exactly its two participants. Private
  poll votes, private feedback, and unshared profile fields stay private.
  Blocks and mutes are in force.
- **Access.** A deactivated member cannot sign in to the community. The
  operator is the owner, and admins are admins.
- **Sign-in.** A sample of demo accounts signs in with the old password, and
  the terms gate appears first.
- **Read positions.** A member who was caught up arrives caught up.

## Slices

### Slice 1 · Offline synthetic identities and reconciliation

- **Status:** merged in #327
- **Depends on:** community-admin/10, community-email-policy/1, community-email-policy/5, community-email-policy/6
- **Merge:** on green
- **Parity:** O2, AD1

Added an offline synthetic importer with isolated SQLite storage, locked
credential-free accounts, and community-scoped source identity mappings. It
preserves roles and suspensions, reconciles redacted counts, and refuses identity
conflicts or replay before writing to an occupied target.

Rules:

- Keep imported accounts staged and credential-free. Reserve legacy emails and
  Google subjects for collision checks. The platform account uses a placeholder
  address. The sole active operator becomes owner, admins keep their role, and
  inactive source memberships become suspended.
- Normalize imported usernames with the sign-in contract and reserve them in the
  platform account's unique username index as part of the import transaction.
- Resolve a source member by destination community, source kind, and source ID.
  Resolve the separate platform account through that community's mapped membership.
- Write and reconcile in the same destination transaction. A dry run executes the
  same writes before rolling back. Report source dispositions and queried row
  counts using only counts, opaque identifiers, and reason codes.
- Keep the synthetic import offline and free of outbound or scheduled work.
  Account claims and schedule conversion belong to their later slices.

### Slice 1a · Synthetic account claims and terms

- **Status:** proposed
- **Depends on:** Slice 1, community-email-policy/1, community-email-policy/3, accounts-and-owner-access/2, accounts-and-owner-access/3
- **Gates:** Resolve identity proof for unsupported credentials and sole-owner decline or expiry
- **Parity:** O2

Exercise synthetic password and Google account claims with versioned terms.
Verify credential-specific conditional rehash, concurrent reset precedence,
malformed-hash denial, and denial before acceptance. Test decline and 90-day
expiry with a controlled clock. Preserve anonymous shared history and the
other participant's direct history.

### Slice 1b · Profiles and privacy

- **Status:** merged in #348
- **Depends on:** Slice 1, profile-fields/A, profile-fields/B, chat-follow-ups/3
- **Parity:** O2, D2, D3, D4, D5, D7
- **Merge:** on green

The offline importer carries synthetic profiles, scoped contact grants,
blocks, date-sharing and celebration consent, and protected profile photos.
Run `pnpm migration:synthetic-identities --fixture profiles` to reconcile
profiles, Chat, shared feed mutes, and ordinary Meetups in one dry run.

Rules:

- Carry the legacy bio into multiline Text. Carry known Meetup areas into
  unpublished multiple Choice entries, since the legacy profile exposes the
  choices to their owner. Leave unsupported values unresolved.
  [Legacy profile and area list](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/server/src/members.ts#L137-L165)
- Preserve each contact's own audience and canonicalize its value. Withdraw
  selected grants in both directions of a block. Keep community-wide contact
  values private and report the audience as unresolved when a block prevents
  Folkstead from representing it exactly.
  [Legacy contact visibility](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/server/src/members.ts#L248-L278), [legacy block](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/server/src/members.ts#L547-L566)
- Carry the date's sharing and celebration choices independently. Use local
  synthetic JPEGs, validate and encode them before the transaction, and attach
  the protected WebP to the mapped membership. Verify locked and cross-community
  denial, scoped IDs, dry-run cleanup, and rollback after a late write failure.
  [Legacy date handling](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/server/src/members.ts#L465-L481), [legacy photo handling](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/server/src/profile-photo.ts#L6-L37)
- Resolve the old photo through the community's member mapping because the
  legacy table has one photo per member. Reuse an imported direct conversation
  for a block on its pair and create a conversation for a block without history.

### Slice 2 · Chat and direct history

- **Status:** merged in #338
- **Depends on:** Slice 1, community-chat/5, chat-follow-ups/8
- **Parity:** O2, C1, C2, C3, C6, C7
- **Merge:** on green

The offline importer carries synthetic Community Chat, Announcements, and
direct history, including edited and removed messages, quotes, reactions,
read positions, and direct mutes. Run
`pnpm migration:synthetic-identities --fixture crew-history` to reconcile Chat
and ordinary Meetup history together in a dry run.

Rules:

- Map old message IDs by destination community and resolve authors and direct
  participants through that community's memberships. Keep quotes inside their
  own timeline and preserve removed messages as placeholders.
- Assign sequences in source-ID order within each feed or direct pair.
  Translate the effective legacy cursor, including its baseline fallback, to
  the greatest sequence in that timeline at or below the source cursor.
- Keep direct mutes private to their member. Use Folkstead's reaction count and
  own-reaction flag. Write message heads without change events or alerts.
- Write every domain present in a synthetic fixture in one destination
  transaction. Report redacted counts for each domain, including in a dry run
  that checks the resulting state before rolling back.

### Slice 2a · Protected message attachments and Meetup references

- **Status:** merged in #350
- **Depends on:** Slice 2, Slice 3, chat-follow-ups/2
- **Parity:** O2, C8, C12, C15
- **Merge:** on green

The offline importer carries protected message photos, shared Meetups, and
retained attendance notices in their original timelines. Run
`pnpm migration:synthetic-identities --fixture protected-history` to reconcile
three photos, three Meetup shares, and two attendance notices, one anonymous.
The report separates omitted and unresolved references. Use `--fixture crew-media`
to reconcile protected history, profiles, and shared feed mutes in one transaction.

Rules:

- Keep photos with their mapped Community Chat, Announcements, or direct
  message and use that message's current read rules. Decode and re-encode the
  image without metadata, preserving its dimensions. Omit photos on removed
  messages. [Legacy photo access](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L879-L888)
- Resolve shared Meetups in the destination community. Use a native card in
  Community Chat and a scoped Meetup link in Announcements or direct
  messages. Report an unresolved Meetup and retain any caption already in
  the message. [Legacy shares](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L805-L816)
- Keep published attendance notices for active members with current Yes
  replies. Preserve the member's attendance privacy in both the notice and
  the Meetup, and place the notice in source ID order. [Legacy eligibility](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L128-L134),
  [legacy privacy](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L715-L721)
- Validate and stage files before opening the destination transaction. On
  refusal or rollback, remove the new files. Import history without arrival
  events, alerts, or jobs.

### Slice 2b · Shared feed mutes

- **Status:** merged in #349
- **Depends on:** Slice 2, notifications/2
- **Parity:** O2, C14
- **Merge:** on green

The offline Chat importer restores the Community Chat and Announcements mutes
from a built-in fixture. Run
`pnpm migration:synthetic-identities --fixture chat-history` to check the two
feed counts in a dry run, or use `crew-history` to check both histories in one
transaction.

Rules:

- Map legacy Crew Chat self-pairs and Announcements mute rows to independent
  flags on the imported community membership. Direct mutes retain their
  separate conversation and member scope. [Legacy mute storage](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/chat.ts#L585-L608)
- Reconcile each membership's flags before committing and report counts per
  feed. Refuse duplicate or unmapped mutes and roll back the whole import if a
  preference write conflicts or the stored flags differ.

### Slice 3 · Ordinary Meetups and replies

- **Status:** merged in #337
- **Depends on:** Slice 1, meetups-and-chat/1, meetup-follow-ups/17
- **Parity:** O2, M1
- **Merge:** on green

The offline importer carries dated ordinary Meetups and explicit replies. The
fixed fixture reconciles three Meetups and four replies, including a stale
reply. It reports undated and incomplete rows and defers series occurrences.
Run `pnpm migration:synthetic-identities --fixture meetups` to see the dry-run
counts. `--fixture meetups-crew-demo` reports the missing operator, unresolved
schedules, and the three undated Meetups from the pinned seed shape.

Rules:

- Preserve the effective start instant, planning zone, duration, and whether
  the start was proposed or confirmed. Legacy ordinary cancellations delete the
  row. Carry the status of surviving rows. [Legacy time and status](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L198-L218), [legacy cancellation](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L139-L151)
- Add one to both legacy proposal revisions. Keep explicit Yes, Maybe, and No
  replies at their original relative revision and omit inferred organizer
  attendance. [Legacy RSVP schema](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/migration.ts#L381-L393), [legacy attendance](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/meetups.ts#L1315-L1336)
- Resolve the numeric ID in an old Meetup link through the destination
  community. Use that community's mapped memberships for organizers and RSVP
  authors. Keep any production redirect for cutover. [Legacy Meetup link](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/meetups.tsx#L385-L393)
- Write identities, Meetups, mappings, and replies in one transaction. Keep
  provider rooms and alert side effects out of the import. Test independent
  community scopes, replay, count reconciliation, late rollback, and redaction.

### Slice 3a · Weekly usual times

- **Status:** proposed
- **Depends on:** Slice 1a, meeting-slot-discovery/1
- **Parity:** O2, P1

Convert recurring weekly rules into account-wide usual times and ask the
member to confirm on first visit. Verify overnight boundaries, omission of
one-time windows and exceptions, and isolation from existing accounts.

### Mapping as parity grows

Add the synthetic mapping for each later parity capability in the same PR
series as its receiving feature. Start from the pinned
[crew-demo scenario](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/database-scenarios.ts#L17-L129),
freeze the fixture clock, and supplement it with synthetic operator, Chat,
reply, and collision cases. The original fixture must report the missing
operator and unresolved schedules.

Rehearsal on a real copy and production cutover are separate from these slices.
Cutover also requires full parity under decision 14.

## Reference record

Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee).
The table list comes from the `CREATE TABLE` statements under `server/src`.
Column-level mapping is not done here; each slice does it for its tables.
Source inspected, not run, and no Virtue Crew data was read.

## Open questions

- Resolve any series mapping differences found by the synthetic import before
  preparing a real-data rehearsal.
- The old Android app (decision 27).
