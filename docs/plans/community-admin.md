# Community Admin

**Status**

Slice 1 was tested and merged in PR #12 at `863e6c9`. Slice 2 merged in PR #21
at `a4862fe`. Slice 3 is implemented, pending review. Slices 4–9 are proposed.

The owner-only Admin landing page groups settings for the selected community.
Follow the [UI style guide](../ui-style-guide.md) for section names.

Start a separate implementation thread for each proposed slice. Use its heading,
prerequisites, and verification criteria as the handoff. Each slice can be
reviewed and tested on its own once its prerequisites are in place.

## Roadmap

The slices below keep their original numbers so plans and handoffs can link to
them. Use each slice’s prerequisites to determine when it can start.

| Area | Slices | Dependencies |
| --- | --- | --- |
| Member Access and Ownership | [2. Suspend and Restore Member Access](#slice-2--suspend-and-restore-member-access), [4. Ownership Transfer](#slice-4--ownership-transfer) | Start with member access. Ownership transfer has its own lifecycle design. |
| Profile Field Privacy | [3. Private Only Profile Dates](#slice-3--private-only-profile-dates), [7. Per-Field Sharing Controls](#slice-7--per-field-sharing-controls), [8. Share With Selected Members](#slice-8--share-with-selected-members), [9. Community-Visible Fields](#slice-9--community-visible-fields) | Slice 3 sets the community-wide limit for Slice 7. Slices 8 and 9 build on Slice 7. Slice 9 also needs an eligible field. |
| Appearance | [5. Personal Dark Mode](#slice-5--personal-dark-mode), [6. Community Dark Themes and Preview](#slice-6--community-dark-themes-and-preview) | Personal Dark Mode can start independently of the access and privacy work. Community Dark Themes builds on it. |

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

**Status** Merged in PR #21.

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

Suspension preserves the affected member's Profile Dates sharing choices. The
suspended member loses community access and their shared profile is hidden.
Restoring that same membership makes the member's existing sharing choices
effective again without requiring them to repeat their privacy setup, provided
the community’s Profile Dates settings still allow those choices.
This preserves consent the member already gave; it does not grant a new audience
or change the Profile Dates API contract.

Verify that suspension blocks direct links and writes in the affected community,
leaves another community available to the same account, and that restoration
reuses the same profile with the member's saved sharing choices intact.

## Slice 3 · Private Only Profile Dates

**Status** Implemented, pending review.

**Prerequisites** Existing [Profile Dates](profile-fields.md) settings and
member consent.

Offer **Off**, **Private Only**, and **Member-Controlled Sharing** in **Profile
Fields**. In **Private Only**, members can continue editing their own dates.
Entering this mode clears existing sharing choices. Enabling sharing again
requires each member to opt in to share each date. **Privacy & Access**
summarizes the selected mode and links to the control.

Verify that existing shared dates disappear immediately in **Private Only**,
members can still edit their own dates, and sharing stays off until each member
opts in again. Check a profile with an existing share in a second community to
verify that its visibility is unchanged.

Virtue Crew’s [profile editor](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L448-L463)
pairs a member’s date with an explicit visibility choice and handles celebration
consent separately. Its [Admin member actions](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/admin.tsx#L595-L603)
offer date reminders. Folkstead keeps explicit consent for each date when sharing
is available and adds an owner policy for community-defined dates. Celebration
consent and reminders remain outside this slice.

## Slice 4 · Ownership Transfer

**Status** Proposed for the Member Access and Ownership area.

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
palette across communities. Use the existing community palettes whenever the
resolved mode is light.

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

## Slice 7 · Per-Field Sharing Controls

**Status** Proposed.

**Prerequisites** The [Profile Fields](profile-fields.md) baseline and the
community-wide policy from [Slice 3](#slice-3--private-only-profile-dates).

Add a sharing policy to each field in **Admin → Profile Fields**. Owners
choose which audiences a field offers. Members choose the audience for their
own value from the options the field allows.

| Field policy | Audience choices for the member |
| --- | --- |
| Private Only | **Only Me** |
| Member Chooses | **Only Me** or **Community Members**. Every new value starts at **Only Me**. |

**Community Members** means active members of that community. Owners see
shared profile values under the same rules as other members. The admin editor
shows the field policy without revealing member values.

Keep **Member Chooses** for existing fields so this slice preserves existing
choices. The community-wide setting limits every field. **Off** keeps Profile
Dates unavailable, and **Private Only** limits every date to **Only Me**.
When a new restriction takes effect, hide affected shares and clear the
disallowed choices in the same operation. Loosening a policy requires fresh
member consent before any value becomes more widely visible. Sharing a date
does not grant consent to reminders, celebrations, or announcements.

Verify that different fields in one community can offer different options,
stale edits cannot bypass a restriction, and tightening then loosening a
policy never republishes affected values. Cover owner access, unrelated
accounts, and independent policies in a second community.

## Slice 8 · Share With Selected Members

**Status** Proposed after Slice 7.

**Prerequisites** Per-field sharing policies and the [member directory](members-directory.md).

Let an owner enable **Selected Members** for a field. The person entering
the value picks the recipients from the active members of that same community.
**Only Me** remains available. **Community Members** is available when the
field permits it. A community-wide **Private Only** setting still applies.

Recipients should be visible to the person who shared the value, who can
remove them at any time. Keep the recipient list private to the member who
shared the value. Use community membership identities and limit each grant to
that field. A profile link confers no access by itself. A removed recipient
loses access immediately. A recipient who leaves or loses access must be
selected again after returning.

Verify that only selected, currently active members can read the value, and
that editing a recipient list takes effect on direct profile reads. Cover
inactive and cross-community identities and the loss of sharing permission.
Group-wide and role-based audiences need a separate design.

## Slice 9 · Community-Visible Fields

**Status** Proposed and conditional on an eligible field.

**Prerequisites** Per-field sharing policies and an approved, low-sensitivity
field type and use case. Profile Dates remain member-controlled or private.
Decide which community-wide privacy limits apply to the new field type before
adding it. Those limits still apply to an eligible field.

Consider **Community Visible** for a field that serves a clear purpose on
shared profiles, such as an optional volunteer-interest field. Label the
audience before a member enters or edits the value. Saving a value for
display requires clear confirmation of that audience. Members can leave an
optional field blank. Whether a field is required is a separate decision from
who may see it.

Offer this policy only when creating an eligible field. Existing private
fields and stored values retain their previous visibility. Verify that eligible
fields show the audience before save, reopening a draft requires explicit
confirmation before publication, and settings and profile requests protect
unshared values from other members, owners, and outsiders.
