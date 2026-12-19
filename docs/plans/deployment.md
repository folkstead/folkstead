# Deployment

**Status:** active

Approved. Shared VM with Virtue Crew for now; the live site runs the public
demo. On Dec 19, 2026, the user confirmed splitting Folkstead into a dev
instance on the GCE VM and a prod instance on the OVHcloud VPS that runs
Emotiona ([Decisions](#decisions) 3 to 10). The slices for that split are
proposed; none is authorized.

[Index](../plans.md) · [VM runbook](../../deploy/gce/README.md) ·
[Architecture](architecture.md) · [Development guide](../development.md) ·
[Emotiona hosting plan](https://github.com/octadecimal/emotiona/blob/main/docs/plans/hosting.md)
([emotiona#466](https://github.com/octadecimal/emotiona/pull/466))

**Goal** Master deploys on its own to a public demo at `dev.folkstead.app`. An
operator promotes the exact build tested there to `folkstead.app`, which runs in
ordinary mode with real data, continuous backups, and no open ports. The first
milestone is prod live on the VPS with fresh data while dev keeps running on the
GCE VM.

## Current deployment

This section describes the setup before the dev and prod slices. Slices 2 and 6
change it.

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

## Decisions

1. Folkstead shares the GCE VM `medspread-dev` with Virtue Crew (user, Dec 11,
   2026). After the split, Folkstead runs only its dev instance there (Decision 3).
2. Backups are kept for 30 days (user, Dec 11, 2026, in
   [accounts](accounts-and-owner-access.md#confirmed-retention-and-lifecycle-decisions)).
3. Prod runs on the existing OVHcloud VPS that runs Emotiona prod (2 vCPU,
   3.8 GB memory, no swap, 38 GB disk about 9% used, Ubuntu). Dev runs on
   `medspread-dev` (e2-micro, free tier) beside Virtue Crew (user, Dec 19, 2026).
4. Master deploys dev automatically. A manual **Promote** workflow ships the
   exact build already on dev to prod, without rebuilding it (user, Dec 19, 2026).
5. Prod ingress is the Cloudflare Tunnel that already runs on the VPS. The VPS
   opens no ports. Dev keeps Caddy on the GCE VM (user, Dec 19, 2026).
6. Virtue Crew stays on the dev VM for now. It moves to the VPS in a separate
   last phase with its own data-move plan and approval (user, Dec 19, 2026).
7. Prod backups use Litestream to Cloudflare R2, in Folkstead's own bucket with
   an access key scoped to it, copying Emotiona's pattern: 24-hour snapshots,
   30-day retention, and 10-second sync (user, Dec 19, 2026).
8. Emotiona also gets dev and prod, both on the VPS, isolated with systemd so
   prod always wins. Emotiona's plan covers its side; this plan records only the
   shared contract (user, Dec 19, 2026).
9. The VPS may move to OVH's 4 vCPU, 8 GB plan only if it really costs about
   $4.50 more a month, and only by the user's own action. No slice depends on
   it: everything fits the current 3.8 GB (user, Dec 19, 2026).
10. Folkstead and Emotiona each keep a plan. Both runbooks list the
    [shared VPS contract](#shared-vps-contract) (user, Dec 19, 2026).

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

These steps set up the GCE VM, which becomes dev in Slice 2. The [runbook](../../deploy/gce/README.md) covers each step:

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

## Shared VPS contract

Folkstead prod shares the VPS with Emotiona prod and dev. These values are the
proposal agreed with Emotiona's plan, [emotiona hosting/12 to 18](https://github.com/octadecimal/emotiona/blob/main/docs/plans/hosting.md)
([emotiona#466](https://github.com/octadecimal/emotiona/pull/466)). They are not
yet user decisions. Both runbooks list them, and a change updates both.

| Item | Emotiona prod | Emotiona dev | Folkstead prod |
| --- | --- | --- | --- |
| Loopback ports | 8080, preflight 8081 | 8090, preflight 8091 | 3082 |
| Unix users | `emotiona`, `emotiona-deploy`, `emotiona-backup` | `emotiona-dev*` | `folkstead`, `folkstead-deploy`, `folkstead-backup` |
| Tunnel hostnames | `emotiona.app`, `www.emotiona.app` → 8080 | `dev.emotiona.app` → 8090 | `folkstead.app`, `www.folkstead.app` → 3082 |
| `CPUWeight` | 100 | 20, with `CPUQuota=100%` | 100 |
| `MemoryMax` | 1G | 768M, with `MemorySwapMax=128M` | 512M |
| R2 bucket | Its own | Its own | `folkstead-backups` |

Shared rules:

- Port 3081 is reserved for Virtue Crew's later move (Decision 6).
- Both prod units write `CPUWeight=100`, the default, explicitly. Each
  Litestream unit gets `MemoryMax=256M`. A batch job, such as a restore check,
  gets a `CPUWeight` no higher than its app's.
- Folkstead prod's 512M is higher than the GCE unit's 300M because the VPS has
  room. The [memory risk](#risks) totals the limits.
- One 2 GB `/swapfile` with `vm.swappiness=10`. Whichever app's slice runs first
  creates it, only if it is missing. Both runbooks check for it.
- One tunnel and one `/etc/cloudflared/config.yml`. Emotiona owns the tunnel and
  its credentials, so the canonical copy is Emotiona's `deploy/vps/cloudflared.yml`,
  and only that copy is installed. Folkstead adds its hostnames through a small
  Emotiona pull request, and the catch-all 404 stays last.
- cloudflared has no hot reload. An edit backs up the live config, runs
  `cloudflared tunnel ingress validate`, then `systemctl restart cloudflared`.
  The restart briefly drops both apps' tunnel connections, so it runs in a
  scheduled quiet window, followed by a health check of every hostname.
- One R2 bucket, and an access key scoped to it, for each app and instance.
- The VPS upgrade is optional and the user's own action (Decision 9).

## How the slices fit together

Slice 1 is a code change with no gates and can start now. Slices 2 and 3 touch
different hosts and files, so they can run alongside Slice 1 once their gates
pass. Slice 4 waits for both: Promote reads what the `dev` environment runs,
which Slice 2 creates, and ships to the deploy account Slice 3 sets up. Slice 5
needs only Slice 3, so it can run beside Slice 4. Slice 6 makes prod public and
waits for everything else and for the Emotiona tunnel change.

The first milestone, prod live on the VPS with fresh data while dev runs on the
GCE VM, is Slice 6.

## Slices

### Slice 1: Client address behind the tunnel

- **Status:** proposed

**Outcome** The API can take the client address from Cloudflare's
`CF-Connecting-IP` header when it runs behind the tunnel, so sign-in rate limits
count real clients. Dev behind Caddy keeps today's behavior.

The slice covers:

- A setting, for example `FOLKSTEAD_CLIENT_ADDRESS=cloudflare-tunnel`, that
  selects the header the auth rate limits read (Decision 5). The default stays
  the forwarded address that Caddy sets.
- Accepting the tunnel setting only when the API listens on loopback, so only
  the local cloudflared can reach it. Startup fails with a clear message
  otherwise. With the setting, `X-Forwarded-For` is ignored.
- A request without the header gets no address rather than a shared bucket for
  everyone. The slice records how the rate limiter treats that case.

**Verify** Unit tests: with the setting, two requests with different
`CF-Connecting-IP` values get separate limits and a spoofed `X-Forwarded-For`
changes nothing. Without it, behavior matches today. Startup fails with the
setting on a non-loopback host.

### Slice 2: dev.folkstead.app on the GCE VM

- **Status:** proposed
- **Gates:** operator approval for the `dev.folkstead.app` DNS record, the Caddy
  change, and the workload identity and GitHub environment changes

**Outcome** Master deploys to `https://dev.folkstead.app` in public demo mode on
the GCE VM (Decisions 3 and 4). Until Slice 6, `folkstead.app` redirects there.

**Changes for members** The demo moves to `dev.folkstead.app`. Old links to
`folkstead.app` redirect to it. Demo sign-ins and passkeys made at the old
address stop working; reset or reseed the demo.

The slice covers:

- A Cloudflare DNS-only A record for `dev.folkstead.app` pointing at the VM, like
  today's (Decision 5).
- `folkstead.caddy`: a `dev.folkstead.app` site to port 3082, and temporary
  (302, not 301) redirects from `folkstead.app` and `www.folkstead.app` to it,
  so browsers do not cache them past Slice 6. Appended with the runbook's
  backup, validate, and reload steps.
- `FOLKSTEAD_ORIGIN=https://dev.folkstead.app` in `app.env`. The demo data
  directory stays.
- The GitHub `production` environment becomes `dev`, with
  `FOLKSTEAD_URL=https://dev.folkstead.app`. The deploy job uses environment
  `dev` and concurrency group `folkstead-dev`. The workload identity provider's
  condition changes to `assertion.environment == 'dev'`. The `Production
  release` check keeps its name so required checks need no change.
- Dev backups stop. Proposed: demo data needs none, so the slice disables the
  GCE backup and restore timers and removes the GCE backup helpers, units, and
  their CI tests. Open items records deleting the bucket after its 30-day rule
  empties it.
- The runbook and this plan's current-deployment text name the VM as dev.
- Android release builds keep `https://folkstead.app` and
  `https://android.folkstead.app`. `android.folkstead.app` never gets DNS or a
  site.

**Verify** A master merge deploys, and the deploy job's HTTPS checks pass against
`https://dev.folkstead.app`. `https://folkstead.app/anything` answers 302 to the
same path on dev. **Local Demo** seeds on a phone and a desktop browser. Virtue
Crew's health and egress table are unchanged. The release Android build's API
origin is still `https://folkstead.app`.

### Slice 3: VPS runbook and Folkstead host setup

- **Status:** proposed
- **Gates:** operator approval for server changes on the VPS

**Outcome** A new runbook, `deploy/vps/README.md`, records the
[shared VPS contract](#shared-vps-contract) and sets up Folkstead's users,
directories, unit, network policy, and restricted deploy account on the VPS,
without starting the app or touching Emotiona (Decisions 3, 8, and 10).

The slice covers:

- Pre-flight: memory, swap, disk, listening ports (3082 free; 8080, 8081, 8090,
  and 8091 belong to Emotiona), and Emotiona's public health, run at the start
  and end of each operator session.
- Ensuring the 2 GB swap file with `vm.swappiness=10`, created only if missing.
- Users `folkstead`, `folkstead-deploy`, and `folkstead-backup`, with the same
  paths as the GCE VM: `/opt/folkstead/releases`, `/var/lib/folkstead`, and
  `/etc/folkstead`.
- A VPS `folkstead.service`: the GCE unit with `MemoryMax=512M`,
  `CPUWeight=100`, a V8 heap cap to match (proposed 384 MB), and Emotiona's
  directories in `InaccessiblePaths`.
- The network policy. Proposed: carry the per-user `ip folkstead_egress` table to
  the VPS, allowing replies to cloudflared on loopback 3082, DNS to the local
  resolver, and SMTPS and HTTPS to public addresses. It blocks Emotiona's ports
  and the tailnet range. The VPS has no per-app tables yet, and the file replaces
  only its own.
- The deploy account: the same activator, forced command, and sudo rule as the
  GCE VM, with SSH reachable only over the tailnet and a pinned host key.
- Rules for operator sessions on a shared host: never restart or edit Emotiona's
  units, users, or paths; never run `nft flush ruleset`.

**Verify** On the VPS: the unit is enabled but waits for a first release; `nft
list table ip folkstead_egress` loads; the deploy key rejects shell commands,
SFTP, and forwarding; `sudo -l -U folkstead-deploy` lists only the two
Folkstead actions; Emotiona's health and units are unchanged.

### Slice 4: Promote workflow

- **Status:** proposed
- **Depends on:** Slice 2 and Slice 3
- **Gates:** operator approval for the `prod` GitHub environment, the tailnet
  credentials and access rule for CI, and the first promotion

**Outcome** A manual **Promote** workflow ships the archive that dev runs to the
VPS, unchanged, and activates it on loopback (Decision 4).

The slice covers:

- Master release artifacts kept for 90 days instead of 7, the most GitHub
  allows. Proposed over GitHub Release assets; see
  [Considered and set aside](#considered-and-set-aside).
- `promote.yml`, run by `workflow_dispatch`. By default it reads the newest
  successful `dev` deployment's commit. An optional commit input accepts only a
  commit dev has run, which also lets an operator roll prod back to an earlier dev
  build. The dev deploy job's current-master check stays for dev only.
- Finding the master CI run for that commit, downloading its release artifact by
  ID, and checking the artifact's digest and `release.txt` before shipping.
- A `prod` GitHub environment limited to `master`, with a required reviewer as
  an option for the user.
- Joining the tailnet with a Folkstead-only OAuth client and tag, as Emotiona's
  deploy does. The tailnet rule lets that tag reach only the VPS's SSH port.
  `folkstead-deploy` runs `activate <commit>-<artifact>`.

**Verify** Promote with no input ships the build dev runs, and the activator's
loopback check passes on the VPS. An input commit dev never ran is refused. A
second promotion of the same build is harmless. Emotiona stays healthy.

### Slice 5: Litestream backups to R2

- **Status:** proposed
- **Depends on:** Slice 3
- **Gates:** operator approval for the R2 bucket, its scoped key, server
  changes, and the heartbeat service
- **Parity:** O1

**Outcome** Prod's database streams to the `folkstead-backups` R2 bucket, its
photo and logo files are copied there, and a scheduled restore check proves the
backup starts (Decisions 2 and 7).

The slice covers:

- Litestream as `folkstead-backup` with `MemoryMax=256M`, credentials in a root
  file readable only by that unit, 24-hour snapshots, and 30-day retention.
- The sync interval. Proposed: 60 seconds instead of Decision 7's 10, so prod may
  lose up to a minute of writes. R2 counts Class A operations per Cloudflare
  account: one instance syncing every 10 seconds uses about 326,000 a month,
  even when idle, and three would come close to the 1 million free tier. This
  needs the user's confirmation, since it changes Decision 7.
- Files outside SQLite. The data directory also holds `logos/`, `chat-photos/`,
  and `profile-photos/`. Today's GCE backups hold only the logos. Proposed: an
  hourly `rclone sync` to the bucket with a dated backup directory for removed
  files, and an R2 lifecycle rule that deletes those after 30 days.
- A daily restore check, proposed at a quiet hour: restore the newest database
  and files into a private directory, check integrity and foreign keys, and start
  the installed release against them with no network, reusing
  `folkstead-restore-health`. It runs with `CPUWeight=20` and `MemoryMax=384M`.
- Monitoring. The VPS has no Cloud Monitoring agent. Proposed: the backup and
  restore jobs ping a free heartbeat service, which emails the operator when a
  ping is late.
- Retiring `folkstead-backup-cloud.ts`, which needs the GCE metadata identity,
  once dev backups are off.
- The runbook's disaster recovery steps for the VPS.

**Verify** Litestream reports replication; a write appears in R2 within the sync
interval. The restore check passes and pings, and a forced failure alerts. The
R2 dashboard shows the expected operations. The release-start part runs once
Slice 4 has promoted a release, so the PR is marked ready after that.

### Slice 6: Prod live on folkstead.app

- **Status:** proposed
- **Depends on:** Slice 1, Slice 4, Slice 5, and the Emotiona pull request adding
  Folkstead's tunnel hostnames merged and applied
- **Gates:** the user confirms the launch prerequisites; operator approval for
  the tunnel restart window, the DNS cutover, and the first public deployment
- **Parity:** O4

**Outcome** `https://folkstead.app` serves prod from the VPS through the tunnel,
in ordinary mode with fresh data, and dev stays at `dev.folkstead.app`
(Decisions 3 to 5).

**Changes for members** `folkstead.app` stops redirecting to the demo and opens
the real service. Accounts start fresh.

The slice covers:

- Ordinary mode from the start: a fresh, empty data directory, a new auth secret,
  the Cloudflare Email Service relay, and no `FOLKSTEAD_DEMO`. The setting from
  Slice 1 is on.
- The Emotiona pull request that adds `folkstead.app` and `www.folkstead.app` →
  `localhost:3082` before the catch-all 404, applied with the contract's restart
  steps in a scheduled window. The runbook links that pull request.
- DNS: `folkstead.app` and `www.folkstead.app` change from DNS-only A records to
  proxied tunnel CNAMEs. Proposed: a Cloudflare redirect rule sends `www` to the
  apex, and Email Obfuscation and Rocket Loader stay off so pages match the
  archive.
- Promote's final step checks public health and that `https://folkstead.app/`
  serves the archive's HTML.
- Event streams through Cloudflare: Chat arrivals, direct messages, and account
  claims arrive without buffering and stay open past Cloudflare's 100-second idle
  limit on their 15-second heartbeat.
- The GCE VM's Caddy drops the `folkstead.app` redirects (validate and reload),
  so Caddy stops renewing their certificates.
- This plan's current-deployment text and the parity row O4 updated.

**Verify** Promote passes public checks. Sign-up through `https://folkstead.app`
delivers a verification email. Sign-in limits count separate clients. A Chat
message arrives live in a second browser after two idle minutes. `www` redirects
to the apex. Emotiona's hostnames answer after the restart. Dev still deploys on
merge.

## Verification

- CI: `CI` (lint, type check, unit tests, build, browser journeys) and
  `Production release` (archive restart in both modes and the VM script tests).
- Deploy job: loopback readiness on the VM, then public HTTPS health and HTML
  matching the archive. After Slice 2 it checks `https://dev.folkstead.app`.
- Promote, from Slice 4: the archive's digest and `release.txt` match the build
  dev ran, loopback readiness on the VPS, then, from Slice 6, public health and
  HTML matching the archive at `https://folkstead.app`.
- Operator, after the first deploy and every host change on the GCE VM: the
  pre-flight checks, `https://www.virtue-crew.com/api/health`, the
  `ip virtue_crew_egress` table, the dev site's `/api/health`, and **Local Demo**
  (account menu, or **Debug** when signed out) seeding on a phone and a desktop
  browser.
- Operator, after every change on the VPS: the VPS pre-flight, Emotiona's public
  health, and, from Slice 6, `https://folkstead.app/api/health`.
- Backups: the GCE monthly restore check gauge until Slice 2 turns dev backups
  off; from Slice 5, the daily VPS restore check heartbeat.
- Monthly, from Slice 5: R2 Class A operations for the Cloudflare account stay
  well under the free tier.

## Open items

- Backup lifetime. Backups are kept for 30 days (Decision 2). Set a 30-day
  deletion rule on the GCE backup bucket and check it in the monthly restore
  check (operator). Once Slice 2 stops dev backups, delete the bucket and its
  writer and reader accounts after the rule has emptied it.
- Required-check configuration for `Production release` (operator).
- The Virtue Crew runbook's December 2026 recovery note says `medspread-dev` hosts
  only Virtue Crew. Its maintainers should record the shared tenancy, and may add
  Folkstead's paths to their unit's `InaccessiblePaths` as defense in depth.
- The VM's service account, `virtue-crew-runtime`, also impersonates
  Folkstead's backup identities until dev backups stop. Changing the VM's account
  requires stopping the VM, so it stays an operator decision.
- Launch prerequisites in [accounts](accounts-and-owner-access.md), such as the
  terms and account deletion slices, before real members use prod. Slice 6 gates
  on the user confirming them.
- Virtue Crew's move to the VPS (Decision 6). It needs its own data-move plan and
  approval, which belongs with Virtue Crew, not here. Loopback port 3081 on the
  VPS is reserved for it. Until it moves, its real member data stays on the
  auto-deploying dev VM, so the [isolation rules](../../deploy/gce/README.md#isolation-from-virtue-crew)
  keep applying, and a dev demo reset touches only Folkstead's data.
- Public uptime alerts for `folkstead.app` beyond the VPS heartbeats in Slice 5.
  The GCE VM's Cloud Monitoring does not reach the VPS.
- The matching Emotiona pull request for the shared contract. Link it here when
  it exists.

## Considered and set aside

- A new GCE e2-medium (about $24 a month) or e2-small (about $12) for prod. Both
  cost money, and the VPS has room (Decision 3).
- Approving each master run's `production` deployment in GitHub. Only the newest
  master could ship, and each merge would need a new test.
- Version tags that rebuild for prod. The build would not be the bytes tested on
  dev.
- GitHub Release assets keyed by commit, for Promote. They add a tag and a release
  for every master merge. The Actions artifact ID already names release
  directories on both hosts, and a 90-day retention covers promotion.
- Caddy on the VPS public address. It opens ports 80 and 443 (Decision 5).
- A tunnel on the dev VM. It changes the box Virtue Crew shares.
- A second tunnel for Folkstead on the VPS. It would avoid restarting Emotiona's
  connector, but adds a second connector and credentials. The shared contract
  keeps one, and its restarts are short and scheduled.
- Moving Virtue Crew now (two migrations at once), or never (real member data on
  an auto-deploying dev box that anyone can reset the demo on).
- Backups to GCS from the VPS. They need a long-lived Google key on a non-Google
  host. OVH snapshots alone are coarse and hold no history.

## Risks

- **Memory on the VPS.** The memory limits total about 3.1 GB: Emotiona prod 1 GB,
  Emotiona dev 768 MB, Folkstead prod 512 MB, and three Litestream processes at
  256 MB each. The 384 MB restore check makes about 3.4 GB. Limits are
  ceilings: measured use is about 610 MB today, plus about 165 MB for Folkstead
  and its Litestream. The 2 GB swap file absorbs spikes, CPU weights keep prod
  ahead of Emotiona dev, and nothing depends on the VPS upgrade (Decision 9).
- **Tunnel restarts.** cloudflared has no hot config reload. Adding Folkstead's
  hostnames restarts it, which briefly drops both apps' tunnel connections. Slice
  6 schedules that restart for a quiet window and checks Emotiona after it.
- **Release Android builds between Slices 2 and 6.** They call
  `https://folkstead.app`, which redirects to dev until prod is live, so they
  cannot sign in. Debug builds are unaffected. No release build is distributed
  yet.
- **Spoofed client addresses.** Behind Cloudflare, `X-Forwarded-For` can carry a
  client's own value. Slice 1 takes `CF-Connecting-IP` instead, only when the API
  listens on loopback, so the public cannot reach it without the tunnel.
- **Cloudflare changing HTML.** Email Obfuscation or Rocket Loader would rewrite
  pages and fail Promote's HTML check. Slice 6 turns them off for `folkstead.app`.
- **Expired builds.** A dev build older than 90 days cannot be promoted. Promote
  says so, and the fix is to promote a newer dev build.
- **R2's free tier is per account.** Class A operations for Emotiona prod,
  Emotiona dev, and Folkstead prod share one Cloudflare account's 1 million a
  month. Emotiona dev syncs every 60 seconds, and Slice 5 proposes the same for
  Folkstead. The operator checks the month's operation count in the R2 dashboard
  with each monthly review, and Slice 5's verification checks it once.
- **One VPS.** It has no failover. Backups in R2 and the restore runbook are the
  recovery path, and they are off the host.
