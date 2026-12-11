#!/bin/bash
# Activates a Folkstead release streamed over the restricted deploy SSH session,
# or rolls back to the previous release. Runs as folkstead-deploy, which can write
# only /opt/folkstead/releases. It never reads or changes /var/lib/folkstead and
# restarts only folkstead.service.
set -euo pipefail
umask 027

release_pattern='^[0-9a-f]{40}-[1-9][0-9]*$'
command=${SSH_ORIGINAL_COMMAND-}
if [[ $# == 0 && $command == 'activate '* && ${command#activate } =~ $release_pattern ]]; then
  release=${command#activate }
elif [[ $# == 1 && $1 == rollback && -z $command ]]; then
  release=
else
  echo 'Expected activate <commit-sha>-<artifact-id>' >&2
  exit 2
fi

# The SSH force command and the operator rollback both clear the environment, so
# only the deployment tests can point this at a disposable directory.
releases=${FOLKSTEAD_RELEASES_DIR:-/opt/folkstead/releases}
[[ $releases == /* && ! -L $releases && -d $releases ]] || { echo 'Missing releases directory' >&2; exit 1; }
cd -P -- "$releases"
exec 9>.deploy.lock
flock --timeout 60 9

read_release_pointer() {
  local pointer=$1 target
  if [[ ! -e $pointer && ! -L $pointer ]]; then return 0; fi
  if [[ ! -L $pointer ]] || ! IFS= read -r -d '' target < <(readlink -z -- "$pointer") ||
     [[ ! $target =~ $release_pattern || ! -d $target || -L $target ]]; then
    echo "Invalid $pointer release pointer" >&2
    return 1
  fi
  printf '%s\n' "$target"
}

current=$(read_release_pointer current)
if [[ -z $release ]]; then
  release=$(read_release_pointer previous)
  [[ -n $release ]] || { echo 'No previous release to roll back to' >&2; exit 1; }
else
  previous=$(read_release_pointer previous)
  # Reclaim space before extracting. Only directories named like a release in
  # this directory are removed; the running release, the rollback target, and
  # the requested release are kept.
  for candidate in *; do
    if [[ $candidate =~ $release_pattern && -d $candidate && ! -L $candidate &&
          $candidate != "$current" && $candidate != "$previous" && $candidate != "$release" ]]; then
      rm -rf -- "./$candidate"
    fi
  done
fi

stage=$(mktemp -d .incoming.XXXXXXXX)
switched=false
installed=false
committed=false

point() {
  ln -s -- "$2" "$stage/pointer"
  mv -Tf -- "$stage/pointer" "$1"
}

service() {
  sudo -n /usr/bin/systemctl "$1" folkstead.service
}

uptime_centiseconds() {
  local uptime
  # Use elapsed VM time so wall-clock changes do not move the deadline.
  uptime=$(cut -d ' ' -f 1 /proc/uptime)
  printf '%s\n' "${uptime/./}"
}

remaining_time() {
  local now remaining
  now=$(uptime_centiseconds)
  remaining=$(( $1 - 10#$now ))
  if (( remaining <= 0 )); then return 1; fi
  if (( remaining > $2 )); then remaining=$2; fi
  printf '%d.%02d\n' "$((remaining / 100))" "$((remaining % 100))"
}

ready() {
  local endpoint=http://127.0.0.1:3082
  local flags=(--fail --silent --noproxy '*')
  local timeout_seconds=120 now deadline budget response
  local last_failure='GET /api/health did not return the expected status'
  now=$(uptime_centiseconds)
  deadline=$(( 10#$now + timeout_seconds * 100 ))
  while budget=$(remaining_time "$deadline" 200); do
    if response=$(curl "${flags[@]}" --max-time "$budget" "$endpoint/api/health") &&
      [[ $response == '{"status":"ok"}' ]]; then
      last_failure='GET / did not return the expected release HTML'
      budget=$(remaining_time "$deadline" 200) || break
      if curl "${flags[@]}" --max-time "$budget" "$endpoint/" |
        timeout "$budget" cmp -s -- "$1/dist/web/index.html" -; then
        return 0
      fi
    else
      last_failure='GET /api/health did not return the expected status'
    fi
    budget=$(remaining_time "$deadline" 100) || break
    sleep "$budget"
  done
  printf 'Release %s readiness timed out after %s seconds. %s.\n' "$1" "$timeout_seconds" "$last_failure" >&2
  return 1
}

cleanup() {
  local status=$?
  trap - EXIT HUP INT TERM
  set +e
  if $switched && ! $committed; then
    status=1
    echo "Release $release failed health verification. Restoring the previous service state." >&2
    if [[ -n $current ]]; then
      rm -f -- "$stage/pointer"
      if ! point current "$current" || ! service restart || ! ready "$current"; then
        echo 'Automatic recovery failed. Inspect folkstead.service on the VM.' >&2
        installed=false
      fi
    elif ! service stop || ! rm -f -- current; then
      echo 'First-release cleanup failed. Inspect folkstead.service on the VM.' >&2
      installed=false
    fi
  fi
  if $installed && ! $committed; then rm -rf -- "./$release"; fi
  rm -rf -- "./$stage"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

if [[ $command == 'activate '* ]]; then
  mkdir "$stage/payload"
  tar --extract --gzip --file=- --directory="$stage/payload" --no-same-owner --no-same-permissions
  payload=$stage/payload
  [[ -f $payload/dist/api/apps/api/src/main.js && -f $payload/dist/web/index.html &&
     -f $payload/apps/api/migrations/meta/_journal.json && -f $payload/package.json &&
     -d $payload/node_modules && -f $payload/release.txt && ! -L $payload/release.txt &&
     $(<"$payload/release.txt") == "${release%-*}" ]] ||
    { echo 'The release archive is incomplete or does not match its commit' >&2; exit 1; }
  if [[ ! -d $release ]]; then
    mv -T -- "$payload" "$release"
    installed=true
  fi
fi

if [[ $current == "$release" ]]; then
  service restart
  ready "$release"
else
  switched=true
  point current "$release"
  service restart
  ready "$release"
  if [[ -n $current ]]; then point previous "$current"; fi
fi
committed=true
printf 'Serving Folkstead release %s\n' "$release"
