# Members directory

Status: Initial slice implemented, pending review.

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
