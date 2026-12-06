# Accounts and owner access

Status: Account boundaries confirmed; creator-to-owner access proposal pending approval.

[Planning index](../plans.md)

## Account scopes

- A platform creator signs in to create and manage communities, eventually more
  than one. Creating a community establishes an owner membership.
- Member accounts belong to one community. Joining two communities means two
  independent member accounts, even when the same email address is used.
- Profiles, roles, permissions, messages, notification preferences, and account
  deletion are independent per community. Membership elsewhere must not leak.
- Invitations, authentication, password resets, and administrator actions must be
  community-scoped. A community administrator manages only that community.
- The link between platform creator login and owner membership is unresolved.
  A global member identity plus memberships is not an acceptable silent substitute.
- Platform administration is separate. Support access and powers must be designed
  explicitly, not inherited as unrestricted community access.

## Next decision: creator access to the owner account

Recommendation, pending approval: create a real community-scoped owner member
when creating the community, with a private explicit link from its creator account.
The creator dashboard can offer “Enter community,” issuing a session for that
specific member after checking the current link and membership permissions.

This avoids requiring another password for each community the creator owns while
preserving independent profiles, permissions, and sessions. It does not link
ordinary members by email, expose a cross-community member directory, or give
platform staff access. A platform login alone is not authorization to arbitrary
community content. The link is a privileged authentication path and needs its
own revocation, recovery, and audit rules.

Alternative: require separate community credentials for the owner too. This gives
the simplest conceptual separation but adds setup and recovery friction for every
community owned. A global member account is excluded by the confirmed model.

Pending question: should creators enter their community-scoped owner accounts
through their platform login, or maintain separate owner credentials?
An answer selects the design, not permission to implement the application.
Follow-up design must cover owner transfer/deletion, creator deletion, suspension,
session revocation, recovery, and whether standalone owner credentials are needed.
