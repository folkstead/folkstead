# Accounts and owner access

Status: Shared platform login for every member and separate community identities confirmed; lifecycle details open.

[Planning index](../plans.md)

## Confirmed account model

- Every member has a platform login, including members who do not create communities.
  Creating communities is a separate capability; its admission policy remains open.
- Each community has a separate membership and profile for that person. For example,
  the same person can be Bob in Community A and Chris Jones in Community B.
- Display names, profiles, roles, permissions, content, and notification preferences
  are community-specific. Communities must not see the link between identities or
  discover the person's other memberships.
- Joining each community still requires its own invitation. Signing in alone does
  not authorize community access. Check the active membership and its permissions
  for every community-scoped operation, including uploads and background work.
- Creating a community establishes an owner membership. The platform dashboard can
  offer “Enter community” using the same login and current membership authorization;
  separate owner credentials are not required.
- Credentials and recovery belong to the platform account. Invitation acceptance
  must verify the intended recipient; never link accounts merely from unverified
  email input. Recovery and invitation responses must not reveal other memberships.
- Community administration and platform administration remain separate. A community
  administrator manages only their community. Shared login grants platform staff
  no automatic access to private community content.

## Lifecycle details still to design

Distinguish leaving/deleting a community profile from deleting the platform account.
Specify ownership transfer, last-owner protection, community versus platform
suspension, session revocation, credential recovery, and platform support powers.
These details must be resolved before implementing the affected flows.

## Superseded decision

The earlier requirement for separate member credentials/accounts in each community,
and the exclusion of a shared platform identity, are superseded by the user's
explicit approval of platform login for every member. Independent community
profiles and authorization boundaries remain required. This design approval does
not authorize application implementation.
