# Folkstead production VPS setup

This runbook provisions the production host ahead of its first release. Use a
reviewed Folkstead checkout on the VPS and run the commands from its root in
Bash. Coordinate the session with the Emotiona operator and keep an existing
admin SSH session open for the SSH checks. Use one maintenance session at a
time. Stop on a failed check and compare the shared-host baseline before
continuing.

## Shared server

The shared OVHcloud VPS keeps app listeners on IPv4 loopback and uses
Emotiona's existing Cloudflare Tunnel. Change this contract through a pull
request in both repositories. [Emotiona's shared-server contract](https://github.com/octadecimal/emotiona/blob/main/deploy/vps/README.md#shared-server)

| Instance | App / preflight ports | Unix users | Tunnel hostnames and target | R2 bucket |
| --- | --- | --- | --- | --- |
| Emotiona production | 8080 / 8081 | `emotiona`, `emotiona-deploy`, `emotiona-backup` | `emotiona.app`, `www.emotiona.app` → `http://127.0.0.1:8080` | `emotiona-backups` |
| Emotiona dev | 8090 / 8091 | `emotiona-dev`, `emotiona-dev-deploy`, `emotiona-dev-backup` | `dev.emotiona.app` → `http://127.0.0.1:8090` | `emotiona-dev-backups` |
| Folkstead production | 3082 for both app and readiness | `folkstead`, `folkstead-deploy`, `folkstead-backup` | `folkstead.app`, `www.folkstead.app` → `http://127.0.0.1:3082` | `folkstead-backups` |

Port 3081 is reserved for Virtue Crew. Keep `android.folkstead.app` out of
the tunnel and DNS. Emotiona owns the canonical tunnel configuration and its
credentials. Any future ingress change goes through its repository. Schedule
the connector restart at a quiet time with both operators and check all
hostnames afterward. Deploy users have separate forced commands and CI access
ends at TCP 22 over the tailnet. Each R2 credential is scoped to its app's
bucket. Coordinate batch jobs so the apps run them at different hours.

| Unit | CPU weight | CPU quota | Memory limit |
| --- | ---: | ---: | ---: |
| Emotiona production and its preflight | 100 | | 1 GiB |
| Emotiona dev and its preflight | 20 | 100% | 768 MiB |
| Folkstead production | 100 | | 512 MiB |
| Each Litestream service | | | 256 MiB |

Emotiona dev also sets `MemorySwapMax=128M`. Set memory and swap limits for
batch jobs and keep their CPU weight at or below their app's. On the 3.8 GiB
host the shared 2 GiB `/swapfile` at `vm.swappiness=10` absorbs spikes.
Check memory and disk before allocating swap. If sustained use approaches the
limits, coordinate lowering Emotiona dev's cap with its operator first.

During a Folkstead session, leave every Emotiona unit, account, path and
firewall table alone. Never run `nft flush ruleset` or load a global ruleset to
apply the Folkstead change. Reload `ssh.service` only after validation and
the effective-configuration comparisons below. Use Folkstead's own files and
accounts for every subsequent change.

## 1. Pre-flight and session baseline

Run `preflight` at the start and end of every operator session. This first
session expects port 3082 to be free both times. On subsequent sessions the
only expected listener there is Folkstead on `127.0.0.1`.

```bash
set -euo pipefail
baseline=$(mktemp -d)
preflight() {
  free -h
  swapon --show
  sysctl vm.swappiness
  df -h / /opt /var/lib
  sudo ss -ltnp
  sudo ss -lnut '( sport = :53 )'
  systemctl is-active systemd-resolved.service
  getent ahostsv4 smtp.mx.cloudflare.net
  uname -m
  command -v curl sha256sum tar xz
  /usr/sbin/nft --version
  curl -fsS --max-time 10 https://emotiona.app/api/health
  printf '\n'
}
emotiona_units() {
  systemctl list-units --all --plain --no-legend 'emotiona*'
  systemctl list-unit-files --no-legend 'emotiona*'
  while read -r unit _; do
    systemctl show -p Id,MainPID,ActiveEnterTimestamp "$unit"
  done < <(systemctl list-units --all --plain --no-legend 'emotiona*.service')
}
preflight
test -z "$(ss -H -ltn '( sport = :3082 )')"
emotiona_units >"$baseline/emotiona-units"
```

Check for the 127.0.0.53 DNS stub on TCP and UDP, an `x86_64` architecture,
and successful Emotiona health. Check `https://dev.emotiona.app/api/health` too if the dev
hostname is already serving. Expect ports 8080/8081 and 8090/8091 to be either
owned by the corresponding Emotiona instance or idle, and 3081 reserved. Swap
should be the agreed active file or absent. Stop for an unexpected swap
device, port owner, resolver, or health result.

## 2. Install and load Folkstead's network policy

```bash
sudo bash deploy/vps/install.sh
/opt/folkstead/node/node-v24.23.0-linux-x64/bin/node --version
sudo /usr/sbin/nft --check --file /etc/folkstead/egress.nft
sudo /usr/sbin/nft --file /etc/folkstead/egress.nft
```

The installer fetches the pinned Node.js Linux x64 archive from nodejs.org and
checks [the recorded SHA-256](node.sha256) before extraction. The digest comes
from [the release's SHASUMS256.txt](https://nodejs.org/dist/v24.23.0/SHASUMS256.txt).
The runtime directory is owned by root and readable and executable by the app.
Reruns reuse a valid installation. Expect `v24.23.0` from the version check.
The service uses the absolute path. For an operator shell that needs `node`,
optionally export the versioned path for that session.

```bash
export PATH=/opt/folkstead/node/node-v24.23.0-linux-x64/bin:$PATH
```

The installer creates the service, deploy and backup accounts and enables
`folkstead.service`. Its release condition leaves the app inactive until a
release exists. The installer preserves the active shared swap and creates it
only when absent. If it reports incompatible or inactive existing swap,
review the file and `/etc/fstab` with the Emotiona operator.

The release directory is writable by `folkstead-deploy`, and releases inherit
the `folkstead` group so the app can read them. The data directory belongs to
`folkstead:folkstead-data`, mode `2770`, with `folkstead` and
`folkstead-backup` in that group. The service's `UMask=0007` allows group
access to its data. The IPv4 egress rules match the three Folkstead socket
owners and allow loopback replies from port 3082, the local DNS stub, and
public TCP 443/465. Among these accounts, only `folkstead-deploy` can open a
new loopback connection to `127.0.0.1:3082` for the activator's readiness
probes. The table rejects all other new connections to loopback services from
these accounts, apart from DNS through the stub.
The app unit limits outbound address families to IPv4. Keep that same
restriction on future Folkstead services that depend on this policy.

## 3. Configure ordinary mode

```bash
if ! sudo test -e /etc/folkstead/app.env; then
  sudo install -T -o root -g folkstead -m 0640 deploy/vps/app.env.example /etc/folkstead/app.env
fi
sudoedit /etc/folkstead/app.env
sudo test -s /etc/folkstead/app.env
if sudo grep -q 'REPLACE_WITH_' /etc/folkstead/app.env; then
  printf 'Fill in the production secret placeholders before continuing.\n' >&2
  exit 1
fi
```

Fill in a fresh auth secret and the Cloudflare Email Service relay token.
Keep a copy of the settings in the operator's password manager so a recovery
can restore the same auth secret. Omit `FOLKSTEAD_DEMO` for ordinary mode.
`FOLKSTEAD_CLIENT_ADDRESS=cloudflare-tunnel` requires the release implementing
[deployment/1](../../docs/plans/deployment.md#slice-1-client-address-behind-the-tunnel).
The Android origin is the release client's allowed origin.

## 4. Install the restricted deploy access

Set `deploy_pub` to the Folkstead deploy **public** key file. Set `ci_addr`,
`ci_host` and `vps_addr` to the tailnet client IPv4 address, its SSH match
hostname, and the VPS tailnet IPv4 address. Use the actual connection context
for the Emotiona deploy clients if their Match rules depend on host or address.
Review any global `AllowUsers` or `AllowGroups` with the shared host operator
before installing. The following uses GCE's forced command and two-action
sudo rule. The only key source allowed is the tailnet IPv4 range.

```bash
sudo visudo -cf deploy/gce/sudoers
sudo install -T -o root -g root -m 0440 deploy/gce/sudoers /etc/sudoers.d/folkstead
sudo visudo -c
sudo -l -U folkstead-deploy
```

Confirm the sudo listing allows only NOPASSWD
`systemctl restart folkstead.service` and `systemctl stop folkstead.service`.
Then install the public key and SSH drop-in.

```bash
(
  drop=/etc/ssh/sshd_config.d/91-folkstead.conf
  keys=/etc/ssh/folkstead-deploy.keys
  ssh_effective() {
    sudo /usr/sbin/sshd -T -C "user=$1,host=$ci_host,addr=$ci_addr,laddr=$vps_addr,lport=22"
  }
  peers=(emotiona-deploy)
  if getent passwd emotiona-dev-deploy >/dev/null; then peers+=(emotiona-dev-deploy); fi
  for peer in "${peers[@]}"; do
    ssh_effective "$peer" >"$baseline/$peer.before"
    grep -Eq '^forcecommand .+' "$baseline/$peer.before"
    ! grep -qx 'forcecommand none' "$baseline/$peer.before" || exit 1
  done

  ssh-keygen -lf "$deploy_pub"
  mapfile -t key_lines <"$deploy_pub"
  [[ ${#key_lines[@]} == 1 && ${key_lines[0]} =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ [^[:cntrl:]]*)?$ ]]
  printf 'from="100.64.0.0/10",restrict %s\n' "${key_lines[0]}" >"$baseline/folkstead.keys"
  for item in "$drop" "$keys"; do
    if sudo test -e "$item"; then sudo cp -a -- "$item" "$baseline/${item##*/}.previous"; fi
  done
  restore_ssh_files() {
    for item in "$drop" "$keys"; do
      if sudo test -e "$baseline/${item##*/}.previous"; then
        sudo cp -a -- "$baseline/${item##*/}.previous" "$item"
      else
        sudo rm -f -- "$item"
      fi
    done
  }
  trap 'rc=$?; if (( rc != 0 )); then restore_ssh_files; fi' EXIT
  sudo install -T -o root -g root -m 0644 "$baseline/folkstead.keys" "$keys"
  sudo install -T -o root -g root -m 0644 deploy/gce/sshd.conf "$drop"
  sudo /usr/sbin/sshd -t
  ssh_effective folkstead-deploy >"$baseline/folkstead-sshd"
  for setting in 'authenticationmethods publickey' 'disableforwarding yes' 'permittty no' \
                 'authorizedkeysfile /etc/ssh/folkstead-deploy.keys'; do
    grep -Fx "$setting" "$baseline/folkstead-sshd"
  done
  grep -E '^forcecommand .*/usr/local/libexec/folkstead-activate$' "$baseline/folkstead-sshd"
  for peer in "${peers[@]}"; do
    ssh_effective "$peer" >"$baseline/$peer.after"
    diff -u "$baseline/$peer.before" "$baseline/$peer.after"
  done
  sudo systemctl reload ssh.service
  trap - EXIT
)
```

Each `diff` must be empty. If a comparison fails, the block restores the
previous Folkstead SSH files before exiting.

## 5. Verify and close the session

On the VPS, check the first-release state, table, permissions and shared baseline.
Use the shell built-in for per-account permission checks because Ubuntu's
uutils `test` can ignore supplementary groups.

```bash
systemctl is-enabled folkstead.service
test "$(systemctl show -p ActiveState --value folkstead.service)" = inactive
test "$(sudo -u folkstead /opt/folkstead/node/node-v24.23.0-linux-x64/bin/node --version)" = v24.23.0
node_root=/opt/folkstead/node
bad_roots=$(sudo find /opt/folkstead "$node_root" -maxdepth 0 \
  \( ! -type d -o ! -user root -o ! -group root -o -perm /022 \) -print -quit)
test -z "$bad_roots"
bad_node_entries=$(sudo find "$node_root" \
  \( ! -user root -o ! -group root -o \( ! -type l -perm /022 \) \) -print -quit)
test -z "$bad_node_entries"
for account in folkstead folkstead-deploy folkstead-backup; do
  sudo -u "$account" sh -c 'test ! -w /opt/folkstead'
  writable_node_entries=$(sudo -u "$account" find "$node_root" -writable -print -quit)
  test -z "$writable_node_entries"
done
sudo test ! -e /opt/folkstead/releases/current/dist/api/apps/api/src/main.js
sudo /usr/sbin/nft list table ip folkstead_egress
sudo -l -U folkstead-deploy
sudo stat -c '%U:%G %a %n' /var/lib/folkstead /etc/folkstead/app.env
sudo -u folkstead-backup sh -c 'test -r /var/lib/folkstead'
sudo -u folkstead-backup sh -c 'test -x /var/lib/folkstead'
sudo -u folkstead-backup sh -c 'test ! -r /etc/folkstead/app.env'
release_entries=$(sudo find /opt/folkstead/releases -mindepth 1 -maxdepth 1 ! -name .deploy.lock -print -quit)
test -z "$release_entries"
preflight
test -z "$(ss -H -ltn '( sport = :3082 )')"
emotiona_units >"$baseline/emotiona-units.after"
diff -u "$baseline/emotiona-units" "$baseline/emotiona-units.after"
```

The Node tree can contain symlinks. Check their ownership along with the other
entries. Linux ignores symlink mode bits, so apply the mode check to the other
entries and test effective write access as each Folkstead account.

After loading the table, verify the activator's loopback access as its own user.

```bash
sudo -u folkstead-deploy curl -sS -o /dev/null --max-time 3 http://127.0.0.1:3082/
```

Expect success when the app is serving. Before the first release, the service is
stopped and a connection refused error confirms the probe got past nftables.
If curl only reports a generic connection failure, rerun it with `-v` and check
the TCP connection error. The firewall can report `No route to host` when it
rejects the probe. Continue after a successful request, or after a confirmed
connection refusal if the service is stopped.

From a second tailnet session using the deployment key, set `deploy_key` to
its private key path and `vps_addr` to the VPS tailnet IPv4 address. Run the
empty-input activation check only on the fresh host, after the empty releases
directory check above. The activator prunes older release directories before
reading the archive.

```bash
target="folkstead-deploy@$vps_addr"
options=(-i "$deploy_key" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10)
ssh "${options[@]}" -nT "$target" id
sftp "${options[@]}" -b /dev/null "$target"
ssh "${options[@]}" -W 127.0.0.1:3082 "$target"
ssh "${options[@]}" -nT "$target" 'activate 0000000000000000000000000000000000000000-1'
```

Expect `id` to exit 2 with “Expected activate”, SFTP to fail after SSH
authentication, and forwarding to fail as administratively prohibited. A
connection or authentication failure alone does not verify the restrictions.
The last command should authenticate, reach the forced activator and exit
nonzero with a gzip or tar empty-input error. The activator reads the release
archive from stdin, which `-n` connects to `/dev/null`. This checks that the
SSH session works with the egress policy loaded. The Folkstead `skuid` filter
matches only Folkstead-owned sockets, while the SSH connection uses sshd's
root-owned socket.

Confirm Emotiona's public health and units match the session baseline and
repeat its dev health check if applicable. Keep the initial admin session
until the SSH checks pass. Preserve the SSH and service diffs with the
operator's verification record.

## 6. Configure production promotion

Create the GitHub Actions environment `prod`. Set its deployment branch policy
to **Selected branches and tags** and add only the branch `master`. Leave
required reviewers unset. Starting **Promote** is the approval to deploy.

Before issuing the OAuth credentials, add a tag owned by tailnet admins and a
grant limited to TCP 22 on the shared VPS. Use the existing `emotiona-vps`
host alias and merge these entries into the tailnet policy.

```jsonc
"tagOwners": {
  "tag:folkstead-deploy": ["autogroup:admin"],
},
"grants": [
  { "src": ["tag:folkstead-deploy"], "dst": ["emotiona-vps"], "ip": ["tcp:22"] },
],
"tests": [
  {
    "src": "tag:folkstead-deploy",
    "accept": ["emotiona-vps:22"],
    "deny": ["emotiona-vps:80", "emotiona-vps:443", "emotiona-vps:3082", "emotiona-vps:8080"],
  },
],
```

Check that no other rule grants this tag access through a wildcard or a
broader source. CI uses OpenSSH with the forced command installed above.
Create the Folkstead OAuth client `folkstead promote ci` with **Auth Keys:
Write** and scope it to `tag:folkstead-deploy` only. The workflow uses the
client to join the tailnet as an ephemeral runner. [Emotiona's deploy reference](https://github.com/octadecimal/emotiona/blob/bb2202bdaa8061eb75fa1dda9fdd2d8ad48e4d4e/deploy/ci/README.md)

Add these secrets and variables to `prod`.

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `TS_OAUTH_CLIENT_ID` | Folkstead OAuth client ID |
| Secret | `TS_OAUTH_SECRET` | Folkstead OAuth client secret |
| Secret | `FOLKSTEAD_DEPLOY_SSH_KEY` | Private key matching the Folkstead deploy public key installed on the VPS |
| Variable | `FOLKSTEAD_VPS_HOST` | VPS tailnet IPv4 address |
| Variable | `FOLKSTEAD_VPS_KNOWN_HOSTS` | OpenSSH `known_hosts` entry for that IPv4 address, using the host key verified from the VPS console |

## 7. Promote and roll back

1. Verify the intended release on `https://dev.folkstead.app` and confirm its
   successful GitHub deployment in `dev-release`.
2. In GitHub **Actions → Promote → Run workflow**, select `master`. Leave
   **commit** blank to use the newest successful `dev-release`, or enter the
   full lowercase SHA of the build you tested to pin the selection if another
   dev release may finish before the job starts.
3. Check the run for the verified commit and artifact ID and the VPS's
   successful loopback readiness check. Promote downloads the recorded artifact
   by ID, verifies its SHA-256 and `release.txt`, and streams the same tarball
   to the VPS. A repeat activation restarts Folkstead, checks readiness again
   and preserves the rollback target. This workflow checks loopback only.

The activator restores the prior service state if a new release fails readiness.
To manually switch to the previous retained release, run this command on the VPS
and check that it reports the expected release and exits successfully.

```bash
sudo -u folkstead-deploy /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin \
  /bin/bash /usr/local/libexec/folkstead-activate rollback
```

GitHub keeps new master release artifacts for 90 days. Previously uploaded
artifacts keep their original expiry. Re-promoting an older dev commit requires
its artifact to still be available. Migrations go forward only. Roll back or
re-promote an older release only if no newer migration has run against the
production database.

## Isolated tests

On a Linux test machine with systemd and nftables, CI exercises actual TCP and
DNS traffic in private network namespaces, and tests the installer in a
disposable filesystem with kernel swap operations simulated.

```bash
sudo bash deploy/vps/test-egress.sh
sudo bash deploy/vps/test-install.sh
bash deploy/vps/test-promote.sh
```
