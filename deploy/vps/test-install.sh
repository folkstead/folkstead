#!/usr/bin/env bash
# Exercise real user, group and file updates in a disposable chroot.
# Only swap activation, sysctl and systemd's running manager are simulated.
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

cat >"$root/stubs/swapon" <<'SH'
#!/bin/bash
set -euo pipefail
if [[ $1 == --show ]]; then
  cat /swap-state
else
  [[ $1 == /swapfile && ! -s /swap-state && $(stat -c %s:%a "$1") == 2147483648:600 ]]
  printf '/swapfile file\n' >/swap-state
fi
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
  *) echo "Unexpected systemctl: $*" >&2; exit 1 ;;
esac
SH
chmod +x "$root"/stubs/*

# Provide a writable libexec directory without making the host's /usr writable.
mkdir "$fixture/libexec"
mount --bind "$fixture/libexec" "$local_mount"

run() { chroot "$root" /usr/bin/env PATH=/stubs:/usr/sbin:/usr/bin:/sbin:/bin "$@"; }
setup() { run /bin/bash /src/vps/install.sh; }

printf 'emotiona unit fixture\n' >"$root/etc/systemd/system/emotiona.service"
printf 'emotiona data fixture\n' >"$root/var/lib/emotiona"
: >"$root/swap-state"
printf '60\n' >"$root/swappiness"
printf 'UUID=test / ext4 defaults 0 1\n' >"$root/etc/fstab"

setup
[[ $(cat "$root/swap-state") == '/swapfile file' ]]
[[ $(cat "$root/swappiness") == 10 ]]
[[ $(grep -c '^/swapfile ' "$root/etc/fstab") == 1 ]]
[[ $(stat -c %a "$root/var/lib/folkstead") == 2770 ]]
app_gid=$(run getent group folkstead-data | cut -d: -f3)
[[ $(stat -c %g "$root/var/lib/folkstead") == "$app_gid" ]]
for user in folkstead folkstead-backup; do
  run id -nG "$user" | grep -qw folkstead-data
done
[[ $(run id -nG folkstead-deploy) == folkstead-deploy ]]
[[ $(stat -c %a "$root/opt/folkstead/releases") == 2750 ]]
[[ $(run /usr/bin/systemctl --root=/ is-enabled folkstead.service) == enabled ]]

# Simulate an operator's secret and a deployment already present on rerun.
printf 'operator fixture\n' >"$root/etc/folkstead/app.env"
app_gid=$(run getent group folkstead | cut -d: -f3)
chown "0:$app_gid" "$root/etc/folkstead/app.env"
chmod 0640 "$root/etc/folkstead/app.env"
printf 'release fixture\n' >"$root/opt/folkstead/releases/operator-fixture"
swap_before=$(stat -c %i:%s:%a "$root/swapfile")
cp "$root/etc/fstab" "$fixture/fstab.before"
setup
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
echo 'VPS installer checks passed'
