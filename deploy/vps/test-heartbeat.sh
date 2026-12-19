#!/usr/bin/env bash
set -euo pipefail

heartbeat=$(cd -- "$(dirname -- "$0")" && pwd)/heartbeat.sh
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
export PATH="$scratch:$PATH"
export PING_CAPTURE="$scratch/ping"
export HEARTBEAT_URL=https://hc-ping.com/01234567-89ab-cdef-0123-456789abcdef

cat >"$scratch/curl" <<'SH'
#!/bin/bash
set -euo pipefail
[[ $1 == --disable && "$*" == *'--config -'* && "$*" != *hc-ping.com* ]]
cat >"$PING_CAPTURE"
SH
chmod +x "$scratch/curl"

SERVICE_RESULT=exit-code bash "$heartbeat"
grep -Fxq "url = \"$HEARTBEAT_URL/fail\"" "$PING_CAPTURE"
SERVICE_RESULT=success bash "$heartbeat"
grep -Fxq "url = \"$HEARTBEAT_URL\"" "$PING_CAPTURE"
rm -- "$PING_CAPTURE"

if HEARTBEAT_URL=invalid SERVICE_RESULT=success bash "$heartbeat"; then
  echo 'Heartbeat accepted an invalid URL' >&2
  exit 1
fi
[[ ! -e $PING_CAPTURE ]]
echo 'VPS heartbeat checks passed'
