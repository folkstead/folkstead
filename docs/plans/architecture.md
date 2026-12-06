# Architecture options

Status: Frontend, validation, and backend choices partially selected; remaining stack and tenancy exploratory.

[Planning index](../plans.md)

## Architecture decisions still open

Frontend choices: Tailwind CSS for styling, Hookstate for client state, and
shadcn/ui with Radix primitives for consistent UI components are confirmed by the
user. Use shared components and theme tokens rather than independently styling
each screen; explicitly select the Radix variant when scaffolding.
TanStack Router is selected under the user's delegated
router choice for its typed routes, parameters, and navigation. React is the
proposed frontend framework for this combination. Strict TypeScript requirements
are defined in [AGENTS.md](../../AGENTS.md).

Zod is confirmed for runtime input validation with inferred TypeScript types.
NestJS is confirmed as the backend framework. Share applicable Zod contracts
between client and server, with authoritative validation on the server.
SQLite is the recommended initial database
under discussion, assuming one backend host with persistent local storage;
tenancy and migration details remain open. These choices do not authorize
application scaffolding or dependency installation.

Drizzle ORM is proposed for typed database access and SQL migrations. It supports
SQLite and PostgreSQL, but its table definitions and migrations are dialect-specific.
A later move still requires adapting the schema and affected queries, transferring
and validating data, and retesting constraints, transactions, and community isolation.
Keep data conventions consistent and avoid unnecessary database-specific features;
do not build a second database implementation or custom portability layer now.

Community URLs will initially use paths (for example `/c/garden-club`), with
subdomains planned for later. Use stable community IDs for data and authorization;
the URL resolves the community context but never grants access. Subdomain delivery
will require a separate routing and session-security design when introduced.

Frontend build setup, database, package manager, hosting, authentication implementation,
and tenancy are not selected. A preliminary layout is
`apps/web`, `apps/api`, `libs/ui`, and `libs/contracts`; it is not final.

Compare these tenancy approaches against the [confirmed account model](accounts-and-owner-access.md):

- Shared database with explicit tenant-scoped access and database-enforced
  constraints/policies where supported: fewer provisioning units, but careful
  isolation and per-community restore/deletion design are essential.
- Separate community databases/storage scopes with a platform registry: clearer
  data boundaries and individual restore units, but provisioning, schema upgrades,
  backups, connection management, and jobs become fleet operations.
- Schema-per-community in a shared database: another separation boundary, with
  provisioning/migration and connection-context complexity to justify.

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
