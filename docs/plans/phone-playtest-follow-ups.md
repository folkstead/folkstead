# Phone playtest follow-ups

**Status:** active

Proposed Dec 20, 2026, after a first-time member tried Folkstead on a phone.
Slices 1–22 have merged and 23–24 are not kept. Slices 25–28, added
Dec 24, 2026 from review and CI findings, were picked for a build that day.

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

- **Status:** merged in #468
- **Parity:** X1
- **Merge:** after testing

The phone place bar uses a bordered switcher with an accessible unread dot.
More opens the same switcher from every community page, including details.
The account menu links directly to Your Communities.

Rules:

- The place bar and More share account-scoped choices. More closes first
  and its bottom-bar button receives focus when the switcher is dismissed.
- Use fresh account overview totals for unread items in other communities.
  Include no dot if that read fails. Membership-list failure has its own retry.
- Switch to the matching section when available and to Home otherwise.
  Preserve the four eligible tabs, role filtering, and Help as the last row.

### Slice 2 · Tell the destinations apart (N3)

- **Status:** merged in #457
- **Merge:** after testing

Your Communities has a visible title, a short explanation and “Open
{community}” rows. Your Week links to the list and can return to the last
community. Home identifies the current community and links separately to About.

Rules:

- Resolve the remembered community through the launch resolver and a fresh
  active membership list for the current account. Omit the return link if
  the membership cannot be confirmed.
- Reserve room for the return link during membership checks so Your Week
  stays in place.
- Keep the whole row clickable and retain its unread and activity summaries.

### Slice 3 · Explain switching once (N4)

- **Status:** merged in #460
- **Merge:** after testing

On the first visit to their second active community with its name visible,
members see a brief hint explaining where to switch. The hint waits for them
to leave setup.

Rules:

- Record the target privately in the membership activation transaction for
  invitations, creation, and restored access.
- Retire the hint at upgrade for active accounts already in two or more
  active memberships.
- Recheck active membership when claiming the hint. Only a focused, visible
  tab can attempt the claim, only one tab can win it, and removing the target
  retires it for the account. Pause the hint during Home's access checks and
  resume it only when the same arrival is eligible again.
- Use the current community name and clear the hint when its account or
  community changes.

### Slice 4 · Choose delivery and text an invitation (I1, I2)

- **Status:** merged in #464
- **Parity:** J1
- **Merge:** after testing

Inviters choose **Text or copy it myself** to create a link for their own
message, or **Email it for me** to request delivery. On a phone, **Text
invitation** opens sharing or a Messages draft on a separate tap. Desktop
and phone have **Copy invitation** with a full-message selection fallback.

Rules:

- Both email-addressed options reject the inviter’s own normalized address.
  Verified-email communities still require the recipient’s address.
- The complete message carries the join URL, recipient restriction and
  expiry. Private admin labels stay out of the message. Existing no-email
  and direct-member permissions apply.
- Sharing cancellation is silent. A failed handoff can be retried with the same
  link. Folkstead sends email only on the email path. Drafts leave contact
  selection and sending to the inviter.

### Slice 5 · Start at account creation from a link (J1)

- **Status:** merged in #461
- **Merge:** on green

Signed-out invitation recipients land on account creation when the enrollment
preview is unavailable. The page explains which email to use and offers
existing members a direct Sign in link.

Rules:

- Preserve a validated invitation return throughout account creation,
  explicit sign-in, account switching, Join session expiry and verification.
  Explicit sign-in, account switching, Join session expiry and verification
  callbacks go through Sign in.
- Keep the age requirement, eligible signed-out username enrollment and the
  separate Join confirmation with current community guidelines.
- Use the same unavailable page for mismatched, expired, used and revoked
  invitations. Offer verification, switching accounts and requesting a new
  link without disclosing the recipient, community or membership.

### Slice 6 · Make the inbox step clear (J2)

- **Status:** merged in #479
- **Merge:** on green

After signup, **Check Your Email** shows the entered address, the instruction
to open the link, **Resend verification email** and **Wrong address?**.
Verification and invitation emails explain themselves before the link.

Rules:

- Say a verification email was sent only after a send succeeds. A failed send
  keeps the address and the retry, with the error inline.
- **Wrong address?** stays on the same registration address, so an invitation
  return is preserved. Keep the name and email for correction and ask for the
  password and age confirmation again.
- A duplicate signup gets the same step as a new one.
- A mail with a link states the link alone on its own line. Read it from that
  line, never by parsing the whole body. Password recovery mail is the link
  alone.

### Slice 7 · Continue to Join after verification (J2)

- **Status:** merged in #486
- **Parity:** A8
- **Merge:** on green

Verify a signup from an invitation on the same phone and arrive signed in at
Join. Another device or browser asks for one sign-in first.

Rules:

- Better Auth’s `autoSignInAfterVerification` stays off. It signs in whichever
  browser opens the link and replaces a different session.
- Sign in only from the link that first verifies an account created from an
  invitation, opened within an hour in the browser that created it. The proof
  is single use.
- A recovery, address-change or already used link never signs anyone in, and
  neither does a signup for an address that already has an account.
- A repeat signup from the same browser keeps the continuation only with the
  same password and invitation.
- The continuation never stores an invitation token in the clear. The return path
  is sealed under the browser’s secret, and expired records are swept hourly.
- Never replace a session. Signing in or out, or changing the password, ends
  the continuation.
- Return only to the invitation path the signup gave, held on the server.
  Verification grants no community access, and Join checks eligibility again.

### Slice 8 · Walk through setup (S1)

- **Status:** merged in #475
- **Parity:** J3
- **Merge:** on green

Setup walks members through the existing editors one step at a time and keeps
the original progress count through a save, pause, or refresh. Members can
skip a step, resume from Home or Your Communities, and finish without Back.

Rules:

- Keep the order scoped to the account and membership and start a fresh
  sequence for each repeat request.
- Advance only when the server confirms the step is settled or the member
  explicitly skips it. Keep photo, profile, account recovery, Usual Times,
  and notification writes in their existing scopes.
- Finish community setup into Home and account setup into Your Communities.
- Reuse the [Virtue Crew setup][setup] pattern for advancing after a confirmed
  write and the [shared availability editor][times] pattern for separate
  settings, with independent Folkstead account and membership checklists.

### Slice 9 · Explain Usual Times (S2)

- **Status:** merged in #462
- **Parity:** P1
- **Merge:** on green

The account editor and the existing setup checklist lead to the same grid.
It asks when members are available for group meetups and explains that they
can include time kept for other groups without committing to attend.

Rules:

- Save and confirm in the everyday editor stay on Usual Times.
- Usual Times applies across the account. Organizers see totals only. The
  carried Yes and Available to call notes explain where those times are used.
- The existing setup checklist uses the same editor and retains its Back
  link. Slice 8 owns the wizard and advancement.

### Slice 10 · Step through community creation (C1, C2)

- **Status:** merged in #470
- **Merge:** after testing

Community creation now moves through details, appearance, and guidelines. Grove
is selected by default, the logo is optional, and creators can edit suggested
guidelines before submitting.

Rules:

- Keep the current action in the tray and mark required fields on this form.
- Associate errors with their fields, count them beside the action, and focus
  the first field that needs attention on the affected step.
- Preserve the draft through Back and retry. Reuse the creation operation for
  the same request, and retry a failed logo separately.

### Slice 11 · Confirm creation and offer the next steps (S1 owner path, C3, C4)

- **Status:** merged in #485
- **Depends on:** Slice 8
- **Merge:** on green

Creating a community now ends on “{name} is ready.” and a walk-through for the
owner: invite someone, plan the first meetup, then finish their own profile.
The purpose field says a regular meetup can be set up next.

Rules:

- The purpose stays plain text. Nothing is scheduled or sent from it, and an
  invitation or meetup each needs its own action.
- The invitation step keeps its link until the owner continues. It lives only
  in that tab and is cleared on moving on or signing out.
- **Plan your first meetup** opens the meetup form, where Repeat is chosen, and
  returns to setup. The step reads saved meetups, so resuming never proposes a
  second one. Meetups off drops the step.
- Owner steps use Slice 8's progress in the creating tab. Finishing or
  dismissing community setup ends them.

### Slice 12 · Find, change and remove a reply (M1)

- **Status:** merged in #472
- **Parity:** M1
- **Merge:** on green

One-off organizers see “You’re hosting” in the reply tray. **Change** on
Meetup details and the separate reply chip in Your Week’s Agenda open the
same sheet with **Yes**, **Maybe**, **No**, and **Remove my reply**.

Rules:

- Keep the **Reply** button available for eligible confirmed Meetups without an
  answer. Show a focused message in Your Week when a reschedule moves a reply’s
  original row.
- Keep one-tap first answers on Meetup details and in **Needs reply**, hybrid
  mode selection, and replies for eligible series organizers.
- Use server eligibility, the proposal revision, and the viewer’s reply
  version for writes. Keep decline reasons private and preserve attendance
  naming rules.

### Slice 13 · Pick and refine a time (M3)

- **Status:** merged in #477
- **Parity:** M7
- **Merge:** after testing

Organizers can pick a day part, refine its start or type a time. Whole
Meetup checks the entire window and explains whose availability is unknown.

Rules:

- Day-part counts include every sharer in the active community. Whole-meetup
  counts include only sharers with a usable saved zone, evaluated in that zone.
- The server accepts a resolved instant and duration only and returns totals.
  Discard superseded results and keep manual entry available without a count.
- Keep Find a Time’s ballot separate. Usual times use day parts, so nearby
  starts may tie.

### Slice 14 · Project monthly dates safely (M4)

- **Status:** merged in #466
- **Parity:** M9
- **Merge:** on green

The Meetup engine projects monthly weekdays and applies calendar changes to
following dates. Daily and weekly schedules keep their original dates and
precision. Monthly proposals remain in Slice 15.

Rules:

- A monthly rule stores the weekday (Sunday is 0) and position (1 through 4
  or -1 for last). Daily and weekly rules leave both fields empty.
- Count one ordinal per calendar month in the planning zone. A fourth weekday
  and the last weekday can differ. Preserve the chosen pattern across shorter
  months, clock changes and edits to unrelated fields.
- Keep the eight-week browse window, inclusive local end date and existing
  clock rules. Saved dates and cancellations reserve their ordinals. Exact
  lookup and rollover can reach dates beyond the window.

### Slice 15 · Review and create a monthly series (M4)

- **Status:** merged in #480
- **Depends on:** Slice 14
- **Parity:** M9
- **Merge:** on green

Organizers can propose a series that repeats monthly, such as on the third
Thursday, and see the rule and dates before saving.

Rules:

- The first date sets the weekday and position. A fifth weekday repeats on the
  last; a fourth that is also last offers both.
- The server checks the position against the first date. It is part of the
  preview revision and the retry fingerprint.
- A change to following meetups that moves a monthly series to another day
  names the new rule in its review. A change to one date leaves the rule.

### Slice 16 · Suggest another time privately (M5)

- **Status:** merged in #487
- **Depends on:** Slice 13
- **Parity:** M7, M8
- **Merge:** on green

Members can privately suggest another date and start, with or without a
reply, and the organizer can open the edit form with it.

Rules:

- Keep suggestions apart from replies, lists, reason totals and broadcasts.
  Never infer one, or consent to one, from a reply or a shared No name.
- Show only the organizer the sender’s name and start. Say so before
  sending, and warn that small-group totals can reveal an answer.
- Keep one replaceable, withdrawable suggestion per member and Meetup
  revision. Expire it on rescheduling, cancellation or lost access.
- A block in either direction stops sending and hides suggestions from the
  organizer. Withdrawal stays possible.
- Filling the edit form from a suggestion saves nothing.

### Slice 17 · Tap a Chat bubble for actions (H1)

- **Status:** merged in #459
- **Merge:** after testing

Touch taps on Chat bubble content and 500 ms holds open one Message Actions
sheet. Removed the one-time gesture hint.

Rules:

- Cancel a bubble gesture on scrolling, movement, pointer cancellation, or a
  second finger. Keep the reading position and return focus on close.
- Give embedded links, cards, buttons, reactions, and photos their own tap
  targets. Preserve selection and mouse and keyboard actions.
- Reserve the photo double tap for the [separate Chat follow-up](chat-follow-ups.md#slice-8--three-more-reactions).

### Slice 18 · Keep private account details (P1)

- **Status:** merged in #476
- **Merge:** on green

**Your Details** saves an optional preferred display name, About Me,
Interests, Town or Region, Website and a month-and-day Birthday. Each
field has a preference for future profiles.

Rules:

- Read and write the signed-in account’s draft only. Start blank, check
  the revision even after clearing and remove the draft on account deletion.
- Preferences grant no visibility. Birthday stays private with celebrations
  off. Existing community profiles stay independent (Decision 4).

### Slice 19 · Add a private account photo (P1)

- **Status:** merged in #484
- **Depends on:** Slice 18
- **Parity:** D2
- **Merge:** on green

Members choose, replace or remove a private photo in **Your Details**, and
choose whether to offer a copy to a future community.

Rules:

- Store it apart from membership photos and serve it only to its account,
  without browser caching. It publishes nothing.
- Check the revision even after removal, and reuse the operation key on a retry.
- Delete replaced and removed files at once; sweep files no row names.

### Slice 20 · Review a copy at join or creation (P2)

- **Status:** merged in #489
- **Depends on:** Slice 19
- **Parity:** D2, D5
- **Merge:** after testing

Join and Create suggest the preferred name from **Your Details**. Right after
admission, **Start from your details** offers the saved photo and matching
fields, and copies only what the member confirms (Decision 4).

Rules:

- A direct invite keeps the inviter’s suggestion. Signup names and the
  community’s name are never filled in.
- Only the default fields of a new community match, by a stable key. Older
  and custom fields never match, and editing a field’s label or help retires
  its match for good.
- Text and links are shared only when ticked, and editing a value unticks it.
  A Birthday copies as **Only me**, with no celebration.
- The copy is atomic, checked against the field revision, and never replaces a
  value. The photo is uploaded as the community’s own file, with no link back.
- The review shows only after joining or creating, and only when Your Details
  holds something to copy.

### Slice 21 · Override a community profile (P3)

- **Status:** merged in #474
- **Parity:** J6, D2, D5
- **Merge:** on green

Members can rename their profile in Edit Profile and see the fixed audience
for their name and photo. They can edit, share, or clear optional details in
the current community.

Rules:

- Name edits use community-local uniqueness and retain historical create retries.
- Editing a shared value requires choosing its audience again. Sensitive dates
  start private, and celebration consent is a separate choice.
- Verify renaming, name conflicts, and sharing in `member-names`,
  `profile-dates`, and `isolation`. Repeat on a copied profile with Slice 20.

### Slice 22 · Choose whether to share a name on a No reply (M2, G1)

- **Status:** merged in #483
- **Depends on:** Slice 12
- **Parity:** M6
- **Merge:** on green

A No still saves with one tap and unnamed. Where a community shows attendee
names, the member can then choose **Show my name to the organizer** and later
**Hide my name**, on the Meetup, in Your Week and on shared Chat cards. The
organizer sees those names in a separate **Who Said No** list.

Rules:

- Sharing is a separate, explicit choice for one reply and one organizer.
  Saving No, skipping, closing the sheet and choosing a reason never grant it,
  and neither do older replies or older clients.
- Changing or removing the answer, a new proposal revision, or removing the
  member or organizer ends the choice. A block in either direction, closed
  replies or cancellation hide the name.
- Owner and admin roles give no access to names. Keep them out of shared cards,
  Chat notices, alerts and broadcasts, and apart from decline-reason totals and
  date suggestions.
- With Attendee Names off, show no No names and accept no new sharing, but keep
  withdrawal available while replies are open. The attendee-name profile
  setting does not change this choice.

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

### Slice 25 · Clear a stored invitation link everywhere it ends

- **Status:** in progress
- **Merge:** on green

Picked for a build by the user on 2026-12-24.

Found in the review of [#485](https://github.com/folkstead/folkstead/pull/485). Setup keeps the owner’s invitation link in
tab storage, and two paths leave it there:

- After a sign-out or account switch in another tab, opening a malformed
  `/invitations/` token or a static page in this tab sends no request, so
  the previous account’s link stays.
- When community setup finishes elsewhere while account setup is still
  active, Home reads setup as incomplete and keeps the link.

**Outcome** The link is gone once its account or its owner step is.

**Verify** Add failing cases for both paths to the web unit journeys. Keep a
current owner’s link through pausing and returning.

### Slice 26 · Say what an unconfirmed copy did

- **Status:** in progress
- **Merge:** on green

Picked for a build by the user on 2026-12-24.

Found in the review of [#489](https://github.com/folkstead/folkstead/pull/489), in **Start from your details**:

- A lost response on the photo upload after the fields were copied says the
  photo wasn’t copied, although it may have been.
- When the recheck before a retry fails with a server answer, the message
  says nothing else was shared, although the earlier copy is unconfirmed.

**Outcome** A failure message claims only what is known.

**Verify** Extend the unit tests and `details-copy`. Lose the upload response
with and without copied fields, then fail the recheck.

### Slice 27 · Keep Meetup suggestion steps steady

- **Status:** in progress
- **Merge:** on green

Picked for a build by the user on 2026-12-24.

Found in the review of [#487](https://github.com/folkstead/folkstead/pull/487), and the last item in [#482](https://github.com/folkstead/folkstead/pull/482):

- Returning from the suggestion step while a refresh has the suggest button
  disabled loses keyboard focus.
- **The time doesn’t work** stays on after the member leaves Maybe and
  returns to it.
- On Propose a Meetup, suggested times load above the schedule fields and
  push them down (37px in the empty state).

**Outcome** Focus, the unsaved choice and the fields stay where a member
expects them.

**Verify** Add failing unit cases for focus and the toggle. Extend
`home-meetup-updates` to compare the Date position before and after delayed
suggested times, at 390px and desktop.

### Slice 28 · Give two long journeys more time

- **Status:** in progress
- **Merge:** on green

Picked for a build by the user on 2026-12-24.

Found in [#488](https://github.com/folkstead/folkstead/pull/488), which left other journeys close to the default 45s budget.
Its CI runs show two without a longer budget passing just under it:

- `community-admin.spec.ts`, “owners manage community settings…”: 43.5s.
- `isolation.spec.ts`, “two memberships use independent names…”: 44.7s.

**Outcome** A slow runner does not fail either journey on time alone.

**Verify** Raise only their budgets, as other long journeys do. Both specs
pass with no step or assertion changed.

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
