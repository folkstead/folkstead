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
  --s3-upload-concurrency 1 --max-buffer-memory 32M)
photos=(--include '/logos/**' --include '/chat-photos/**' --include '/profile-photos/**')
bucket=folkstead:folkstead-backups
manifest_version='Folkstead account deletions v1'
manifest=$(mktemp)
trap 'rm -f -- "$manifest" "$manifest.entries" "$manifest.previous"' EXIT

deletion_error() { echo 'Account deletion backup is missing or invalid' >&2; exit 1; }

remote_deletions() {
  "${rclone[@]}" lsf "$bucket" --recursive --files-only \
    --include '/account-deletions.sha256' --include '/account-deletions/**'
}

case ${1:-} in
  check-empty-ledger)
    remote=$(remote_deletions) || deletion_error
    [[ -z $remote ]] || deletion_error
    ;;
  sync)
    # An absent data volume must fail before sync can remove any remote files.
    test -s /var/lib/folkstead/folkstead.sqlite
    [[ -d /var/lib/folkstead/account-deletions && ! -L /var/lib/folkstead/account-deletions ]] || deletion_error
    [[ -f /var/lib/folkstead/account-deletions/.ledger-v1 && ! -L /var/lib/folkstead/account-deletions/.ledger-v1 ]] || deletion_error
    cmp -s /var/lib/folkstead/account-deletions/.ledger-v1 <(printf '%s\n' "$manifest_version") || deletion_error
    (
      cd /var/lib/folkstead
      printf '%s\n' "$manifest_version"
      shopt -s nullglob
      for receipt in account-deletions/*.json; do
        [[ $receipt =~ ^account-deletions/[0-9a-f]{64}\.json$ && -f $receipt && ! -L $receipt ]] || deletion_error
        sha256sum --text -- "$receipt"
      done
    ) > "$manifest"
    remote=$(remote_deletions) || deletion_error
    if grep -Fxq 'account-deletions.sha256' <<< "$remote"; then
      "${rclone[@]}" copyto "$bucket/account-deletions.sha256" "$manifest.previous" || deletion_error
      IFS= read -r version < "$manifest.previous" || deletion_error
      [[ $version == "$manifest_version" ]] || deletion_error
      # Refuse to publish a manifest that drops a previously protected receipt.
      if grep -Fxv -f "$manifest" "$manifest.previous" >/dev/null; then
        deletion_error
      else
        [[ $? -eq 1 ]] || deletion_error
      fi
    elif [[ -n $remote ]]; then
      deletion_error
    fi
    # Publish the manifest only when all receipts it names are already in R2.
    "${rclone[@]}" copy /var/lib/folkstead/account-deletions "$bucket/account-deletions" --immutable --include '/[0-9a-f]*.json'
    "${rclone[@]}" copyto "$manifest" "$bucket/account-deletions.sha256"
    "${rclone[@]}" sync /var/lib/folkstead "$bucket/files" "${photos[@]}" --delete-after \
      --backup-dir "$bucket/deleted/$(date -u +%Y-%m-%d/%H%M%S)"
    ;;
  restore)
    "${rclone[@]}" copyto "$bucket/account-deletions.sha256" "$manifest" || deletion_error
    IFS= read -r version < "$manifest" || deletion_error
    [[ $version == "$manifest_version" ]] || deletion_error
    "${rclone[@]}" copy "$bucket" "$2" --immutable --include '/account-deletions/[0-9a-f]*.json'
    tail -n +2 "$manifest" > "$manifest.entries"
    if [[ -s $manifest.entries ]]; then
      if LC_ALL=C grep -qEv '^[0-9a-f]{64}  account-deletions/[0-9a-f]{64}\.json$' "$manifest.entries" ||
        ! (cd "$2" && sha256sum --check --strict --status "$manifest.entries"); then
        deletion_error
      fi
    fi
    mkdir -p -- "$2/account-deletions"
    chmod 2770 -- "$2/account-deletions"
    printf '%s\n' "$manifest_version" > "$2/account-deletions/.ledger-v1"
    "${rclone[@]}" copy "$bucket/files" "$2" "${photos[@]}"
    ;;
  *) exit 2 ;;
esac
