# Engineering principles

Status: Approved by the user; applies to future planning, implementation, and review.

[Planning index](plans.md) · [Contributor rules](../AGENTS.md)

These principles support a larger Folkstead without requiring a wholesale rewrite
of the first journey. Apply them to new work and improve existing code where that
work touches it. They do not authorize implementing unapproved features.

## Structure and ownership

Use a modular monolith: one React app and one NestJS backend, composed from
feature libraries. Each feature lives in `libs/<feature>/{contracts,web,api}`
(only the layers it has), named for what members see. It holds its components,
hooks, API path helpers, routes, Nest module, schema tables, and tests. Code
that several features need lives in `libs/platform/{web,api,api-testing}`,
`libs/ui`, and `libs/contracts`. Avoid circular feature dependencies and
miscellaneous utility collections.

The apps keep what composes the features:
- Web: the shell, the root, signed-in and community routes, and sign-in.
- API: the root module and configuration, authentication, mail sending,
  Staff, the demo, and migrations.
A feature exports a function that takes its parent route and returns its
routes; it never imports the router. Its API is a `register(...)` dynamic
module that the root module imports.

Each project carries a layer tag and, for features, a `feature:<name>` tag.
Lint enforces the dependency rules:
- A core library, which is always on, reaches only its own libraries, shared
  libraries, and the core libraries `eslint.config.mjs` lists for it. It never
  reaches an optional feature.
- An optional feature reaches its own libraries, shared libraries, and core,
  always through their entry aliases. It reaches another optional feature only
  where a feature record declares a `requires`; anything else goes through an
  extension point that the app wires.
- Shared libraries reach only shared libraries.
- No library imports an app.

Route hooks in a library pass the route's own type
(`route.useLoaderData<OwnRouter<typeof route>>()`); lint rejects an untyped
route hook in `libs/*/web`.

When one feature must act inside another feature's database transaction, as
Meetups does for Chat's attendance notices and cards, the calling feature
declares a typed interface and injection token. The other feature implements
it, and the app wires the two. Work that can happen after the commit, such as
live updates, goes through the existing event modules, like `ChatArrivals`.
Consider domain events with an outbox only when several features react to the
same change.

### Optional features and extension points

An owner can switch optional features on and off; see
[Community features](plans/community-features.md). Each has one record in
`libs/contracts/src/features.ts`. These rules apply to every feature, optional
or not.

- **Core owns a fixed set of extension points:** tabs, Home cards, unread
  totals, member badges (on a directory row and on a profile), member statuses
  in Member Access, member settings, admin pages, things shareable into Chat,
  automatic posts in Chat, and member lifecycle (joined, left, suspended,
  blocked).
- **A new extension point needs two features that use it** and is designed from
  those two. Until a second arrives, the first keeps a declared `requires` or
  an interface it owns itself, as Meetups owns `MEETUP_CHAT`. Member badges are
  the one accepted exception with a single user.
- **Extras depend only on core.** A link between two features is either a
  `requires` declared in the feature record or goes through an extension point.
  Lint rejects anything else.
- **Extension points are typed interfaces called directly**, inside the
  caller's transaction, with one or many implementers and a do-nothing default.
  The owner is the side that makes sense alone. Each implementer checks its own
  switch.
- **Work inside a caller's transaction is all or nothing and stays small.** An
  implementer receives the caller's transaction and does only quick database
  writes through it: no network, no files, no waiting. If it fails, the whole
  save fails; there is no partial success to design around, because an error
  inside a PostgreSQL transaction ends that transaction. Anything slow,
  external, or allowed to fail goes on the queue.
- **No event bus.** The durable queue stays for email, push, and delayed work.
  Queued work checks the feature's switch when it runs, not when it was
  scheduled.
- **Rely on no SQLite-only behaviour**, such as one writer at a time or its JSON
  functions, in schemas, migrations, queries, or these interfaces. Folkstead is
  expected to move to PostgreSQL.
- **A hidden feature keeps its obligations.** While a feature is off or
  unavailable, its data is still removed when a member leaves or deletes their
  account, still withdrawn on a block or suspension, and still included in any
  export.
- **A disabled feature's endpoints answer 404**, as for a missing community,
  through `requireFeature` in `#platform/api`.

Feature specs run on the feature's own modules with `openFeatureTestApp`. Specs
that need the composed app, such as several features at once or the `/api`
middleware, stay in `apps/api` or `apps/web`. Browser journeys stay in
`apps/web-e2e`.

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
and platform libraries use `#` aliases (for example `#chat/web`,
`#platform/api`), which root `package.json` `imports` also declares so Vite and
the built API resolve them under Node. The API app itself still reaches
`libs/contracts` by relative path, an allowed exception for code Node runs
without alias rewriting. Apps type-check against libraries' emitted
declarations, so each file is checked by exactly one project. See Slices 9–11
in [CI conflicts and monorepo structure](plans/ci-and-monorepo-structure.md).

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
