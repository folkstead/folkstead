# Members directory

Status: Initial slice merged in PR #9. Owner labels and unique display names
were decided and authorized on Dec 11, 2026 and are not yet implemented.

**Members** in community navigation lists active members alphabetically by their
display names in that community. The list includes a count and labels the viewer
**You**. A member’s name opens their [shared profile](profile-fields.md#member-profiles),
which links back to Members.

The directory requires active membership in the community on every request. Its
entries contain only the community membership ID and display name, and include
only active memberships with active, verified accounts. Shared Profile Dates
remain visible on the profile according to each member’s sharing choices.

The directory and profile navigation follow the [Virtue Crew directory flow](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L491).
Contact details, call availability, and reminders are outside this slice.

Verify directory and profile navigation, community-specific names for members of
multiple communities, and server-side access for members and nonmembers.

The directory is one divided list with a round initial avatar for each member.
Its entries still contain only the membership ID and display name. The same
endpoint supplies the member picker for
[Selected Members](community-admin.md#slice-8--share-with-selected-members);
showing roles in the directory needs its own decision.

## Confirmed decisions

Decided and authorized for implementation on Dec 11, 2026. Neither is
implemented yet.

- **Owner label.** The directory shows an **Owner** label beside each current
  owner, so members know who to ask for help and who reviews reports. It shows
  no other role or status. The label follows the current role, and it is scoped
  to this community.
- **Unique display names.** A new or changed display name must differ from the
  names of the community's other active members, ignoring case and surrounding
  spaces. Enforce this on the server when joining and when editing a profile,
  with an inline error that keeps the entered value. Existing duplicates stay
  until one of those members edits their name. Uniqueness applies within one
  community only and must not reveal names used in another.
