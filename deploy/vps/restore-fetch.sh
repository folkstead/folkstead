#!/usr/bin/env bash
# Runs unprivileged in a transient unit with a private staging directory.
set -euo pipefail

: "${AWS_ACCESS_KEY_ID:?Missing R2 access key}" "${AWS_SECRET_ACCESS_KEY:?Missing R2 secret key}"
: "${R2_ENDPOINT:?Missing R2 endpoint}"
[[ $R2_ENDPOINT =~ ^https://[0-9a-f]{32}\.r2\.cloudflarestorage\.com$ ]] ||
  { echo 'Invalid R2 endpoint' >&2; exit 1; }

cd /tmp/folkstead-restore
export AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null
/opt/folkstead/backup/litestream restore -config /etc/folkstead-backup/litestream.yml \
  -o folkstead.sqlite /var/lib/folkstead/folkstead.sqlite
/usr/local/libexec/folkstead-backup-files restore "$PWD"

# Suppress SQLite output, which may include member data or schema details.
if [[ $(sqlite3 -batch -bail -readonly folkstead.sqlite 'PRAGMA integrity_check;' 2>/dev/null) != ok ]] ||
  ! foreign_keys=$(sqlite3 -batch -bail -readonly folkstead.sqlite 'PRAGMA foreign_key_check;' 2>/dev/null) ||
  [[ $foreign_keys ]]; then
  echo 'Restored database failed integrity or foreign key checks' >&2
  exit 1
fi

# The drill app and the recovered production services share folkstead-data.
chmod 0660 folkstead.sqlite
for sidecar in folkstead.sqlite-wal folkstead.sqlite-shm; do
  if [[ -f $sidecar ]]; then chmod 0660 "$sidecar"; fi
done
printf 'Restored database passed integrity and foreign key checks\n'
