# Deployment

**Status:** active

Approved. Shared VM with Virtue Crew for now; the live site runs the public
demo.

[Index](../plans.md) · [VM runbook](../../deploy/gce/README.md) ·
[Architecture](architecture.md) · [Development guide](../development.md)

## Decision

Merges to `master` deploy automatically to `https://folkstead.app` once the
operator enables deployment. Folkstead runs on the existing GCE VM
`medspread-dev` (project `medspread-pixel-f5d8ca`, zone `us-west1-b`, static
address `34.3.102.31`) beside Virtue Crew, behind the same Caddy. The user approved
sharing the VM on 2026-12-11. The VM is an e2-micro with about 950 MB of memory,
so the runbook recommends a swap file and caps Folkstead at 300 MB.

The deployment must never affect Virtue Crew. Another agent once deleted another
app's production database on a shared VM, so every Folkstead resource has its own
name, user, path, port, nftables table, unit, SSH and sudo file, bucket, service
account, and identity pool. The [runbook](../../deploy/gce/README.md#isolation-from-virtue-crew)
lists both sides and the operator rules.

Until the user decides otherwise, the site runs in [public demo mode](#public-demo-mode).

## Reference

Adapted from Virtue Crew's
[GCE deployment at `129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee/deploy/gce)
and its [CI workflow](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/.github/workflows/ci.yml),
which includes hourly backups from `d2b2e1f`.

Carried forward:

- Build once in CI on Linux x64 and deploy the tested archive by artifact ID, only
  if its commit is still current master, through an IAP tunnel authenticated by
  workload identity federation and a pinned host key.
- A forced-command SSH account that can only activate a release, with sudo limited
  to restarting or stopping the app.
- Release directories named `<commit>-<artifact>`, atomic `current` and `previous`
  pointers, a deploy lock, a 120-second loopback readiness check that compares the
  served HTML, automatic recovery, and a manual rollback command.
- A per-service nftables table loaded before Node starts.
- Hourly online SQLite backups to a private bucket through separate writer and
  reader identities, a monthly isolated restore check, and last-success gauges.

Intentional differences:

- **Names and port.** `folkstead*` everywhere and loopback port 3082.
- **Archive.** Contains `dist/api`, `dist/web`, the committed migrations,
  `package.json`, pnpm production dependencies (including native SQLite and
  `sharp`), and `release.txt` with the commit. The activator and deploy job check
  `release.txt` matches the commit. The app resolves the browser build and
  migrations from its working directory, the active release.
- **Activator.** Uses the absolute releases path and removes only release-named
  directories inside it.
- **Egress.** The policy allows public IPv4 SMTPS (TCP 465) and HTTPS (TCP 443)
  for Web Push. The API restricts push endpoints to supported browser services.
  The test blocks the metadata server, Virtue Crew's port, and Caddy's admin
  API, and checks that either app's policy reload keeps the other's table.
- **Unit.** Adds a 300 MB memory limit, a V8 heap cap, and more sandboxing, and
  makes Virtue Crew's directories inaccessible. Secrets live in `/etc/folkstead/app.env`.
- **Backups.** Run at half past each hour, clear of Virtue Crew's. Archives also
  hold community logos and the demo marker under `hourly/`. The restore check
  runs on the second of the month, a day after Virtue Crew's, and starts the
  release as a process with placeholder settings. The VM helpers are strict
  TypeScript run by Node.js 24, linted, type checked, and tested in the Nx
  `deploy-gce` project, and installed under `folkstead-` names. Virtue Crew's
  helpers use generic names in the same directory.
- **CI.** A `Production release` job builds from source without the Nx cache,
  restarts the extracted archive in ordinary and hosted demo modes, and runs the
  activation, backup, and egress tests. Virtue Crew runs Playwright against its
  archive. Folkstead's Playwright suite targets development servers, so the
  release check is a TypeScript smoke test.
- **Not needed.** Virtue Crew's root admin verifier, daily jobs, Google sign-in,
  and Android links.

## Public demo mode

The user asked for the live site to run the debug demo with seeding during early
development and accepted that it is public. With `FOLKSTEAD_DEMO=1` in
`/etc/folkstead/app.env` and `NODE_ENV=production`, the API:

- requires an explicit `FOLKSTEAD_DATA_DIR` and an HTTPS origin;
- claims the data directory only if it is empty or already marked as demo data,
  and ordinary mode refuses marked directories;
- mounts the demo endpoints with Secure, demo-specific session cookies;
- captures mail in memory for the test inbox and never delivers it, so seeded
  `.test` addresses cannot hurt the sending reputation of `folkstead.app`;
- runs ordinary requests concurrently. Demo seed and reset run alone, waiting for
  in-flight requests while later requests wait behind them. Event streams never
  hold that lock.

Production web builds include the demo pages and show **Local Demo** (account menu, or **Debug** when signed out) and
the test inbox only when the API serves `/api/dev/demo`. Ordinary production
returns 404 there and keeps the menu hidden.

**Anyone can reseed or reset the demo, enter as any persona, and read every
captured email.** It must never hold real member data. The
[runbook](../../deploy/gce/README.md#switch-to-ordinary-mode) describes switching
to ordinary mode: remove `FOLKSTEAD_DEMO`, start from a fresh data directory and
auth secret, and add the Cloudflare Email Service relay
(`smtps://api_token:TOKEN@smtp.mx.cloudflare.net:465`, from `no-reply@folkstead.app`).
The app's SMTP transport uses implicit TLS on 465 with the URL's credentials.

## Operator setup

The [runbook](../../deploy/gce/README.md) covers each step:

1. Pre-flight checks for memory, disk, ports, and Virtue Crew health, plus a
   recommended 1 GB swap file.
2. A new workload identity pool and provider, separate from Virtue Crew's
   `virtue-crew-github`, restricted to this repository, master pushes,
   `ci.yml`, and the `production` environment. A dedicated deploy service account
   with IAP access to port 22 only.
3. The `production` GitHub environment's variables and secret, and the
   `Production release` required check.
4. Cloudflare DNS-only A records for `folkstead.app` and `www.folkstead.app`.
5. VM users, directories, activator, unit, policy, sudo rule, SSH drop-in (with a
   check that Virtue Crew's effective SSH settings are unchanged), and `app.env`.
6. Appending the Caddy site blocks with a backup, validation, reload (never
   restart), and a Virtue Crew health check.
7. The backup bucket, writer and reader service accounts, helpers, units, and
   monitoring policy.

Set `FOLKSTEAD_DEPLOY_ENABLED=true` only after these steps.

## Verification

- CI: `CI` (lint, type check, unit tests, build, browser journeys) and
  `Production release` (archive restart in both modes and the VM script tests).
- Deploy job: loopback readiness on the VM, then public HTTPS health and HTML
  matching the archive.
- Operator, after the first deploy and every host change: the pre-flight checks,
  `https://www.virtue-crew.com/api/health`, the `ip virtue_crew_egress` table,
  `https://folkstead.app/api/health`, and **Local Demo** (account menu, or **Debug** when signed out) seeding on a phone
  and a desktop browser.
- Monthly: the restore check gauge.

## Open items

- Backup lifetime. Backups are kept for 30 days, confirmed on Dec 11, 2026 in
  [accounts](accounts-and-owner-access.md#confirmed-retention-and-lifecycle-decisions).
  Set a 30-day deletion rule on the backup bucket and check it in the monthly
  restore check (operator).
- Required-check configuration for `Production release` (operator).
- The Virtue Crew runbook's December 2026 recovery note says `medspread-dev` hosts
  only Virtue Crew. Its maintainers should record the shared tenancy, and may add
  Folkstead's paths to their unit's `InaccessiblePaths` as defense in depth.
- The VM's service account, `virtue-crew-runtime`, will also impersonate
  Folkstead's backup identities. Changing the VM's account requires stopping the
  VM, so it stays an operator decision.
- Before ordinary mode: the Cloudflare token, a fresh data directory, account
  retention and other launch prerequisites in [accounts](accounts-and-owner-access.md).
