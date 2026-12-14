# Community email requirements

**Status:** active

The user confirmed that a community can let someone join without giving
Folkstead any email address. The isolated Chromium spike verified the basic
passkey account and backup flow. The migrated SQLite probe verified interrupted
signup, single-use admission, and one initial credential per staged
registration. Both were re-verified against current `master` on Dec 11, 2026;
one finding changed and new gaps were found (see below). Production integration
remains proposed, awaiting authorization.

On Dec 12, 2026 the user chose a username and password as the way to sign in
without an email, with a passkey as an option, and confirmed usernames, Google
sign-in, and reset links from an owner or admin. See
[Sign-in options](#sign-in-options). The stale-tab check shipped in Slice 4.
The [username spike](#username-and-password-spike) now covers synthetic
username registration and legacy password verification.

The spike and integration findings below were first recorded on Dec 6, 2026,
against PR #3, and **re-verified on Dec 11, 2026 against `master` at `1e2d1af`**
(PR #65), then re-run at `20b8c1c` (PR #68) with the same results. The
re-verification used Better Auth and `@better-auth/passkey`
`1.7.29`, Node `24.19.0`, and headless Chromium `159.0.8154.6`. Because the
original probes were never committed, they were rebuilt as throwaway code
outside tracked paths, on `master`'s database opener, migrations, schema,
Drizzle adapter, invitation service, and access guards. Copyable invitations
for verified recipients merged in PR #5.

[Planning index](../plans.md) · [Accounts and owner access](accounts-and-owner-access.md) · [Copyable invitations](copyable-community-invitations.md)

## Community owner settings

- **Verified email required** is the default for new and existing communities.
  Preserve the existing invitation and verified account flow.
- **No email required** lets a person create a Folkstead account, accept an
  invitation, and be a full participant without entering an email. An existing
  account can accept an invitation without disclosing its address to the
  community.

Owners choose between these two policies. An earlier proposal for a third,
“email required, verification optional,” was dropped on Dec 11, 2026.
Folkstead does not store unverified contact addresses.

Keep one platform login and separate profiles, roles, and memberships. Checking
one community’s policy never reveals another membership. Joining always requires
an invitation. An emailed or email-bound invitation still requires a verified
match, even where email is optional. For a link with no intended email, explain
to the owner that whoever receives it can redeem it first if eligible. Such
links still expire, can be revoked, and work only once in the issuing community.

## Sign-in and recovery

The decisions of Dec 12, 2026 change two things in this section. The first
credential of an email-free account is a username and password, not a passkey,
and a community owner or admin can issue a reset link in one narrow case. Both
are set out in [Sign-in options](#sign-in-options). The passkey findings below
still apply to passkeys as an added, optional credential.

Start by evaluating passkey-first registration for a new account without a
personal email. Keep existing email and password sign-in, verification, and
email recovery for current accounts. Offer a second passkey as the first
backup option. With a working backup passkey, the account holder should be able
to sign in, revoke the lost passkey, and end other sessions. Evaluate one-time
recovery codes only if the backup passkey flow is insufficient. Community
owners cannot reset a member’s platform account. Someone who loses all
enrolled credentials and recovery options may lose access.

The current Better Auth user model expects an email. Its username plugin still
requires one on signup. Its passkey plugin documents pre-session registration,
but that alone does not remove the core email requirement. Use the locked
versions in an isolated feasibility check to prove the account, credential,
and session flow. Evaluate whether a generated non-deliverable internal
identifier can remain entirely inside the auth adapter. If used, it must never
appear in UI or API projections, receive mail, or satisfy an email requirement.
If this cannot be enforced using supported interfaces, propose an alternative
before editing production authentication.
[Better Auth email model](https://better-auth.com/docs/concepts/email) · [Username signup](https://better-auth.com/docs/plugins/username) · [Passkey-first registration](https://better-auth.com/docs/plugins/passkey#passkey-first-registration-pre-auth)

## Compatibility spike

Better Auth and its passkey package, both pinned to `1.7.29`, worked together
with Node `24.19.0` and headless Chromium using simulated (CDP virtual)
authenticators and disposable SQLite. The Dec 11 re-run used `master`'s
database opener, migrations, and Drizzle adapter, with `localhost` as the
relying-party ID.

**Still holds**

- A member signed up without entering an email, added a backup passkey on a
  second authenticator, signed in with only that key from a fresh browser
  context, removed the original key, and revoked the old session. The removed
  key could no longer sign in. The session cookie is HttpOnly, and Secure over
  HTTPS.
- Existing email signup, the verification gate, password sign-in, and password
  reset still work with the passkey plugin installed.
- Cancelling registration creates no account or credential.
- The relying-party ID `127.0.0.1` is rejected by the client
  (`ERROR_INVALID_DOMAIN`); `localhost` works over HTTP. The core flow also
  passed over HTTPS with a locally mapped test hostname and a self-signed
  certificate, including the Secure cookie assertion. Verify the actual
  production origin, relying-party configuration, and certificate before
  release.
- After a real email is verified, password reset on that address sets a
  password on the same account, so a verified email also becomes a recovery
  path. This was not recorded earlier.

**Changed: verifying a real email.** The account ID stays the same, but
Better Auth's `/change-email` with default settings no longer verifies the
address. The emailed link replaces the stored address while `emailVerified`
stays false, so a second verification mail is needed. The
`updateEmailWithoutVerification` option verifies after one link, but stores the
new unverified address as soon as it is requested. That conflicts with
"Folkstead does not store unverified contact addresses" and could collide with
that person's own later signup (not probed). Choose in implementation: a
Folkstead-owned step that holds the pending address with its token and sets the
address and verified flag together (not probed), or the two-mail path.

**The placeholder.** Without a hook, four responses expose the generated
`.placeholder.invalid` address: passkey registration verification with
`createSession`, `get-session`, passkey authentication verification, and the
backup registration options, where it becomes the display name an authenticator
shows. An `after` response hook that scrubs it left no placeholder in any of 25
captured responses, and the session cookie and WebAuthn challenge still worked.
The hook covers only Better Auth routes. Folkstead's own `GET /api/session` and
the web client also return or key on the account email (see the call sites
below). Production needs an explicit boundary for all enabled auth responses
and mail paths; the probe skipped verification and reset mail for placeholders.
A placeholder must never qualify as a real address. The probe retained an
internal, non-deliverable `.placeholder.invalid` value in the auth database.

**Native app origins.** A page at `https://android.folkstead.app` calling the
API at `https://folkstead.app` with relying-party ID `folkstead.app` could
register, sign in, and read its session. A key created in either origin signed
in from the other. The cross-origin session cookie was Secure, HttpOnly,
SameSite=Lax, and host-only on the API host. Folkstead already lists native
origins in Better Auth `trustedOrigins`, and the passkey plugin accepts a
credential's origin when it is listed exactly, so this needs no extra server
option. This simulated the origin in Chromium. Android WebView and Credential
Manager passkey support was not tested, and the debug origin
`http://localhost` cannot share keys with the production relying party.

**Local development.** The default local origin `http://127.0.0.1:<port>` cannot
register passkeys. Local previews, Vite, Playwright, and the demo launcher need
a `localhost` origin.

Remaining integration work includes the durable registration and invitation
transaction, existing account and membership guards, a migration rehearsal on
existing data, real-device passkey behavior, and the community-level browser
journey.

## Integration check

The existing authentication and invitation suites passed all 15 tests, and the
full API suite passed (27 files, 192 tests at `20b8c1c`). Those invitations bind to a
verified email and write the membership and acceptance timestamp in one
synchronous SQLite transaction. An injected failure after the membership insert
rolled it back and left the invite pending, and a retry then succeeded. Two
simultaneous acceptances produced one membership and one rejection.

The pinned Better Auth passkey plugin can wrap registration in an asynchronous
adapter transaction. Folkstead's Drizzle and better-sqlite3 driver still
rejects that callback ("Transaction function cannot return a promise"), and
passkey signup with the adapter's transaction option enabled fails. A focused
test again showed SQLite rolling back a write before the first await while the
asynchronous continuation committed outside the transaction. Enabling the
transaction option is therefore insufficient for atomic signup. With it off,
direct passkey signup is not atomic: an interrupted credential insert left an
active account without a credential or session, and retrying the same
enrollment failed.

A temporary unbound-invite overlay, rebuilt on `master`, still holds. It
reserved one inactive account per enrollment and kept the invite pending. The
same operation could retry after the database reopened. A successful passkey
assertion then activated the account, created its membership, and redeemed the
invite in one synchronous transaction. An injected admission failure rolled
back all three, and a retry succeeded. Two distinct enrollments competing for
the same invite yielded one admission. Dropping the registration response after
the credential committed still let the same passkey admit the same account after
reopening the database.

Two requests for the same enrollment, forced to reach the credential insert
together, were both accepted and stored both keys. With a SQLite trigger
enforcing one initial credential per staged account, exactly one succeeded and
one key persisted. The winning key signed in and admitted the account, and
authenticated backup enrollment then added a second key.

**New gap: a late duplicate.** The trigger applies only while the account is
staged. An unauthenticated registration for the same enrollment that reached
storage after activation was accepted as a second credential. Re-checking that
the enrollment is still staged just before the insert rejected it (one
credential stored). Production should resolve the enrollment and re-check its
state in the same synchronous step as the write, reject unauthenticated
registration once an account is active, and keep the trigger as a backstop.
Verify this with the production adapter, because the probe relied on the check
and insert running without an intervening I/O wait.

Carry the constraint into the production integration design. Verify it with
production migrations and guards, including a duplicate initial write that
reaches storage after activation and legitimate backup enrollment after
activation. Also expire unfinished enrollments and limit enrollment creation,
since each one reserves an inactive account (not probed).

## Authorization and policy changes

Authenticate an active platform account independently of the configured email
policy. Apply each community's joining requirement at invitation preview and
acceptance. Authorize existing members through active account and membership
status. The existing active membership predicate also feeds Meetup organizer
and attendee queries. Update those paths so email-free members participate
normally while suspended accounts remain blocked.

Proposed policy changes apply to future joins and preserve existing memberships
and content. Require an owner to meet the policy they select. Recheck the latest
policy and account status inside acceptance so an outstanding link cannot
bypass a stricter policy. Existing email-bound invitations retain their
recipient binding. Adding a verified email to join another community can use
the same platform account and must not expose other identities or memberships.

### Call sites to change

Checked against `master` at `1e2d1af`; PR #68 added no new sites. An admitted member whose account has no
verified email got 401 from every route probed (session, Communities, both
dashboards, members, and Meetups), disappeared from the members directory, and
left their display name free for another invitee to take. All of the following assume email, or require it to be
verified.

API:

- `auth/session.guard.ts`: `readPlatformSession` treats an unverified email as
  inactive, and `PlatformAccount.email` is required. It feeds `SessionGuard`
  on every controller (Communities, Invitations, Members, Profile Dates,
  Conversations and Discussions, Meetups and ballots, Chat, and the Home and
  Communities dashboards), the `/api/auth` gate, and the Chat events stream
  re-check.
- `app.module.ts`: the `/api/auth` gate returns 401 for any inactive session
  outside its public list. For an email-free session that blocks passkey
  listing, deletion, and backup registration, `list-sessions`, and
  `change-email`; only sign-out passed. The pre-authentication passkey routes
  also need to be public. `GET /api/session` returns the account email.
- `communities/membership.guard.ts`: `activeCommunityMember` and
  `activeCommunityAccount` require `user.emailVerified`. They feed
  `MembershipGuard` (every community-scoped route, including Admin) and direct
  queries in `chat/chat.service.ts` (access and unread), `communities/display-names.ts`
  (name uniqueness), `meetups/meetups.service.ts` (lists, Home, organizer name,
  attendee counts), `meetups/meetup-ballots.service.ts` (organizer and
  selections), `members/members.service.ts` (directory and access list),
  `profile-dates/profile-date-grants.ts`, and `profile-dates/profile-dates.service.ts`.
- `members/members.service.ts`: reactivating a suspended member requires
  `emailVerified`, so an email-free member could never be restored.
- `invitations/invitations.controller.ts` and `invitations.service.ts`: preview
  and acceptance pass the account email and match it to `invitation.email`
  (required in the schema and `libs/contracts/src/invitation.ts`). Unbound links
  need their own path. `checkRecipient` also compares `user.email`.
- `auth/auth.ts` and `config.ts`: add the passkey plugin and table, a distinct
  staged account state (the probe reused `suspended`, which sessions and reset
  mail already refuse), the response hook, placeholder guards on verification
  and reset mail, and a relying-party ID derived from `FOLKSTEAD_ORIGIN`.
- `testing/test-app.ts`: the `register` helper assumes an email.

Web and contracts:

- `apps/web/src/api.ts` (`sessionSchema`), `router.tsx`, `routes/community-home.tsx`,
  and `routes/communities-dashboard.tsx` use the email as the signed-in flag and
  as the identity key that detects a changed account. `routes/account-menu.tsx`
  shows it ("Signed in as"). Use the account ID and a safe label instead.
- `routes/auth.tsx` offers only email and password. `auth-client.ts` has no
  passkey client; in the native app it already points at the API origin with
  credentials, which the passkey client reuses.
- `routes/join.tsx`, `routes/invitations.tsx`, and the Admin copy in
  `features/community-admin/community-admin.tsx` describe a verified matching
  email.
- Native: `FOLKSTEAD_NATIVE_ORIGINS` already reaches Better Auth
  `trustedOrigins`, so the plugin accepts those origins (see the spike). Decide
  separately whether the Android WebView can register passkeys at all.

Unchanged: demo seeding (`demo/demo.ts`) creates verified email accounts.

## Username and password spike

On Dec 13, 2026, an isolated probe used Better Auth `1.7.29`, Drizzle
`0.45.4`, better-sqlite3 `13.2.0`, Node `24.19.0`, and an in-memory database
with Folkstead's base auth migration and a fixture username index. It sent
in-process requests and captured mail in memory. Eleven groups of assertions
passed. The production routes and browser journey were outside this probe.

- A server-generated placeholder supported username signup, sign-in, session
  reads, and sign-out in the isolated email-optional configuration. Existing
  Folkstead verification and membership rules still have to enforce the
  difference between verified-email and admitted email-free accounts.
- Signup, sign-in, and session responses need filtering. Reject the placeholder
  namespace before any email sign-in, verification, or recovery work starts.
- Concurrent equivalent usernames yielded one account with a unique index.
  Username rules need to admit the supported Virtue Crew names, including
  hyphens and lengths up to 32 characters, with conflicts handled as ordinary
  validation results.
- After an interrupted credential write, stock signup left an incomplete
  account that could not register again. Use the invitation-bound staging
  approach and test retries with production migrations and guards. Preserve the
  shipped verified-email registration path.
- Native and synthetic legacy passwords both verified through the library's
  configured verifier. [Migration](virtue-crew-migration.md#signing-in) owns
  first-sign-in rehashing and credential replacement.

## Implementation sequence

1. **Prove the account path** in [Slice 5](#slice-5--invitation-bound-account-staging).
2. **Apply the policy** in [Slice 6](#slice-6--community-email-eligibility).
3. **Extend copyable invitations** in [Slice 7](#slice-7--unbound-invitation-links).
4. **Verify both paths in Slice 1.** In an isolated local preview, join an email-optional
   community with a brand-new account and no email, sign out, sign in, and
   participate in a Meetup. Use that account to attempt a verified-email join,
   then verify an address and accept a matching invitation using the same
   account. Check distinct community identities, forwarding and replay,
   recovery, and concurrent acceptance. Run lint, strict type checking, API
   and web tests, builds, and the browser journeys before required CI.

## Sign-in options

Proposed on Dec 12, 2026. Slice 4 shipped on Dec 12, 2026.

The user confirmed these in the
[parity decisions](virtue-crew-parity.md#confirmed-decisions) 6, 13, 42, and
48. Email and password stays for everyone who has it today.

Reference: Virtue Crew's [`server/src/auth.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/auth.ts),
[`server/src/google-auth.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/google-auth.ts), and
[`server/src/credentials.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/credentials.ts) at `129cfe1`,
inspected and not run. There a member signs in with a username and password,
email is optional, Google can be connected, and an admin issues a 24-hour
reset link.

Each slice is its own PR. They come after the
[implementation sequence](#implementation-sequence) steps they name.

### Slice 1 · Username and password without an email

- **Status:** in progress
- **Depends on:** Slice 5, Slice 6, Slice 7
- **Parity:** A1
- **Merge:** on green

Picked for a build by the user on Dec 13, 2026.

It is what the [migration](virtue-crew-migration.md) needs for members who have
no email.

**Outcome** In a community whose owner allows joining without an email, a new
person picks a username and a password and never gives Folkstead an address.

- A username is unique across Folkstead, compared without regard to case or
  Unicode spelling, and is never shown to a community. Community display
  names stay separate.
- Anyone can sign in with a username or, if they have one, an email.
- An account with an email can add a username. An account without one can add
  and verify an email later.
- A passkey can be added as a second way in, using the findings above.
- The internal placeholder that stands in for an email stays inside the auth
  adapter, as required in [Sign-in and recovery](#sign-in-and-recovery).

**Verify** Sign up, sign out, and sign in with no email; the placeholder in no
response or mail; username uniqueness under competition; rate limits; and the
call sites listed under [Call sites to change](#call-sites-to-change). Include
interrupted signup and retry, the join policy remaining off until enabled, an
existing verified-email account, and an email-free member adding and verifying
an address before joining a second community that requires one. Check passkey
backup on a real Android device or document any WebView limitation.

**Reference** Virtue Crew uses a single-use invitation to create a username
and password. Its form accepts three to 32 letters, digits, dashes, or
underscores. Folkstead uses the same input shape after Unicode normalization
and case folding. The username is private to the account holder, and each
community has a separate display name. The email-free browser journey verifies
these behaviors through admission, a Meetup, and a second community.
[Invitation and sign-in screen](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/auth.tsx)
· [Username validation](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/input.ts)
· [Invitation redemption](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/auth.ts)

**Passkey verification limits** Chromium uses virtual authenticators to cover
enrollment, backup sign-in, lost-key removal, and ending other sessions. The
Android WebView and Credential Manager have no physical-device verification.
The native app offers password sign-in and directs members to a supported
browser to manage passkeys. Verify the public relying-party hostname and
certificate before a deployment.

### Slice 2 · Reset link from an owner or admin

- **Status:** proposed
- **Depends on:** Slice 1, [admin role](community-admin.md#slice-10--admin-role)
- **Parity:** A3

**Outcome** A member with no email who forgets their password can ask their
community's owner or an admin for a link to set a new one.

- Allowed only while the account has no verified email, no passkey, and
  exactly one community membership, and only for the owner or an admin of
  that community (decision 42). This replaces the earlier rule that an owner
  can never reset a member's account, for this case alone.
- An account with an email recovers by email. An account with a passkey uses
  it. Neither can be reset by a community.
- Before joining a second community, an email-free member must add an email or
  a passkey. Otherwise an owner of one community could reach the other through
  a reset.
- The link works once, lasts 24 hours, and ends every session when used. The
  member is told on next sign-in that a reset was used.
- Issuing a link is written to the [activity log](community-admin.md#slice-11--activity-log).
- The request never tells the owner whether the member has an email, a
  passkey, or another community. An ineligible account gets the same plain
  refusal with advice to use their own recovery.

**Verify** Each ineligible case refused without revealing why; single use;
expiry; sessions ended; the second-community gate; and an admin of another
community refused.


### Slice 3 · Sign in with Google

- **Status:** proposed
- **Gates:** separate authorization for the Google project and the network rule
- **Parity:** A2, X3

Closes only part of X3.

**Outcome** A person can sign in with Google, join from an invitation with
Google, or connect Google to the account they already have.

- Connecting Google to an existing account needs the current password or
  another fresh proof. Folkstead never links two accounts because their email
  addresses match.
- Removing Google is allowed only while another way to sign in remains.
- A Google address counts as a verified email for communities that require
  one (decision 52), because Google has verified it.
- The server needs a Google client and an outbound HTTPS rule for Google's
  sign-in addresses in the deployment's network policy. The Android app needs
  its own Google sign-in flow ([native app](native-app-and-calendar.md)).
- Off in the hosted demo.

**Verify** Sign in, join, connect, and disconnect; an attempt to connect a
Google account already used by another account; no linking by matching email;
and the Android flow on a device.

### Slice 4 · A stale tab cannot act as someone else

- **Status:** merged in #130
- **Parity:** A8

Authorized on Dec 12, 2026.

**Outcome** If a person signs out and another signs in on the same browser, a
tab left open from the first session cannot read or write as the second.

Folkstead's pages already compare the signed-in identity and reload on a
change. This slice confirms that for every write, keyed on the account ID,
and adds a browser test.

**Reference** Virtue Crew [`client/src/api.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/api.ts)
writes a `virtue-crew:session-change` key to `localStorage` after every
sign-in, sign-out, and reset, and [`client/src/chat.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/chat.tsx)
reloads when another tab writes it. [`server/src/auth.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/auth.ts)
reads the session from the cookie alone and has no check of which member the
client meant. Inspected at `129cfe1`, not run.

- *Kept* A tab that finds a different person signed in reloads as that person
  and keeps nothing from the previous one.
- *Different* Folkstead enforces the check on the server, keyed on the account
  ID, so it holds for every request even when storage events are blocked, the
  tab was asleep, or the page is not Chat.

**Mechanism**

- Every response that passes the session guard carries the account ID in an
  `X-Folkstead-Account` header. The web client remembers the first one it sees
  and sends it back on every later API request, including event streams
  (as an `account` query parameter, since `EventSource` cannot set headers)
  and Better Auth client calls.
- When the sent ID differs from the session's account, the server refuses
  with `409 ACCOUNT_CHANGED` before any controller runs, for reads and writes
  alike. A request with no ID is checked as before, so API clients and a
  fresh tab still work.
- On `ACCOUNT_CHANGED` the client reloads the page, which signs the tab in as
  the current account with fresh state. Unsent chat drafts live only in that
  tab's memory and belonged to the previous person, so they are dropped, as
  sign-out already does. A failed request is never retried as the new account.
- The remembered ID is forgotten only when this tab signs out or opens Sign in
  or Sign up, never on a `401`: a tab whose session ended elsewhere must not
  start trusting whoever signs in next.
- The native app sends the same header; the API allows and exposes it across
  origins.

**Audit**

| Path | Check |
| --- | --- |
| Every `/api` controller behind `SessionGuard` (communities, invitations, members, profile dates, usual times, suggested times, Meetups, ballots, Chat, reports, direct messages, conversations, staff, dashboards, `/api/session`) | Account ID compared in the guard |
| Chat, search, and direct message event streams | Compared on connect through the query parameter; an open stream already closes when its session ends |
| Every `/api/auth/*` path, sign-out included | Compared in the existing auth middleware when an ID is sent, so a stale tab reloads instead of signing out the new person |
| Images (logos) | Loaded by URL from data the tab already holds; any new URL comes from a checked request |
| Hosted demo probe, changelog, dev inbox | No account data |

**Verify** API tests: a read and a write with another account's ID are
refused with `ACCOUNT_CHANGED` and change nothing; the matching ID and no ID
succeed; the response carries the ID; an event stream and a Better Auth path
with the wrong ID are refused. Web tests: the client sends the remembered ID,
reloads on `ACCOUNT_CHANGED`, and forgets the ID on sign-out. Browser test: in
one browser context, tab A signs in as one account and opens a page; tab B
signs out and signs in as another; tab A's read and write are refused, tab A
reloads as the second account, and nothing was written as either.

### Slice 5 · Invitation-bound account staging

- **Status:** merged in #302
- **Parity:** A1
- **Merge:** on green

Added internal invitation enrollment with one inactive account and one initial
password per enrollment. Admission atomically activates the account, creates
the membership, and redeems the invitation.

Rules:

- Keep the same enrollment key for retries. A link allows five new reservations
  in 30 minutes, and each reservation expires by the invitation's expiry.
- Recheck enrollment state in the same transaction as the initial credential
  write. Admission retries require the same enrollment and credential proof.
- A recipient-bound invitation requires the matching verified address at
  admission. Staged accounts cannot sign in, recover a password, or access a
  community.

### Slice 6 · Community email eligibility

- **Status:** merged in #309
- **Depends on:** Slice 5
- **Parity:** A1
- **Merge:** on green

Added the internal owner policy and the access checks for admitted email-free
accounts. The production migration keeps verified email as the default for
existing and new communities. The public owner control follows in Slice 1.

Rules:

- Only an active owner who meets the selected policy can change it. Changes
  govern future joins and leave existing memberships and content in place.
- Preview and acceptance check current account eligibility and community policy.
  Acceptance repeats the checks inside the membership and redemption transaction.
  A recipient-bound invitation always requires the matching verified address.
- Active memberships and accounts determine member access, including Meetup
  organizers, replies, and direct-message alerts. Staged and suspended accounts
  remain blocked. Signing out retires the session's notification device.
- Platform responses omit the internal placeholder address. Community payloads
  use the member's identity in that community.

### Slice 7 · Unbound invitation links

- **Status:** merged in #324
- **Depends on:** Slice 6
- **Parity:** J1, A1
- **Merge:** on green

Added internal unbound invitations, including admission of staged accounts
and a private label in the invitation list. Slice 1 exposes creation when the
owner allows joining without an email.

Rules:

- An owner or delegated invitation admin can generate an unbound link in an
  email-optional community. The link expires after seven days and can be used
  once.
- Creation uses a community-scoped operation ID. Store only the token hash.
  A retry identifies the same invitation. To recover a lost link, revoke it
  and generate another with a fresh operation ID.
- Show the optional recipient label only to the issuing community's active
  invitation admins. Leave it out of previews, admissions, and member data.
- Preview and acceptance use the current joining policy. Admission consumes
  the link in the same transaction as membership creation and account
  activation, when required. Recipient-bound links still require the
  matching verified address.
