#!/usr/bin/env bash
set -euo pipefail
umask 077

die() { printf 'folkstead-restore: %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 && $# -eq 1 && ( $1 == drill || $1 == recover ) ]] ||
  die 'usage: sudo /usr/local/libexec/folkstead-restore {drill|recover}'
mode=$1
base=/var/lib/folkstead-restore
releases=/opt/folkstead/releases
mount=/tmp/folkstead-restore
node=/opt/folkstead/node/node-v24.23.0-linux-x64/bin/node
[[ -d $base && ! -L $base && $(stat -c %u:%g:%a "$base") == 0:0:700 ]] ||
  die "expected a root-only $base"
exec 9>"$base/.lock"
flock -n 9 || die 'another Folkstead restore is running'

if [[ $mode == drill ]]; then
  release=$(readlink "$releases/current")
  [[ $release =~ ^[0-9a-f]{40}-[1-9][0-9]*$ && ! -L $releases/$release &&
     -f $releases/$release/dist/api/apps/api/src/main.js ]] || die 'missing installed release'
fi

work=$(mktemp -d "$base/$mode.XXXXXXXX")
retain=no
transient=
cleanup() {
  if [[ $transient && $(systemctl show -p LoadState --value "$transient") != not-found ]]; then
    # On interruption, stop the transient unit before removing its bind source.
    systemctl stop "$transient" >/dev/null 2>&1 ||
      { printf 'Inspect interrupted restore at %s\n' "$work" >&2; return 1; }
  fi
  if [[ $retain == no ]]; then rm -rf -- "$work"; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

data=$work/data
install -d -o folkstead-backup -g folkstead-data -m 2770 "$data"
common=(--quiet --wait --collect -p Type=exec -p UMask=0007
  -p CPUWeight=20 -p MemoryMax=384M -p MemorySwapMax=0
  -p ProtectSystem=strict -p ProtectHome=yes -p ProtectProc=invisible
  -p PrivateTmp=yes -p PrivateDevices=yes -p NoNewPrivileges=yes
  -p "BindPaths=$data:$mount"
  -p 'InaccessiblePaths=-/var/lib/folkstead -/etc/folkstead -/opt/emotiona -/var/lib/emotiona -/etc/emotiona -/opt/emotiona-dev -/var/lib/emotiona-dev -/etc/emotiona-dev -/opt/virtue-crew -/var/lib/virtue-crew -/etc/virtue-crew -/etc/cloudflared')

transient=folkstead-restore-download.service
systemd-run "${common[@]}" --unit="$transient" -p RuntimeMaxSec=30min \
  -p User=folkstead-backup -p Group=folkstead-backup -p SupplementaryGroups=folkstead-data \
  -p RestrictAddressFamilies='AF_INET AF_UNIX' \
  -p EnvironmentFile=/etc/folkstead-backup/r2.env -p Environment=AWS_EC2_METADATA_DISABLED=true \
  /usr/local/libexec/folkstead-restore-fetch
transient=

if [[ $mode == recover ]]; then
  # Preserve receipts that were committed on this machine after its last R2 file backup.
  # The recovery runbook stops the app before staging data, so this tree is stable.
  [[ ! -L /var/lib/folkstead/account-deletions ]] || die 'unexpected local account deletion ledger link'
  if [[ -d /var/lib/folkstead/account-deletions && ! -L /var/lib/folkstead/account-deletions ]]; then
    install -d -m 2770 "$data/account-deletions"
    shopt -s nullglob
    for receipt in /var/lib/folkstead/account-deletions/*.json; do
      [[ -f $receipt && ! -L $receipt ]] || die 'unexpected account deletion receipt type'
      name=${receipt##*/}
      [[ $name =~ ^[0-9a-f]{64}\.json$ ]] || die 'unexpected account deletion receipt name'
      if [[ -e $data/account-deletions/$name ]]; then
        cmp -s -- "$receipt" "$data/account-deletions/$name" || die 'local and remote account deletion receipts differ'
      else
        install -m 0660 -- "$receipt" "$data/account-deletions/$name"
      fi
    done
  fi
  # The backup identity can no longer reach the tree once the bind is gone.
  [[ -z $(find "$data" ! -type f ! -type d -print -quit) ]] || die 'unexpected restored file type'
  # Preserve the SQLite modes set by the fetch step when assigning app ownership.
  chown -hR folkstead:folkstead-data "$data"
  chmod 2770 "$data" "$data/account-deletions"
  retain=yes
  printf 'Verified recovery data staged at %s\n' "$data"
  exit 0
fi

transient=folkstead-restore-app.service
systemd-run "${common[@]}" --unit="$transient" -p RuntimeMaxSec=120s \
  -p DynamicUser=yes -p SupplementaryGroups='folkstead folkstead-data' \
  -p PrivateNetwork=yes -p RestrictAddressFamilies=AF_INET \
  -p Environment=NODE_OPTIONS=--max-old-space-size=224 \
  "$node" /usr/local/libexec/folkstead-restore-health.ts "$releases/$release" "$mount"
transient=
printf 'Restored Folkstead release %s reported healthy\n' "$release"
