# Community Admin

**Status:** First iteration implemented, pending hands-on testing and merge approval. Later settings remain proposals.

The owner-only Admin landing page groups settings for the selected community.
Follow the [UI style guide](../ui-style-guide.md) for section names.

| Section | First iteration |
| --- | --- |
| Community Details | Edit name, purpose, and guidelines while keeping the existing community URL. Allow separate replacement of the community logo using the existing upload rules. |
| Appearance | Preview Grove, Clay, or Ink and explicitly save the selected theme for this community. |
| Privacy & Access | Explain invitation-only joining, what verified invitees can see, which content requires membership, and how Profile Dates sharing works. Link to the relevant owner controls. |
| Members & Invitations | Bring the existing invitation controls into Admin and link to the [member directory](members-directory.md). Keep the existing invitation shortcut and URL working. |
| Profile Fields | Keep the existing Profile Dates configuration and layout editor. |

Save Community Details and Appearance separately. Initialize both from saved
settings, preserve drafts on failed saves, and guard against stale writes.
Authorize administration against active owner membership in that community.

[Profile Dates](profile-fields.md) are private by default. Each member chooses
which dates to share with members of that community. Disabling the feature
hides affected dates and resets sharing. Turning it on again requires fresh
member consent before a date is visible to others. The privacy summary points
owners to the existing control.

## Acceptance

- The saved theme survives reload and applies to the selected community. A
  preview before saving affects only the sample.
- Editing community details preserves existing links. A stale form keeps its
  draft when a newer save wins.
- A logo replacement checks that the saved logo still matches the one the
  owner saw when choosing the replacement.
- Retrying the original community creation request still resolves to the same
  community after an owner edits its settings.
- An owner can use the existing invitation actions from Admin or the existing
  shortcut. Direct Admin links require active owner access even after sign-in.
- If an owner changes the guidelines during an invitation signup, the recipient
  sees the updated guidelines and confirms them before joining. The invitation
  stays usable and the display name draft is preserved.
- An owner of a second community sees only that community's settings. Members
  without owner access and users outside the community cannot change them.

## Future Iterations

- Consider an option that keeps Profile Dates available for personal use while
  disabling sharing. Design the effects on existing shares and consent before
  implementing it.
- Define member management and moderation permissions before adding actions.
  Follow the [account and ownership boundaries](accounts-and-owner-access.md).
