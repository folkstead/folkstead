# Accounts and owner access

Status: Shared login, community identities, lifecycle defaults, retention defaults, and support access for reports confirmed; operational details open.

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

Status: Agreed direction for a future onboarding improvement.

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
