#!/bin/bash
set -euo pipefail

fail() { printf '%s\n' "$*" >&2; exit 1; }

select_release() {
  local commit=$1 deployments record id state selected artifact digest
  local -a filters=(-f environment=dev-release -F per_page=100)
  if [[ -n $commit ]]; then
    [[ $commit =~ ^[0-9a-f]{40}$ ]] || fail 'Use a full lowercase commit SHA.'
    filters+=(-f "sha=$commit")
  fi

  deployments=$(gh api "repos/$GITHUB_REPOSITORY/deployments" --method GET --paginate --slurp "${filters[@]}" |
    jq -c --arg commit "$commit" '
      add | map(select(.environment == "dev-release" and ($commit == "" or .sha == $commit)))
      | sort_by(.created_at, .id) | reverse[]') || fail 'Unable to list dev-release deployments.'
  while IFS= read -r record; do
    [[ -n $record ]] || continue
    id=$(jq -r '.id' <<< "$record")
    [[ $id =~ ^[1-9][0-9]*$ ]] || fail 'Invalid dev-release deployment ID.'
    # GitHub lists the most recent deployment status first.
    state=$(gh api "repos/$GITHUB_REPOSITORY/deployments/$id/statuses?per_page=1" --jq '.[0].state // ""') ||
      fail "Unable to read status for dev-release deployment $id."
    [[ $state == success ]] || continue

    selected=$(jq -r '.payload.commit' <<< "$record")
    artifact=$(jq -r '.payload.artifact_id' <<< "$record")
    digest=$(jq -r '.payload.tarball_sha256' <<< "$record")
    [[ $selected =~ ^[0-9a-f]{40}$ && $selected == "$(jq -r '.sha' <<< "$record")" &&
      $artifact =~ ^[1-9][0-9]{0,19}$ && $digest =~ ^[0-9a-f]{64}$ ]] ||
      fail "Invalid payload for dev-release deployment $id."
    printf '%s %s %s\n' "$selected" "$artifact" "$digest"
    return
  done <<< "$deployments"
  fail 'No successful dev-release deployment matches the request.'
}

prepare() {
  local selected commit artifact digest
  selected=$(select_release "$1")
  read -r commit artifact digest <<< "$selected"
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$artifact/zip" > "$tmp/artifact.zip"
  unzip -p "$tmp/artifact.zip" folkstead.tar.gz > "$tmp/folkstead.tar.gz"
  printf '%s  %s\n' "$digest" "$tmp/folkstead.tar.gz" | sha256sum --check --status ||
    fail "SHA-256 mismatch for artifact $artifact."
  if ! tar -xOzf "$tmp/folkstead.tar.gz" ./release.txt > "$tmp/release.txt" ||
     ! printf '%s\n' "$commit" | cmp -s "$tmp/release.txt" -; then
    fail "release.txt mismatch for artifact $artifact."
  fi
  mv -- "$tmp/folkstead.tar.gz" "$2"
  printf 'release_id=%s-%s\n' "$commit" "$artifact" >> "$GITHUB_OUTPUT"
  printf 'Verified artifact %s for commit %s.\n' "$artifact" "$commit"
}

activate() {
  local release_id=$1 octet='(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])'
  : "${DEPLOY_KEY:?Set FOLKSTEAD_DEPLOY_SSH_KEY}" "${DEPLOY_KNOWN_HOSTS:?Set FOLKSTEAD_VPS_KNOWN_HOSTS}"
  [[ $release_id =~ ^[0-9a-f]{40}-[1-9][0-9]{0,19}$ ]] || fail 'Invalid release ID.'
  [[ ${DEPLOY_HOST:-} =~ ^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.$octet\.$octet$ ]] ||
    fail 'Set FOLKSTEAD_VPS_HOST to the VPS tailnet IPv4 address.'

  umask 077
  printf '%s\n' "$DEPLOY_KEY" > "$tmp/key"
  unset DEPLOY_KEY
  printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$tmp/known_hosts"
  ssh -F /dev/null -T -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
    -o "UserKnownHostsFile=$tmp/known_hosts" -o GlobalKnownHostsFile=/dev/null -o ConnectTimeout=10 \
    -i "$tmp/key" "folkstead-deploy@$DEPLOY_HOST" "activate $release_id" < "$2"
}

verify_public() {
  local origin=https://folkstead.app attempt status problem
  local -a curl_options=(-q --silent --compressed --connect-timeout 5 --max-time 10 --write-out '%{http_code}')
  if ! tar -xOzf "$1" ./dist/web/index.html > "$tmp/expected.html" 2>/dev/null ||
     [[ ! -s $tmp/expected.html ]]; then
    fail 'Unable to extract a nonempty dist/web/index.html from the promoted archive.'
  fi

  for attempt in 1 2 3 4 5; do
    if ! status=$(curl "${curl_options[@]}" --output "$tmp/health.json" "$origin/api/health") ||
       [[ $status != 200 ]]; then
      problem='Health endpoint request failed.'
    elif ! jq -e -s '. == [{"status":"ok"}]' "$tmp/health.json" >/dev/null 2>&1; then
      problem='Health endpoint did not return {"status":"ok"}.'
    elif ! status=$(curl "${curl_options[@]}" --output "$tmp/public.html" "$origin/") ||
         [[ $status != 200 ]]; then
      problem='Home page request failed.'
    elif ! cmp -s "$tmp/expected.html" "$tmp/public.html"; then
      problem='Public HTML does not match the promoted release.'
    else
      printf 'Public health and release HTML verified at %s.\n' "$origin"
      return
    fi
    printf 'Public verification at %s (attempt %s/5): %s\n' "$origin" "$attempt" "$problem" >&2
    if [[ $attempt != 5 ]]; then sleep 3; fi
  done
  fail "Public verification at $origin failed after 5 attempts."
}

usage() { fail 'Usage: promote.sh prepare <commit-or-empty> <tarball> | activate <release-id> <tarball> | public <tarball>'; }

(( $# > 0 )) || usage
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
case $1 in
  prepare) [[ $# == 3 ]] || usage; prepare "$2" "$3" ;;
  activate) [[ $# == 3 ]] || usage; activate "$2" "$3" ;;
  public) [[ $# == 2 ]] || usage; verify_public "$2" ;;
  *) usage ;;
esac
