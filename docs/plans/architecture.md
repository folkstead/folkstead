# Architecture options

Status: Exploratory; stack and tenancy are not selected.

[Planning index](../plans.md)

## Architecture decisions still open

Frameworks, database, package manager, hosting, authentication implementation,
community routing, and tenancy are not selected. A preliminary layout is
`apps/web`, `apps/api`, `libs/ui`, and `libs/contracts`; it is not final.

Compare these tenancy approaches after the account boundary is concrete:

- Shared database with explicit tenant-scoped access and database-enforced
  constraints/policies where supported: fewer provisioning units, but careful
  isolation and per-community restore/deletion design are essential.
- Separate community databases/storage scopes with a platform registry: clearer
  data boundaries and individual restore units, but provisioning, schema upgrades,
  backups, connection management, and jobs become fleet operations.
- Schema-per-community in a shared database: another separation boundary, with
  provisioning/migration and connection-context complexity to justify.

Evaluate self-service creation, independent accounts, operational simplicity,
backup/restore/export/deletion, tasks, chat delivery, notifications, uploads, and
a practical growth path. A `community_id` column alone does not prove isolation;
separate databases alone do not either. Every request, subscription, cache key,
upload path, job, and notification needs the correct authorization context.
Avoid speculative microservices, provider abstractions, and excess Nx libraries.
