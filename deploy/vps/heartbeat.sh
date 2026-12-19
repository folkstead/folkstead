#!/usr/bin/env bash
# ExecStopPost receives the final job result from systemd, including timeouts.
set -euo pipefail

url=${HEARTBEAT_URL:-}
if [[ ! $url =~ ^https://hc-ping\.com/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]; then
  echo 'Missing or invalid Healthchecks.io URL' >&2
  exit 1
fi
case ${SERVICE_RESULT:-} in
  success) ;;
  '') echo 'Missing systemd job result' >&2; exit 1 ;;
  *) url+=/fail ;;
esac

# Keep the private URL out of argv and suppress curl's error details.
if ! printf 'url = "%s"\n' "$url" | curl --disable --fail --silent --max-time 15 \
  --proto '=https' --output /dev/null --config -; then
  echo 'Healthchecks.io ping failed' >&2
  exit 1
fi
