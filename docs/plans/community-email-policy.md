# Community email requirements

Status: The user confirmed that a community can let someone join without giving
Folkstead any email address. The isolated Chromium spike verified the basic
passkey account and backup flow. The migrated SQLite probe verified interrupted
signup, single-use admission, and one initial credential per staged registration.
Production integration remains proposed.

The spike and integration findings below date from Dec 6, 2026, against the
code as of PR #3. Re-verify them against the current `master` before
implementation. Copyable invitations for verified recipients have since merged
in PR #5.

[Planning index](../plans.md) · [Accounts and owner access](accounts-and-owner-access.md) · [Copyable invitations](copyable-community-invitations.md)

## Community owner settings

- **Verified email required** is the default for new and existing communities.
  Preserve the existing invitation and verified account flow.
- **Email required, verification optional** is a proposed separate choice for an
  owner who needs an address on file. The address does not prove identity. Keep
  it private to Folkstead and exclude it from recipient matching, account linking,
  and recovery unless it is verified.
- **No email required** lets a person create a Folkstead account, accept an
  invitation, and be a full participant without entering an email. An existing
  account can accept an invitation without disclosing its address to the
  community.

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
with Node `24.19.0` and headless Chromium `158.0.8127.108` using simulated
authenticators and disposable SQLite. A member signed up without entering an
email, added a backup passkey, signed in with it from a fresh browser context,
removed the original key, and revoked the old session. The same account later
verified a real email without changing account IDs. A separate test checked
existing email signup, verification, password sign-in, and password reset.
Cancelling registration created no account or credential. Two browser contexts
competing for one test invitation context produced one account and rejected
the second attempt and subsequent replay.

Native passkey signup, sign-in, session, and backup registration options
exposed Better Auth’s generated placeholder by default. The spike hid it on
those routes using supported response hooks and verified that the session
cookie and WebAuthn challenge still worked. Production needs an explicit boundary
for all enabled auth responses and mail paths. A placeholder must never qualify
as a real address. The spike retained an internal, non-deliverable
`.placeholder.invalid` value in the auth database.

The configured relying-party ID `127.0.0.1` was rejected by the passkey client.
`localhost` worked for local HTTP while the listener was bound to loopback.
All nine checks also passed using a locally mapped HTTPS test hostname and
a self-signed certificate, including the Secure and HttpOnly cookie assertions.
Use a consistent localhost origin for passkey preview and verify the actual
production origin, relying-party configuration, and certificate before release.

Remaining integration work includes the durable registration and invitation
transaction, existing account and membership guards, a migration rehearsal on
existing data, real-device passkey behavior, and the community-level browser
journey. The spike used a separate auth server with Better Auth's SQLite
adapter and an in-memory invitation context store. Verify atomic registration
and retries using Folkstead’s Drizzle and better-sqlite3 adapter before
enabling the flow.

## Integration check

The existing invitation and authentication suites passed all 12 tests against
the merged application code. Those invitations bind to a verified email and
already write the membership and acceptance timestamp in one synchronous
SQLite transaction.

The pinned Better Auth passkey plugin can wrap registration in an asynchronous
adapter transaction. Folkstead’s Drizzle and better-sqlite3 driver rejects that
callback. A focused test verified that SQLite rolled back a write before the
first await, but the asynchronous continuation could still run and write
outside the transaction. Enabling the adapter’s transaction option is therefore
insufficient for atomic signup.

The probe used Folkstead’s database opener, migrations, invitation service,
and access guards. An injected failure in the current recipient-bound
invitation path rolled back the new membership and left the invite pending.
Two simultaneous acceptance calls then produced one membership and one rejection.

Direct passkey signup left an active account without a credential or session
when the passkey insert was interrupted. Retrying immediately still failed.
A temporary unbound-invite overlay instead reserved one inactive account per
enrollment and kept the invite pending. The same operation could retry after
the database reopened. A successful passkey assertion then activated the
account, created its membership, and redeemed the invite in one synchronous
transaction. An injected admission failure rolled back all three. Two distinct
operations competing for the same invite yielded one admission. Dropping the
registration response after the credential committed still let the same
passkey admit the same account after reopening the database.

The existing access guards still require verified email. Update account and
membership eligibility before an admitted email-free account can use Folkstead.
A follow-up Chromium probe forced two requests for the same enrollment to reach
the credential insert together. The original overlay accepted both requests
and stored both keys. With a SQLite constraint enforcing one initial credential
per staged account, one request succeeded and one key persisted. The winning key
signed in and admitted the account, and authenticated backup enrollment then
added a second key. A separate case in the same run recovered the exact account
with its committed key after a lost response and database reopen.

Carry the constraint into the production integration design. Verify it with
production migrations and guards, including a duplicate initial write that
reaches storage after activation and legitimate backup enrollment after activation.

## Authorization and policy changes

Authenticate an active platform account independently of the configured email
policy. Apply each community’s joining requirement at invitation preview and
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

## Implementation sequence

1. **Prove the account path.** Use an isolated spike to verify email-free
   credential registration, a fresh sign-in, recovery, optional verified email
   enrollment on the same account, and compatibility with existing email
   accounts. Carry forward the successful staged-registration probe and verify
   its single-initial-credential constraint in the production design. Confirm
   the locked auth plugin works on supported
   browsers and with local and production origin rules. Decide how private
   contact information is stored before accepting unverified addresses.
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
