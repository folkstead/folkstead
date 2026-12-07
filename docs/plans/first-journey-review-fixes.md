# First journey review fixes

Status: Implemented, user-tested and approved, and merged in [PR #2](https://github.com/octadecimal/folkstead/pull/2) at `c7fac4bf0fa06be0db35b224315f911a1772de44`; required CI passed. Subsequent features require their own scope and merge approval.

[Planning index](../plans.md) · [Engineering principles](../engineering-principles.md)

The user approved fixing all five findings from the review of the first journey.
This work preserves the existing product scope and data. Meetups and Chat remain
separate planning work; merge and deployment still require separate approval.

## Required changes

1. Display refreshed route data for invitations, conversations, and replies.
   Keep drafts separate from server data. Refreshing a paginated list may reset
   its older loaded pages to the newest page, with a clear indication; subsequent
   pagination must use the new cursor, and late requests must not restore stale data.
2. Make community, topic, and reply creation safe to retry after a lost response.
   Retain a stable operation key for the same logical submission, enforce scoped
   uniqueness atomically, and return the existing authorized result on replay.
   Reject reuse of a key with different content. Existing records remain intact.
3. Reuse invitation recipient eligibility checks during both issue and retry.
   Retrying an older invitation after another invitation was accepted must not
   send an unusable link or rotate an invitation unnecessarily.
4. Use the shared submission lifecycle for authentication. Preserve specific
   errors and persistent verification/recovery instructions.
5. Compose shared fields that own label, hint, and error relationships. Apply them
   to existing forms without moving feature validation out of its schemas or
   introducing a generic form framework.

## Verification and delivery

Add focused regressions for refreshed lists, retained drafts, pagination refresh
races, lost-response retries, key scope/payload conflicts, invitation eligibility,
and accessible shared fields. Preserve authentication failure/retry coverage.
Run lint, strict type checking, API/UI tests, builds, and the browser journeys.
Review the integration and verify a working local preview before pushing to PR #2.
Deliver current-head green CI and a short hands-on checklist. These behavior changes
require renewed user testing and explicit merge approval.
