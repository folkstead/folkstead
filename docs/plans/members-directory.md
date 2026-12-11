# Members directory

Status: Initial slice merged in PR #9.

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

## Open questions

These are product decisions, not polish. They are not decided or implemented.

- Role on the Members directory. Your Communities shows a member their own
  "Owner" role on a community card. Whether the directory should show each
  member's role to other members is open.
- Unique display names within a community. Two members can choose the same
  name today, and the member picker offers a profile link to tell them apart.
  Whether to require unique names is open.
