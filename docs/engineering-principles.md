# Engineering principles

Status: Approved by the user; applies to future planning, implementation, and review.

[Planning index](plans.md) · [Contributor rules](../AGENTS.md)

These principles support a larger Folkstead without requiring a wholesale rewrite
of the first journey. Apply them to new work and improve existing code where that
work touches it. They do not authorize implementing unapproved features.

## Structure and ownership

Use a modular monolith: one React app and one NestJS backend organized around
features. Meetups and Chat each own their components, hooks, backend module, and
tests. Create Nx libraries for real boundaries, not automatically for every folder.
Avoid circular feature dependencies and miscellaneous utility collections.

In the web app, feature code lives in `features/<name>`, named for what members
see, together with its API path helpers; `routes/` holds route wrappers and the
shell.

Routes compose screens and load data. Controllers validate requests and call
services. Components own presentation and interaction; backend services own
business operations. Split distinct responsibilities when needed rather than
enforcing arbitrary file-length limits.

Split a component when it holds several independent state machines, not when it
reaches a line count. Move each into its own hook or part: `ChatThread` held 16
`useState`, 21 refs, and 8 effects until message sync and the read position
became `useThreadSync` and `useReadPosition`.

## Reuse and contracts

Shared buttons, fields, dialogs, avatars, empty states, and save/error feedback
have one implementation. Use the established Tailwind theme tokens and
shadcn/Radix patterns. Feature components such as `MeetupCard` and `ChatMessage`
stay with their feature until another feature needs them. Prefer small composed
components to a universal component with many configuration flags.

Centralize repeated business rules, including permissions, RSVP eligibility, and
message editing. The frontend may anticipate a rule for usability; the backend
remains authoritative. Similar markup alone is not proof that two business
concepts need the same abstraction. Extract shared code when it simplifies its
callers and has a clear responsibility: as a rule of thumb, when it makes at
least three callers shorter. Leave a site bespoke when it would need options the
shared piece does not otherwise have.

Code reaches a library only through its alias in `tsconfig.base.json`; lint
rejects relative paths into another project. The web app imports `libs/ui` and
`libs/contracts` through `@folkstead/ui/*` and `@folkstead/contracts/*`. Feature
and platform libraries use `#` aliases (for example `#usual-times/web`,
`#platform/api`), which root `package.json` `imports` also declares so Vite and
the built API resolve them under Node. The API app itself still reaches
`libs/contracts` by relative path. See Slice 10 in
[CI conflicts and monorepo structure](plans/ci-and-monorepo-structure.md).

Keep shared UI in `libs/ui` and Zod API input/output schemas in `libs/contracts`.
Infer TypeScript types from schemas; validate untrusted inputs at boundaries.
Keep database rows internal to the backend and return explicit API projections.
Follow the strict TypeScript and type-safety requirements in `AGENTS.md`.

## State and community scope

Give each kind of state a clear owner:

- The server owns persisted data.
- URLs own navigation and shareable filters.
- Local component state owns temporary UI details.
- Hookstate coordinates client state that needs to be shared.

Avoid competing copies of server data. Routes load their data in route loaders;
menus and page sections that are not routes load with `useLoad` in
`libs/platform/web/src/state.ts`. Do not add a query cache or a generic data layer beside
them. When caching or real-time updates are introduced, specify invalidation and
reconciliation behavior in the feature plan.

Every community-owned Meetup, Chat message, upload, cache entry, and background
job has explicit community scope. Enforce active membership and permissions on
the server. Community switching and sign-out must clear stale community-specific
client state. Never expose a member's profiles or memberships in other communities.

## Interaction, failure, and concurrency

Design failure paths alongside success. Preserve drafts, prevent duplicate
submissions, provide actionable retries, and keep pending controls stable.
Show loading with shared spinners and skeletons after a short delay, never with
loading text, and reserve the loaded content's space so nothing shifts or
overflows when it arrives. Chat
must distinguish sending, sent, and failed messages when that behavior is built.
Meetup operations such as capacity-limited RSVPs need transactions and constraints
that remain correct under concurrent requests. Define retry safety for mutations
where retrying could create duplicate data.

Treat a 401, 403, or 404 from a community resource as lost access with the one
`accessDenied` check. Check for 401 alone only where it means the session expired.

Shared controls must support keyboard navigation, focus management, meaningful
labels, accessible validation, mobile layouts, and consistent themes. Use shared
transient save confirmations and inline errors, retries, and persistent guidance.

## Verification and reference use

Test observable behavior and boundaries: focused business-rule tests, integration
tests for authorization and database constraints, and a small set of complete
browser journeys. Include cross-community access attempts, meaningful failures,
and concurrency checks where competing writes affect correctness. Avoid tests
that only mirror implementation details.

Apply the [contributor rules for Virtue Crew](../AGENTS.md#planning-and-implementation)
when designing, implementing, or reviewing the community experience. Use the
[reference findings](plans/reference-findings.md) for recorded decisions and
adapt patterns to Folkstead's community isolation and independent profiles.

Add infrastructure for concrete needs. Keep migrations reviewed and data
conventions consistent, but do not introduce speculative plugin systems, generic
repositories, or a custom database portability layer. SQLite-to-PostgreSQL
migration remains a deliberate schema, data-transfer, and verification task.
