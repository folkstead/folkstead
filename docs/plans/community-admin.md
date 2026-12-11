# Community Admin

**Status**

Slice 1 was tested and merged in PR #12 at `863e6c9`. Slice 2 merged in PR #21
at `a4862fe`. Slice 7 merged in PR #26 and supersedes Slice 3. Slice 5 is
implemented, pending review. Slices 4, 6, and 8–9 are proposed.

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
| Profile Field Privacy | [7. Per-Field Sharing Controls](#slice-7--per-field-sharing-controls), [8. Share With Selected Members](#slice-8--share-with-selected-members), [9. Community-Visible Fields](#slice-9--community-visible-fields) | Start with Slice 7. Slices 8 and 9 build on it. Slice 9 also needs an eligible field. |
| Appearance | [5. Personal Dark Mode](#slice-5--personal-dark-mode), [6. Community Dark Themes and Preview](#slice-6--community-dark-themes-and-preview) | Personal Dark Mode can start independently of the access and privacy work. Community Dark Themes builds on it. |

## Slice 1 · Admin Settings

| Section | First iteration |
| --- | --- |
| Community Details | Edit name, purpose, and guidelines while keeping the existing community URL. Allow separate replacement of the community logo using the existing upload rules. |
| Appearance | Preview Grove, Clay, or Ink and explicitly save the selected theme for this community. |
| Privacy & Access | Explain invitation-only joining, what verified invitees can see, which content requires membership, and how Profile Dates sharing works. Link to the relevant owner controls. |
| Members & Invitations | Bring the existing invitation controls into Admin and link to the [member directory](members-directory.md). Keep the existing invitation URL and legacy redirects working; do not add a standalone navigation shortcut. |
| Profile Fields | Keep the existing Profile Dates configuration and layout editor. |

Save Community Details and Appearance separately. Initialize both from saved
settings, preserve drafts on failed saves, and guard against stale writes.
Authorize administration against active owner membership in that community.

[Profile Dates](profile-fields.md) are private by default. Each member chooses
which eligible dates to share with members of that community. The privacy
summary points owners to the [individual field policies](#slice-7--per-field-sharing-controls).

### Acceptance

- The saved theme survives reload and applies to the selected community. A
  preview before saving affects only the sample.
- Editing community details preserves existing links. A stale form keeps its
  draft when a newer save wins.
- A logo replacement checks that the saved logo still matches the one the
  owner saw when choosing the replacement.
- Retrying the original community creation request still resolves to the same
  community after an owner edits its settings.
- An owner can use the invitation actions from Admin > Members & Invitations.
  The existing invitation URL and legacy redirects remain usable, and direct
  Admin links require active owner access even after sign-in.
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
effective again if the affected fields still allow them.
This preserves consent the member already gave; it does not grant a new audience
or change the Profile Dates API contract.

Verify that suspension blocks direct links and writes in the affected community,
leaves another community available to the same account, and that restoration
reuses the same profile with the member's saved sharing choices intact.

## Slice 3 · Private Only Profile Dates

**Status** Superseded by [Slice 7](#slice-7--per-field-sharing-controls).

The original proposal applied one privacy mode to every date field in a
community. The approved replacement uses each field’s own sharing policy and
retires the original Profile Dates enable switch.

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

**Status** Implemented, pending review. The proposed dark palette is part of
that review.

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

**Reference and implementation** Virtue Crew is dark-only: its
[base styles](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/styles.css#L5-L11)
set `color-scheme: dark` with no viewer setting, so there is no mode switch to
carry forward. Folkstead keeps its light palettes and adds a viewer choice. A
**Display mode** select in the header offers System, Light, and Dark on
signed-in and signed-out pages. The choice is stored per browser under
`folkstead.display-mode`. A small script in `index.html` applies it before
first paint, and `display-mode.ts` follows device changes and changes made in
other tabs. In dark mode, one shared palette replaces the base and community
tokens. Saved community palettes are untouched and return in light mode. The
`display-mode` browser journeys cover System tracking, persistence before the
app loads, fallback when storage is blocked, sign-out, and readable contrast
and focus for both modes.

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

**Status** Implemented, pending review in PR #26.

**Prerequisites** The [Profile Fields](profile-fields.md) baseline.

Add a sharing policy to each field in **Admin → Profile Fields**. Owners
choose which audiences a field offers. Members choose the audience for their
own value from the options the field allows.

| Field policy | Audience choices for the member |
| --- | --- |
| Only Me | **Only Me** |
| Only Me or Community Members | **Only Me** or **Community Members**. Every new or edited value starts at **Only Me**. |

**Community Members** means signed-in, active members of that community. Owners see
shared profile values under the same rules as other members. The admin editor
shows the field policy without revealing member values.

Retire the community-wide Profile Dates switch. Owners archive and restore
individual fields. Existing enabled communities keep their fields, values, and
sharing choices. Previously disabled communities start with those fields archived
and their dates private. Owners can restore needed fields individually, and
members can view or delete their own archived values.

When an owner restricts an individual field, hide its shared values and clear
its saved sharing choices in the same transaction. Members can still edit their
own values in that field. Loosening its policy requires a fresh opt-in. Sharing
a date leaves reminder, celebration, and announcement consent separate.

Virtue Crew’s [per-contact audience control and visibility preview](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L513-L546)
show a separate audience for each value. Folkstead applies that pattern to
community-defined date fields. Recipient selection follows in Slice 8.

Verify that different fields in one community can offer different options,
stale edits cannot bypass a restriction, and tightening then loosening a
policy never republishes affected values. Cover owner access, unrelated
accounts, and independent policies in a second community. Verify legacy
disabled dates stay archived and private until individually restored and shared.

## Slice 8 · Share With Selected Members

**Status** Proposed after Slice 7.

**Prerequisites** Per-field sharing policies and the [member directory](members-directory.md).

Let an owner enable **Selected Members** for a field. The person entering
the value picks the recipients from the active members of that same community.
**Only Me** remains available. **Community Members** is available when the
field permits it.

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
