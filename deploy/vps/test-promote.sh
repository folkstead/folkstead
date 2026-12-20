#!/bin/bash
# Exercises the promotion CLI with real artifacts and fake GitHub, SSH, and public endpoints.
set -euo pipefail

promote=$(realpath "$(dirname "$0")/promote.sh")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
mkdir -p bin payload/dist/web
export PATH="$tmp/bin:$PATH" GITHUB_REPOSITORY=folkstead/folkstead GITHUB_OUTPUT="$tmp/output"
export DEPLOY_HOST=100.64.0.1 DEPLOY_KNOWN_HOSTS='100.64.0.1 test-host-key' DEPLOY_KEY=test
export NEWEST=1111111111111111111111111111111111111111
export OLDER=2222222222222222222222222222222222222222
export FAILED=3333333333333333333333333333333333333333

printf '%s\n' "$NEWEST" > payload/release.txt
printf '<!doctype html><title>Folkstead</title>\n' > payload/dist/web/index.html
tar -czf folkstead.tar.gz -C payload .
digest=$(sha256sum folkstead.tar.gz)
export DIGEST=${digest%% *}
"${PYTHON:-python3}" -m zipfile -c artifact.zip folkstead.tar.gz
mv folkstead.tar.gz expected.tar.gz
printf '%s\n' "$OLDER" > payload/release.txt
tar -czf folkstead.tar.gz -C payload .
digest=$(sha256sum folkstead.tar.gz)
export OLDER_DIGEST=${digest%% *}
"${PYTHON:-python3}" -m zipfile -c older-artifact.zip folkstead.tar.gz

cat > bin/gh <<'EOF'
#!/bin/bash
set -euo pipefail
[[ $1 == api ]]
case $2 in
  repos/folkstead/folkstead/deployments)
    [[ " $* " == *' environment=dev-release '* && " $* " == *' --paginate '* ]]
    cat <<JSON
[[{"id":3,"environment":"dev-release","sha":"$FAILED","created_at":"2026-12-19T03:00:00Z"},
  {"id":1,"environment":"dev-release","sha":"$OLDER","created_at":"2026-12-19T01:00:00Z",
   "payload":{"commit":"$OLDER","artifact_id":"10","tarball_sha256":"$OLDER_DIGEST"}}],
 [{"id":2,"environment":"dev-release","sha":"$NEWEST","created_at":"2026-12-19T02:00:00Z",
   "payload":{"commit":"$NEWEST","artifact_id":"20","tarball_sha256":"${RECORDED_DIGEST:-$DIGEST}"}}]]
JSON
    ;;
  */deployments/1/statuses\?per_page=1) echo success ;;
  */deployments/2/statuses\?per_page=1)
    [[ ${STATUS_ERROR:-} != true ]] || exit 1
    echo success
    ;;
  */deployments/3/statuses\?per_page=1) echo failure ;;
  */actions/artifacts/10/zip) cat older-artifact.zip ;;
  */actions/artifacts/20/zip) cat "${ARTIFACT_ZIP:-artifact.zip}" ;;
  *) exit 1 ;;
esac
EOF
cat > bin/ssh <<'EOF'
#!/bin/bash
set -euo pipefail
[[ " $* " == *' StrictHostKeyChecking=yes '* ]]
[[ ${*: -2:1} == "folkstead-deploy@$DEPLOY_HOST" && ${!#} == "activate $NEWEST-20" ]]
cmp expected.tar.gz -
printf '%s\n' "${!#}" >> activations
exit "${SSH_EXIT:-0}"
EOF
cat > bin/curl <<'EOF'
#!/bin/bash
set -euo pipefail
while [[ $1 != --output ]]; do shift; done
output=$2
case ${!#} in
  https://folkstead.app/api/health)
    printf '{"status":"%s"}\n' "${HEALTH_STATUS:-ok}" > "$output"
    printf '%s' "${HEALTH_HTTP_STATUS:-200}"
    ;;
  https://folkstead.app/)
    printf 'request\n' >> html-requests
    if [[ ${HTML_STATUS:-match} == mismatch ||
          ( ${HTML_STATUS:-match} == retry && $(wc -l < html-requests) == 1 ) ]]; then
      # Differ only in the trailing newline.
      tr -d '\n' < payload/dist/web/index.html > "$output"
    else
      cp payload/dist/web/index.html "$output"
    fi
    printf '200'
    ;;
  *) exit 1 ;;
esac
EOF
cat > bin/sleep <<'EOF'
#!/bin/bash
exit 0
EOF
chmod +x bin/*

fail() { printf '%s\n' "$*" >&2; exit 1; }

refuse() {
  local message=$1
  shift
  if "$@" > error 2>&1; then fail "Expected refusal with: $message"; fi
  grep -Fq "$message" error || { cat error >&2; fail "Missing refusal: $message"; }
}

touch "$GITHUB_OUTPUT"
bash "$promote" prepare '' verified.tar.gz
[[ $(<"$GITHUB_OUTPUT") == "release_id=$NEWEST-20" ]] ||
  fail 'A blank input did not select the newest successful dev release'
cmp expected.tar.gz verified.tar.gz

refuse 'No successful dev-release' bash "$promote" prepare "$FAILED" refused.tar.gz
refuse 'No successful dev-release' bash "$promote" prepare 4444444444444444444444444444444444444444 refused.tar.gz
refuse 'Unable to read status' env STATUS_ERROR=true bash "$promote" prepare '' refused.tar.gz
refuse 'SHA-256 mismatch' env RECORDED_DIGEST="$(printf '%064d' 0)" bash "$promote" prepare '' refused.tar.gz
refuse 'release.txt mismatch' env ARTIFACT_ZIP=older-artifact.zip RECORDED_DIGEST="$OLDER_DIGEST" \
  bash "$promote" prepare '' refused.tar.gz
[[ $(<"$GITHUB_OUTPUT") == "release_id=$NEWEST-20" ]] || fail 'A refused build was exported for activation'

GITHUB_OUTPUT="$tmp/older-output" bash "$promote" prepare "$OLDER" older.tar.gz
[[ $(<older-output) == "release_id=$OLDER-10" ]] || fail 'An explicit verified commit did not select its own artifact'

bash "$promote" activate "$NEWEST-20" verified.tar.gz
bash "$promote" activate "$NEWEST-20" verified.tar.gz
printf 'activate %s-20\nactivate %s-20\n' "$NEWEST" "$NEWEST" | cmp activations -
if SSH_EXIT=12 bash "$promote" activate "$NEWEST-20" verified.tar.gz; then
  fail 'A failed remote activation was reported as successful'
else
  [[ $? == 12 ]] || fail 'The remote exit status was lost'
fi

bash "$promote" public verified.tar.gz
refuse 'HTML does not match the promoted release' env HTML_STATUS=mismatch \
  bash "$promote" public verified.tar.gz
refuse 'Health endpoint did not return {"status":"ok"}' env HEALTH_STATUS=starting \
  bash "$promote" public verified.tar.gz
refuse 'Health endpoint request failed' env HEALTH_HTTP_STATUS=503 \
  bash "$promote" public verified.tar.gz
: > html-requests
HTML_STATUS=retry bash "$promote" public verified.tar.gz
[[ $(wc -l < html-requests) == 2 ]] || fail 'Public verification did not retry the stale HTML'
printf 'Promotion selection, archive verification, activation, and public checks passed.\n'
