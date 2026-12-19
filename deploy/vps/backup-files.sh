#!/usr/bin/env bash
set -euo pipefail

# R2 variables are supplied by systemd. Never fall back to instance credentials.
: "${AWS_ACCESS_KEY_ID:?Missing R2 access key}" "${AWS_SECRET_ACCESS_KEY:?Missing R2 secret key}"
: "${R2_ENDPOINT:?Missing R2 endpoint}"
[[ $R2_ENDPOINT =~ ^https://[0-9a-f]{32}\.r2\.cloudflarestorage\.com$ ]] ||
  { echo 'Invalid R2 endpoint' >&2; exit 1; }
export AWS_EC2_METADATA_DISABLED=true
export AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null
export RCLONE_CONFIG_FOLKSTEAD_TYPE=s3 RCLONE_CONFIG_FOLKSTEAD_PROVIDER=Cloudflare
export RCLONE_CONFIG_FOLKSTEAD_ENV_AUTH=true RCLONE_CONFIG_FOLKSTEAD_ENDPOINT="$R2_ENDPOINT"
export RCLONE_CONFIG_FOLKSTEAD_REGION=auto RCLONE_CONFIG_FOLKSTEAD_NO_CHECK_BUCKET=true

rclone=(/opt/folkstead/backup/rclone --config /dev/null --checkers 2 --transfers 2
  --s3-upload-concurrency 1 --max-buffer-memory 32M
  --include '/logos/**' --include '/chat-photos/**' --include '/profile-photos/**')
remote=folkstead:folkstead-backups/files
bucket=folkstead:folkstead-backups
receipts=(/opt/folkstead/backup/rclone --config /dev/null --checkers 2 --transfers 2
  --immutable)

case ${1:-} in
  sync)
    # An absent data volume must fail before sync can remove any remote files.
    test -s /var/lib/folkstead/folkstead.sqlite
    # Receipts are append-only and use the latest copy even when recovering older data.
    if [[ -d /var/lib/folkstead/account-deletions ]]; then
      "${receipts[@]}" copy /var/lib/folkstead/account-deletions "$bucket/account-deletions" --include '/[0-9a-f]*.json'
    fi
    exec "${rclone[@]}" sync /var/lib/folkstead "$remote" --delete-after \
      --backup-dir "folkstead:folkstead-backups/deleted/$(date -u +%Y-%m-%d/%H%M%S)"
    ;;
  restore)
    # Start from the bucket so an empty ledger also restores before the first deletion.
    "${receipts[@]}" copy "$bucket" "$2" --include '/account-deletions/[0-9a-f]*.json'
    exec "${rclone[@]}" copy "$remote" "$2"
    ;;
  *) exit 2 ;;
esac
