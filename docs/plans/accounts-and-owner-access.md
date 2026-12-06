# Accounts and owner access

Status: Shared login, community identities, and lifecycle defaults confirmed; retention and operational details open.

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

## Details still to design

Define handling of personal information within retained posts and attachments,
deletion requests, backup retention and deletion after restore, and profile removal
or attribution when someone only leaves a community. Also specify community closure,
credential recovery, session revocation mechanics, and platform support powers.
Resolve these details before implementing the affected flows; no retention duration
or unrestricted support access is approved by the defaults above.

## Superseded decision

The earlier requirement for separate member credentials/accounts in each community,
and the exclusion of a shared platform identity, are superseded by the user's
explicit approval of platform login for every member. Independent community
profiles and authorization boundaries remain required. This design approval does
not authorize application implementation.
