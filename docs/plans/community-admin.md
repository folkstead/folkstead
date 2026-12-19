# Community Admin

**Status:** active

Slices 1 to 3 and 5 to 9 have shipped or been superseded. The design for Slice 4
was confirmed on Dec 11, 2026, and Slice 4 is paused. Slices 10 to 15, the admin
role and admin tools carried from Virtue Crew, were proposed on Dec 12, 2026 and
are not authorized.

The owner-only Admin landing page groups settings for the selected community.
Follow the [UI style guide](../ui-style-guide.md) for section names.

Start a separate implementation thread for each proposed slice. Use its heading,
status line, and verification criteria as the handoff. Each slice can be
reviewed and tested on its own once the slices in its `Depends on:` field are
in place.

## Roadmap

The slices below keep their original numbers so plans and handoffs can link to
them. Use each slice's `Depends on:` field to determine when it can start.
Personal Dark Mode (Slice 5) can start independently of the access and privacy
work. Profile field privacy starts with Slice 7. The admin role (Slice 10) comes
first among the admin tools.

## Slice 1 · Admin Settings

- **Status:** merged in #12

Tested before merge.

| Section | First iteration |
| --- | --- |
| Community Details | Edit name, purpose, and guidelines while keeping the existing community URL. Allow separate replacement of the community logo using the existing upload rules. |
| Appearance | Preview one of nine palettes (Grove, Clay, Ink, Tide, Plum, Berry, Ochre, Olive, Slate) and explicitly save the selected theme for this community. |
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

- **Status:** merged in #21
- **Depends on:** Slice 1, [member directory](members-directory.md), the sharing
  decision below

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
Dates that other members shared with the suspended member through
[Selected Members](#slice-8--share-with-selected-members) are withdrawn at
suspension and must be shared again after restoration.

Verify that suspension blocks direct links and writes in the affected community,
leaves another community available to the same account, and that restoration
reuses the same profile with the member's saved sharing choices intact.

## Slice 3 · Private Only Profile Dates

- **Status:** superseded by [Slice 7](#slice-7--per-field-sharing-controls)

The original proposal applied one privacy mode to every date field in a
community. The approved replacement uses each field’s own sharing policy and
retires the original Profile Dates enable switch.

## Slice 4 · Ownership Transfer

- **Status:** proposed
- **Depends on:** the [account lifecycle rules](accounts-and-owner-access.md),
  the confirmed acceptance flow below
- **Gates:** the user resuming implementation

Design confirmed on Dec 11, 2026; implementation is paused until the user
resumes it.

Design a community-scoped transfer in which the recipient explicitly accepts
before the current owner steps down. Keep at least one active owner throughout.
Follow the [account and ownership boundaries](accounts-and-owner-access.md).
Decide retention and attribution before designing permanent removal or
community closure.

Verify that only the intended active recipient can accept, the current owner
retains access while a transfer is pending, and the community always retains an
active owner. Ownership changes apply only to that community.

Confirmed on Dec 11, 2026: after the recipient accepts, the previous owner
becomes a regular member and can then leave. Attribution after leaving, backup
lifetime, and community closure are now recorded in the
[account plan](accounts-and-owner-access.md#confirmed-retention-and-lifecycle-decisions).
### Confirmed acceptance flow

Confirmed on Dec 11, 2026:

- **Who can be offered.** Only an active member of the same community. The
  owner picks the recipient from that community's members. Offers never go to
  an email address, an outside account, or a suspended member.
- **One offer at a time.** A community has at most one pending offer. Making
  a new offer requires cancelling the current one first.
- **Expiry.** An offer expires 7 days after it is created. An expired offer
  cannot be accepted, and the owner can make a new one.
- **Cancel and decline.** The owner can cancel a pending offer at any time.
  The recipient can decline it. Both end the offer immediately.
- **Automatic cancellation.** The offer is cancelled if either person leaves
  the community, or has their community or platform access suspended, before
  acceptance.
- **Access while pending.** The current owner keeps full owner access until the
  recipient accepts. The recipient gains no owner access until then.
- **Acceptance.** Acceptance makes the recipient the owner and the previous
  owner a regular member in one transaction. Acceptance re-checks inside that
  transaction that the offer is pending and unexpired and that both people are
  still active. If two acceptances race, the community still ends up with
  exactly one result.

Additional checks: a member of another community cannot see or accept the
offer; cancelled, declined, expired, and already-accepted offers are rejected;
and a pending offer does not stop the owner from administering the community.
Before implementation, preview the offer, pending, and accept/decline screens
at phone and desktop widths.

## Slice 5 · Personal Dark Mode

- **Status:** merged in #35
- **Depends on:** the shared application theme tokens, an approved dark baseline
  for shared controls

Merged with the shared dark palette.

Give viewers a **Light** or **Dark** setting. Use **Light** by default on every
device; the device color scheme does not choose the mode. Persist the choice
in the current browser, apply it before first paint, and fall back to **Light**
when storage is unavailable. Apply the mode to the
platform shell, signed-out screens, and community pages. Ship a shared dark
palette across communities. Use the existing community palettes whenever the
resolved mode is light.

Verify readable text, links, status indicators, and visible keyboard focus in
both modes. Check forms, dialogs, notices, native controls, and logos. Exercise
reloads, sign-out, device color scheme changes, and switching communities. Changing
the display mode leaves saved community palettes intact.

**Reference and implementation** Virtue Crew is dark-only: its
[base styles](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/styles.css#L5-L11)
set `color-scheme: dark` with no viewer setting, so there is no mode switch to
carry forward. Folkstead keeps its light palettes and adds a viewer choice. A
display mode icon button in the header, on signed-in and signed-out pages,
shows a moon or sun and is named for the mode it switches to ("Switch to dark
mode" or "Switch to light mode"). Until a viewer chooses, the page is Light, even
on a dark device. Choosing stores Light or Dark per browser under
`folkstead.display-mode`; browser storage, rather than the account, keeps the
choice available before sign-in and before first paint. A small script in `index.html` applies it before
first paint, and `display-mode.ts` follows changes made in other tabs. In dark mode, one shared palette replaces the base and community
tokens. Saved community palettes are untouched and return in light mode. The
`display-mode` browser journeys cover the Light default on dark devices, persistence before the
app loads, fallback when storage is blocked, sign-out, and readable contrast
and focus for both modes.
[Slice 6](#slice-6--community-dark-themes-and-preview) later replaced the
shared dark accents with a dark version of each community palette.

## Slice 6 · Community Dark Themes and Preview

- **Status:** merged in #51
- **Depends on:** Slice 5

The dark Grove, Clay, and Ink variants were design-approved with computed
contrast and in-app prototypes.

Each community palette has a light and a dark version. The viewer's display
mode chooses the version; the owner chooses the palette. In **Admin →
Appearance**, owners preview the chosen palette in **Light** and **Dark**
before saving. The preview starts in the owner's own mode, changes only the
sample, and is not saved. No API or data change: a community still stores
`grove`, `clay`, or `ink`.

| Token | Grove dark | Clay dark | Ink dark |
| --- | --- | --- | --- |
| `primary` | `#9fcca3` | `#e4a78c` | `#a8c3e4` |
| `primary-foreground` | `#132316` | `#2c150c` | `#111e30` |
| `secondary` | `#27332a` | `#382a23` | `#252f3d` |
| `ring` | `#8fc596` | `#dc9878` | `#93b4dc` |

Neutrals are shared within each mode. The platform shell and signed-out pages
use Grove in both modes, so they did not change. Dark Grove is the former
shared dark accent set.

**Implementation** `data-mode` (on the page, or on a preview) selects neutrals
and `data-theme` selects the palette; the rules live in
`libs/ui/src/tokens.css`. A preview puts both attributes on one element and
paints its own background and text color. `light-dark()` was not used: the
build lowers it to values that resolve where a token is declared, which would
not flip inside a nested preview.

**Reference** Virtue Crew at
[`59f08a4`](https://github.com/octadecimal/virtue-crew/tree/59f08a4f1139973cdc8a1db63acb170598594282)
is dark only with one fixed palette
([base styles](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/styles.css#L5-L11),
[palette](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/tailwind.config.ts#L7-L20))
and has no theme, appearance, or display-mode setting; its
[Admin sections](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/admin.tsx#L58-L67)
were checked along with `ui.tsx`, `main.tsx`, `profile.tsx`, `setup.tsx`, and
`index.html`. Carried forward: its dark recipe of near-black neutrals, a
lighter card, a light accent tint, and dark text on filled controls; and, for
Members & Invitations, a
[labelled group of pressed-state filter buttons](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/admin.tsx#L674-L677)
and [member rows with an avatar and a status pill](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/admin.tsx#L690-L703).
Different on purpose: three palettes in two versions with a viewer-chosen
mode; a segmented switch instead of a filled filter button; one action shown
in the row instead of a disclosure; confirmation in place instead of a dialog.
The palette preview has no reference equivalent.

**Verification** The `community-themes` browser journeys check text contrast
and keyboard focus in all six palette and mode combinations, on the preview
and on the saved community; that the preview leaves the page, the header
control, the stored preference, and the community frame unchanged and is not
saved; that after a save another member sees the new palette in their own
mode after reloading; and that another community and the platform shell keep
theirs. The `display-mode` journey checks that neutrals are shared and the
shell stays on Grove.

**Palette pool expanded** The pool later grew from three palettes to nine: Tide,
Plum, Berry, Ochre, Olive, and Slate join Grove, Clay, and Ink, giving eighteen
palette and mode combinations. A community stores one of the nine slugs; no
migration was needed because the column has no check constraint. The new
palettes were checked against the same contrast pairs as the originals.

| Palette | Light primary / secondary / ring | Dark primary / secondary / ring |
| --- | --- | --- |
| Tide | `#1f5a5b` / `#dcefed` / `#2c6d6e` | `#8fd0cc` / `#21332f` / `#7cc6c1` |
| Plum | `#5b3d6b` / `#efe4f3` / `#6e4b80` | `#cfaee0` / `#322839` / `#c29cd6` |
| Berry | `#7a2f4d` / `#f6e1e8` / `#8c3a5b` | `#eba5bf` / `#3a2530` / `#e292b0` |
| Ochre | `#6b4f12` / `#f5ebcf` / `#7d5d18` | `#e3c27a` / `#36301f` / `#d9b563` |
| Olive | `#4f5a1e` / `#ecefd6` / `#5f6c26` | `#c3cf8a` / `#2e3220` / `#b5c374` |
| Slate | `#45484f` / `#e7e8ea` / `#575b63` | `#c2c6cf` / `#2c2f33` / `#b1b6c1` |

`primary-foreground` is white in every light palette; dark values are Tide
`#0e2423`, Plum `#24142d`, Berry `#2e0f1c`, Ochre `#261b05`, Olive `#1c2108`,
and Slate `#1a1c21`.

The same PR applied the [visual foundation](visual-foundation.md) to the
Admin screens: the landing page lists sections as linked rows, Member Access
uses a segmented switch and member rows, and confirmations use the shared
toast.

## Slice 7 · Per-Field Sharing Controls

- **Status:** merged in #26
- **Depends on:** the [Profile Fields](profile-fields.md) baseline

Supersedes Slice 3.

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

- **Status:** merged in #52
- **Depends on:** Slice 7, [member directory](members-directory.md)

An owner can offer **Selected Members** for a field. The member entering the
value picks recipients from the active members of that community.

| Field policy | Audience choices for the member |
| --- | --- |
| Only Me | **Only Me** |
| Only Me or Selected Members | **Only Me** or **Selected Members** |
| Only Me or Community Members | **Only Me** or **Community Members** |
| Only Me, Selected Members, or Community Members | Any of the three |

Existing fields keep their policy. A field an owner adds starts with the most
open policy, **Only Me, Selected Members, or Community Members**, and the owner
can narrow it before or after adding. This only widens the choices offered;
every new or edited value still starts at **Only Me**.

### Confirmed decisions

- A selection is a set of grants, one per value and recipient, between
  memberships of the same community. The database rejects a grant that crosses
  communities or names the sharer.
- A value has one audience. With nobody selected it is **Only Me**; there is
  no saved empty selection.
- The member saves the whole list with the value. Recipient changes apply on
  Save, with a visible unsaved cue. Only the member who shared a value can see
  its recipient list. Owners, recipients, the settings page, and the directory
  cannot.
- A recipient sees the value on the sharer's profile, marked **Shared with
  selected members**, so they know not to repeat it. Recipients are not
  notified.
- A profile link confers nothing. Every read checks that the viewer and the
  sharer are active members, that the field still offers the audience, and
  that a grant names the viewer. Owners see a value only if they were selected.
- Recipients must be other active members of the same community when the list
  is saved. An unavailable recipient fails the whole save with one message
  that does not say which member or why.
- When an owner saves a policy that no longer offers Selected Members, or
  archives the field, the field's grants are deleted in the same transaction
  and the affected values become **Only Me**. A policy that no longer offers
  Community Members clears those choices the same way. A value is never moved
  to a different audience, and offering an audience again publishes nothing
  until the member opts in.
- Suspending a member deletes the grants they received, in the same
  transaction. After restoration they must be selected again. The suspended
  member's own selections are kept, as in Slice 2.
- A selection is limited to 200 members.
- The owner's policy label formerly named "Member chooses" is now **Only Me or
  Community Members**; the stored value is unchanged.

**Open gap** Any later flow that ends or pauses a membership's access, such as
leaving a community, removal, or platform account suspension, must call
`revokeReceivedGrants` in the same transaction. Today no application flow
besides Slice 2 suspension changes membership status or platform account
status, so there is nothing to hook; until such a flow exists, a member whose
account is unavailable can read nothing because every read requires an
active, verified account. Deleting a membership already removes its grants.

### Reference

Virtue Crew at `59f08a4f1139973cdc8a1db63acb170598594282`:

- [Audience select, sharing preview, and member picker](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L510-L597):
  carried forward as a per-value select with a described-by summary and an
  inline, searchable checkbox list that closes on Escape and returns focus.
  Folkstead limits the options to the owner's field policy, lists selected
  members as removable pills, moves focus to the group instead of the search
  box, and shows search only in larger communities.
- [Duplicate display names](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L432-L442):
  the profile link is carried forward. Folkstead has no member number to show.
- [List validation and replacement](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/members.ts#L82-L134),
  the [read rule](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/members.ts#L255-L262),
  and [withdrawal when a member is deactivated](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/members.ts#L913):
  carried forward with community scope, the entry version as the conflict
  check, and a failure message that names no member.
- Virtue Crew keeps an empty selection as its own state and has one crew with
  no owner policy. Folkstead saves an empty selection as Only Me, and policy
  tightening follows Slice 7.

### Verification

API tests cover: only selected, active members read a value; owners and other
members get nothing from the same link; a selection is per field; list edits
apply to the next read; unknown, own, cross-community, suspended, revoked,
unverified, and platform-suspended recipients are rejected alike; each policy
tightening clears only the audience it removes and loosening republishes
nothing; suspension withdraws received grants and keeps given ones; and
membership deletion cascades. The `selected-members` browser journey covers
selection, removal, suspension, and tightening across three accounts, and the
picker at phone width.

Group-wide and role-based audiences need a separate design.

## Slice 9 · Community-Visible Fields

- **Status:** merged in #81
- **Depends on:** Slice 7, an approved low-sensitivity field type and use case

Volunteer interests was confirmed as the eligible field and the slice was
authorized on Dec 11, 2026. Profile Dates remain member-controlled or private.

Owners can add a **Choice** field, such as **Volunteer interests**, in
**Admin → Profile Fields**. Members tick any of the options the owner defines,
for example *Can host*, *Can drive*, or *Can set up*. Choice supports multiple
selection only. Single selection, Text, and Link later followed in
[Additional widgets](profile-fields.md#additional-widgets) PR 1 with the same policy.

### Confirmed decisions

- A Choice field is always **Community Visible**, and that policy exists only
  on Choice fields. A field's type and this policy are fixed when the field is
  added. Date fields never become eligible, and existing fields and values
  keep their visibility.
- The audience is labeled before the options. A value is shown to Community
  Members only when the member confirms the audience in the same save. Any
  other save is a draft only the member can see. Changing the choices clears
  the confirmation, and a reopened draft stays unconfirmed.
- Members can leave the field blank, hide a shown value by saving it
  unconfirmed, or clear it. No field is required; required remains a separate
  decision from audience.
- A field has 1–20 options with distinct labels. Renaming, reordering, and
  adding options keep members' choices, and renaming is for wording only.
  Removing an option removes it from members' choices in the same
  transaction. Remaining choices stay shown, and a value left empty is hidden.
- Archiving hides values. Members can still view and delete them. Restoring
  keeps them as drafts.
- Owners see a value under the same rules as other members. Settings never
  include member values. The Members directory is unchanged.
- Choices are rows scoped to the community, membership, field, and option. The
  database rejects a choice that crosses fields or communities. The migration
  only adds tables and a `type` column that defaults to Date, so existing
  fields, values, sharing choices, and grants are preserved. The
  `profile_date_*` tables keep their names.

### Reference

Virtue Crew at `59f08a4f1139973cdc8a1db63acb170598594282`:

- The [meetup areas checkbox group](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L403-L422)
  and its [validation](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/members.ts#L235-L241)
  are carried forward as an optional checkbox group that accepts only listed
  options, de-duplicated.
- The [About Me audience hint](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L216-L218)
  and the [show-on-profile setting](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L449-L455)
  are carried forward as an audience label before entry and a separate show
  control with a sentence describing what is visible.
- Folkstead differs: options are owner-defined per community with stable IDs,
  stored as scoped rows rather than a JSON string, and showing a value needs
  confirmation with a draft state. Virtue Crew has no owner-defined fields, no
  multi-choice display on profiles, and no draft confirmation.

### Verification

API tests cover option limits and distinct labels, fixed type and policy,
option IDs from another community or field, renaming, reordering, adding, and
removing options, archiving and restoring, and drafts that other members,
owners, settings, and other communities cannot read. They also cover showing a
value only with confirmation in the same save, stale and unavailable writes,
clearing, suspension and membership deletion, database constraints, and a
migration that preserves existing fields, values, sharing choices, and grants.
The `volunteer-interests` browser journey covers an owner, a member, a viewer,
and an outsider, including the editor and inspector at phone width.

## Slices 10 to 15 · Admins and admin tools

Proposed on Dec 12, 2026. None of these slices is authorized for
implementation.

The user confirmed an admin role and four admin tools
([parity decisions](virtue-crew-parity.md#confirmed-decisions) 5, 21, 22, 29,
and 38). Virtue Crew was inspected at `129cfe1`, from its server modules and
Help text. It was not run. Before building a slice, inspect its admin screens
in [`client/src/admin.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/admin.tsx),
record what is kept and what differs, and confirm the scope with the user.

Everything here is scoped to one community. An admin in one community has no
standing in another, and nothing shows a member's other memberships.

## Slice 10 · Admin Role

- **Status:** merged in #303
- **Depends on:** Slice 2
- **Parity:** AD1
- **Merge:** on green

Owners can appoint admins from Members & Invitations. Admins can manage member
access, invitations, reports, public Chat messages, and Meetups. Owners can set
four independent delegation switches for the community.

Rules:

- Only the owner can appoint or demote admins, change the switches, change
  another admin’s access, transfer ownership, close the community, or enable a
  paid feature. Suspending an admin removes their role. Each request checks the
  active membership and current permissions in its own community.
- Admins can post announcements, edit community settings, and manage profile
  fields by default. The owner can turn each permission off. Chat history
  visibility stays with the owner. The Activity Log permission also defaults
  to on, and Slice 11 uses it when the Activity Log ships.
- Reports disclosed to community moderators exclude the reported member.
  Reports disclosed to owners keep their existing audience. Platform staff
  receive reports about the only owner when staff review is configured.

## Slice 11 · Activity Log

- **Status:** merged in #329
- **Depends on:** Slice 10
- **Parity:** S4
- **Merge:** on green

Owners and delegated admins can review recent membership and moderation
activity from Admin, with name search and older pages of 50 entries.

Rules:

- Each request checks current Activity Log permission in the community. Report
  evidence and access remain governed by the existing reporting flow.
- Records joins, profile-photo changes, display-name writes, appointments and
  revocations, suspensions and restores, moderated Chat and Announcement
  removals, and admin Meetup cancellations. Each recorded mutation and its
  audit entry commit together.
- Records the actor and subject's community display names, timestamp, and
  supplied action reason. Search matches full current and former display names.
  Rows show newest first and expire at 90 days.
- The upgrade carries forward unexpired Folkstead Chat moderation records.
  Permanent member removal and shared Meetup photo removal use the
  transaction writer when their respective actions ship.

## Slice 12 · Add a Member Directly

- **Status:** authorized on Dec 18, 2026
- **Depends on:** Slice 10, community-email-policy/1
- **Merge:** on green
- **Parity:** J2

Reference: `POST members` in [`members.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts).

**Outcome** An admin sets someone up without the back and forth of an
invitation: they enter a display name and hand over a single-use link.

- Available only in communities whose email policy is `no-email-required`, so
  no admin can bypass an owner’s verified-email requirement (rechecked at
  redemption).
- Controlled by an independent `addMembers` admin permission, on by default
  for admins and switchable by the owner (decision 22); malformed stored
  permission records fail closed (`false`).
- The admin enters a display name and receives a single-use 7-day revocable
  link storing that proposed display name alongside the admin-only label.
  Creation checks for an existing name clash as a non-blocking hint; redemption
  enforces uniqueness and lets the recipient adjust the pre-filled name.
- Opening the link lets the person choose their own username and password
  (never set or seen by an admin), accept community guidelines, and arrive in
  the community with that name (decision 53).
- A signed-in member of another community can redeem the link without revealing
  their other membership, subject to the existing second-community recovery
  requirement for email-free accounts.

**Verify** The link works once, expires after 7 days, and can be revoked;
display-name uniqueness is enforced at redemption while allowing edits;
verified-email-required communities reject creation and redemption; the
`addMembers` owner toggle gates admin access; and a signed-in member of another
community can join without exposing that membership.

## Slice 13 · Remove a Member for Good

- **Status:** merged in #340
- **Depends on:** Slice 10, Slice 11
- **Parity:** AD3
- **Merge:** on green

Owners and delegated admins can remove a member for good from Admin after
choosing a reason and confirming. Removal clears the member's community profile
and settings and records the action in the Activity Log. The member keeps their
Folkstead account and other memberships.

Rules:

- The owner can turn this permission off for admins. The owner is protected,
  and admins cannot remove another admin.
- Shared posts stay under “Former member” attribution. The surviving participant
  keeps their direct conversation and their own block. Rejoining creates a new
  membership with its own profile, conversations, and blocks.
- Ordinary upcoming and past Meetups stay under existing management rules.
  Quick Invites and Activity Ideas retain their records and follow their
  existing visibility rules.
- The former member's Meetup gallery uploads are withdrawn. Existing photo
  reports keep the same evidence audience and expiry.

## Slice 14 · Reminders to Members

- **Status:** merged in #333
- **Depends on:** Slice 10
- **Parity:** AD6, H7, N7
- **Merge:** on green

Owners and delegated admins can request a profile photo or a review of usual
times in Member Access. The recipient gets a private card on the requesting
community’s Home with a task link and a dismiss action. Delivery is in-app.

Rules:

- Owners control delegation. Owners can remind active regular members and admins,
  and delegated admins can remind active regular members.
- Only the recipient can see or dismiss a reminder. Each membership has at most
  one pending reminder per kind. Duplicate, completed-photo, and platform-ineligible
  requests have the same acknowledgement. A retry preserves the original outcome.
- Opening a task leaves the reminder pending. A photo upload clears it for that
  membership in the photo and audit transaction. Saving or confirming usual times
  clears that task across memberships of the same account.
- Suspension clears pending requests. Permanent removal deletes reminder records
  for that membership.

## Slice 15 · Last Active

- **Status:** merged in #352
- **Depends on:** Slice 10
- **Parity:** A5, AD2
- **Merge:** on green

Owners and admins see each membership’s last active date in Member Access.
The row says “No activity recorded” until the first report from that
community. This completes A5 and covers part of AD2.

Rules:

- Only foreground community use reports activity. Each report is bound to
  the active session and the membership that opened the view.
- Store the community-local calendar date on the membership. Member Access
  exposes the date under current admin authorization. Permanent removal clears it.
- Before launch with real members, the published Privacy Policy must disclose
  that Folkstead records the last community-local date a member used each
  community, that its owner and admins can see the date in Member Access,
  and that members cannot turn off this collection or admin access
  (decision 51). The [planned bio setting](profile-fields.md#slice-f-show-last-active-on-the-bio)
  controls a separate audience.

## Slice 16 · Amber Palette and Virtue Crew Identity

- **Status:** authorized on Dec 18, 2026
- **Depends on:** Slice 6
- **Merge:** on green
- **Parity:** X5

Reference: Virtue Crew’s [`client/tailwind.config.ts`](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/client/tailwind.config.ts#L7-L20)
and [`client/public/icons`](https://github.com/octadecimal/virtue-crew/tree/71c6764517b55f441280e99d41a2d116b75b2beb/client/public/icons)
(decision 62).

**Outcome** Add **Amber** as Folkstead’s tenth curated community palette so
Virtue Crew keeps its warm amber identity in dark mode (`#e9a45f` primary,
`#211509` foreground, `#f3b97a` ring) paired with a high-contrast warm amber
light version (`#7a4a12` primary, `#ffffff` foreground, `#8f591a` ring).

- Keep Folkstead’s shared neutrals and personal Light/Dark display-mode choice
  (intentional differences from Virtue Crew’s dark-only fixed skin).
- Update the Virtue Crew synthetic identity importer (`import-identities.ts`) to
  configure `amber` instead of `grove`.
- Verify all twenty palette and mode combinations for WCAG contrast and unique
  primaries in `community-themes.spec.ts`, and verify community logo upload and
  isolation with a synthetic image (real logo upload belongs to the cutover
  runbook).

## Slice 17 · Community-Scoped Blocking Verification and Profile Block

- **Status:** authorized on Dec 18, 2026
- **Depends on:** Slice 8
- **Merge:** on green
- **Parity:** D7

Reference: Virtue Crew’s [`server/src/member-boundaries.ts`](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/server/src/member-boundaries.ts)
and two-way grant revocation in [`server/src/members.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts#L547-L566)
(decision 57).

**Outcome** Blocks stay strictly community-scoped (never cross-community), work
even when Direct Messages is turned off, and are consistently enforced across
all affected features.

- Add optional `blocked?(tx, { communityId, blockerId, blockedId })` to
  `MemberLifecycleSource` / `MemberLifecycle` and call it when a block is
  inserted.
- Revoke `profile_date_grant` rows both ways permanently on block, bump entry
  versions, and backfill already-blocked pairs in the migration. Reject blocked
  recipients in `requireAvailableRecipients` with the existing generic error.
- While a block exists in either direction, hide phone and email profile fields
  both ways even when shared with Community Members; keep name, photo, text,
  links, community-shared dates, directory rows, attendee lists, and shared
  Chat visible, matching Virtue Crew. Unblocking restores community-wide contact
  visibility only (revoked Selected Members grants stay revoked).
- Move the `meetup_welcome_blocked_pair` SQLite trigger into
  `meetupMemberLifecycle.blocked` and drop the trigger in the same migration
  for PostgreSQL portability.
- Add community-scoped Block / Unblock endpoints and profile actions in Members
  (independent of the Direct Messages switch) so members can still block and
  unblock when Direct Messages is off.
- Hide Meetups organized by a blocked member from Home `priorities()` and keep
  strict push-notification suppression (including cancellations and reminders
  from blocked organizers, recorded as stricter than Virtue Crew).
- Update the Virtue Crew profile importer (`prepare-profiles.ts`) so
  community-wide contact fields stay shared now that reads enforce blocks.

**Verify** Full community-scoped blocking verification suite across DMs,
profiles/contact grants (including revocation surviving unblock), Available to
Call, Welcome Buddies, private feedback, Home priorities, Quick Invites,
Activity Ideas, Daily Roundup, notifications, Direct Messages off, and a second
community with the same accounts untouched.

## Slice 18 · Member Access Status Columns

- **Status:** authorized on Dec 18, 2026
- **Depends on:** Slice 15, accounts-and-owner-access/4
- **Merge:** on green
- **Parity:** AD2

Reference: Virtue Crew’s admin users list in [`client/src/admin.tsx`](https://github.com/octadecimal/virtue-crew/blob/71c6764517b55f441280e99d41a2d116b75b2beb/client/src/admin.tsx#L850-L885)
(decision 61).

**Outcome** Owners and admins see community-scoped readiness status for each
member in **Member Access**: last active date, community setup status, usual
times status, and community notification reachability. Platform terms
acceptance is omitted from community admins.

- Add a batched `MemberAccessStatusSource` extension interface in
  `#platform/api` wired in `app.module.ts` so `members` stays independent of
  `usual-times` and `apps/api/src/notifications`.
- Expose only coarse, community-scoped values: `setupStatus` (`complete`,
  `pending`, or `reprompted`), `usualTimesSet` (`boolean`), and
  `notificationsStatus` (`reachable`, `not-reachable`, or `unknown` when push
  is unavailable or in hosted demo).
- Compute notification reachability from active device opt-in and community
  mute settings **without** quiet hours or pause timing, so private timing
  preferences are never exposed to admins. Never expose device counts,
  category breakdowns, or other communities.

**Verify** API and browser checks at phone and desktop widths for active and
suspended rows, quiet-hours/pause non-leakage, push-unavailable `unknown`
state, community isolation, and absence of platform terms data.
