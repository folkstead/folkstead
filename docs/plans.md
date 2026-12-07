# Planning index

Folkstead's first community journey is approved for implementation and green-PR
delivery with a local preview. Broader release scope remains in planning; merge
requires hands-on testing and explicit approval, and deployment is separate.

Read this index first, then only the documents relevant to the current task and
their explicit dependencies. Proposals are not accepted decisions or permission
to implement. Contributor and delivery rules live in [AGENTS.md](../AGENTS.md).

| Document | Status | Read when |
| --- | --- | --- |
| [Engineering principles](engineering-principles.md) | Approved | Planning, implementing, or reviewing feature boundaries, reuse, state, and tests |
| [First journey review fixes](plans/first-journey-review-fixes.md) | Implemented and locally verified; CI pending | Fixing refresh state, retry safety, invitation eligibility, and shared form behavior |
| [Product scope](plans/product-scope.md) | Confirmed scope; some details open | Checking goals, features, privacy, naming, or exclusions |
| [Accounts and owner access](plans/accounts-and-owner-access.md) | Account model and lifecycle defaults confirmed; retention details open | Designing identity, permissions, onboarding, or account lifecycle |
| [Architecture options](plans/architecture.md) | Initial stack selected; operational decisions remain | Choosing stack, routing, storage, or tenancy; also read account boundaries |
| [Implementation stages](plans/implementation-stages.md) | Proposed; implementation not authorized | Planning sequencing, acceptance checks, or delivery |
| [First community journey](plans/first-community-journey.md) | Implemented and locally verified; CI pending | Building the first create/invite/join/conversation slice |
| [Reference findings](plans/reference-findings.md) | Product reference confirmed; source observations | Planning Meetups or Chat, or reusing reference UI and code patterns |

Current work: apply the [first journey review fixes](plans/first-journey-review-fixes.md).
Retention and operational account details remain launch prerequisites in [accounts](plans/accounts-and-owner-access.md).
Creator access and initial versus future joining policies are confirmed in [product scope](plans/product-scope.md).
Keep this index short; detailed decisions belong in their individual documents.
