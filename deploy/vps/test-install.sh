#!/usr/bin/env bash
# Exercise real user, group and file updates in a disposable chroot.
# The download, swap activation, sysctl and systemd's running manager are simulated.
set -euo pipefail

if [[ ${1:-} != --isolated ]]; then
  exec unshare --mount --propagation private bash "$0" --isolated
fi
[[ $(readlink /proc/self/ns/mnt) != "$(readlink /proc/1/ns/mnt)" ]]

cd "$(dirname "$0")"
fixture=$(mktemp -d)
root=$fixture/root
local_mount=$root/usr/local
if [[ -d /usr/local/libexec ]]; then local_mount+=/libexec; fi
cleanup() {
  umount "$local_mount" 2>/dev/null || true
  umount "$root/dev/null" 2>/dev/null || true
  umount "$root/usr" 2>/dev/null || true
  if ! mountpoint -q "$root/dev/null" && ! mountpoint -q "$root/usr"; then
    rm -rf -- "$fixture"
  fi
}
trap cleanup EXIT
mkdir -p "$root"/{dev,etc/alternatives,etc/default,etc/sysctl.d,etc/systemd/system,opt,run/lock,usr,var/lib,src/gce,src/vps,stubs,tmp}
chmod 1777 "$root/tmp"
mount --bind /usr "$root/usr"
mount -o remount,bind,ro "$root/usr"
for dir in bin sbin lib lib64; do ln -s "usr/$dir" "$root/$dir"; done
touch "$root/dev/null"
mount --bind /dev/null "$root/dev/null"

printf 'root:x:0:0:root:/root:/bin/bash\n' >"$root/etc/passwd"
printf 'root:x:0:\n' >"$root/etc/group"
printf 'root:*:0:0:99999:7:::\n' >"$root/etc/shadow"
printf 'root:*::\n' >"$root/etc/gshadow"
cp /etc/login.defs "$root/etc/login.defs"
ln -s "$(readlink -f /usr/bin/awk)" "$root/etc/alternatives/awk"
printf 'passwd: files\ngroup: files\nshadow: files\n' >"$root/etc/nsswitch.conf"
cp -p ../gce/activate-release.sh "$root/src/gce/"
cp ./* "$root/src/vps/"

node_release=node-v24.23.0-linux-x64
node_binary="/opt/folkstead/node/$node_release/bin/node"
mkdir -p "$fixture/$node_release/bin"
printf '#!/bin/bash\nprintf "v24.23.0\\n"\n' >"$fixture/$node_release/bin/node"
chmod 0755 "$fixture/$node_release/bin/node"
tar -cJf "$root/node-fixture.tar.xz" -C "$fixture" "$node_release"
fixture_sha=$(sha256sum "$root/node-fixture.tar.xz" | cut -d' ' -f1)
printf '%s  %s.tar.xz\n' "$fixture_sha" "$node_release" >"$root/src/vps/node.sha256"

cat >"$root/stubs/curl" <<'SH'
#!/bin/bash
set -euo pipefail
output=
while (( $# > 1 )); do
  if [[ $1 == --output ]]; then
    output=$2
    shift
  fi
  shift
done
[[ $1 == https://nodejs.org/dist/v24.23.0/node-v24.23.0-linux-x64.tar.xz && -n $output ]]
printf 'download\n' >>/node-downloads
cp /node-fixture.tar.xz "$output"
if [[ -e /corrupt-download ]]; then printf 'corrupt' >>"$output"; fi
SH
cat >"$root/stubs/swapon" <<'SH'
#!/bin/bash
set -euo pipefail
case "$*" in
  '--show --noheadings --raw --output NAME,TYPE')
    # util-linux 2.41.3 can emit the default columns with this option form.
    while IFS= read -r entry; do printf '%s 2G 0B -1 \n' "$entry"; done </swap-state
    ;;
  '--show=NAME,TYPE --noheadings --raw') cat /swap-state ;;
  /swapfile)
    [[ ! -s /swap-state && $(stat -c %s:%a "$1") == 2147483648:600 ]]
    printf '/swapfile file\n' >/swap-state
    ;;
  *) printf 'Unexpected swapon arguments: %s\n' "$*" >&2; exit 1 ;;
esac
SH
cat >"$root/stubs/fallocate" <<'SH'
#!/bin/bash
set -euo pipefail
[[ $1 == -l && $2 == 2147483648 ]]
exec truncate -s "$2" "$3"
SH
cat >"$root/stubs/sysctl" <<'SH'
#!/bin/bash
set -euo pipefail
case "$1 $2" in
  '-n vm.swappiness') cat /swappiness ;;
  '-p /etc/sysctl.d/90-shared-server-swap.conf')
    grep -qx 'vm.swappiness=10' "$2"
    printf '10\n' >/swappiness ;;
  *) exit 1 ;;
esac
SH
cat >"$root/stubs/systemctl" <<'SH'
#!/bin/bash
set -euo pipefail
case "$*" in
  daemon-reload) ;;
  'enable folkstead.service') exec /usr/bin/systemctl --root=/ enable folkstead.service ;;
  'show -p ActiveState --value folkstead.service') printf 'inactive\n' ;;
  *) echo "Unexpected systemctl: $*" >&2; exit 1 ;;
esac
SH
cat >"$root/stubs/systemd-run" <<'SH'
#!/bin/bash
set -euo pipefail
[[ $* == *' /usr/local/libexec/folkstead-backup-files check-empty-ledger' ]]
exec setpriv --reuid folkstead-backup --regid folkstead-backup --init-groups \
  env AWS_ACCESS_KEY_ID=fixture AWS_SECRET_ACCESS_KEY=fixture \
  R2_ENDPOINT=https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com \
  /usr/local/libexec/folkstead-backup-files check-empty-ledger
SH
chmod +x "$root"/stubs/*

# Provide a writable libexec directory without making the host's /usr writable.
mkdir "$fixture/libexec"
mount --bind "$fixture/libexec" "$local_mount"

run() { chroot "$root" /usr/bin/env PATH=/stubs:/usr/sbin:/usr/bin:/sbin:/bin "$@"; }
setup() { run /bin/bash /src/vps/install.sh; }
as_app() { run setpriv --reuid folkstead --regid folkstead --init-groups "$@"; }

printf 'emotiona unit fixture\n' >"$root/etc/systemd/system/emotiona.service"
printf 'emotiona data fixture\n' >"$root/var/lib/emotiona"
: >"$root/swap-state"
printf '60\n' >"$root/swappiness"
printf 'UUID=test / ext4 defaults 0 1\n' >"$root/etc/fstab"

touch "$root/corrupt-download"
if setup >"$fixture/mismatch.log" 2>&1; then
  echo 'Installer accepted a Node download with a mismatched checksum' >&2
  exit 1
fi
grep -q 'Node archive checksum mismatch' "$fixture/mismatch.log"
[[ -z $(find "$root/opt/folkstead/node" -mindepth 1 -print -quit) && ! -s $root/swap-state ]]
rm -- "$root/corrupt-download"

setup
[[ $(as_app "$node_binary" --version) == v24.23.0 ]]
[[ $(stat -c %u:%g "$root$node_binary") == 0:0 ]]
as_app test ! -w "$node_binary"
as_app test ! -w "${node_binary%/*}"
if [[ $local_mount == "$root/usr/local" ]]; then
  [[ ! -e $root/usr/local/bin/node && ! -L $root/usr/local/bin/node ]]
fi
[[ $(cat "$root/swap-state") == '/swapfile file' ]]
[[ $(cat "$root/swappiness") == 10 ]]
[[ $(grep -c '^/swapfile ' "$root/etc/fstab") == 1 ]]
[[ $(stat -c %a "$root/var/lib/folkstead") == 2770 ]]
app_gid=$(run getent group folkstead-data | cut -d: -f3)
[[ $(stat -c %g "$root/var/lib/folkstead") == "$app_gid" ]]
for user in folkstead folkstead-backup; do
  groups=$(run id -nG "$user")
  [[ " $groups " == *' folkstead-data '* ]]
done
[[ $(run id -nG folkstead-deploy) == folkstead-deploy ]]
[[ $(stat -c %a "$root/opt/folkstead/releases") == 2750 ]]
[[ $(run /usr/bin/systemctl --root=/ is-enabled folkstead.service) == enabled ]]
grep -Fxq "ExecStart=$node_binary dist/api/apps/api/src/main.js" "$root/etc/systemd/system/folkstead.service"

# Simulate an operator's secret and a deployment already present on rerun.
printf 'operator fixture\n' >"$root/etc/folkstead/app.env"
app_gid=$(run getent group folkstead | cut -d: -f3)
chown "0:$app_gid" "$root/etc/folkstead/app.env"
chmod 0640 "$root/etc/folkstead/app.env"
printf 'release fixture\n' >"$root/opt/folkstead/releases/operator-fixture"
swap_before=$(stat -c %i:%s:%a "$root/swapfile")
node_before=$(stat -c %i "$root$node_binary")
cp "$root/etc/fstab" "$fixture/fstab.before"
setup
[[ $(stat -c %i "$root$node_binary") == "$node_before" ]]
[[ $(wc -l <"$root/node-downloads") -eq 2 ]]
[[ $(stat -c %i:%s:%a "$root/swapfile") == "$swap_before" ]]
cmp "$fixture/fstab.before" "$root/etc/fstab"
grep -qx 'operator fixture' "$root/etc/folkstead/app.env"
run setpriv --reuid folkstead-backup --regid folkstead-backup --init-groups /bin/bash -c '
  test -r /var/lib/folkstead && test -x /var/lib/folkstead && test ! -r /etc/folkstead/app.env
'
grep -qx 'release fixture' "$root/opt/folkstead/releases/operator-fixture"
grep -qx 'emotiona unit fixture' "$root/etc/systemd/system/emotiona.service"
grep -qx 'emotiona data fixture' "$root/var/lib/emotiona"

printf '/dev/test partition\n' >"$root/swap-state"
if setup; then
  echo 'Installer accepted incompatible shared swap' >&2
  exit 1
fi
[[ $(stat -c %i:%s:%a "$root/swapfile") == "$swap_before" ]]
cmp "$fixture/fstab.before" "$root/etc/fstab"

# Package stub binaries with the real archive formats. Only the downloads are
# substituted. The restore fixture below exercises SQLite's real checks.
mkdir -p "$fixture/rclone-fixture"
cat >"$fixture/litestream" <<'SH'
#!/bin/bash
set -euo pipefail
[[ $1 == restore && $4 == -o && $6 == /var/lib/folkstead/folkstead.sqlite ]]
install -m 0640 /restore-fixture.sqlite "$5"
SH
cat >"$fixture/rclone-fixture/rclone" <<'SH'
#!/bin/bash
set -euo pipefail
while [[ $1 == --* ]]; do shift 2; done
case "$1:$2" in
  lsf:folkstead:folkstead-backups)
    if [[ -f /r2-fixture/account-deletions.sha256 ]]; then printf 'account-deletions.sha256\n'; fi
    ;;
  copyto:folkstead:folkstead-backups/account-deletions.sha256)
    cp -- /r2-fixture/account-deletions.sha256 "$3"
    ;;
  copyto:*) cp -- "$2" /r2-fixture/account-deletions.sha256 ;;
  copy:/var/lib/folkstead/account-deletions|copy:folkstead:folkstead-backups) ;;
  copy:folkstead:folkstead-backups/files)
    mkdir -p /tmp/folkstead-restore/chat-photos
    printf 'downloaded photo\n' >/tmp/folkstead-restore/chat-photos/fixture
    ;;
  sync:/var/lib/folkstead)
    printf '%s\n' "$@" >/var/lib/folkstead/sync-args
    ;;
  *) exit 1 ;;
esac
SH
tar -czf "$root/litestream-fixture.tar.gz" -C "$fixture" litestream
(cd "$fixture" && python3 -m zipfile -c "$root/rclone-fixture.zip" rclone-fixture)
digest() { sha256sum "$1" | cut -d' ' -f1; }
{
  printf 'litestream https://fixture.invalid/litestream.tar.gz litestream %s %s\n' \
    "$(digest "$root/litestream-fixture.tar.gz")" "$(digest "$fixture/litestream")"
  printf 'rclone https://fixture.invalid/rclone.zip rclone-fixture/rclone %s %s\n' \
    "$(digest "$root/rclone-fixture.zip")" "$(digest "$fixture/rclone-fixture/rclone")"
} >"$root/src/vps/backup-binaries.sha256"

cat >"$root/stubs/curl" <<'SH'
#!/bin/bash
set -euo pipefail
while [[ $1 != --output ]]; do shift; done
case $3 in
  https://fixture.invalid/litestream.tar.gz) cat /litestream-fixture.tar.gz >"$2" ;;
  https://fixture.invalid/rclone.zip) cat /rclone-fixture.zip >"$2" ;;
  *) exit 1 ;;
esac
printf 'download\n' >>/backup-downloads
if [[ -f /corrupt-download ]]; then printf 'corrupt' >>"$2"; fi
SH

backup_setup() { run /bin/bash /src/vps/install-backup.sh; }
touch "$root/corrupt-download"
if backup_setup >"$fixture/backup-mismatch.log" 2>&1; then
  echo 'Installer accepted a backup download with a mismatched checksum' >&2
  exit 1
fi
grep -q 'litestream archive checksum mismatch' "$fixture/backup-mismatch.log"
[[ ! -e $root/opt/folkstead/backup/litestream ]]
rm -- "$root/corrupt-download"

backup_setup
for tool in litestream rclone; do
  [[ $(stat -c %u:%g:%a "$root/opt/folkstead/backup/$tool") == 0:0:755 ]]
  as_app test ! -w "/opt/folkstead/backup/$tool"
done
[[ $(stat -c %u:%g:%a "$root/var/lib/folkstead-restore") == 0:0:700 ]]
printf 'operator backup fixture\n' >"$root/etc/folkstead-backup/r2.env"
chmod 0600 "$root/etc/folkstead-backup/r2.env"
backup_setup
[[ $(wc -l <"$root/backup-downloads") -eq 3 ]]
grep -qx 'operator backup fixture' "$root/etc/folkstead-backup/r2.env"
[[ ! -e $root/etc/systemd/system/timers.target.wants ]]

as_backup() {
  run setpriv --reuid folkstead-backup --regid folkstead-backup --init-groups \
    env AWS_ACCESS_KEY_ID=fixture AWS_SECRET_ACCESS_KEY=fixture \
    R2_ENDPOINT=https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com "$@"
}
as_backup test ! -r /etc/folkstead-backup/r2.env
as_backup test ! -x /var/lib/folkstead-restore
if as_backup /usr/local/libexec/folkstead-backup-files sync; then
  echo 'File sync accepted a missing database' >&2
  exit 1
fi
[[ ! -e $root/var/lib/folkstead/sync-args ]]

db=/var/lib/folkstead/folkstead.sqlite
app_sqlite() {
  as_app /bin/sh -c 'umask 0007; exec sqlite3 -batch -bail "$@"' sh "$db" \
    'PRAGMA journal_mode=WAL;' "$@" '.filectrl persist_wal 1'
}
prepare_database() {
  local command
  while IFS= read -r command; do
    as_app "$command"
  done < <(sed -n 's|^ExecStartPre=\(/usr/local/libexec/[^ ]*\)$|\1|p' \
    "$root/etc/systemd/system/folkstead.service")
}
assert_database_mode() {
  local path expected=$1
  for path in "$db" "$db-wal" "$db-shm"; do
    if [[ $(run stat -c '%G:%a' "$path") != "folkstead-data:$expected" ]]; then
      run stat -c 'Unexpected permissions for %n: %G:%a' "$path" >&2
      return 1
    fi
  done
}

# Reproduce the app's SQLite creation mask, including leftover WAL and SHM.
app_sqlite 'CREATE TABLE live(id INTEGER PRIMARY KEY);'
assert_database_mode 640
prepare_database

# Use the pinned Litestream against a local file replica with the backup UID.
read -r _ url member archive_sha binary_sha <backup-binaries.sha256
curl --disable --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  --retry 2 --max-time 120 --output "$fixture/litestream.tar.gz" "$url"
[[ $(digest "$fixture/litestream.tar.gz") == "$archive_sha" ]]
tar -xOzf "$fixture/litestream.tar.gz" "$member" >"$root/litestream-real"
[[ $(digest "$root/litestream-real") == "$binary_sha" ]]
chmod 0755 "$root/litestream-real"
run install -d -o folkstead-backup -g folkstead-backup -m 0700 /var/lib/folkstead-litestream
cat >"$root/litestream-local.yml" <<'YAML'
dbs:
  - path: /var/lib/folkstead/folkstead.sqlite
    meta-path: /var/lib/folkstead-litestream/meta
    replica:
      path: /var/lib/folkstead-litestream/replica
YAML
as_backup /bin/sh -c 'umask 0007; exec timeout 30 /litestream-real replicate -once -config /litestream-local.yml'
app_sqlite 'INSERT INTO live DEFAULT VALUES;'
assert_database_mode 660
as_backup /bin/sh -c "for path do test -w \"\$path\" || exit 1; done" sh "$db" "$db-wal" "$db-shm"
as_backup /litestream-real restore -config /litestream-local.yml -o /var/lib/folkstead-litestream/restored.sqlite "$db"
[[ $(as_backup sqlite3 -readonly /var/lib/folkstead-litestream/restored.sqlite \
  "SELECT count(*) FROM sqlite_schema WHERE name = 'live';") == 1 ]]

run rm -f -- "$db" "$db-wal" "$db-shm"
prepare_database
app_sqlite 'CREATE TABLE live(id INTEGER PRIMARY KEY);'
assert_database_mode 660

if run /usr/local/libexec/folkstead-restore init-ledger; then
  echo 'Ledger initialization accepted a database with no membership table' >&2
  exit 1
fi
app_sqlite "CREATE TABLE membership(display_name TEXT CHECK(display_name <> 'Deleted member'));"
if run /usr/local/libexec/folkstead-restore init-ledger; then
  echo 'Ledger initialization accepted a migrated database' >&2
  exit 1
fi
app_sqlite 'DROP TABLE membership; CREATE TABLE membership(display_name TEXT);'
run install -d -o folkstead-backup -g folkstead-backup -m 0700 /r2-fixture
run /usr/local/libexec/folkstead-restore init-ledger
[[ $(run stat -c '%U:%G:%a' /var/lib/folkstead/account-deletions) == folkstead:folkstead-data:2770 ]]
if run /usr/local/libexec/folkstead-restore init-ledger; then
  echo 'Ledger initialization accepted a ledger already on disk' >&2
  exit 1
fi
as_backup /usr/local/libexec/folkstead-backup-files sync
grep -Fxq 'Folkstead account deletions v1' "$root/r2-fixture/account-deletions.sha256"
run mv /var/lib/folkstead/account-deletions /var/lib/folkstead/account-deletions.saved
if run /usr/local/libexec/folkstead-restore init-ledger; then
  echo 'Ledger initialization accepted a manifest already in R2' >&2
  exit 1
fi
[[ ! -e $root/var/lib/folkstead/account-deletions ]]
run mv /var/lib/folkstead/account-deletions.saved /var/lib/folkstead/account-deletions
for dir in logos chat-photos profile-photos; do
  grep -Fxq "/$dir/**" "$root/var/lib/folkstead/sync-args"
done
grep -Eq 'folkstead:folkstead-backups/deleted/[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9]{6}$' \
  "$root/var/lib/folkstead/sync-args"

run install -d -o folkstead-backup -g folkstead-data -m 2770 /tmp/folkstead-restore
run sqlite3 /restore-fixture.sqlite 'CREATE TABLE p (id INTEGER PRIMARY KEY);
  CREATE TABLE c (p_id INTEGER REFERENCES p(id));'
as_backup /usr/local/libexec/folkstead-restore-fetch
[[ $(run stat -c '%G:%a' /tmp/folkstead-restore/folkstead.sqlite) == folkstead-data:660 ]]
[[ $(run stat -c '%G:%a' /tmp/folkstead-restore/account-deletions) == folkstead-data:2770 ]]
grep -Fxq 'downloaded photo' "$root/tmp/folkstead-restore/chat-photos/fixture"
run sqlite3 /restore-fixture.sqlite 'INSERT INTO c VALUES (42);'
if as_backup /usr/local/libexec/folkstead-restore-fetch; then
  echo 'Restore accepted a foreign key violation' >&2
  exit 1
fi
printf 'invalid database fixture\n' >"$root/restore-fixture.sqlite"
if as_backup /usr/local/libexec/folkstead-restore-fetch; then
  echo 'Restore accepted a damaged database' >&2
  exit 1
fi

echo 'VPS installer checks passed'
