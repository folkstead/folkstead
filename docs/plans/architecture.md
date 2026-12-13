# Architecture options

**Status:** active

Initial stack and shared SQLite tenancy are selected and in use; operational
decisions remain.

[Planning index](../plans.md)

## Initial stack decisions

The approved [first journey plan](first-community-journey.md) selects React/Vite,
pnpm, Drizzle, and Better Auth for R1. React 18.3.1 is the initial compatibility
baseline. Implementation authorization covers this bounded slice, not deployment.

Frontend choices: Tailwind CSS for styling, Hookstate for client state, and
shadcn/ui with Radix primitives for consistent UI components are confirmed by the
user. Use shared components and theme tokens rather than independently styling
each screen; explicitly select the Radix variant when scaffolding.
TanStack Router is selected under the user's delegated
router choice for its typed routes, parameters, and navigation. React is the
selected frontend framework for this combination. Strict TypeScript requirements
are defined in [AGENTS.md](../../AGENTS.md).

Zod is confirmed for runtime input validation with inferred TypeScript types.
NestJS is confirmed as the backend framework. Share applicable Zod contracts
between client and server, with authoritative validation on the server.
SQLite is selected for the initial release, using one shared database on one
backend host with persistent local storage. The user delegated the tenancy choice;
the selected approach and tradeoffs are described below. The first-journey plan
now authorizes scaffolding and dependency installation within its scope.

Drizzle ORM is selected for typed database access and SQL migrations. It supports
SQLite and PostgreSQL, but its table definitions and migrations are dialect-specific.
A later move still requires adapting the schema and affected queries, transferring
and validating data, and retesting constraints, transactions, and community isolation.
Keep data conventions consistent and avoid unnecessary database-specific features;
do not build a second database implementation or custom portability layer now.

Community URLs will initially use paths (for example `/c/garden-club`), with
subdomains planned for later. Use stable community IDs for data and authorization;
the URL resolves the community context but never grants access. Subdomain delivery
will require a separate routing and session-security design when introduced.

Vite, pnpm, and Better Auth are selected for the first slice. Hosting is a shared
GCE VM behind Caddy, described in the [deployment plan](deployment.md).
The apps `apps/web` and
`apps/api` compose feature libraries in `libs/<feature>/{contracts,web,api}`,
with shared code in `libs/platform`, `libs/ui`, and `libs/contracts`; see
[structure and ownership](../engineering-principles.md#structure-and-ownership).

## Initial tenancy decision

Use one shared SQLite database for platform accounts and community-scoped data,
consistent with the [confirmed account model](accounts-and-owner-access.md).
This keeps provisioning, migrations, and whole-system backups simple initially.
Separate databases per community would add provisioning and migration work;
schema-per-community is not selected.

Community-owned rows must carry a community ID. Use scoped uniqueness and composite
foreign keys where needed to prevent references across communities. Enable foreign
key enforcement and validate active membership and permissions on every scoped
operation. SQLite constraints do not replace application authorization. Acceptance
tests must attempt cross-community reads, writes, and references using two communities
and distinct profiles behind the same platform login, plus an unauthorized account.

Maintain automated consistent backups and test restore before external launch.
A whole-database restore affects all communities; restoring one community requires
a separate scoped export/import procedure, not replacing the live database file.
Define deletion and backup-retention behavior before implementing those flows.
Revisit PostgreSQL when measured write contention or multiple backend hosts justify
it; do not build a second database implementation in advance.

Evaluate self-service creation, independent community profiles and permissions, operational simplicity,
backup/restore/export/deletion, tasks, chat delivery, notifications, uploads, and
a practical growth path. A `community_id` column alone does not prove isolation;
separate databases alone do not either. Every request, subscription, cache key,
upload path, job, and notification needs the correct authorization context.
Avoid speculative microservices, provider abstractions, and excess Nx libraries.

References: [TanStack Router type safety](https://tanstack.com/router/latest/docs/guide/type-safety),
[Tailwind installation](https://tailwindcss.com/docs/installation/using-vite),
[Hookstate getting started](https://hookstate.js.org/docs/getting-started/),
[Zod](https://zod.dev/), [SQLite deployment guidance](https://www.sqlite.org/whentouse.html),
[Drizzle schema declarations](https://orm.drizzle.team/docs/sql-schema-declaration),
[shadcn/ui primitive options](https://ui.shadcn.com/docs/changelog/2026-01-base-ui),
and [NestJS validation](https://docs.nestjs.com/techniques/validation).
