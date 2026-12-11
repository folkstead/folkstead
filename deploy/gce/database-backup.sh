#!/bin/bash
# Hourly Folkstead backup and monthly isolated restore check. Runs as root from
# folkstead-backup.service and folkstead-restore.service. Reads only Folkstead
# paths; never writes to /var/lib/folkstead, /etc/folkstead, or the releases.
set -euo pipefail
umask 077
export LC_ALL=C

fail() { printf '%s\n' "$*" >&2; exit 1; }
[[ $# == 1 && ( $1 == backup || $1 == restore ) ]] || fail 'Expected backup or restore'
: "${BACKUP_PROJECT:?}" "${BACKUP_BUCKET:?}" "${BACKUP_WRITER:?}" "${BACKUP_READER:?}"

scripts=$(cd -- "$(dirname -- "$0")" && pwd)
host_root=${FOLKSTEAD_BACKUP_ROOT:-}
data="$host_root/var/lib/folkstead"
database="$data/folkstead.sqlite"
config="$host_root/etc/folkstead"
units="$host_root/etc/systemd/system"
releases="$host_root/opt/folkstead/releases"
cloud_prefix="gs://$BACKUP_BUCKET/hourly/"
archive_pattern='^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tar\.gz$'
release_pattern='^[0-9a-f]{40}-[1-9][0-9]*$'
dropin_pattern='^dropins/[a-zA-Z0-9_.-]+\.conf$'
logo_pattern='^logos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
config_files=(app.env egress.nft)
required_members=(folkstead.sqlite release.txt folkstead.service "${config_files[@]/#/config/}")

work=$(mktemp -d "${RUNTIME_DIRECTORY:?}/work.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
trap 'exit 1' INT TERM
export CLOUDSDK_CONFIG="$work/gcloud"
archive="$work/bundle.tar.gz"

storage() {
  local account=$1
  shift
  gcloud --quiet --project="$BACKUP_PROJECT" --impersonate-service-account="$account" storage "$@"
}

validate_database() {
  local snapshot=$1 integrity foreign_keys
  if ! integrity=$(sqlite3 -batch -bail -readonly "$snapshot" 'PRAGMA integrity_check;' 2>/dev/null) ||
    [[ $integrity != ok ]]; then fail 'SQLite integrity check failed'; fi
  if ! foreign_keys=$(sqlite3 -batch -bail -readonly "$snapshot" 'PRAGMA foreign_key_check;' 2>/dev/null) ||
    [[ -n $foreign_keys ]]; then fail 'SQLite foreign key check failed'; fi
}

lock_release() {
  # The deploy activator takes an exclusive lock while it changes the release pointer.
  exec 9<"$releases/.deploy.lock"
  flock -s -w 60 9 || fail 'Could not lock the app release'
  if ! release=$(readlink -- "$releases/current") || [[ ! $release =~ $release_pattern ||
    -L $releases/$release || ! -f $releases/$release/dist/api/apps/api/src/main.js ]]; then
    fail 'Invalid app release pointer'
  fi
}

copy_logos() {
  local file name
  for file in "$data/logos/"*.webp; do
    name="logos/${file##*/}"
    [[ $name =~ $logo_pattern && -f $file && ! -L $file && ! -e $name ]] || continue
    # A logo replaced during the backup may disappear between listing and copying.
    if ! install -m 0600 -- "$file" "$name" 2>/dev/null && [[ -e $file ]]; then
      fail 'Could not copy a community logo'
    fi
  done
}

backup() {
  local file name
  local -a members=("${required_members[@]}")
  mkdir -p "$work/bundle/"{config,dropins,logos}
  cd -- "$work/bundle"
  shopt -s nullglob
  lock_release
  # Logo uploads write the file before the row that references it and delete the
  # replaced file after. Copying before and after the snapshot keeps both.
  copy_logos
  sqlite3 -batch -bail -readonly -cmd '.timeout 5000' "$database" '.backup folkstead.sqlite' 2>/dev/null ||
    fail 'SQLite online backup failed'
  copy_logos
  # The hosted demo marks its data directory; keep the mark so a restored demo can start.
  if [[ -f $data/.demo-owner && ! -L $data/.demo-owner ]]; then
    install -m 0600 -- "$data/.demo-owner" .demo-owner
    members+=(.demo-owner)
  fi
  printf '%s\n' "$release" > release.txt
  install -m 0600 -- "$units/folkstead.service" folkstead.service
  for file in "${config_files[@]}"; do install -m 0600 -- "$config/$file" "config/$file"; done
  for file in "$units/folkstead.service.d/"*.conf; do
    name="dropins/${file##*/}"
    [[ $name =~ $dropin_pattern ]] || fail 'Unexpected app unit drop-in name'
    install -m 0600 -- "$file" "$name"
    members+=("$name")
  done
  exec 9<&-
  for file in logos/*.webp; do members+=("$file"); done

  validate_database folkstead.sqlite
  tar -czf "$archive" -- "${members[@]}"
  name="$(date -u +%Y%m%dT%H%M%SZ)-$(</proc/sys/kernel/random/uuid).tar.gz"
  node "$scripts/folkstead-backup-cloud.ts" upload "$archive" "hourly/$name"
  printf 'Uploaded %s\n' "$cloud_prefix$name"
  node "$scripts/folkstead-backup-cloud.ts" metric backup
}

unpack_archive() {
  local listing mode name
  local -A seen=()
  listing=$(tar -tvzf "$archive" --numeric-owner --quoting-style=escape --absolute-names 2>/dev/null) ||
    fail 'Could not read the backup archive'
  while read -r mode _ _ _ _ name; do
    [[ $mode == -* ]] || fail 'Unexpected backup archive entry type'
    case $name in
      folkstead.sqlite|release.txt|folkstead.service|config/app.env|config/egress.nft|.demo-owner) ;;
      *) [[ $name =~ $dropin_pattern || $name =~ $logo_pattern ]] || fail 'Unexpected backup archive path' ;;
    esac
    [[ -z ${seen[$name]+present} ]] || fail 'Duplicate backup archive entry'
    seen["$name"]=1
  done <<< "$listing"
  for name in "${required_members[@]}"; do
    [[ ${seen[$name]-} ]] || fail 'Missing a required backup archive entry'
  done
  tar -xzf "$archive" --no-same-owner --no-same-permissions -C "$work/bundle"
  [[ $(<"$work/bundle/release.txt") =~ $release_pattern ]] || fail 'Invalid archived release identity'
}

restore() {
  local objects object name latest='' scratch="$work/drill" mount=/tmp/folkstead-restore
  objects=$(storage "$BACKUP_READER" ls "$cloud_prefix") || fail 'Could not list backup archives'
  while IFS= read -r object; do
    name=${object#"$cloud_prefix"}
    if [[ $name =~ $archive_pattern && $name > $latest ]]; then latest=$name; fi
  done <<< "$objects"
  [[ -n $latest ]] || fail 'No backup archive found under hourly/'
  # gcloud verifies the downloaded bytes against the object's Cloud Storage checksum.
  storage "$BACKUP_READER" cp "$cloud_prefix$latest" "$archive"
  mkdir "$work/bundle" "$scratch"
  unpack_archive
  validate_database "$work/bundle/folkstead.sqlite"
  mv -- "$work/bundle/folkstead.sqlite" "$scratch/"
  if [[ -d $work/bundle/logos ]]; then mv -- "$work/bundle/logos" "$scratch/"; fi
  chgrp -R folkstead "$scratch"
  chmod -R u=rwX,g=rwX,o= "$scratch"

  lock_release
  systemd-run --quiet --wait --collect \
    -p DynamicUser=yes -p SupplementaryGroups=folkstead -p UMask=0077 \
    -p PrivateNetwork=yes -p RestrictAddressFamilies=AF_INET -p ProtectSystem=strict \
    -p PrivateTmp=yes -p PrivateDevices=yes -p ProtectHome=yes -p ProtectProc=invisible -p NoNewPrivileges=yes \
    -p 'InaccessiblePaths=/var/lib/folkstead /etc/folkstead -/opt/virtue-crew -/var/lib/virtue-crew -/etc/virtue-crew -/var/lib/medspread -/etc/medspread' \
    -p "BindPaths=$scratch:$mount" -p "ReadWritePaths=$mount" -p RuntimeMaxSec=120 -p MemoryMax=300M \
    -p StandardOutput=null -p StandardError=null \
    "$(command -v node)" "$scripts/folkstead-restore-health.ts" "$releases/$release" "$mount" ||
    fail 'Isolated app restore check failed'
  exec 9<&-
  printf 'Verified %s with app release %s\n' "$cloud_prefix$latest" "$release"
  node "$scripts/folkstead-backup-cloud.ts" metric restore
}

"$1"
