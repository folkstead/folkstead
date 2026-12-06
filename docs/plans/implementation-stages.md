# Implementation stages

Status: Proposed outline; application implementation is not approved.

[Planning index](../plans.md)

## Staged implementation outline (not yet authorized)

1. Resolve creator/owner access and initial creator admission. Define platform
   support powers and community routing. Compare tenancy and select the smallest
   complete stack against those boundaries using current primary documentation.
2. Preview creation and member onboarding: community name/purpose/guidelines,
   theme, owner entry, invite acceptance, and the member landing experience.
   Choose visual direction without treating mockup approval as implementation approval.
3. Present a concrete executable plan, meaningful checks, exclusions, and delivery
   slices. Obtain explicit application implementation approval.
4. Scaffold Nx and the chosen TypeScript stack with lint, type checking, tests,
   builds, and required CI. Implement community provisioning, owner membership,
   invitations, and community-specific sign-in/reset/session handling.
5. Complete the first useful slice: creator creates and themes a community,
   invites a member, member creates an account, then they start a conversation
   or participate in an event. Choose one interaction for the first slice;
   conversations and all three event modes remain part of the initial scope.
6. Repeat in a second community. Verify email reuse, isolated sessions and roles,
   scoped invites/resets, and rejection of cross-community content access. Include
   uploads, background jobs, notifications, and live delivery as each is introduced.
7. Complete the remaining initial experience: welcome/directory, conversations and
   events, moderation, privacy-preserving milestone configuration and consent.
   Exercise backup/restore/export/deletion and launch controls before inviting
   external creators. Public creator signup is a later release decision.

Acceptance must include two-community negative authorization tests, expired/used/
revoked invitation handling, reset scoping, concurrent provisioning/invite use,
member privacy, time-zone/event-mode behavior, and meaningful failure/retry paths.
Use safe fixtures; never reference-app or operator data. Expand checks with each
slice rather than building empty infrastructure for every future feature.

## Delivery policy

All changes go through PRs with passing required CI on the current revision.
Protect `master` and `main` without admin bypass, force pushes, or branch deletion.
The initial documentation gate is not application validation; expand it when
introducing the application. Preserve explicit scope/authorization boundaries.

For approved implementation, local verification, feature-branch commits/pushes,
PR updates, and CI repair are authorized. Batch fixes, use Conventional Commits,
and follow host PR-linking/monitoring requirements. Prepare a verified local
preview before PR/CI for runtime changes and keep it available during testing.
Provide a short checklist and actual preview lifetime. Merge requires hands-on
testing and explicit approval of the tested revision; deployment is separate.
