# Accounts and owner access

**Status:** active

Shared login, community identities, lifecycle defaults, retention defaults, and
support access for reports are confirmed; operational details are open. No slice
is authorized for implementation.

[Planning index](../plans.md)

## Confirmed account model

- Every member has a platform login, including members who do not create communities.
  Anyone with a platform account can create a community at launch; no separate
  creator invitation or approval is required.
- Each community has a separate membership and profile for that person. For example,
  the same person can be Bob in Community A and Chris Jones in Community B.
- Display names, profiles, roles, permissions, content, and notification preferences
  are community-specific. Communities must not see the link between identities or
  discover the person's other memberships.
- Joining each community still requires its own invitation. Signing in alone does
  not authorize community access. Check the active membership and its permissions
  for every community-scoped operation, including uploads and background work.
- Open registration is a future administrator-controlled choice per community;
  initial membership remains invite-only. See [product scope](product-scope.md).
- Creating a community establishes an owner membership. The platform dashboard can
  offer “Enter community” using the same login and current membership authorization;
  separate owner credentials are not required.
- Credentials and recovery belong to the platform account. Invitation acceptance
  must verify the intended recipient; never link accounts merely from unverified
  email input. Recovery and invitation responses must not reveal other memberships.
- Community administration and platform administration remain separate. A community
  administrator manages only their community. Shared login grants platform staff
  no automatic access to private community content.

## Profile setup when joining another community

Agreed direction for a future onboarding improvement.

- Keep a display name as the only required profile field when joining. Members
  can start fresh and add optional details later.
- Offer **Copy from another community** as a secondary action when the signed-in
  member has an existing profile they can access. Let them select their own
  profile and review, edit, or remove the copied values before saving.
- Copy only the display name and, where supported, the profile photo and bio.
  Keep custom answers, Profile Dates, and sharing preferences specific to the
  community. Apply the destination community's defaults to the new profile.
- Save the confirmed fields as an independent profile with no visible source or
  source membership. Only the member can see the source in the picker. Later
  edits apply to the profile being edited.
- Verify that a member can start fresh or copy and edit their own profile, that
  another member's profile cannot be used as a source, and that private fields
  and source membership stay out of the destination profile.

## Confirmed lifecycle defaults

- Leaving a community immediately revokes access to that community without affecting
  other memberships. Existing conversations remain intact; profile removal and
  attribution after leaving are separate decisions, not implied account deletion.
- Deleting the platform account removes access everywhere and deletes personal
  profile data. Explain retained content before confirmation. Keep shared
  conversations readable, replace the deleted person's attribution with “Deleted
  member,” and remove profile links. This does not mean post bodies are anonymous.
- Ownership transfer requires the recipient to accept before the current owner
  steps down. The last owner must transfer ownership or close the community before
  leaving or deleting their platform account.
- Community suspension blocks access only to that community. Platform suspension
  blocks the shared login and access everywhere. Neither automatically deletes data.

## Confirmed retention and lifecycle decisions

Confirmed on Dec 11, 2026.

- **Leaving a community.** Posts keep the display name the person posted under.
  Their profile and profile links are removed. Account deletion still replaces
  the name with “Deleted member.”
- **Backups.** Keep database backups for 30 days, then delete them. Removed
  content, deleted profiles, and expired report evidence can remain in a backup
  for up to that long. After any restore, reapply deletions and expiries made
  since the backup before the app serves requests.
- **Community closure.** When the last owner closes a community, tell its
  members. The community becomes read-only for 30 days, and an owner can reopen
  it during that time. After 30 days its data is deleted from active storage and
  ages out of backups within the following 30 days.
- **Ownership transfer.** After the recipient accepts, the previous owner
  becomes a regular member and can then leave. See
  [Community Admin Slice 4](community-admin.md#slice-4--ownership-transfer).

## Confirmed support access for reports

Confirmed on Dec 11, 2026. Platform staff review a member's report only when it
concerns the community's only owner, because nobody else in that community can
review it. Staff see that report alone: the reported message version, the
reporter's community identity, the reason, and the community name. They cannot
browse the community or read anything else in it. They can resolve the report
and can act only through community or platform suspension. Evidence expires
after 30 days. Each staff access is logged. This is the only approved support
power over community content. See
[Community Chat Slice 4](community-chat.md#slice-4--member-reporting).

Direct messages follow the lifecycle defaults above. Leaving or suspension ends
access, and the other participant keeps the history. After account deletion the
other participant keeps the conversation with “Deleted member” attribution. See
[Community Chat Slice 5](community-chat.md#slice-5--community-local-direct-messages).

## Terms, privacy, and account deletion

Proposed on Dec 12, 2026. None of these slices is authorized for
implementation.

The user confirmed these in the
[parity decisions](virtue-crew-parity.md#confirmed-decisions) 26, 28, and 44.
Reference: Virtue Crew's [`client/src/terms-of-service.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/terms-of-service.tsx),
[`client/src/privacy-policy.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/privacy-policy.tsx),
[`server/src/terms-version.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/terms-version.ts), and
`DELETE me` in [`server/src/members.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts) at
`129cfe1`, inspected and not run. Each slice is its own PR.

### Slice 1 · Terms, privacy, and deletion pages

- **Status:** in progress
- **Merge:** after testing
- **Parity:** L2

Picked for a build by Build: Deployment on Dec 19, 2026, as a prerequisite of
[deployment/6](deployment.md#slice-6-prod-live-on-folksteadapp) (its decision 17).
The owner confirmed the pick through the Emotiona build thread, their single
point of contact for this build.

The owner approved the [wording](mockups/accounts-legal-wording.md) on Dec 19,
2026, clearing this slice's gate. Folkstead is for adults only: sign-up asks
people to confirm they are 18 or older, and this slice adds that confirmation.
The contact address is privacy@folkstead.app. The owner chose to launch without
the legal review decision 44 asks for and accepts that risk. Until Slice 3
ships, the deletion page asks people to email privacy@folkstead.app.

On Dec 19, 2026 the owner deferred the operator's legal name, the governing
law and the effective date, since Folkstead has no real users yet. Until they
are set, each legal page opens with a short notice that it is a draft for an
early development preview, and names the operator neutrally, without
placeholders or invented values. Filling them in and settling the decision 44
legal review must happen before inviting real users
([#411](https://github.com/folkstead/folkstead/issues/411)).

**Outcome** Anyone, signed in or not, can read Folkstead's Terms, its Privacy
Policy, and how to delete an account.

- Three public pages, linked from the sign-in pages, the account menu, and
  the app store listing.
- The wording is drafted from Virtue Crew's text and rewritten for a platform
  with many communities, for the user's review (decision 44). Nothing is
  published before the user approves it, and legal text still needs proper
  legal review.
- The Privacy Policy must describe what this plan and the others actually do:
  what owners and admins can see, the 30-day report evidence, the 30-day
  backups, the 90-day activity log, photos, and notifications.
- [Member since](profile-fields.md#slice-e-show-member-since-on-the-bio)
  shows active members the month and year someone joined their community by
  default. Members can hide it from everyone on that bio in Edit Profile →
  Privacy, separately for each community.
- When Last active ships on the bio, cover the opt-in activity ranges and
  the separate date available in Member Access.

**Verify** The pages load signed out, at phone width, and from the native app.

The wording is its own review before this slice is built.

### Slice 2 · Accepting the terms

- **Status:** in progress
- **Merge:** after testing
- **Depends on:** Slice 1

Picked for a build by Build: Deployment on Dec 19, 2026, as a prerequisite of
[deployment/6](deployment.md#slice-6-prod-live-on-folksteadapp) (its decision 17).
The owner confirmed the pick through the Emotiona build thread, their single
point of contact for this build.
- **Parity:** A6

**Outcome** Everyone accepts the Terms and Privacy Policy once, and again when
they change.

- The terms have a version. A new account accepts it at sign-up. Folkstead
  records the version and the time.
- When the version changes, each person sees the new terms after signing in
  and before anything else, with a summary of what changed.
- A person who does not accept is signed out. Their account stays, and they
  can accept later or delete it. The one exception is a migrated member's
  first sign-in, where declining deletes the migrated account (decision 26).
- Community guidelines are still accepted on joining each community, as today.
- The check is made on the server for every request, not only on the page.

**Verify** Sign-up, a version change with an open session, declining, an API
call that skips the page, and the native app.

### Slice 3 · Delete my account

- **Status:** in progress
- **Merge:** after testing
- **Depends on:** Slice 1 for the public instructions

Picked for a build by Build: Deployment on Dec 19, 2026, as a prerequisite of
[deployment/6](deployment.md#slice-6-prod-live-on-folksteadapp) (its decision 17).
The owner confirmed the pick through the Emotiona build thread, their single
point of contact for this build.
- **Parity:** A7

**Outcome** A person deletes their own Folkstead account from the account
menu, following the [lifecycle defaults](#confirmed-lifecycle-defaults).

- It asks for fresh proof: the password, a passkey, or Google, whichever the
  account has.
- Before confirming, it says what is deleted and what stays: profiles,
  photos, settings, and sign-in details are deleted; posts in shared
  conversations stay readable as "Deleted member"; direct messages stay for
  the other person.
- The only owner of a community must transfer it or close it first.
- It ends every session, removes device registrations for notifications, and
  cancels scheduled work for that person.
- Deletions are reapplied after any restore from backup.

**Verify** Each kind of proof; the last-owner block; every community's data
for that person; sessions ended on other devices; and a restore that does not
bring the account back.

### Slice 4 · Guided Setup Wizard and Admin Re-Prompt

- **Status:** merged in #379
- **Depends on:** community-admin/14, notifications/5
- **Merge:** on green
- **Parity:** J3

New accounts start at **Account Setup** and new members at **Community Setup**.
Both are resumable checklists that link to the existing settings pages, read
what is already saved, and store only skipped steps and completion. A new
member's unfinished account steps join the community's list. Fields marked
required later do not reopen finished setup, and the migration marked existing
accounts and memberships as set up.

While setup is open, Home shows one card in place of the required-profile card,
the usual-times reminder, and the notification prompt, and does not claim the
weekly prompt. An admin who may send reminders can ask one active member to
repeat setup in that community. The request clears when the member finishes or
dismisses it, or is suspended or removed.

Adapted from Virtue Crew's [`client/src/setup.tsx`](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/client/src/setup.tsx)
and its admin re-prompt in [`client/src/admin.tsx`](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/client/src/admin.tsx#L1391-L1405)
(decision 54). Folkstead uses a checklist instead of a linear wizard and keeps
setup separate for each community.

## Details still to design

Define handling of personal information within retained posts and attachments,
deletion requests, and how deletions are reapplied after a restore. Also specify
credential recovery, session revocation mechanics, and any platform support power
beyond the report review above. Resolve these details before implementing the
affected flows. No unrestricted support access is approved by this plan. The
confirmed durations are the 30-day report evidence window, the 30-day backup
lifetime, and the 30-day read-only period after closure. Flows that end or
pause access, including leaving a community and platform suspension, must withdraw
Profile Dates shared with that membership through
[Selected Members](community-admin.md#slice-8--share-with-selected-members).

## Superseded decision

The earlier requirement for separate member credentials/accounts in each community,
and the exclusion of a shared platform identity, are superseded by the user's
explicit approval of platform login for every member. Independent community
profiles and authorization boundaries remain required. This design approval does
not authorize application implementation.
