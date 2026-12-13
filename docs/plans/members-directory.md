# Members directory

**Status:** complete

The initial slice shipped in #9; owner labels and unique display names shipped
in #66.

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

Decided on Dec 11, 2026 and implemented.

- **Owner label.** The directory shows an **Owner** label beside each current
  owner, so members know who to ask for help and who reviews reports. It shows
  no other role or status. The label follows the current role, and it is scoped
  to this community.
- **Unique display names.** A new or changed display name must differ from the
  names of the community's other active members, ignoring case and surrounding
  spaces. The server enforces this when someone joins, with an inline error
  that keeps the entered value. Folkstead has no way to change a display name
  yet. When one is added, it must use the same check, which already allows a
  member to keep their current name. Existing duplicates stay
  until one of those members edits their name. Uniqueness applies within one
  community only and must not reveal names used in another.

Names are compared after trimming, collapsing runs of spaces, Unicode
compatibility folding, and lowercasing, inside the transaction that creates the
membership. Only active members block a name, so a suspended member's name can
be taken, and restoring that member is not blocked. There is no database
constraint, because existing duplicates must keep working.

Virtue Crew at `59f08a4f1139973cdc8a1db63acb170598594282` rejects a display
name that another member already uses. Folkstead differs by checking within one
community, by counting only active members, by leaving existing duplicates
alone, and by returning a field error on the name.
[Display name check](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/display-names.ts#L4-L16)

Verify at phone width: the Members list shows **Owner** beside the owner
without the row overflowing. Join with another member's name in a different
case and confirm the error appears on the name field with the typed value kept.
