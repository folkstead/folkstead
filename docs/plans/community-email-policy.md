# Community email requirements

Status: The user confirmed that a community can let someone join without giving
Folkstead any email address. The isolated Chromium spike verified the basic
passkey account and backup flow. The migrated SQLite probe verified interrupted
signup, single-use admission, and one initial credential per staged registration.
Both were re-verified against current `master` on Dec 11, 2026; one finding
changed and new gaps were found (see below). Production integration remains
proposed, awaiting authorization.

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

## Implementation sequence

1. **Prove the account path.** The isolated spike was re-verified on Dec 11,
   2026 (see above). Before building on it, decide the verified-email step
   (a Folkstead-owned step or the two-mail path) and the staged-account state.
   Then prove it with production migrations and the Drizzle adapter: the
   staged-registration overlay, the single-initial-credential constraint with
   the late-duplicate check, the placeholder boundary for every enabled
   response and mail path, and `localhost` plus the production and native
   origins. Test passkeys on a real Android device or confirm the WebView
   cannot register them.
2. **Apply the policy.** Add the owner setting and community authorization
   checks with a migration that preserves all existing accounts, invitations,
   and memberships. Cover owner permissions, policy changes, platform
   suspension, community isolation, and Meetups visibility. Keep private login
   identifiers out of community projections.
3. **Extend copyable invitations.** Build on the verified-recipient links merged
   in PR #5. Support unbound, expiring, single-use links
   where the owner’s policy allows them. Bind retries to a community-scoped
   creation operation so a lost response cannot mint two links for one action.
   Keep only the token hash and let the owner revoke and regenerate a lost link.
   Keep recipient-bound email delivery and recovery behavior.
4. **Verify the two paths.** In an isolated local preview, join an email-optional
   community with a brand-new account and no email, sign out, sign in, and
   participate in a Meetup. Use that account to attempt a verified-email join,
   then verify an address and accept a matching invitation using the same
   account. Check distinct community identities, forwarding and replay,
   recovery, and concurrent acceptance. Run lint, strict type checking, API
   and web tests, builds, and the browser journeys before required CI.
