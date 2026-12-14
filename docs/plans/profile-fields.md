# Profile Fields and Profile Dates Implementation Plan

> **Execution:** Use `waypoint:executing-plans` for the coupled tasks below. The
> implementation worker owns each test and implementation cycle. The coordinator
> owns integration, Git, the pull request, and CI.

**Status:** active

The first slice and the additional widgets have shipped. Per-field sharing and
Selected Members shipped through [Community Admin](community-admin.md) Slices 7
and 8, and the Choice type, limited to multiple selection, was added for
[Community Admin Slice 9](community-admin.md#slice-9--community-visible-fields).
Number and yes/no remain candidates with no plan.

The December 2026 follow-ups cover generic demo profiles and read-only
membership facts in the member bio.

**Goal:** A community owner can offer and arrange several Profile Dates, and
members can record and share each date independently within that community.

[Community Admin Slice 7](community-admin.md#slice-7--per-field-sharing-controls)
replaces the original Profile Dates enable switch with individual field
availability and sharing policies. The original implementation tasks below
document the baseline before that change.

**Architecture:** Add Profile Dates as a built-in, community-scoped feature.
Use typed date definitions, stable section and field IDs, and member-owned entries.
Expose separate responses for settings, self-editing, and viewing a shared profile.

**Tech stack:** Nx, strict TypeScript, React, TanStack Router, NestJS, Zod,
Drizzle and SQLite, dnd-kit, Vitest, Playwright.

**Spec:** This document, [product scope](product-scope.md),
[account boundaries](accounts-and-owner-access.md), and
[engineering principles](../engineering-principles.md).

**Mode:** Implementation approved.

**Delivery target:** Deliver a working local preview and a green PR for hands-on
review. Merge and deployment require separate approval.

**Authorization:** The user approved continuing with the Profile Dates plan.

## Field baseline

| Type | Example uses | Type-specific settings |
| --- | --- | --- |
| Text | Display name, introduction | Short or multiline, length bound |
| Date | Birthday, Sober Date, First Meeting | Month and day or full date |
| Phone | Contact number | Country-aware input and formatting |
| Email | Contact email | Email address validation |
| Link | Website, portfolio | URL validation |
| Choice | Languages, interests, contact preference | Named options, single or multiple selection |

A **field type** describes the value and its validation. A **field definition**
describes how a community uses that type. A **member entry** holds the value and
the member's sharing choice for that community. Profile contact fields are separate
from platform login and recovery credentials.

| Common attribute | Meaning |
| --- | --- |
| Stable ID | Preserves values and sharing choices when an owner renames or moves a field |
| Label | Visible name shown in admin settings and on member profiles |
| Help text | Optional caption or description shown next to the input |
| Required | Whether members must supply a value. Sharing is a separate choice |
| Sharing policy | The owner sets permitted audiences and the member chooses one for their value, including specific members where the field allows it. See the [per-field privacy slices](community-admin.md#slice-7--per-field-sharing-controls). |
| Placement | Optional section and subsection plus display order |
| Status | Active or archived |

The first slice implemented **Date** only. [Community Admin Slice 9](community-admin.md#slice-9--community-visible-fields)
added **Choice** with multiple selection, and [Additional widgets](#additional-widgets)
PR 1 added **Text**, **Link**, and single-select **Choice**, and
[Slice B](#slice-b--phone-and-email) added **Phone** and **Email**. The other rows guide future design and
do not require database variants, custom-field controls, or an extension API in
this slice. Number and yes/no remain candidates for concrete future uses. Consent
is a dedicated action. The first slice leaves reminders, calculated durations,
anniversary posts, and celebration consent for a separate design.

## Additional widgets

Decisions confirmed on 2026-12-11. The slices are
[Slice A](#slice-a--text-link-and-single-select-choice),
[Slice B](#slice-b--phone-and-email), and [Slice C](#slice-c--required).

Owners will be able to add **Text**, **Link**, **Phone**, and **Email** widgets,
and **Choice** gains single selection. Number and yes/no remain candidates.

### Confirmed decisions

- **Default sharing by type.** Text, Link, and Choice (single or multiple) use
  the **Community Visible** policy, as Choice does today. Phone and Email are
  sensitive, so they use the Date policies: the owner sets the permitted audiences
  and each member chooses one, starting at **Only me**.
- **Type-specific settings are fixed at creation**, as with the Date format:
  Text short or multiline, and Choice single or multiple selection. A cosmetic
  rename keeps the field ID. For a different setting, archive the field and create
  a new one, so saved values never become invalid.
- **Phone** uses `libphonenumber-js` with a country picker that defaults to the
  browser's region (communities have no country setting). Store values in
  E.164 and display them in the member's chosen country's format.
- **Owners can mark any field type Required**, Phone and Email included.
  Required means the member has supplied a value; it never forces sharing, and
  a required value still follows its field's sharing policy.
- **Required nudges and never blocks.** Members missing required values keep
  full community access. A persistent prompt on their profile and in Edit
  Profile asks them to complete the fields, and a dismissible card on community
  Home links there. New members see the fields on joining. This includes members
  who joined before the field became required.
- **Owners see only a count** of members who haven't completed each required
  field, never names or values.
- **Text** allows up to 100 characters for short fields and 1,000 for multiline
  fields. Multiline keeps line breaks; there is no rich text or Markdown.
- **Link** accepts `https` URLs only and adds `https://` when the scheme is
  missing. Shared profiles show the domain as the link text and open it in a new
  tab with `rel="noopener noreferrer nofollow"`.

### Delivery

1. **Slice A (PR 1):** Text, Link, and single-select Choice.
2. **Slice B:** Phone and Email.
3. **Slice C:** Required, for every field type.

### Slice A · Text, Link, and single-select Choice

- **Status:** merged in #127
- **Parity:** D2

Authorized for PR 1 only on 2026-12-12.

**Reference.** Virtue Crew's *About Me* is a fixed multiline field
([`client/src/profile.tsx#L216`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L216))
shown with preserved line breaks and wrapping
([`client/src/crew-profile.tsx#L70`](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/crew-profile.tsx#L70)).
Folkstead carries forward the textarea and the preserved line breaks. Owners
define their own Text fields instead of one fixed bio, and Virtue Crew has no
Link or single-select fields to compare.

**Data.** No new tables. Text and Link values live in the existing entry `value`
column, and single-select Choice reuses the option and choice rows. The field's
`format` column records the fixed setting: `short` or `multiline` for Text,
`single` or `multiple` for Choice, and `https` for Link. The column has no
database constraint, so no SQL migration is needed. Existing Choice fields
remain `multiple`.

**Contracts** (`libs/contracts/src/profile-dates.ts`):

- Text fields carry `format: "short" | "multiline"`, Choice fields carry
  `selection: "single" | "multiple"`, and Link fields carry no setting. All three
  are `community-visible`. The server rejects a changed setting the same way as a
  changed date format.
- Text values are trimmed. Short values turn any line breaks into spaces;
  multiline values keep line breaks as `\n`. Limits count characters after
  trimming. Empty values are cleared with the existing delete request.
- Link values are trimmed, `https://` is added when no scheme is given, and any
  scheme other than `https` is rejected. The host must contain a dot, and
  credentials are rejected. The stored value is the normalized URL, up to 2,000
  characters. Shared profiles show the host without a leading `www.`.
- A single-select save accepts exactly one option.
- Saves use the Community Visible confirmation: a value is shown only when the
  member confirms in the same save, and changing the value clears the
  confirmation. Archiving hides values, members can view and delete them under
  **Manage Saved Details**, and restoring keeps them as drafts.

**Web.** The Widget Toolbox and add menu offer Date, Text, Link, and Choice.
The Property Inspector shows a fixed-at-creation select for Text length and
Choice selection, and the Sample Member View describes each type. Edit Profile
adds a Text form (an input or a textarea with a character count) and a Link
form, both with the Community Visible confirmation, and a single-select Choice
uses radio buttons. Shared profiles keep multiline line breaks and show links
as the domain, opening in a new tab with `rel="noopener noreferrer nofollow"`.

**Verification.** Contract tests for normalization and limits; API tests for
validation, fixed settings, confirmation, archive behavior, owner-only
settings, and community isolation; component tests for the inspector, editor,
and shared profile; and a Playwright journey where an owner adds each widget,
a member fills them in, and another member views the result, including at
phone width.

### Open details for the implementation plan

- Making an existing field required, or archiving a required field, should
  leave every saved value and sharing choice unchanged. **Resolved in
  [Slice C](#slice-c--required):** API tests compare every entry, choice, and
  grant row before and after each change.
- Decide whether dismissing the Home card lasts for the session or until the
  set of required fields changes. **Decided (2026-12-12): until the set of
  required fields gains a field the member hasn't completed.** The card stays
  hidden across sessions and devices while every required field the member is
  missing was already required when they dismissed it; when an owner makes
  another field required, the card returns. Rationale: a session-long dismissal
  brings the card back on every visit, which ignores the member's choice, while
  this rule respects it and still can't hide a newly required field forever.
  The persistent prompts on Profile and Edit Profile are never dismissed.

### Slice B · Phone and Email

- **Status:** merged in #125
- **Parity:** D3

Required is out of scope (Slice C); Text, Link, and single-select Choice are
Slice A (PR 1).

**Outcome:** Owners add **Phone** and **Email** widgets in Admin → Profile
Fields through the Widget toolbox, the **Add widget** menu, the Property
Inspector, and the sample member view. Members fill them in on Edit Profile and
choose an audience; other members see a value only when that audience includes
them.

**Behavior**

- Both types reuse the Date sharing policies and machinery unchanged: the owner
  picks Only Me, Only Me or Selected Members, Only Me or Community Members, or
  Only Me, Selected Members, or Community Members (new widgets default to the
  last, as Date does), and each value starts at **Only me**. Selected Members uses
  the existing per-recipient grants. Tightening a policy, archiving, and
  restoring clear sharing exactly as they do for dates, and editing a shared
  value resets it to Only me unless the member chooses again.
- Phone and Email have no type-specific settings; the type is fixed at
  creation, and renaming keeps the field ID.
- **Phone:** the member picks a country, defaulting to the browser's region
  (`navigator.language`, falling back to US), and types a number in national or
  international form. `libphonenumber-js` (the `min` metadata) parses it on the
  client for instant feedback, and the API parses it again and rejects anything
  that is not a valid number. The API stores only E.164 (`+14155550106`).
  Shared profiles and saved inactive entries show the national format for the
  number's country, for example `(415) 555-0106`, as Edit Profile does, linked
  as `tel:` with the E.164 value. A number with no single resolvable country
  falls back to international format. The edit form
  reopens on the stored number's country. No separate country column is stored:
  E.164 identifies it.
- **Email:** trimmed, at most 254 characters, validated on the server with the
  contract's email schema, and the domain lowercased. Shared profiles link it as
  `mailto:`.
- Values never appear in settings responses, URLs, local storage, or logs.

**Data:** No new tables. `profile_date_field.type` gains `phone` and `email`,
and `format` gains `none` for types without a format. These are TypeScript enums
over SQLite `text` columns without check constraints, so `drizzle-kit generate`
produces no migration; values live in `profile_date_entry.value` and grants in
`profile_date_grant`, scoped by community, membership, and field as today.

**Virtue Crew reference** at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee):

- [Phone and email validation](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts#L213-L233)
  is carried forward as server-side validation that stores a normalized
  E.164 number and a validated email address.
- [Per-contact audiences with selected members](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts#L248-L276)
  and the [contact inputs and audience questions](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/profile.tsx#L376-L390)
  are carried forward as a separate audience for each value, with `tel` and
  `email` input types and autocomplete hints.
- [`tel:` and `mailto:` links on the crew profile](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/crew-profile.tsx#L46-L56)
  are carried forward on shared profiles.
- Folkstead differs: Virtue Crew accepts only 10-digit US numbers and has one
  fixed phone and email per member. Folkstead accepts any country through
  `libphonenumber-js`, lets owners add, name, place, and archive the fields per
  community, and limits audiences by the owner's policy.

**Verification**

- Contracts: phone parsing to E.164 for national and international input,
  invalid and too-short numbers, email normalization and rejection.
- API: owner-only settings with the new types and fixed type; saving, clearing,
  and invalid values; each sharing policy, including Selected Members grants and
  stale or unavailable writes; owners, other members, outsiders, and a second
  community seeing only what the policy allows; settings never containing values.
- Web: toolbox and inspector for both widgets, country picker defaulting to the
  browser region, client validation messages, and formatted shared values.
- Browser: `profile-contacts.spec.ts`, in which an owner adds both widgets, a
  member fills them in and shares the phone with Community Members while keeping
  the email for one selected member, and another member sees only the phone.

### Slice C · Required

- **Status:** merged in #135

Authorized 2026-12-12 with merge on green CI.

**Outcome:** In Admin → Profile Fields, owners can mark any field Required in
the Property Inspector: Date, Choice (single or multiple), Text, Link, Phone,
and Email. Members missing a required value are nudged, never blocked, and
owners see how many members haven't completed each required field.

**Behavior**

- **Supplied value.** A Date, Text, Link, Phone, or Email field is complete when
  the member's entry has a value; a Choice field is complete when at least one
  of its current options is selected. Sharing plays no part: a required value
  still follows its field's sharing policy, starting at **Only me** for
  sensitive types, and nothing about audiences changes.
- **Never blocks.** Members keep full access. Each field still saves and clears
  on its own in Edit Profile, so saving with required fields empty succeeds.
- **Persistent prompt.** Edit Profile and the member's own profile page show a
  prompt listing the missing required fields while any remain. It cannot be
  dismissed and disappears once every required field has a value. Edit Profile
  marks each required field **Required**.
- **Home card.** Community Home shows a card linking to Edit Profile while the
  member is missing required fields. **Not now** dismisses it until the set of
  required fields gains a field the member hasn't completed (see
  [open details](#open-details-for-the-implementation-plan)). New members land
  on Home after joining, so they see the card; members who joined before a
  field became required see it too.
- **Owner counts.** The Property Inspector shows, for a saved required field,
  how many active members haven't completed it. Only active memberships of
  active, verified accounts count (the existing active-member rule), so
  suspended members and members who left are excluded; the owner counts like
  any other member. No API returns names, membership IDs, or values for these
  counts.
- **Archive and restore.** Archived required fields keep their flag but don't
  prompt or count. Making a field required, removing the flag, archiving, or
  restoring leaves every saved value, choice, sharing choice, and Selected
  Members grant unchanged (archiving still applies the existing sharing rules;
  Required adds no change of its own).

**Data:** A migration generated by `drizzle-kit generate` adds
`profile_date_field.required` (boolean, default false, so existing fields stay
optional) and a `profile_required_dismissal` table of
(`community_id`, `membership_id`, `field_id`) rows. The rows record the required
fields the member was missing when they dismissed the Home card; they cascade
with the membership and the field. The card shows when some missing required
field has no row. Saving a value removes that field's row, and making a field
optional or archiving it removes its rows, so a field that later becomes a gap
again (cleared, or required again) brings the card back.

**Contracts and API** (`libs/contracts/src/profile-dates.ts`):

- Every field definition carries `required: boolean`, defaulting to `false` on
  input. Self-edit fields carry it; shared-profile fields and saved inactive
  entries do not.
- `GET profile-dates/me/required` (active member): the member's missing required
  fields as `{ id, name }` in layout order and whether the Home card is
  dismissed. `PUT profile-dates/me/required/dismissal` with the field IDs the
  member saw replaces their dismissal rows with those IDs that are still
  required and missing, scoped to the community and membership.
- `GET profile-dates/required-counts` (owner only): `{ fieldId, missing }` for
  each active required field. Non-owners and other communities' owners get the
  usual not-found or forbidden response.

**Web:** The Property Inspector gains a **Required** checkbox for every type
and, for a saved required field, a line such as “3 members haven’t completed
this.” The Sample Member View marks required fields. Edit Profile shows the
prompt and **Required** labels; the member's own profile shows the prompt with
an **Edit Profile** link; Home shows the dismissible card. Dismissal state lives
on the server, so no community-specific client storage is added; loaded data is
dropped with the route on community change or sign-out.

**Virtue Crew reference** at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee):
Virtue Crew has no owner-defined required fields or completion counts. The
closest equivalent is its guided setup after joining
([`client/src/setup.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/setup.tsx#L265-L272)),
a fixed sequence of steps with **Skip for now** on optional ones, which an admin
can ask a member to repeat (`setup_required` in
[`server/src/members.ts`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/members.ts)).
Folkstead carries forward asking new members for their details on arrival and
letting them put it off. It differs intentionally: the fields are
owner-defined per community, the nudge never blocks access or forces a step
order, and it reaches existing members when a field becomes required. A guided
setup remains parity row J3's next step.

**Verification**

- Contracts: `required` defaults to false and is accepted for every type; the
  required and counts response schemas reject names and values.
- API: owner-only counts, non-owners and outsiders denied, cross-community
  isolation, suspended members excluded, counts dropping as members fill fields,
  archived required fields neither prompting nor counting, no names or values in
  counts; saving with required fields empty; dismissal hidden until a new
  required field appears and scoped per membership and community; values,
  choices, sharing, and grants unchanged by making a field required or
  archiving it.
- Web: inspector checkbox and count, sample view marker, Edit Profile prompt
  and labels, own-profile prompt, and the Home card's dismissal.
- Browser: `profile-required.spec.ts`, in which the owner marks fields Required,
  a member sees the prompt and the Home card, dismisses the card, fills in the
  fields, and the prompt disappears; the owner sees the count drop, and another
  member sees only what each field's sharing policy allows.

## Slice 1 · First slice behavior

- **Status:** merged in #7

### Community settings

- Put **Profile fields** under the community's **Admin** page for owners. The
  **Profile Dates** feature starts off for
  new and existing communities. Enable it to add multiple date fields. The settings
  page shows definitions and a sample member view. Member values and participation
  are outside the settings response.
- A field has a name, optional help text, and a date format. **Birthday** can use
  month and day and **Sober Date** can use a full date. Fix the format at creation.
  A cosmetic rename keeps the field ID. For a different meaning or format, archive
  the old field and create a new one.
- The **Widget toolbox** offers a **Date** widget. Drag it to an insertion point
  or open the **Add widget** icon menu in the destination group. The **Property Inspector**
  shows the pending Date settings and the chosen destination. Adding it updates
  the draft, and canceling discards the pending widget. Select an existing date,
  section, or subsection to edit its properties in the inspector.
- Every active date belongs to a named section; there is no ungrouped main list.
  A community always has at least one section. The editor starts with one
  section named **Dates**, and the last section cannot be removed. Owners can add
  named sections and one level of named subsections, rename and rearrange them,
  and move fields between containers. Sections appear as sibling cards with their
  heading and icon on member profiles and Edit Profile. Show a section's direct
  dates before its subsection headings. Provide keyboard-accessible **Move up**,
  **Move down**, and **Move to** controls. Keep focus on the moved item and announce
  the result. Update the sample member view before saving.
- Use a dedicated Date widget drag handle to reorder or move it to another group,
  including an empty group. Show the insertion point before dropping. Canceling
  the drag or dropping outside the layout leaves the draft intact. Dragging and
  the alternative movement controls use the same layout rules and preserve saved
  values and sharing choices. Keep placement motion brief and respect reduced-motion
  preferences. **Save changes** persists the draft.
- Each section has an optional icon from a fixed set of sixteen (calendar, cake,
  heart, star, gift, home, people, graduation cap, briefcase, plane, sparkles, leaf,
  flag, paw print, trophy, information). The owner picks it in the section's
  Property Inspector. It shows in a tinted tile beside the section name on member
  profiles and Edit Profile. A section with none chosen (the default) shows the
  calendar. Subsections stay plain text. The icon is saved with the layout and
  scoped to the community; unknown values are rejected, and payloads that omit it
  leave it unset. See [Card icons](visual-foundation.md#card-icons).
- Removing a subsection moves its fields to its parent section. Removing a
  section moves all its fields, including subsection fields, to the end of the
  section above it (or the next section when it was first) in their displayed
  order. Restoring an archived date places it at the end of the first section.
  Layout changes preserve field IDs, values, and sharing choices.
- Communities whose layout had ungrouped dates were migrated by placing those
  dates, in order, in a new first section named **Dates**.

### Member profiles

- All dates are optional. Each entry starts **Only me**. The member can choose
  **Members of this community** independently for each saved date, change that
  choice, or clear the entry. Editing a shared date resets it to **Only me**
  unless the member explicitly chooses to share the new value. Owners see the
  same shared profile as other members.
- Add a member's Profile entry point in community navigation. From it members
  can copy a link to their shared profile for other members of that community.
  Use a scoped membership ID in that link. A community directory can be added
  separately. The shared page shows only explicitly shared, active fields and
  omits headings with no visible dates. It remains available for the member's
  display name when there are no visible dates.
- When the feature is disabled or a field is archived, remove the affected
  dates from shared views and clear sharing choices in the same transaction.
  Members can view and delete their own saved inactive dates under **Manage saved
  dates**. Turning the feature on again or restoring a field keeps saved values
  private until each member shares them again. Profile values follow the existing
  account deletion boundary in [account lifecycle defaults](accounts-and-owner-access.md).

### Data and permission rules

- A value shared with Selected Members has one grant per recipient, scoped to the
  community, the sharing membership, and the field. Grants cascade with the entry
  and with either membership. See
  [Community Admin Slice 8](community-admin.md#slice-8--share-with-selected-members).
- Represent full dates as calendar strings `YYYY-MM-DD` and month/day as `MM-DD`.
  Accept February 29 as a yearless date. Validate real calendar dates server-side.
  Keep values independent of time zones. Month/day inputs, requests, storage, and
  responses contain no year. Full dates allow valid future dates in this slice.
- Keep the community enable setting and layout revision, ordered section tree,
  field definitions, and member values scoped to the community. Constrain each
  value to one `(communityId, membershipId, fieldId)` and use scoped foreign keys
  for membership, field, and layout references. Cascade entry deletion when the
  owning membership is deleted, including archived and disabled entries. The
  future platform-account deletion flow must remove profile dates if it retains
  any membership record for attribution. Validate depth, membership in the layout,
  and ordering before committing a layout change.
- Require an active community membership for every read and write. Require the
  existing community owner role for settings. Derive self-edit membership on the
  server from the session and community. Validate active membership of both
  viewer and subject on shared reads. Reuse the app's not-found behavior for
  inaccessible community resources. Settings, errors, logs, and unrelated
  profile responses must never disclose private dates.
- Guard settings edits with an expected revision and commit layout changes
  atomically. Check the current configuration revision and field status when
  saving a member entry so a stale form cannot restore sharing after disable and
  re-enable. Use a version on member entries for concurrent edits. Return a
  conflict and preserve the draft when the submitted version is stale. Resolve
  access, version, and mutation within the same write transaction.

## Implementation tasks

Perform the named focused test before implementing each task. Observe its failure
for the missing behavior, then rerun it for a pass and run the broader regression
command listed below. Review each task's diff and record the test results before
continuing. Tasks run in order because later layers consume earlier contracts.

### Task 1: Owner configuration and persistence

- Create `libs/contracts/src/profile-dates.ts` with `profileDateFormatSchema`,
  `profileDateSettingsSchema`, and `updateProfileDateSettingsSchema`. Define the
  settings payload as enabled state, revision, field definitions, and ordered
  placement in the section tree. Updates carry the expected revision. Validate
  stable IDs, trimmed nonempty names, and bounded help text.
- Add `apps/api/src/profile-dates/profile-dates.controller.ts` and
  `profile-dates.service.ts` in the same directory. Wire them in
  `apps/api/src/app.module.ts`. Add the scoped tables in `apps/api/src/db/schema.ts`
  and generate and review SQL and metadata under `apps/api/migrations/` using
  `npx --yes pnpm@12.26.0 db:generate --name profile_dates`.
- Implement owner-only `GET` and `PUT /api/communities/:id/profile-dates/settings`.
  Cover enablement, multiple definitions, immutable formats, revision conflicts,
  depth and foreign-ID validation, moving and flattening sections, and migration
  from a database with an existing community and no Profile Dates setting.
- Focused test in `apps/api/src/profile-dates/profile-dates.spec.ts` with
  `npx --yes pnpm@12.26.0 exec vitest run --config apps/api/vitest.config.ts apps/api/src/profile-dates/profile-dates.spec.ts -t 'owner settings'`.
  Expect a missing settings endpoint before implementation and a pass afterward.
  Run `npx --yes pnpm@12.26.0 exec nx test api` for API regressions.

### Task 2: Self-edit and shared profile API

- Extend the contracts with `selfProfileDatesSchema`, `putProfileDateEntrySchema`,
  and `sharedMemberProfileSchema`. The self response includes the member's own
  active and inactive entries. The shared response contains the display name and
  only visible populated dates with their layout. Never return account IDs.
- Extend the Profile Dates controller and service with
  `GET /api/communities/:id/profile-dates/me`, `PUT` and
  `DELETE /api/communities/:id/profile-dates/me/:fieldId`, and
  `GET /api/communities/:id/members/:membershipId/profile`. Load values through
  the scoped membership and clear sharing on field archive or feature disable.
- Cover invalid calendar dates, yearless February 29, unauthorized ID swapping,
  owner visibility, same-login community isolation, independent sharing, revoking
  membership, deletion while inactive, reactivation without sharing, cascading
  deletion of inactive entries when the owning membership is deleted, and stale
  sharing writes after configuration or entry changes.
- Run the focused API command from Task 1 with `-t 'member entries'` in place of
  `-t 'owner settings'`. Expect absent self/shared routes initially, then passing
  value and privacy tests. Rerun `npx --yes pnpm@12.26.0 exec nx test api`.

### Task 3: Settings and member experience

- Add `apps/web/src/features/profile-dates/profile-date-settings.tsx`,
  `profile-date-editor.tsx`, and `shared-profile.tsx` in that feature directory.
  Wire `/c/$slug/admin`, `/c/$slug/admin/profile-fields`, `/c/$slug/profile`, and
  `/c/$slug/members/$membershipId` in `apps/web/src/router.tsx`. Redirect the
  earlier settings link to Profile fields for owners. Update the safe sign-in
  return paths and scoped navigation entries in `apps/web/src/routes/communities.tsx`.
- Build the admin field layout, Date toolbox, Property Inspector, and sample
  member preview using shared controls.
  Add the member's date input, per-field sharing, link copy, and inactive-entry
  deletion. Reuse inline errors, shared save notices, and fixed pending controls.
  Key drafts to community and member. Refetch after mutation and clear scoped
  state on community switch or sign-out. Keep sensitive values out of URLs, local
  storage, and analytics.
- Add `apps/web-e2e/src/profile-dates.spec.ts` using the existing browser fixtures.
  Cover toolbox insertion, drag reordering and moving between groups, keyboard
  reordering, inspector selection, section and subsection rendering, date format,
  two fields with different sharing, a second community with independent settings,
  and disable/re-enable with private entries. Run
  `npx --yes pnpm@12.26.0 e2e profile-dates.spec.ts`. Expect missing navigation
  before the UI is wired and a passing owner and member journey afterward. Run
  `npx --yes pnpm@12.26.0 exec nx test web` and the browser journeys for the features the change touches for regressions.

## Acceptance and delivery

- An owner can configure Birthday and Sober Date, arrange them in a section and
  subsection, and see the same arrangement in the member's editor. A reorder
  changes presentation without changing any entry or audience.
- A member can save both dates, share one, and keep the other private even from
  the owner. Another active member sees exactly the shared date. A second
  community and an inactive member cannot use the first community's profile link
  to retrieve dates. Archiving a field or disabling Profile Dates immediately
  hides affected dates, permits owner-of-entry deletion, and requires fresh consent
  for sharing after restoration.
- Before pushing, run the [README checks](../../README.md) for lint, types, tests,
  builds, and the browser journeys for the features the change touches. CI runs
  the full journey suite as the source of truth, and required `CI` on the current
  PR head must pass. Before PR/CI,
  start and verify a worktree-local stack using fake fixtures. Keep it available
  through CI and hands-on testing. Hand off the URL and a short two-community
  checklist. Merge requires explicit approval of the tested revision.

## Decisions for the profile follow-ups

1. Use everyday profile examples in the demo. Virtue Crew can inform the
   layout and common fields. Keep recovery-related items out of the demo
   (Dec 14, 2026).
2. Derive the join date and last activity from community membership data.
   Members control which facts appear in their bio from Privacy
   (Dec 14, 2026).
3. Show Member since by default with an opt-out. Keep Last active opt-in and
   display it in broad ranges on the shared bio (Dec 14, 2026).

## Slice D: Refresh demo profile fields

- **Status:** in progress
- **Merge:** after testing
- **Parity:** D2

Picked for a build by the user on 2026-12-14.

**Outcome** All nine demo communities have familiar optional profile fields.
Owners can still demonstrate community-specific fields and member sharing
using the same editor. Apply decision 1 to demo fixtures.

**Changes for members** Start with an About section containing About Me,
Interests, Town or Region, and Website, using the existing Text and Link
fields. Use fictional examples with a mix of shared, private, and blank
values. Keep Birthday under Dates, using month and day and the existing
sharing choices. Keep Social Group 1's Volunteer interests and Preferred
contact together with its other About fields, and keep Samba 1's nested
First Parade. In Social Group 1, use the existing Home town sample values for
Town or Region. Replace the editable Joined fixture with varied community
membership creation dates. Keep each date on or after the community's
creation and consistent with seeded activity and join notices. Use First Game
for Rummikub's existing celebration example, with the same consent and timing.

Fresh demos and an explicit **Reset and reseed** get the new examples.
**Seed examples** continues to fill missing settings on recognized fixtures
and preserve saved layouts and values. An existing editable Joined field
can remain in a saved layout until the owner archives it or resets the demo.
Keep ordinary community creation and production data outside this seed change.

**Reference** Carry forward the optional introduction and separate sharing
controls. Folkstead's demo uses generic location and interests and keeps the
fields configurable per community.
[Virtue Crew profile editor](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L201-L240).

**Verify** Check all nine fresh layouts, sample values and audiences, distinct
membership months, Social Group 1's choices, Samba 1's nested date, and the
seeded celebration's single consented post. Reseed an edited sandbox and
confirm its settings survive.
Reset a disposable sandbox and confirm the refreshed fields in Edit Profile
and Admin → Profile Fields.

## Slice E: Show Member since on the bio

- **Status:** in progress
- **Merge:** after testing
- **Depends on:** Slice D
- **Parity:** D2

Picked for a build by the user on 2026-12-14.

**Outcome** Active community members can see when a person joined their
community unless that person hides it, as specified in decisions 2 and 3.

**Changes for members** Show a read-only “Member since March 2026” line in
the bio header near the person's name and badges. Use the current membership's
creation date in the community's time zone. A restored membership keeps its
date. A new membership takes its own date. For a future historical import,
follow the [migration mapping](virtue-crew-migration.md#people-and-access)
for verified and unknown join dates. In Edit Profile → Privacy, add
“Show when I joined this community,” with a short explanation of who can see
the month and year. The member's own shared bio follows that setting too.

Store the preference per community membership. The server omits hidden
facts from the shared profile response for every viewer, including community
admins viewing a bio. Return the month and year alone. Keep facts outside
the owner-configured field layout, profile entry writes, required fields,
celebrations, the directory listing, and Chat sender cards. Keep Edit Profile
available and avoid the empty state when a fact is the only shared content.

Use a single core Privacy section and keep the existing, feature-dependent
attendance setting and its `#privacy` link working when Meetups is available.
Follow the existing settings behavior for pending saves, stale changes, errors,
and save confirmation. Seed a few fictional opt-outs in the demo. Document
the default and opt-out in the [Privacy Policy plan](accounts-and-owner-access.md#slice-1--terms-privacy-and-deletion-pages).

**Reference** Virtue Crew separates About and Privacy and presents a
read-only member bio. Folkstead adds a membership fact and an independent
community preference.
[Virtue Crew profile editor](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/profile.tsx#L201-L240) ·
[Member bio](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/crew-profile.tsx#L63).

**Verify** Check default visibility for existing and new memberships, opt-out
and restoration, the viewer's own preview, and two communities with different
dates and preferences. Confirm outsiders, suspended memberships, and viewers
blocked by existing profile access rules cannot retrieve the fact. Verify the
facts-only and empty states, Edit Profile, long names at phone width, and a
single Privacy section with Meetups on or off.

## Slice F: Show Last active on the bio

- **Status:** proposed
- **Depends on:** Slice E, community-admin/15
- **Parity:** A5, D2

**Outcome** A person can share how recently they used this community, as
specified in decisions 2 and 3.

**Changes for members** Add “Show when I was last active here” to the same
Privacy section, off by default. For an opted-in member with recorded activity,
show “Active in the past week,” “Active in the past month,” or “Active 30 or
more days ago” in the bio header. Compute the day difference in the community
time zone. Use 0–6 days for the week, 7–29 days for the month, and 30 or
more days for older activity. Omit the fact when activity is unknown. The
server returns only the permitted range.

Reuse the community-scoped activity date from
[Community Admin Slice 15](community-admin.md#slice-15--last-active).
The input must be a community-local date or an instant that can be projected
to that calendar. Verify its semantics before using it in the bio.
Keep global sign-in time, live presence, and activity in other communities
out of the bio. The choice is independent of Member since and controls the
bio. Owner and eligible admin access to the date through Member Access follows
decision 51. Explain the two audiences in Privacy and document them in the
[Privacy Policy plan](accounts-and-owner-access.md#slice-1--terms-privacy-and-deletion-pages).
When this slice ships, record the opt-in peer bio
exception alongside decision 51 and link it from the relevant parity rows.

**Reference** Carry forward community activity reporting. Virtue Crew
projects the activity date to admins. Folkstead also offers the member
an explicit choice to show a broad range in their own community bio.
[Virtue Crew activity reporting](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/auth.ts#L575-L595) ·
[Admin projection](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/members.ts#L176-L189).

**Verify** Check independent defaults, opt-in, opt-out, unknown dates, and each
range boundary in the community's time zone. Use two accounts and two
communities to prove activity and consent stay scoped to their membership.
Confirm the shared profile API omits hidden values and never supplies the
underlying last-active date, including when an admin opens the bio. Confirm
Member Access still returns its authorized date. Verify both facts fit at
phone width and use fictional opt-ins in the demo to exercise the display.
