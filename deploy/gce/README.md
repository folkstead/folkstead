# Deploy Folkstead dev on the shared GCE VM

[Deployment plan](../../docs/plans/deployment.md) · [Development guide](../../docs/development.md)

Folkstead dev runs beside Virtue Crew on the VM `medspread-dev` (project
`medspread-pixel-f5d8ca`, zone `us-west1-b`, static address `34.3.102.31`). This
setup adapts Virtue Crew's
[GCE deployment at `129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee/deploy/gce).
The [deployment plan](../../docs/plans/deployment.md) records the decision, the
differences from Virtue Crew, and open items.

CI builds a Linux x64 archive on Node.js 24 and restarts it with production
settings. A master push publishes the archive. When deployment is enabled, the
`deploy` job checks its commit is still current master and streams it through
IAP to the VM. There, `folkstead-deploy` unpacks it into `/opt/folkstead/releases`,
restarts `folkstead.service`, and checks loopback health. The job then checks
HTTPS and records the verified archive in GitHub's `dev-release` environment.
Data stays in `/var/lib/folkstead` across deploys and reboots.

[`dev.folkstead.app`](https://dev.folkstead.app) runs the [public demo](#public-demo-mode).
For an installed demo at the apex, follow [Move the existing demo to dev](#move-the-existing-demo-to-dev).
For a fresh setup, keep `FOLKSTEAD_DEPLOY_ENABLED` unset until the VM setup below is complete.

## Isolation from Virtue Crew

Folkstead must never change Virtue Crew, and Virtue Crew's own reloads must never
change Folkstead. Every Folkstead resource has its own name.

| Resource | Folkstead | Virtue Crew (do not touch) |
| --- | --- | --- |
| Service user and group | `folkstead` | `virtue-crew` |
| Deploy user | `folkstead-deploy` | `virtue-crew-deploy` |
| Releases | `/opt/folkstead/releases` | `/opt/virtue-crew` |
| Data | `/var/lib/folkstead` | `/var/lib/virtue-crew` |
| Configuration | `/etc/folkstead` | `/etc/virtue-crew` |
| Helpers | `/usr/local/libexec/folkstead-*` | `/usr/local/libexec/virtue-crew-*`, `/usr/local/libexec/backup-cloud.mjs`, `/usr/local/libexec/restore-health.mjs` |
| Units | `folkstead.service` | `virtue-crew*.service`, `virtue-crew*.timer`, and their drop-ins |
| SSH | `/etc/ssh/sshd_config.d/91-folkstead.conf`, `/etc/ssh/folkstead-deploy.keys` | `/etc/ssh/sshd_config.d/90-virtue-crew.conf`, `/etc/ssh/virtue-crew-deploy.keys` |
| sudo | `/etc/sudoers.d/folkstead` | `/etc/sudoers.d/virtue-crew` |
| Loopback port | 3082 | 3081 |
| nftables table | `ip folkstead_egress` | `ip virtue_crew_egress` |
| Caddy site | `dev.folkstead.app`, redirects from `folkstead.app` and `www.folkstead.app` | `www.virtue-crew.com` |
| Backup bucket | Legacy archives in `folkstead-backups-medspread-pixel-f5d8ca` | `virtue-crew-backups-medspread-pixel-f5d8ca` |
| GitHub identity pool | A new pool, for example `folkstead-github` | `virtue-crew-github` |

Rules for every operator session:

- Never edit, move, copy over, or remove anything in the Virtue Crew column. Never
  run Virtue Crew's activator, backup, or restore commands.
- Never run `nft flush ruleset` or change any table except `ip folkstead_egress`.
  Folkstead's policy file only replaces its own table, and so does Virtue Crew's.
- Reload Caddy, never restart it. Validate first and keep the previous Caddyfile.
- Only remove files under `/opt/folkstead/releases`, and only release directories.
  Never remove anything under `/var/lib` except as a documented Folkstead recovery step.
- Install Folkstead helpers only under their `folkstead-` names. Virtue Crew
  installs helpers with the generic names `backup-cloud.mjs` and
  `restore-health.mjs`; do not overwrite them.
- After any host change, run the Virtue Crew check in [Pre-flight](#pre-flight).

## Pre-flight

Run this at the start of every operator session and again at the end. Keep an
existing operator SSH session open while changing SSH, sudo, or Caddy.

```sh
uname -m                                   # x86_64
/usr/local/bin/node --version              # v24.x
free -m                                    # see the memory note below
swapon --show
df -h / && df -i /
sudo ss -ltnp                              # 3082 must be free; 3081, 2019, 80, 443, 20201, 20202 belong to others
sudo ss -ltn 'sport = :3082'               # prints only the header before the first deploy
systemctl is-active caddy virtue-crew.service
curl -fsS https://www.virtue-crew.com/api/health && echo
sudo /usr/sbin/nft list tables
```

Expect `{"status":"ok"}` from Virtue Crew, `ip virtue_crew_egress` in the table
list, and at least 1 GB of free disk. The e2-micro has about 950 MB of memory and
no swap. Virtue Crew uses about 130 MB and Folkstead is capped at 300 MB. Start
or deploy Folkstead only when `MemAvailable` is at least 350 MB.

### Recommended swap

Add a 1 GB swap file once so a memory spike in either app pages out instead of
triggering the kernel's out-of-memory killer. Swap is host-wide, so this also
affects Virtue Crew. It is an operator decision. Only create it when no swap
exists.

```sh
if [ -z "$(swapon --show --noheadings)" ] && [ ! -e /swapfile ]; then
  sudo cp -a /etc/fstab "/etc/fstab.before-folkstead-swap"
  sudo fallocate -l 1G /swapfile
  sudo chmod 0600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi
swapon --show && free -m
```

## One-time GCP and GitHub setup

1. Create a dedicated deploy service account, for example `folkstead-deploy`, and
   a new workload identity pool and GitHub OIDC provider. Do not add a provider to
   Virtue Crew's `virtue-crew-github` pool. Map `google.subject=assertion.sub` and
   `attribute.repository_id=assertion.repository_id`. Find the numeric IDs with
   `gh api repos/folkstead/folkstead --jq '[.id, .owner.id]'` and restrict the
   provider to master pushes of this workflow in the `dev` environment.

   ```cel
   assertion.repository_id == 'REPO_ID' &&
   assertion.repository_owner_id == 'OWNER_ID' &&
   assertion.ref == 'refs/heads/master' &&
   assertion.event_name == 'push' &&
   assertion.workflow_ref == 'folkstead/folkstead/.github/workflows/ci.yml@refs/heads/master' &&
   assertion.environment == 'dev'
   ```

2. On the deploy service account grant `roles/iam.workloadIdentityUser` to
   `principalSet://iam.googleapis.com/projects/POOL_PROJECT_NUMBER/locations/global/workloadIdentityPools/POOL_ID/attribute.repository_id/REPO_ID`.
   On the VM grant it `roles/iap.tunnelResourceAccessor` with the condition
   `destination.port == 22`. For tunnel discovery, create a Folkstead custom role
   with `compute.instances.get` and `compute.instances.list` and grant it in the
   project. The existing IAP SSH ingress from `35.235.240.0/20` covers the tunnel.
   The account needs no metadata write, OS Login, or Virtue Crew grants.
3. Create a GitHub environment named `dev`, limited to `master`. Create the
   separate `dev-release` environment for verified release records without
   credentials. Set its **Deployment branches and tags** to **No restriction**
   and leave deployment protection rules disabled. The record uses the commit
   SHA as its ref, which a branch policy would reject. Generate a dedicated
   Ed25519 key with an empty passphrase. Pin the VM host key from
   `/etc/ssh/ssh_host_ed25519_key.pub`, read in a trusted operator session.

   | Name | Kind | Value |
   | --- | --- | --- |
   | `FOLKSTEAD_GCP_PROJECT` | Variable | `medspread-pixel-f5d8ca` |
   | `FOLKSTEAD_GCP_ZONE` | Variable | `us-west1-b` |
   | `FOLKSTEAD_GCP_VM` | Variable | `medspread-dev` |
   | `FOLKSTEAD_GCP_WIF_PROVIDER` | Variable | `projects/POOL_PROJECT_NUMBER/locations/global/workloadIdentityPools/POOL_ID/providers/PROVIDER_ID` |
   | `FOLKSTEAD_GCP_DEPLOY_SERVICE_ACCOUNT` | Variable | Deploy service account email |
   | `FOLKSTEAD_SSH_KNOWN_HOST` | Variable | `folkstead-gce ssh-ed25519 BASE64_HOST_PUBLIC_KEY` |
   | `FOLKSTEAD_URL` | Variable | `https://dev.folkstead.app` |
   | `FOLKSTEAD_SSH_PRIVATE_KEY` | Secret | The dedicated private key |

4. Add the `Production release` check to the required checks for `master` and the
   merge queue, beside `CI`, so release packaging and the VM script tests gate merges.
5. In Cloudflare DNS, point `dev.folkstead.app`, `folkstead.app`, and `www.folkstead.app` at
   `34.3.102.31` with A records set to **DNS only**. Caddy obtains the
   certificates, and the API's sign-in rate limits rely on Caddy forwarding the
   real client address. Proxying through Cloudflare needs a separate review of
   certificates and forwarded addresses.

## Move the existing demo to dev

Complete steps 1–5 before the Slice 2 PR merges. Run only the cutover steps for
an existing install. Use the reviewed PR's `folkstead.caddy` when editing the VM.

1. In GitHub **Settings → Secrets and variables → Actions → Variables**, set the
   repository variable `FOLKSTEAD_DEPLOY_ENABLED=false`. In **Actions**, wait
   for active or queued **Deploy Folkstead** jobs and any in-flight runs that
   could still start one to finish.
2. In the Cloudflare DNS console, add a **DNS only** A record for
   `dev.folkstead.app` pointing at `34.3.102.31`. Keep the apex and www
   records in place through this cutover. `android.folkstead.app` is an
   Android WebView origin and has no DNS record or Caddy site.
3. On the VM, run [Pre-flight](#pre-flight). Follow [Caddy](#caddy) to back up the
   Caddyfile, replace the installed Folkstead blocks, validate and reload. Keep
   the Virtue Crew blocks intact.
4. Set `FOLKSTEAD_ORIGIN=https://dev.folkstead.app` with
   `sudoedit /etc/folkstead/app.env`. Keep `FOLKSTEAD_DEMO=1`, the current
   auth secret, and the existing demo data directory.

   ```sh
   sudo systemctl restart folkstead.service
   curl -fsS http://127.0.0.1:3082/api/health
   curl -fsS https://dev.folkstead.app/api/health
   curl -fsSI 'https://folkstead.app/x?from=demo'
   curl -fsSI 'https://www.folkstead.app/x?from=demo'
   curl -fsS https://www.virtue-crew.com/api/health
   sudo /usr/sbin/nft list table ip virtue_crew_egress
   ```

   Both old hostnames should return 302 with
   `Location: https://dev.folkstead.app/x?from=demo`. Check Local Demo on
   a phone and desktop at the new address before approving the merge.
5. In GitHub **Settings → Environments**, replace `production` with `dev`:
   create `dev`, copy the branch policy and Folkstead deploy variables and
   re-enter the SSH secret from its original source. Set
   `FOLKSTEAD_URL=https://dev.folkstead.app`. Once the new environment is
   configured, remove the old `production` environment. Add `dev-release`
   for the verified release records. Set its **Deployment branches and tags**
   to **No restriction** and leave deployment protection rules disabled. The
   record uses the commit SHA as its ref, which a branch policy would reject.
   In Google Cloud **IAM & Admin → Workload
   Identity Federation**, edit only the Folkstead provider's attribute
   condition. Change its environment clause to
   `assertion.environment == 'dev'` and preserve every other clause.

After the Slice 2 PR merges:

6. Re-enable deployment and run CI on the current master commit as described in
   [First deployment](#first-deployment). Confirm the successful `dev-release`
   record matches the archive that dev serves.

## One-time VM setup

Run these from a reviewed checkout of this `deploy/gce` directory on the VM, after
[Pre-flight](#pre-flight). Substitute the deploy public key path.

```sh
sudo useradd --system --user-group --home-dir /var/lib/folkstead --shell /usr/sbin/nologin folkstead
sudo useradd --system --user-group --home-dir /opt/folkstead --shell /bin/sh folkstead-deploy
sudo install -d -o root -g root -m 0755 /opt/folkstead
sudo install -d -o folkstead-deploy -g folkstead -m 2750 /opt/folkstead/releases
sudo install -d -o folkstead -g folkstead -m 0700 /var/lib/folkstead
sudo install -d -o root -g folkstead -m 0750 /etc/folkstead
sudo install -o root -g root -m 0644 activate-release.sh /usr/local/libexec/folkstead-activate
sudo /usr/sbin/nft -c -f egress.nft
sudo install -o root -g root -m 0644 egress.nft /etc/folkstead/egress.nft
sudo install -o root -g root -m 0644 folkstead.service /etc/systemd/system/folkstead.service
sudo visudo -cf sudoers
sudo install -o root -g root -m 0440 sudoers /etc/sudoers.d/folkstead
sed 's/^/from="35.235.240.0\/20",restrict /' /path/to/folkstead-deploy.pub \
  | sudo tee /etc/ssh/folkstead-deploy.keys >/dev/null
sudo chown root:root /etc/ssh/folkstead-deploy.keys
sudo chmod 0644 /etc/ssh/folkstead-deploy.keys
```

`folkstead-deploy` can write only the releases directory. It is not in the
`folkstead` group, so it cannot read `/etc/folkstead` or `/var/lib/folkstead`.
Its sudo rule allows only `systemctl restart folkstead.service` and
`systemctl stop folkstead.service`, which the activator uses.

### SSH

Record Virtue Crew's effective SSH settings first, install the Folkstead drop-in,
and confirm Virtue Crew's settings are unchanged before reloading.

```sh
sudo sshd -T -C user=virtue-crew-deploy,host=localhost,addr=35.235.240.1 > /tmp/vc-sshd-before
sudo install -o root -g root -m 0644 sshd.conf /etc/ssh/sshd_config.d/91-folkstead.conf
sudo sshd -t
sudo sshd -T -C user=folkstead-deploy,host=localhost,addr=35.235.240.1 \
  | grep -Ei '^(forcecommand|authorizedkeysfile|disableforwarding|permittty|authenticationmethods) '
sudo sshd -T -C user=virtue-crew-deploy,host=localhost,addr=35.235.240.1 | diff /tmp/vc-sshd-before -
sudo systemctl reload ssh
```

The `diff` must print nothing. Test from a second session: the deploy key must
reject shell commands, SFTP, and port forwarding. Confirm `sudo -l -U folkstead-deploy`
lists only the two Folkstead service actions.

### App settings

`/etc/folkstead/app.env` is the only place for Folkstead secrets. The service
reads it through systemd, and its values override the unit's settings, so keep
only these keys in it. Create it without printing the secret:

```sh
(
  umask 077
  printf 'FOLKSTEAD_ORIGIN=https://dev.folkstead.app\nBETTER_AUTH_SECRET=%s\nFOLKSTEAD_DEMO=1\n' \
    "$(openssl rand -hex 32)" | sudo tee /etc/folkstead/app.env >/dev/null
)
sudo chown root:folkstead /etc/folkstead/app.env
sudo chmod 0640 /etc/folkstead/app.env
sudo systemctl daemon-reload
sudo systemctl enable folkstead.service
```

`FOLKSTEAD_DEMO=1` runs the [public demo](#public-demo-mode). The unit skips
starting until the first release is activated.

### Caddy

Point DNS at the VM before this step. Back up the active Caddyfile and use
`sudoedit` to replace the two installed Folkstead blocks with `folkstead.caddy`.
For a fresh VM setup, add the blocks once. Review the diff to confirm only
Folkstead blocks changed. Check the live service's environment
with `systemctl cat caddy`. If it uses an `EnvironmentFile`, validate with the same
file, for example `sudo systemd-run --wait --pipe -p EnvironmentFile=FILE /usr/bin/caddy validate ...`.

```sh
backup="/etc/caddy/Caddyfile.before-folkstead-$(date -u +%Y%m%dT%H%M%SZ)"
sudo cp -a /etc/caddy/Caddyfile "$backup"
curl -fsS -o /dev/null -w '%{http_code}\n' https://www.virtue-crew.com/     # 200 before
sudoedit /etc/caddy/Caddyfile
sudo diff -u "$backup" /etc/caddy/Caddyfile
if sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile &&
  sudo systemctl reload caddy
then
  curl -fsS -o /dev/null -w '%{http_code}\n' https://www.virtue-crew.com/   # 200 after
else
  sudo cp -a "$backup" /etc/caddy/Caddyfile
fi
```

If Virtue Crew does not return 200 after the reload, restore the backup,
validate it, and reload again. Caddy proxies `dev.folkstead.app` to
`127.0.0.1:3082`. The apex and www redirect with HTTP 302, preserving the
path and query. Keep 3082 off public ingress.

## First deployment

Set the repository variable `FOLKSTEAD_DEPLOY_ENABLED=true`. Push an approved
change to master, or use **Re-run all jobs** on the current master CI run. The
deploy job checks HTTPS health and that `https://dev.folkstead.app/` serves the
tested release's HTML. On the VM, `readlink /opt/folkstead/releases/current`
shows the running commit SHA and Actions artifact ID. Confirm the corresponding
GitHub deployment in `dev-release` has status `success` and a payload with
`commit`, `artifact_id`, and `tarball_sha256`. Compare the digest to the
SHA-256 of `folkstead.tar.gz` inside that Actions artifact. A skipped
superseded run can show success in `dev`; only `dev-release` records
successful activations verified through HTTPS. Run [Pre-flight](#pre-flight)
again and confirm Virtue Crew is healthy.

To pause deployments, set `FOLKSTEAD_DEPLOY_ENABLED=false` and let any active
deployment finish.

## Public demo mode

While `/etc/folkstead/app.env` contains `FOLKSTEAD_DEMO=1`, the dev site is a public
demo. Anyone can open **Local Demo** (account menu, or **Debug** when signed out), seed the examples, enter as a
persona, or reset all data. Never use it for real member data. The demo:

- keeps its data in `/var/lib/folkstead` and marks that directory as demo data,
  so ordinary mode refuses to start on it;
- refuses to claim a directory that already holds unmarked data;
- captures mail in memory for **Local Test Inbox** (same menu) instead of sending it,
  so it needs no SMTP settings, and anyone can read that inbox;
- uses Secure, demo-specific session cookies.

### Switch to ordinary mode

1. Set `FOLKSTEAD_DEPLOY_ENABLED=false` and wait for any deployment to finish.
2. Create a Cloudflare API token with **Email Sending: Edit** for `folkstead.app`.
3. Stop the service and retire the demo data. Keep it until ordinary mode is verified.

   ```sh
   sudo systemctl stop folkstead.service
   sudo mv /var/lib/folkstead "/var/lib/folkstead.demo-$(date -u +%Y%m%d)"
   sudo install -d -o folkstead -g folkstead -m 0700 /var/lib/folkstead
   ```

4. Edit `/etc/folkstead/app.env` with `sudoedit`: remove `FOLKSTEAD_DEMO=1`,
   replace `BETTER_AUTH_SECRET` with a new value from `openssl rand -hex 32`, and
   add the relay. Percent-encode any reserved characters in the token.

   ```ini
   FOLKSTEAD_SMTP_URL=smtps://api_token:CLOUDFLARE_API_TOKEN@smtp.mx.cloudflare.net:465
   FOLKSTEAD_SMTP_FROM=no-reply@folkstead.app
   ```

5. `sudo systemctl start folkstead.service`, check
   `curl -fsS http://127.0.0.1:3082/api/health`, then sign up through
   `https://dev.folkstead.app` and confirm the verification email arrives.
6. Re-enable deployment after verifying the site. Remove the retired demo
   directory once it is no longer needed.

The app uses implicit TLS on port 465 with the `api_token` user name. The
egress policy allows TCP 465 to any public IPv4 address, because the relay is an
anycast host whose addresses change.

## Network policy

`folkstead.service` loads `/etc/folkstead/egress.nft` before starting Node. The
policy applies only to the `folkstead` user. It allows replies to Caddy from port
3082, DNS to the `systemd-resolved` stub at `127.0.0.53`, and SMTPS (TCP 465) and
HTTPS (TCP 443) to public IPv4 addresses. The API restricts Web Push to supported
browser push hosts and sends directly to the validated endpoint. The policy
rejects other traffic, including the metadata server,
Virtue Crew's port 3081, and Caddy's admin API. The file replaces only the
`ip folkstead_egress` table, and Virtue Crew's file replaces only its own table,
so a restart of either service leaves the other's policy in place.

To update the policy, validate and install it, then restart the service.

```sh
sudo /usr/sbin/nft -c -f egress.nft
sudo install -o root -g root -m 0644 egress.nft /etc/folkstead/egress.nft
sudo systemctl restart folkstead.service
sudo /usr/sbin/nft list table ip folkstead_egress
sudo /usr/sbin/nft list table ip virtue_crew_egress >/dev/null && echo 'Virtue Crew policy present'
curl -fsS http://127.0.0.1:3082/api/health
```

CI runs `sudo bash deploy/gce/test-egress.sh` on Ubuntu 24.04. The fixture checks
public SMTPS and HTTPS, rejects private and loopback HTTPS, and verifies that
reloading a stand-in Virtue Crew table leaves Folkstead's table in place.

## Retire Folkstead dev backups

Do this only after the production VPS restore check passes and its success
ping is visible in Healthchecks.io. Dev demo data can be reseeded. Production
backup and disaster recovery are covered in the [VPS runbook](../vps/README.md#production-backups).

On the GCE VM, disable only the old Folkstead timers and wait for any running
backup or restore to finish.

```bash
sudo systemctl disable --now folkstead-backup.timer folkstead-restore.timer
systemctl is-active folkstead-backup.service folkstead-restore.service
systemctl list-timers --all 'folkstead-*' 'virtue-crew*'
```

Expect both Folkstead services inactive and Virtue Crew's timers still present.
Remove the old Folkstead units and helpers when neither job is running:

```bash
sudo rm -f -- /etc/systemd/system/folkstead-backup.service /etc/systemd/system/folkstead-backup.timer \
  /etc/systemd/system/folkstead-restore.service /etc/systemd/system/folkstead-restore.timer \
  /usr/local/libexec/folkstead-database-backup /usr/local/libexec/folkstead-backup-cloud.ts \
  /usr/local/libexec/folkstead-restore-health.ts /etc/folkstead/backup.env
sudo systemctl daemon-reload
```

Retire any Folkstead-only Cloud Monitoring alert for these timers. Leave the
existing archives to age out under their GCE lifecycle policy. Treat them as
sensitive because they contain the prior site's environment and data. Keep
Virtue Crew's units, alerts, identities, bucket, and project-level grants.

## Release recovery and rollback

After each restart the activator allows 120 seconds for `/api/health` and the
release HTML to match. If the new release fails, it restores the previous release
and restarts it. A public HTTPS failure after loopback passes fails the Actions
job: check Caddy and DNS, then roll back if the release is responsible.

```sh
cd /opt/folkstead
sudo -u folkstead-deploy /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin \
  /bin/bash /usr/local/libexec/folkstead-activate rollback
```

Rollback swaps release pointers and restarts against the same database. Startup
applies migrations forward only, so a release older than the newest applied
migration may not work with the database. Restoring a pre-migration backup loses
later changes and is an explicit operator decision.

The activator keeps the running release, the rollback target, and the requested
release, and removes other release directories before unpacking. If Actions
reports `No space left on device`, check `df -h /opt/folkstead/releases` and
`df -i /opt/folkstead/releases`.

Update the installed activator, unit, policy, and helpers through an operator
session when their files change. GitHub deployment updates only the release. To
rotate the deploy key, add the new public key with the same `from` and `restrict`
options, update the GitHub secret, verify a deploy, then remove the old key.

## Remove Folkstead

To remove Folkstead from the VM without affecting Virtue Crew, stop and disable
only Folkstead units, then remove only the paths in the Folkstead column above.
Delete the `ip folkstead_egress` table with
`sudo /usr/sbin/nft delete table ip folkstead_egress`. Restore the Caddyfile
from its `before-folkstead` backup or remove the Folkstead site blocks, then
validate and reload Caddy and confirm Virtue Crew still returns 200.
