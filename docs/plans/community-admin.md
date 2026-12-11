# Community Admin

**Status**

Slice 1 was tested and merged in PR #12 at `863e6c9`. Slices 2–4 are
proposed in the order below. Slices 5–6 are Appearance follow-ups that can
start after Slice 1.

The owner-only Admin landing page groups settings for the selected community.
Follow the [UI style guide](../ui-style-guide.md) for section names.

Start a separate implementation thread for each proposed slice. Use its heading,
prerequisites, and verification criteria as the handoff. Each slice can be
reviewed and tested on its own.

## Slice 1 · Admin Settings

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

### Acceptance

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

## Slice 2 · Suspend and Restore Member Access

**Status** Proposed and next in sequence.

**Prerequisites** The Admin baseline, the [member directory](members-directory.md),
and the sharing decision below.

Add an owner-only membership list in **Members & Invitations** with **Active**
and **Suspended** views. Show the community display name, role, and access status.
An active owner can suspend or restore an ordinary member of that community.
Confirm the affected person and community before suspending access. Owner
memberships are handled through the separate ownership flow.

Suspension immediately blocks community access, hides the member from the
directory, and makes their shared profile unavailable. Their platform login,
other community memberships, existing posts, and saved profile values are
preserved. Restore the same membership and continue to enforce platform account
and email verification requirements. Invitations cannot bypass suspension.

The proposed consent rule is to clear the affected member's Profile Dates
sharing when suspending access. Members can share those dates again after
restoration. Confirm this rule before implementation.

Verify that suspension blocks direct links and writes in the affected community,
leaves another community available to the same account, and that restoration
reuses the same profile without republishing previously shared dates.

## Slice 3 · Private Only Profile Dates

**Status** Proposed after Slice 2.

**Prerequisites** Existing [Profile Dates](profile-fields.md) settings and
member consent.

Offer **Off**, **Private Only**, and **Member-Controlled Sharing** in **Profile
Fields**. In **Private Only**, members can continue editing their own dates.
Entering this mode clears existing sharing choices. Enabling sharing again
requires each member to opt in to share each date. **Privacy & Access**
summarizes the selected mode and links to the control.

Verify that existing shared dates disappear immediately in **Private Only**,
members can still edit their own dates, and sharing stays off until each member
opts in again. Changes apply only to the selected community.

## Slice 4 · Ownership Transfer

**Status** Proposed after Slice 3.

**Prerequisites** The [account lifecycle rules](accounts-and-owner-access.md)
and an agreed transfer acceptance flow.

Design a community-scoped transfer in which the recipient explicitly accepts
before the current owner steps down. Keep at least one active owner throughout.
Follow the [account and ownership boundaries](accounts-and-owner-access.md).
Decide retention and attribution before designing permanent removal or
community closure.

Verify that only the intended active recipient can accept, the current owner
retains access while a transfer is pending, and the community always retains an
active owner. Ownership changes apply only to that community.

## Slice 5 · Personal Dark Mode

**Status** Proposed and independent of Slices 2–4.

**Prerequisites** The shared application theme tokens and an approved dark
baseline for shared controls.

Give viewers a **System**, **Light**, or **Dark** setting in the account menu.
Use **System** by default and follow device setting changes while it is selected.
Persist an explicit choice in the current browser, apply it before first paint,
and fall back to **System** when storage is unavailable. Apply the mode to the
platform shell, signed-out screens, and community pages. Ship a shared dark
palette across communities. Use the existing community palettes whenever the resolved mode is light.

Verify readable text, links, status indicators, and visible keyboard focus in
both modes. Check forms, dialogs, notices, native controls, and logos. Exercise
reloads, sign-out, system setting changes, and switching communities. Changing
the display mode leaves saved community palettes intact.

## Slice 6 · Community Dark Themes and Preview

**Status** Proposed after Slice 5.

**Prerequisites** Personal Dark Mode and design approval for the dark Grove,
Clay, and Ink variants.

Extend the community palettes with a dark variant for each. Apply the selected
community palette in the viewer's mode. In **Admin → Appearance**, let owners
preview the chosen palette in **Light** and **Dark** before saving the palette.

Verify contrast and keyboard focus across all six combinations. The preview
leaves the surrounding page and the viewer's preference in their current mode.
After saving, another viewer of the same community sees the new palette in
their own mode, and other communities retain their selected palettes.
