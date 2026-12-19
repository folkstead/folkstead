#!/usr/bin/env bash
# Installs the backup tooling. The runbook starts units after credentials are set.
set -euo pipefail
umask 022

die() { printf 'install-backup.sh: %s\n' "$*" >&2; exit 1; }

install_binary() (
  local bin=$1 url=$2 member=$3 archive_sha=$4 bin_sha=$5
  local destination="/opt/folkstead/backup/$bin" scratch digest
  if [[ -e $destination || -L $destination ]]; then
    [[ -f $destination && ! -L $destination && $(stat -c %u:%g:%a "$destination") == 0:0:755 ]] ||
      die "unexpected ownership or mode for $destination"
    digest=$(sha256sum "$destination")
    if [[ ${digest%% *} == "$bin_sha" ]]; then return; fi
  fi
  scratch=$(mktemp -d /opt/folkstead/backup/.install.XXXXXXXX)
  trap 'rm -rf -- "$scratch"' EXIT
  curl --disable --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --retry 2 --max-time 120 --output "$scratch/archive" "$url"
  printf '%s  %s\n' "$archive_sha" "$scratch/archive" | sha256sum --check --strict --status ||
    die "$bin archive checksum mismatch"

  case $url in
    *.tar.gz) tar -xOzf "$scratch/archive" "$member" >"$scratch/binary" ;;
    *.zip) unzip -p "$scratch/archive" "$member" >"$scratch/binary" ;;
    *) die "unknown archive format for $bin" ;;
  esac
  printf '%s  %s\n' "$bin_sha" "$scratch/binary" | sha256sum --check --strict --status ||
    die "$bin binary checksum mismatch"
  chmod 0755 "$scratch/binary"
  mv -T -- "$scratch/binary" "$destination"
)

[[ $EUID -eq 0 && $# -eq 0 ]] || die 'usage: sudo bash deploy/vps/install-backup.sh'
[[ $(uname -m) == x86_64 ]] || die 'the pinned binaries require x86-64'
if ! command -v sqlite3 >/dev/null || ! command -v unzip >/dev/null; then
  die 'install sqlite3 and unzip first'
fi
groups=$(id -nG folkstead-backup)
[[ " $groups " == *' folkstead-data '* ]] ||
  die 'run deploy/vps/install.sh first'
here=$(cd -- "$(dirname -- "$0")" && pwd)
exec 9>/run/lock/folkstead-vps-install.lock
flock -n 9 || die 'another Folkstead installer is running'

for dir in /opt/folkstead /opt/folkstead/backup /etc/folkstead-backup /var/lib/folkstead-restore; do
  [[ ! -L $dir ]] || die "refusing to follow $dir"
done
install -d -o root -g root -m 0755 /opt/folkstead/backup /etc/folkstead-backup
install -d -o root -g root -m 0700 /var/lib/folkstead-restore

while read -r bin url member archive_sha bin_sha; do
  install_binary "$bin" "$url" "$member" "$archive_sha" "$bin_sha"
done <"$here/backup-binaries.sha256"

install -o root -g root -m 0644 "$here/litestream.yml" /etc/folkstead-backup/litestream.yml
install -o root -g root -m 0755 "$here/heartbeat.sh" /usr/local/libexec/folkstead-backup-heartbeat
install -o root -g root -m 0755 "$here/backup-files.sh" /usr/local/libexec/folkstead-backup-files
install -o root -g root -m 0755 "$here/restore.sh" /usr/local/libexec/folkstead-restore
install -o root -g root -m 0755 "$here/restore-fetch.sh" /usr/local/libexec/folkstead-restore-fetch
install -o root -g root -m 0644 "$here/folkstead-restore-health.ts" /usr/local/libexec/
for unit in folkstead-litestream.service folkstead-litestream-health.{service,timer} \
  folkstead-file-backup.{service,timer} folkstead-restore-check.{service,timer}; do
  install -o root -g root -m 0644 "$here/$unit" "/etc/systemd/system/$unit"
done
systemctl daemon-reload
