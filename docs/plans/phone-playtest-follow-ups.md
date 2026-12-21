# Phone playtest follow-ups

**Status:** proposed

Proposed Dec 20, 2026, after a first-time member tried Folkstead on a phone.
This plan records the work for a separate build. No slice has started.

[Planning index](../plans.md) · [UI style guide](../ui-style-guide.md) · [Engineering principles](../engineering-principles.md)

**Goal** First, switch communities from anywhere inside one, text an invitation
and join from it. Then guide members through setup, creation, Meetups and Chat,
and let them start a community profile from private account details.

## Why

At `4c492167` the community name looks like a title and disappears on detail
pages. The invitation form leaves people guessing whose address to enter and
whether anyone received the link. The link can open a generic sign-in screen.
Saving Usual Times leaves a new member looking for Back. A missed validation
message looks like a successful community creation.

The playtest also exposed actions people could not find. A one-off organizer
has no RSVP control. Only suggested times show availability. A tap on a Chat
bubble does nothing. A member joining another community starts from scratch.

## Decisions

1. **Dec 20, 2026, phone playtest.** Prioritize community navigation, then
   invitations and joining. Guide people through setup and label required
   fields when creating a community.
2. **Dec 20, 2026, Option A.** The inviter chooses the recipient
   and sends from their own phone. Use Web Share first, then an SMS draft,
   with Copy available. This flow collects no phone number and sends no SMS
   from Folkstead.
3. **Dec 20, 2026, Meetup request.** Support the third Thursday of each month.
4. **Dec 20, 2026, account profile request.** Keep account defaults private.
   Let members inherit values and privacy preferences when starting a profile
   and override each independently per community. Later account edits leave
   existing community profiles unchanged (G2).

## Delivery and boundaries

Start with the phone review for Slice 1. Slices 2–3 can start together.
Prioritize 4–7 alongside them for the first milestone. Use a fresh account to
open the shared link, join, then switch back and forth with a second membership.
Next take setup and creation, Meetups, Chat, then account details. Independent
work such as Chat can run alongside navigation. The headings retain the design
labels in parentheses. Parity fields refer only to the
[Virtue Crew tracker](virtue-crew-parity.md). Update affected rows and evidence
in the PR that changes behavior.

A gate holds only its slice and true dependents. Review the indicated phone
mockups at 390px and 320px before implementation. Record approval, link the
approved study in each affected slice and remove that gate in a reviewed PR.
G1 lets a member share the name they use in that community with the
organizer alone for one No reply. All other No replies and unanswered
invitations stay unnamed. G2 keeps community profiles independent after the
initial copy. G3 keeps recipient email required in communities that require
verified email.
Feature PRs require hands-on testing and explicit merge approval.

Keep route composition and account transitions in `apps/web`, authentication,
setup coordination and migrations in `apps/api`, and behavior in the named
feature libraries. Use shared controls, typed contracts and server projections.
The app wires optional features. Recheck permissions, membership and feature
switches at each read and write. Scope caches, uploads, drafts and jobs to
their owner. Discard stale responses and clear community state on switching or
sign-out. Keep failure, recovery and persistent guidance inline, success in
the shared toast and pending actions stable. Guard unsaved work and retries.
Coordinate edits to the router, styles, shared controls, editors, seed and
migration journal at integration. Those overlaps alone do not delay starts.

**Verify every visible slice** by walking its checks on demo data at both
390px and 320px, including enlarged text, focus, keyboard, trays, long labels
and back navigation. Check wide screens too. Extend the named journeys
(`apps/web-e2e/src/<name>.spec.ts`, or the named `apps/web/src/routes`
suite), starting with the failing behavior. Add API tests for invalid input,
lost access, foreign communities and concurrent writes where relevant. Run
the fast checks, build and affected journeys, then verify the integrated
paths and required CI. Use only synthetic fixtures.

## Virtue Crew comparisons

The links pin the source inspected for each flow. The corresponding slice
checks below cover both the carried behavior and each difference.

| Flow | Carry forward | Folkstead adaptation |
| --- | --- | --- |
| N | [Labelled mobile tabs and current section][nav], [separate About][about] | The [single-crew routes][routes] have no switcher, community picker or cross-community week. Keep four configurable tabs plus More and add routes between memberships. |
| I, J | [Generate a link for one person and copy a message][invite], [create an account from an invitation][auth] | The admin form asks for a name. Neither file has Web Share or SMS. Add phone handoff, keep recipient verification where required and confirm guidelines at Join because one login serves many communities. |
| S | [Count steps, resume, save and skip][setup], [private free time with a setup return][times] | Fold account and community steps together once. Keep the simpler account-wide day parts and an owner path. |
| C | [Welcome and Crew Code][code] | No community creation flow in [the router][routes] or [administration][invite]. Owners choose their own identity and guidelines before inviting. |
| M1, M2 | [Three replies with toggle-off][reply] and [response groups including No][attendees] | Use explicit removal for discoverability. Keep response counts, but show No names only to the organizer with separate consent for that reply. |
| M3, M5 | [Counted suggestions with a proposal action][slots] and [organizer rescheduling][move] | Day parts limit precision. A member can offer a time separately while the organizer retains scheduling and voting. |
| M4 | [Repeat][repeat] and [review dates and clock changes][dates] | Extend daily and weekly rules to calendar months for standing groups. |
| H | [Hold, scroll cancellation and separate photo gestures][hold] | Add ordinary touch taps for discovery while preserving the photo target. |
| P | [Editable name, photo and bio][profile], [audience preview and separate celebration consent][privacy] | A single crew has no private template across memberships. Review copies to prevent identity links or unintended publication. |

## Slices

### Slice 1 · Make switching visible and reachable (N1, N2)

- **Status:** in progress
- **Parity:** X1
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Community switcher and More at 390px and 320px](mockups/phone-playtest-follow-ups/1.html)

The user approved this study on Dec 20, 2026.

**Outcome** One switcher works from the place bar and More (Decision 1).

**Changes for members** A bordered pill at least 44px tall shows the mark,
name and up/down chevron. A dot with an accessible description means unread
items in another community. More starts with the current community and
**Switch Community**. The account menu gains **Your Communities** to open
the list, intentionally reversing its single-entry policy.

Share the account-keyed choices and sheet in `community-switcher.tsx` between
`top-bar.tsx` and `community-frame.tsx`. Detail bars lack a trigger. Close More
before opening the sheet, restore focus to a live opener and retain destination
fallbacks, refresh, retry and role filtering. Use fresh overview totals and omit
the dot on failure. Revise the style guide’s header and navigation rules.

**Verify** Switch from Home, a detail page and the account menu without the
brand. Try one membership, then two with long names and unread items. Check
dot and chevron together at 320px, Help last, unchanged tabs and no stale
content. Extend `community-switcher`, `mobile-nav` and `page-bars`.

### Slice 2 · Tell the destinations apart (N3)

- **Status:** in progress
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** Members can tell which community or list they are opening.

**Changes for members** Show **Your Communities** as a visible heading above
one line explaining the list. Label each whole-row action “Open {community}”.
**Your Week** keeps its list back link and offers a return to the last active
community. **Home** belongs to one community, with its name in the place bar
and a distinct **About** link for community information. Keep “dashboard”
out of visible copy. This covers both plausible sources of confusion.

**Verify** In `communities-dashboard`, `community-home` and `last-community`,
open a row, read About, then return via Your Week. Resolve the remembered ID
against this account’s active list as launch does. Omit the link if missing,
stale or inaccessible. Keep unread summaries and launch behavior.

### Slice 3 · Explain switching once (N4)

- **Status:** in progress
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** A second active membership teaches switching at the point of use.

**Changes for members** On the first arrival with the name visible, show
“You’re now in {community}. Switch communities from its name at the top.”

Record a one-time prompt privately for the account on its first transition
from one to two active memberships. Cover join, creation and reactivation.
Consume it once on arrival in that community, after setup if necessary.
Never expose a membership count to the other community.

**Verify** Extend `community-switcher` and `first-community`. Test a second
join, repeat navigation, competing tabs, a revoked target, a third community
and sign-out. No stale name, repeated toast or hint on a detail bar.

### Slice 4 · Choose delivery and text an invitation (I1, I2)

- **Status:** in progress
- **Parity:** J1
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Invitation delivery at 390px and 320px](mockups/phone-playtest-follow-ups/4.html)

The user approved this study on Dec 20, 2026.

**Outcome** An inviter can generate once, then send the complete invitation
from their own phone (Decision 2).

**Changes for members** Ask for “Their email address” with “The person
you’re inviting, not you.” Reject the inviter’s own normalized address on
both paths with “That’s your email. Enter theirs.” Explain the choice before
submission. **Text or copy it myself** creates a link without delivery.
**Email it for me** asks Folkstead to email it.

In `libs/invitations`, preserve admin permissions, delivery retries, recipient
binding, expiry, revocation and existing no-email and direct-member rules.
Reuse `invitationMessage` and `shareInvitationUrl` for every generated result.
Never place admin-only labels in the message.

- Show a non-selectable preview block with “Not sent yet. Text it to them
  yourself.” and primary **Text invitation** where available. For Copy alone
  explain how to paste the invitation. Keep **Link generated** with
  “Folkstead didn’t send this one.” in the list. Never claim delivery after
  handoff. The member chooses Messages, contact and Send.
- Offer Text in the phone layout (`usePhone`) and native phone shell.
  On a **fresh tap** after creation call `navigator.share({ text })` with
  the join URL inside the text. Silently handle `AbortError`. Never open
  another app after cancellation. Without Web Share use `sms:&body=` on iOS
  and `sms:?body=` on Android, appending `encodeURIComponent(text)`.
- In the Android Capacitor shell (`apps/native`) verify the SMS draft opens
  outside the WebView. If needed, use a narrowly scoped native draft intent.
  Preserve origin restrictions, handle a missing handler and never send.
- On desktop offer **Copy invitation** even when Web Share exists. Keep
  Copy as the phone fallback, alone if neither handoff is available. Offer
  inline retry on failure. If clipboard access fails, offer
  **Select full message** to focus and select the message in a temporary
  read-only field for system Copy. Keep the preview non-selectable. Never
  regenerate on retry or offer a known expired, accepted or revoked link.

**Verify** Extend `copyable-invitations`. Stub Web Share to resolve, reject
with AbortError and fail. Check self-address, both paths, exact SMS forms with
Unicode, newlines and URL punctuation, Copy alone on desktop with and without
Web Share, full selection after clipboard denial, and revocation. On a phone
and in the Android app inspect the full message and working public join URL,
cancel and return without error or another invite.

### Slice 5 · Start at account creation from a link (J1)

- **Status:** in progress
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** A signed-out person knows why Folkstead is asking for an account.

**Changes for members** Lead with “You’re invited to a community on Folkstead.”
and the create-account form, then “Already have an account? Sign in”.
Omit the community creation pitch in this context.

In `router.tsx` use `/sign-up` with a validated invitation `next` only for
the initial signed-out redirect when enrollment preview is unavailable.
In `routes/auth.tsx` preserve `/sign-in` for explicit sign-in, changing
accounts, Join session expiry and verification callbacks. Each keeps the
same safe return destination. Preserve age checks, permitted signed-out
enrollment and separate Join confirmation with current guidelines.

At entry and recovery, say “If the invitation message names an email
address, use that address. If it came by email, use the address that
received it.” Keep the same generic
unavailable response for a mismatch, expiry, use or revocation. In
`InvitationUnavailable` offer verification, switching accounts or requesting
a fresh link without displaying an expected address, community or membership.

**Verify** Extend `auth.journey.spec.tsx`, `first-community` and
`username-sign-in`. Try a first visit, explicit sign-in, verification return,
Join 401, unbound enrollment, a hostile return URL and ordinary sign-in.
Compare unavailable cases. Open both texted and emailed invitations with
the wrong account, switch to the right account and reach Join.

### Slice 6 · Make the inbox step clear (J2)

- **Status:** in progress
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** People can find, retry or correct their verification request.

**Changes for members** Show the entered address, “Open the link we sent to
finish, on this phone if you can.”, **Resend verification email** and **Wrong
address?** back to registration with the invitation preserved.

Give verification and invitation emails a short explanation and a URL on its
own line. Update mail fixtures and helpers that parse the entire body as a
URL. Keep responses neutral about account existence and memberships.

**Verify** Extend `auth.journey.spec.tsx` and `first-community`. Follow both
emails through the test inbox, change the address and retry a failed resend.
Check generic recovery and duplicate sign-up responses.

### Slice 7 · Continue to Join after verification (J2)

- **Status:** in progress
- **Parity:** A8
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** Successful invitation signup returns to the pending invitation.

**Changes for members** Verify on the same phone and arrive signed in at
Join. Changing devices or losing the original session can require one sign-in.

Require security review for this change. Check Better Auth’s auto sign-in and callback
behavior against `apps/api/src/auth/auth.ts` before enabling it. Bind session
creation to a fresh, single-use signup verification in the initiating browser
and intended account. Preserve the validated local return path through
resend. If the built-in switch cannot enforce this, scope continuation to
that signup in the app. Never silently replace a different session or turn
an old link, recovery or address change into a login. Refresh session state
and recheck eligibility at Join. Verification grants no community access.

**Verify** In API auth tests, `auth.journey.spec.tsx`, `first-community` and
`username-sign-in`, exercise same-phone success, another device, link replay,
expired proof, a stale tab, a different signed-in account, revoked invitation
and changed guidelines. Recheck the full Slice 4–7 path together.

### Slice 8 · Walk through setup (S1)

- **Status:** in progress
- **Parity:** J3
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Member and owner setup at 390px and 320px](mockups/phone-playtest-follow-ups/8.html)

The user approved this shared study on Dec 20, 2026. Slices 8 and 11
share it. Each drops its own link when it ships. Slice 11 deletes the file.

**Outcome** Members finish Community Setup without navigating Back (Decision 1).

**Changes for members** Show one step at a time, “Step 2 of 5” with actual
progress, and a tray with **Save and continue** and **Skip**. **Do this later**
leaves setup resumable at every step. End with **Go to Home**.

Let `routes/setup.tsx` and `setup/setup-return.tsx` coordinate the existing
editors. Merge account and membership steps once, respecting optional features,
device notification availability, recovery and admin requests to repeat.
Keep the ordered step IDs for this account and membership through saves,
refresh and resume. Reconcile progress with the server. Saving Usual Times
can remove the step and finishing account setup can remove a whole group
from `mergedSteps`. Count completed steps in the original total, skip
unavailable steps and start a fresh sequence for a repeat request.
Use a validated setup return only while in the walk-through. Advance after a
confirmed save or explicit skip, reload `SetupService` state and retry partial
progress safely. Do not infer consent or mark an unfinished step done.
Account-only setup returns to Your Communities.

**Verify** Extend `guided-setup`, `usual-times` and `setup.journey.spec.tsx`.
Save a profile and times, skip, pause, refresh, resume and finish without
Back. Check stable numbering as Usual Times and the last account step finish.
Test a failed save, denied notifications, repeat and switching communities.
Standalone editors keep their existing destinations.

### Slice 9 · Explain Usual Times (S2)

- **Status:** in progress
- **Parity:** P1
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** Members understand which blocks to include.

**Changes for members** In `libs/usual-times`, keep **Usual Times** as the
destination. Head the grid “When are you available for group meetups?” Add
“Include times you already keep for other groups. These are times you could
meet, not a promise to come.” Keep “Organizers see how many members a time
suits, never who.” Preserve the account scope, carried Yes and call badge notes.

**Verify** In `usual-times`, save and confirm a block outside setup and stay
on the page. Check the same guidance during setup and the advance with Slice 8.

### Slice 10 · Step through community creation (C1, C2)

- **Status:** in progress
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** A missed field cannot look like successful creation (Decision 1).

**Changes for members** In `libs/communities/web`, go from details to theme
and optional logo, then guidelines. Preselect a theme. Keep **Continue** or
**Create community** in view in the tray. Offer **Start from suggested
guidelines** with editable text, preserving any draft.

Add a scoped exception to the style guide to mark required fields explicitly
on this form. Keep semantic required attributes and use `noValidate`. Let
people submit incomplete steps. Show associated inline errors, focus the first,
and announce a count such as “2 fields need attention” beside the action.
Return to the affected step on server errors. Keep inputs through Back and
retry. Retain duplicate protection and separate recovery for a failed logo.

**Verify** Extend `first-community`, `community-themes` and
`communities.journey.spec.tsx`. Continue with the default theme, submit empty
guidelines, correct them and retry a failed logo. Only one community exists.

### Slice 11 · Confirm creation and offer the next steps (S1 owner path, C3, C4)

- **Status:** in progress
- **Depends on:** Slice 8
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Member and owner setup at 390px and 320px](mockups/phone-playtest-follow-ups/8.html)

**Outcome** The new owner can get from successful creation to a first meetup.

**Changes for members** Under “What brings you together?” say “You can set up
a regular meetup next.” Keep the answer as text. After a confirmed creation
and any logo recovery, show “{name} is ready.” Start the Slice 8 walk-through
with invitations, **Plan your first meetup** with **Repeat** visible, then
the owner’s profile and outstanding steps. Skip unavailable features.

Use the shared setup progress and return behavior from Slice 8. Keep owner
steps scoped to this creation and resumable without repeating writes. Leave
the generated invitation available until the owner chooses to continue.
Sending or scheduling always needs its own action.

**Verify** In `first-community`, `guided-setup` and `communities.journey.spec.tsx`,
enter “every Tuesday”. Confirm nothing was scheduled, text or copy an invite,
choose weekly repetition explicitly and finish. Check skip, resume, Meetups
off and integration with Slices 4 and 10.

### Slice 12 · Find, change and remove a reply (M1)

- **Status:** in progress
- **Parity:** M1
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** Everyone can see why they can or cannot reply.

**Changes for members** Show “You’re hosting” at the reply position for a
one-off organizer. For eligible members, **Change** and a saved agenda reply
chip open the same sheet with equal rows for **Yes**, **Maybe**, **No** and
**Remove my reply**. Keep the three existing answers.

Use `reply-control.tsx` and the server’s eligibility rule. Keep one-tap first
answers, hybrid mode selection, series organizer replies, private reasons
and revision checks. Separate the chip from the row link.

**Verify** Extend `meetup-reply`, `communities-dashboard` and
`attendance-privacy`. Host, reply, change, remove and reply again on a
Meetup and from Your Week. Try a stale revision, cancelled date and failed
read after save. Check that private names stay hidden.

### Slice 13 · Pick and refine a time (M3)

- **Status:** in progress
- **Parity:** M7
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Choose and refine a Meetup time at 390px and 320px](mockups/phone-playtest-follow-ups/13.html)

The user approved this study on Dec 20, 2026.

**Outcome** Organizers see the fit of the whole proposed window.

**Changes for members** In **When**, say “Pick a time. Suggestions come from
the usual times {x} of {y} members shared.” Give each card a radio-style
selection and **Use this time**. Offer start chips within that day part.
Keep the [day-part cards](meeting-slot-discovery.md) counting all x sharers
among y active members. After a valid date, start and duration, picked or
typed, show “Suits {n} of {z} members” for that window. Explain that z
counts only sharers with a usable saved time zone. Others have unknown
availability. Omit the window count when nobody qualifies.

In `libs/usual-times` add a community-scoped, count-only endpoint over
`usuallyFreeMembers`. Derive the active cohort on the server. Accept only
a validated instant and duration, never member filters. Count the whole
window in each member’s saved zone. Day parts mean nearby times may tie.
`meetup-form.tsx` resolves clock ambiguities, refreshes on every relevant
change and discards superseded counts. Leave manual entry usable on failure
or no data. Keep Find a Time’s separate ballot controls.

**Verify** Extend `suggested-times` and API tests. Pick, refine and type the
same time, then cross noon or a zone boundary and vary duration. Check no
sharers, late responses, no identifiers and identical counts for equivalent
windows. A legacy grid missing a zone counts only on the broad cards. Retain
Partial parity for finer-grained schedules.

### Slice 14 · Project monthly dates safely (M4)

- **Status:** in progress
- **Parity:** M9
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** The series engine can compute monthly dates without changing
existing schedules or enabling new proposals yet (Decision 3).

Extend the Drizzle rule constraint in `libs/meetups/api` and migrate existing
rows unchanged. Store monthly weekday and position (first through fourth or
last) with each monthly rule. Replace fixed-interval assumptions in
`meetup-series.ts`, lookup, rollover and following-date edits with calendar
math in the planning zone. Keep stable ordinals, inclusive end dates, clock
rules, saved exceptions, cancellations and the eight-week browse window.
Do not reinterpret legacy imports.

**Verify** Migrate daily and weekly fixtures and compare projections. In
`meetup-series.spec.ts` and persistence tests advance the clock through a
year of third and last Thursdays, including five-Thursday months, leap day,
clock changes, skipped dates, exact lookup and concurrent materialization.

### Slice 15 · Review and create a monthly series (M4)

- **Status:** in progress
- **Depends on:** Slice 14
- **Parity:** M9
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** Members can propose a standing monthly meetup (Decision 3).

**Changes for members** **Repeat** offers “Monthly on the third Thursday”
from the selected date. Offer **Last** for a fifth occurrence and allow last
when a fourth is also last. Show the exact rule and dates in **Review dates**.

Expose monthly proposals only with Slice 14’s persisted rule and calendar
projection. Validate the rule against the anchor in the contract and server,
include it in retry and revision checks, and review date changes before saving.
Keep individual exceptions separate from changes to following dates.

**Verify** In `meetup-series`, review and save, browse across clock changes,
reply, change one date and following dates, cancel and reopen. Compare preview
to saved dates, reject stale reviews and recheck daily and weekly creation.

### Slice 16 · Suggest another time privately (M5)

- **Status:** in progress
- **Depends on:** Slice 13
- **Parity:** M7, M8
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Suggest another Meetup time at 390px and 320px](mockups/phone-playtest-follow-ups/16.html)

The user approved this study on Dec 20, 2026.

**Outcome** A member can volunteer a named alternative without linking
it to an answer. The organizer reviews its fit before changing the time.

**Changes for members** Offer **Suggest another time** for “The time doesn’t
work” after No or Maybe. Make the identical action available independently
of any reply, including Yes or no answer. Explain before explicit submission
that the organizer will see the sender’s name, date and start. Warn that
in a small group reply and reason totals may help them guess the sender’s
answer. **Change the time** opens Slice 13’s form prefilled with the proposal
and its live count. Find a Time remains the organizer’s vote.

Keep suggestions separate from RSVP writes, lists and reason totals.
Maybe gets no stored decline reason. Never infer consent from a reply.
Store one replaceable, withdrawable suggestion per member and current Meetup
revision. Give the organizer only the volunteered suggestion, with no answer,
reason, origin or reply-linked timing. Changing a reply cannot change the
suggestion. Expire it on rescheduling, cancellation or lost access. Keep it
out of broadcasts and check membership and organizer authority on every read.
Use the visibility check from private Meetup feedback. A block in either
direction prevents sending or editing and hides prior suggestions from the
organizer. Keep withdrawal possible. Sharing a name on a No reply neither grants nor requires consent to a suggestion.

**Verify** Extend `meetup-decline-reasons`, `meetup-reply` and
`attendance-privacy`. Compare only the organizer’s suggestion fields for
identical suggestions across answer states. Declining alone sends none.
Check the small-group warning, both block directions before and after sending,
withdrawal, stale submissions, a non-organizing owner, feature switches and
prefill without saving. Retest carry-over of eligible Yes replies.

### Slice 17 · Tap a Chat bubble for actions (H1)

- **Status:** in progress
- **Merge:** after testing

Picked for a build from merged Plan PR https://github.com/folkstead/folkstead/pull/452 (8e71ee25700ca61934ab89ef47e9a7ca6ee45f87) on 2026-12-21.

**Outcome** Touch users can discover Message actions without a tutorial.

**Changes for members** Tap ordinary bubble content or hold for 500ms to
open the sheet once. Remove the one-time hint. Keep links, cards, buttons,
reactions, photos, selection, keyboard access and mouse controls independent.

In `libs/chat/web/src/chat-message.tsx` distinguish a tap from scrolling,
movement, cancellation, another finger and the click after a hold. This
extends [Community Chat](community-chat.md). Reserve photo gestures for the
[separate double-tap heart](chat-follow-ups.md).

**Verify** In `chat-conversation`, `chat` and `chat-photos`, tap, hold, scroll
and follow a link. Check focus return, unchanged reading position, no repeat
sheet and no bubble action on a photo tap or double tap.

### Slice 18 · Keep private account details (P1)

- **Status:** in progress
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Private details and community profiles at 390px and 320px](mockups/phone-playtest-follow-ups/18.html)

The user approved this shared study on Dec 20, 2026. Slices 18–21 share
it. Each drops its own link when it ships. The last one deletes the file.

**Outcome** One private account draft supplies future profile defaults
(Decision 4), independent of existing memberships.

**Changes for members** **Your Details** in the account menu opens with
“Only you can see this. Each community sees only the profile you make there.”
Save an optional preferred display name, About Me, Interests, Town or Region, Website
and Birthday, with per-field preferences about future use. Explain fixed
audiences. Birthday starts private. No cross-community recipient lists.

Use authenticated self-only account storage and endpoints with revision
checks. Never expose these details in community APIs, directory, staff or
other account responses. Start blank, with no signup or legal name fallback.
Include private data in account lifecycle handling, including deletion.

**Verify** Extend `isolation` and `profile-dates`. Save, reopen, edit, clear,
sign out and change accounts. Test another account, an owner, stale updates
and deletion. No community or membership response changes.

### Slice 19 · Add a private account photo (P1)

- **Status:** in progress
- **Depends on:** Slice 18
- **Parity:** D2
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Private details and community profiles at 390px and 320px](mockups/phone-playtest-follow-ups/18.html)

**Outcome** A photo can belong solely to the account.

**Changes for members** Choose, replace or remove a private photo in Slice
18’s **Your Details**. Preview who could see a future community copy.

Use a distinct account-only storage scope and authorized reads. Reuse image
validation, crop and re-encoding. Clean up failed, replaced and deleted
uploads. No public URL, shared community cache key or automatic publication.

**Verify** Extend `profile-photos` and `isolation`. Attempt a foreign read,
replace on two devices, fail an upload and delete the account. A membership
photo never changes.

### Slice 20 · Review a copy at join or creation (P2)

- **Status:** in progress
- **Depends on:** Slice 19
- **Parity:** D2, D5
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Private details and community profiles at 390px and 320px](mockups/phone-playtest-follow-ups/18.html)

**Outcome** A new membership can start with an independent, confirmed copy
including Slice 19’s privately stored photo (Decision 4).

**Changes for members** At Join or Create, prefill the editable membership
name only from an explicit preferred display name in Your Details. Otherwise
leave it blank. A direct invite keeps its editable suggested name first.
Never substitute a signup or legal name or fill the community’s title.
Explain name visibility before submission.
Only the confirmed display name is needed to start the profile. Immediately
after admission offer one optional **Start from your details** review before
continuing setup. Show each matching value and effective audience, allow
editing or omitting each, and allow starting fresh. Warn once, before reuse,
“Using the same details in more than one community can let people recognize
you in both.”

- `default-profile-fields.ts` currently seeds random IDs. Introduce stable
  default keys unique in each community. Skip legacy fields without proven
  provenance, custom lookalikes, incompatible types, archived or disabled
  fields. Never guess from labels or positions. Show the current destination
  label and help. Retire the match if an owner edits either and recheck
  the field revision on save so a repurposed field cannot receive a copy.
- Compose self-only data with the destination schema in the app. Copy only
  confirmed rows under current membership, policy and revision checks.
  Never exceed the destination policy or silently widen a preferred audience.
  Leave a value out if the preference cannot be met. Keep the existing
  [Community Visible confirmation](community-admin.md#slice-9--community-visible-fields)
  for text and links. Never import recipient IDs or grants.
- Dates and milestones copy at most as **Only me**. Sharing and celebration
  each require separate local consent later. Copy photo bytes to a new
  community-owned asset. Never retain a source pointer or link identities.
  Keep a failed copy safely retryable without rejoining or recreating.

**Verify** In `member-names`, `isolation`, `profile-dates`, `profile-photos`
and `first-community`, join one community and create another. Compare skipped
and edited rows, blank preferences, direct invites, name collisions, changed
policy mid-review, renamed or repurposed fields and same-label custom fields.
Verify no pre-confirmation disclosure, no celebration, and independent
photos after replacing the original. Recheck both setup paths.

### Slice 21 · Override a community profile (P3)

- **Status:** in progress
- **Parity:** J6, D2, D5
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

Mockup: [Private details and community profiles at 390px and 320px](mockups/phone-playtest-follow-ups/18.html)

**Outcome** Members can change a community value, its audience or both.

**Changes for members** Edit Profile makes local scope clear. Add a local
display-name edit. Today creation and Join accept a name but the profile
editor only reads it. Keep fixed visibility explicit, allow removing optional
values and offer only policy-permitted audiences.

Use the existing profile editor, sharing confirmations and transaction-level
display-name uniqueness rule. Preserve historical create retries and never
update account defaults or another membership. This works on a profile made
from scratch, so it can start independently of copy review.

**Verify** In `member-names`, `profile-dates` and `isolation`, rename,
change only an audience, edit a shared value and remove a field. Check
reconfirmation, concurrent name conflicts and unchanged other profiles.
Repeat on a copied profile with Slice 20.

### Slice 22 · Choose whether to share a name on a No reply (M2, G1)

- **Status:** in progress
- **Depends on:** Slice 12
- **Parity:** M6
- **Merge:** after testing

Picked for a build by the user on 2026-12-20.

**Decision G1 · Dec 20, 2026.** The user chose “Let each member opt in
to showing their name on a No reply.”

**Outcome** A member can tell the organizer alone that they cannot come.
A No reply starts unnamed. Unanswered invitations stay unnamed.

**Changes for members** Keep Slice 12’s one-tap No. Before answering,
explain that No saves without a name and sharing is optional. After saving
No, offer **Show my name to the organizer** alongside the optional reasons
and in **Change** for eligible No replies. Explain in Change when someone
needs to remove an older reply and answer again before they can share.
The organizer cannot share a name with themselves. Identify the organizer by
the name they use in the community. Explain
that only this organizer will see the member’s name on this reply and
that reason totals can let someone guess a reason in a small group. Keep
this warning beside the reasons while the member is sharing their name.

Sharing takes a separate, explicit action. Show the saved choice and
offer **Hide my name** without changing the answer or reason. Skipping,
closing the sheet or choosing a reason never grants consent. Use the same
reply control on the Meetup, in Your Week and on shared Chat cards.

On the Meetup detail page, show the organizer a separate **Who Said No**
list of volunteered community names only. Keep the existing counts and
Yes and Maybe list. Give no name access by owner or admin role. Keep
names out of shared cards, Chat notices, alerts and broadcasts. Keep
reason totals separate, available only to the organizer and owners, with
no member identifiers or links to names. Slice 16’s suggestions and their
consent remain independent in both directions.

**Privacy and saving** The profile setting **Show my name on Meetups
I’m attending** continues to govern Yes and Maybe. Neither setting it
nor clearing it changes a No reply’s separate choice. With Attendee Names
off, suppress all No names and new sharing. Keep withdrawal available
while replies are open. Re-enabling the switch can show only an existing,
unwithdrawn choice for the same reply and organizer.

Store affirmative consent on the current No reply, scoped to the
community, responding membership, Meetup date, proposal revision and
organizer membership. Record whether the choice was available when the No was first saved.
Reject sharing on legacy replies without that record. Writes from older
clients that omit the choice clear any consent, including reason edits.
Keep legacy replies unnamed. A member can remove a legacy No and submit a
new No to make a fresh choice. A current client can preserve the saved choice when editing only a reason. Changing away from No or removing the reply
clears it. A later No starts unnamed. Never carry consent to a new
proposal, another series date or a replacement organizer.

Check the proposal revision, expected RSVP version and intended organizer
on save. Include the choice in retry and read-back checks. A stale or
replayed request cannot restore withdrawn consent. Recheck Meetups,
Attendee Names, active memberships and organizer identity on the server.
Use private feedback’s visibility check for both block directions. A
block or lost access hides names and prevents new sharing without
preventing an otherwise eligible member from declining anonymously or
withdrawing consent. Stop showing names when replies close or the Meetup
is cancelled. Preserve ordinary RSVP eligibility, including series hosts.

In the behavior PR, update [Meetups and Chat](meetups-and-chat.md),
[Meetup follow-ups](meetup-follow-ups.md), the [M6 parity row](virtue-crew-parity.md),
Help and the public Privacy Policy to describe the separate choice and
its limits. Follow the existing review rules for public policy wording.

**Verify** Extend `attendance-privacy`, `meetup-reply`,
`communities-dashboard` and `meetup-decline-reasons`, with focused API
and reply-control tests. At 390px and 320px, decline, skip, share, edit
a reason, hide, remove and reply again from each entry point. Compare
saved state and server responses for the author, organizer, non-organizing
owner, admin and ordinary member. Only the organizer gets volunteered
names. Counts stay correct and no reason is linked to a name.

Check existing and older-client replies, unanswered invitations, both
profile setting values, switches off and back on, blocks in either
direction, inactive memberships, wrong community, organizer mismatch,
series dates, rescheduling, cancellation and closing time. Retry after
a failed read and race a stale save against withdrawal. Confirm Yes and
Maybe sharing, attendance notices and independent suggestions keep their
existing rules.

### Slice 23 · Decide what later account edits do (P4, G2)

- **Status:** not kept

On Dec 20, 2026, the user chose to keep existing community profiles
independent when someone edits Your Details.

**Outcome** By default editing Your Details leaves every existing copy alone.

**Changes for members** If chosen later, **Update in…** offers individual
communities, all unchecked, after an account edit. Reuse Slice 20’s review
for each target. Compare local overrides, reconfirm changed shared values,
preserve separate date consent and retry failures per community. Never
propagate through a live link.

**Verify** Extend `isolation` and `profile-dates`. Change a private default.
Cancel, then update just one profile. Confirm the second community and
its audiences are unchanged even after a partial failure or lost access.

### Slice 24 · Decide whether a text link can omit the address (I3, G3)

- **Status:** not kept
- **Parity:** J1

On Dec 20, 2026, the user chose to keep requiring the recipient email for
text invitations in communities that require verified email.

**Outcome** Unless approved, Slice 4 retains the email field wherever
[community email policy](community-email-policy.md) requires it.

**Changes for members** The proposed alternative lets the inviter omit the
recipient email on the self-delivery path. Warn that anyone with the forwarded
link could use it once. The recipient must still verify their own email.

If approved, update that policy in the same PR. Distinguish the new kind of
link from email-free enrollment and direct addition. Bind it to its original
verification requirement across policy changes. Enforce expiry, revocation
and atomic single use. Retain recipient binding for addressed invitations,
signed-out preview limits and Decision 2’s delivery boundary.

**Verify** Extend `copyable-invitations`, `username-sign-in` and API
`unbound-invitations.spec.ts`. Try forwarding, competing acceptances, expiry,
revocation, a policy change and an unverified account. At most one eligible
membership results.

## Considered and set aside

- A persistent rail or Communities tab takes space from the four primary
  destinations. More and the account menu give people a second way in.
- Server-sent SMS needs a separate provider, budget and consent decision.
  Hosting, deployment and migration of real community data are outside scope.
- Parsing recurrence from a description is unpredictable. Offer Repeat instead.
  Keep three replies. Finer-grained availability would need a separate grid.
- A visible menu on every Chat bubble crowds a 320px screen. Preserve the
  keyboard button and test for accidental taps while scrolling.
- A live account-profile link could publish edits without reconfirmation.
  Copying another membership is a separate [earlier proposal](accounts-and-owner-access.md).

[nav]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/main.tsx#L416-L445
[about]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/main.tsx#L453-L485
[routes]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/main.tsx#L119-L148
[invite]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/admin.tsx#L495-L560
[auth]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/auth.tsx#L46-L110
[setup]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/setup.tsx#L81-L164
[times]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/free-time.tsx#L40-L133
[code]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/crew-information.tsx#L13-L63
[reply]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/meetups.tsx#L1483-L1555
[attendees]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/meetups.tsx#L1128-L1146
[slots]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/meetups.tsx#L1880-L1899
[move]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/meetups.tsx#L1405-L1426
[repeat]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/meetups.tsx#L844-L862
[dates]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/meetups.tsx#L629-L686
[hold]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/chat.tsx#L2116-L2159
[profile]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/profile.tsx#L201-L222
[privacy]: https://github.com/octadecimal/virtue-crew/blob/9d1cc5e21318a21556c43886f8e9bfcc8dfe72b4/client/src/profile.tsx#L448-L493
