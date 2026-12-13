# Copyable community invitations

**Status:** complete

Approved for implementation, limited to invitations bound to a verified email
address; shipped in #5.

[Planning index](../plans.md) · [Engineering principles](../engineering-principles.md)

Communities continue to use verified-email invitations for this slice. Email-free joining and unbound links have a separate design and approval path in [community email requirements](community-email-policy.md).

## Owner and recipient flow

An active community owner can enter the intended recipient’s email in
**Admin → Members & Invitations** and choose **Generate invite** beside **Send invitation**. Use
the current email field and shared form controls. After generation, show a
read-only, selectable invitation message with the join URL and a **Copy
invitation** button. Show the intended recipient and expiry. Confirm copying
with the shared save notice and show manual copy instructions if clipboard
access fails. The owner shares the message through their chosen channel.
Generation sends no email or SMS.

The intended recipient verifies their platform email and joins through the
existing profile and guidelines flow. The invitation retains the existing
seven-day expiry, one-use acceptance, owner revocation, and community scope.
If the guidelines change during signup, the recipient reviews and accepts the
current guidelines before joining. See [Community Admin](community-admin.md).
Virtue Crew’s admin flow provides the precedent for copying both a link and a
short message. Folkstead keeps recipient binding so forwarding a link does not
grant another account access. Meetup page sharing and Community Chat are separate
work.

## Link lifetime and recovery

Persist the existing invitation row and token hash. Return the server-built
link in the successful generation response under the existing API no-store
policy. Keep the raw link in temporary page state. Clear it when the owner
dismisses it, leaves the page or community, or signs out. Hide an obsolete result
when a refresh shows it was accepted, revoked, or expired. The invitation history
shows **Link generated** for a pending manual invitation and never returns its link.

Use the existing immediate transaction and recipient eligibility check for both
issuance paths. Duplicate and competing requests for the same community and
normalized email must leave at most one live invitation. If a response is lost
or the page is reloaded before the link is copied, refresh history. If a pending
generated invitation exists, the owner can revoke it and generate a new one.
After an uncertain response, the UI refreshes history and explains the next
action. If history shows a pending generated invitation, prompt the owner to
revoke it and generate a replacement. If history shows no pending invitation
for that recipient, allow another generation attempt.
Keep the email draft on failure and disable invitation mutations if history
cannot be refreshed. The previous link becomes unusable before the next
invitation can be created. The existing email retry endpoint must reject
generated invitations before changing any data or sending mail.

## Implementation and verification

Use Waypoint’s sequential execution workflow with one economical
worker for both test and production changes. The coordinator owns integration,
preview, the PR, and CI.

1. **API and storage.** In `libs/contracts/src/invitation.ts`, add the generated
   delivery status `not_requested` and a response schema with `invitation` and
   `url`. In `apps/api/src/db/schema.ts`, extend the typed status
   allowed by the existing text column. Its SQL storage already permits the new
   string. Add `POST /api/communities/:id/invitations/generate` in
   `apps/api/src/invitations/invitations.controller.ts`, then implement it in
   `invitations.service.ts` with the current owner guard, token generator,
   recipient eligibility check, and transactional insert shared with email
   issuance. Reuse the configured origin and existing join path. Keep delivery, history, revocation, and
   acceptance on their existing paths. Preserve all existing email invitation
   rows and delivery statuses.
2. **API tests.** Start in `apps/api/src/invitations/invitations.spec.ts` with
   a failing test for the generation route. Run
   `npx --yes pnpm@12.26.0 exec nx test api` before and after the change. Cover
   owner authorization, invalid email, wrong and unverified recipients, no outbound message,
   hash-only storage, token-free history, and rejection of email retry. Exercise
   concurrent generation and email issuance, a lost response followed by list,
   revoke and regenerate, expired and revoked links, and exactly one successful
   redemption under concurrent acceptance. Verify that managing the invitation
   from another community fails. The existing email invitation tests must still
   pass.
3. **Owner UI.** Update `apps/web/src/routes/invitations.tsx` using the shared
   controls, pending state, and history refresh. Keep the existing email submit
   as the default keyboard action. Add a focused failing UI test in
   `apps/web/src/journey.spec.tsx` for generation, then cover clipboard fallback,
   exact clipboard contents, retained email on uncertain failure, refresh
   failure, and clearing the link when leaving its
   community. Run `npx --yes pnpm@12.26.0 exec nx test web` before and after
   implementing the UI. Add `apps/web-e2e/src/copyable-invitations.spec.ts` using
   the existing fixtures. Simulate a committed response lost in transit, reload as
   the owner, revoke and regenerate, then verify the original link fails and the
   intended recipient can join using the replacement. Check keyboard copying
   and narrow-screen layout. Keep the original email-based browser journey.
4. **Delivery.** Run the repo’s lint, strict type checking, tests, build, and
   browser suite including isolation, using pnpm 12.26.0. Check owner and
   recipient behavior in an isolated local preview before pushing. Keep the
   preview running through required CI and hand back the green PR with a short
   checklist. Merge awaits hands-on testing and approval.
