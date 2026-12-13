# Implementation stages

**Status:** active

The [first community journey](first-community-journey.md) is implemented; the
broader release outline is proposed.

[Planning index](../plans.md)

## Staged release outline

The first-journey plan defines the currently authorized subset. Later release
features below are not implicitly authorized by approval of that slice.

1. Complete retention and operational details for the confirmed account model and
   lifecycle defaults, public-creation abuse controls, and platform support powers.
   Use paths initially, with subdomains later, and the selected shared SQLite tenancy.
   Complete remaining stack decisions against those boundaries using current primary documentation.
2. Preview creation and member onboarding: community name/purpose/guidelines,
   theme, owner entry, invite acceptance, and the member landing experience.
   Choose visual direction without treating mockup approval as implementation approval.
3. Present a concrete executable plan, meaningful checks, exclusions, and delivery
   slices. Obtain explicit application implementation approval.
4. Scaffold Nx and the chosen TypeScript stack with lint, type checking, tests,
   builds, and required CI. Implement community provisioning, owner membership,
   invitations, platform sign-in/recovery/session handling, and community-scoped authorization.
5. Complete the first useful slice: creator creates and themes a community,
   invites a member, member signs in or creates a platform account and joins with
   a community profile, then they start a conversation
   or participate in an event. Choose one interaction for the first slice;
   conversations and all three event modes remain part of the initial scope.
6. Repeat in a second community with the same platform login and a different name.
   Verify independent profiles and roles, scoped invites, private membership links,
   platform recovery, and rejection of cross-community content access. Include
   uploads, background jobs, notifications, and live delivery as each is introduced.
7. Complete the remaining initial experience: welcome/directory, conversations and
   events, moderation, privacy-preserving milestone configuration and consent.
   Exercise backup/restore/export/deletion and launch controls before inviting
   external users. Launch with community creation available to any platform account
   and invite-only membership. Per-community open registration is a later feature.

Acceptance must include two-community negative authorization tests, expired/used/
revoked invitation handling, platform recovery without membership disclosure,
membership revocation despite a valid platform session, concurrent provisioning/invite use,
member privacy, time-zone/event-mode behavior, and meaningful failure/retry paths.
Lifecycle checks must cover immediate scoped access revocation, platform-wide
suspension, ownership acceptance and last-owner protection, and account deletion
with removed profiles and “Deleted member” attribution on retained conversations.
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
