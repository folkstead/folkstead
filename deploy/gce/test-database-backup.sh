#!/bin/bash
# Exercises the backup and restore job against a disposable WAL database with the
# cloud storage, upload, and systemd boundaries substituted.
set -euo pipefail

script=$(cd -- "$(dirname -- "$0")" && pwd)/database-backup.sh
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
export FOLKSTEAD_BACKUP_ROOT="$fixture/host" RUNTIME_DIRECTORY="$fixture/runtime" FAKE_CLOUD="$fixture/cloud"
export BACKUP_PROJECT=fixture-project BACKUP_BUCKET=fixture-bucket BACKUP_WRITER=fixture-writer BACKUP_READER=fixture-reader
export PATH="$fixture/bin:$PATH"
mkdir -p "$fixture/bin" "$RUNTIME_DIRECTORY" "$FAKE_CLOUD/hourly"
data="$FOLKSTEAD_BACKUP_ROOT/var/lib/folkstead"
config="$FOLKSTEAD_BACKUP_ROOT/etc/folkstead"
units="$FOLKSTEAD_BACKUP_ROOT/etc/systemd/system"
releases="$FOLKSTEAD_BACKUP_ROOT/opt/folkstead/releases"
release=0123456789abcdef0123456789abcdef01234567-42
logo=01234567-89ab-4def-8123-456789abcdef.webp
mkdir -p "$data/logos" "$config" "$units/folkstead.service.d" "$releases/$release/dist/api/apps/api/src"
ln -s "$release" "$releases/current"
touch "$releases/.deploy.lock" "$releases/$release/dist/api/apps/api/src/main.js"
for file in "$config/"{app.env,egress.nft} "$units/folkstead.service" \
  "$units/folkstead.service.d/"{60-limits.conf,90-operator.conf} "$data/logos/$logo"; do
  printf 'fixture %s\n' "${file##*/}" > "$file"
done
printf "Folkstead hosted demo v1\nfolkstead-demo-0123456789abcdef\n" > "$data/.demo-owner"
# Unrelated files beside the data must never enter the archive.
printf 'not a logo\n' > "$data/logos/notes.txt"
ln -s "$config/app.env" "$data/logos/89abcdef-0123-4567-89ab-cdef01234567.webp"

cat > "$fixture/bin/gcloud" <<'EOF'
#!/bin/bash
set -euo pipefail
[[ $1 == --quiet && $2 == "--project=$BACKUP_PROJECT" && $4 == storage ]]
case "$3 $5" in
  "--impersonate-service-account=$BACKUP_WRITER cp")
    printf 'The gcloud CLI probes destination metadata that the writer cannot read\n' >&2
    exit 1
    ;;
  "--impersonate-service-account=$BACKUP_READER ls")
    [[ $6 == "gs://$BACKUP_BUCKET/hourly/" ]]
    for archive in "$FAKE_CLOUD/hourly/"*.tar.gz; do
      printf 'gs://%s/hourly/%s\n' "$BACKUP_BUCKET" "${archive##*/}"
    done
    ;;
  "--impersonate-service-account=$BACKUP_READER cp")
    [[ $6 == "gs://$BACKUP_BUCKET/hourly/"* ]]
    cp -- "$FAKE_CLOUD/${6#gs://$BACKUP_BUCKET/}" "$7"
    ;;
  *) exit 1 ;;
esac
EOF
cat > "$fixture/bin/node" <<'EOF'
#!/bin/bash
set -euo pipefail
[[ $1 == */folkstead-backup-cloud.ts ]]
case $2 in
  upload)
    [[ ${FAIL_UPLOAD:-0} != 1 && $4 == hourly/* ]]
    destination="$FAKE_CLOUD/$4"
    [[ ! -e $destination ]]
    cp -- "$3" "$destination"
    printf 'upload\n' >> "$FAKE_CLOUD/events"
    ;;
  metric) printf '%s metric\n' "$3" >> "$FAKE_CLOUD/events" ;;
  *) exit 1 ;;
esac
EOF
cat > "$fixture/bin/systemd-run" <<'EOF'
#!/bin/bash
set -euo pipefail
options=" $* "
[[ $options == *' DynamicUser=yes '* && $options == *' PrivateNetwork=yes '* && $options == *' ProtectSystem=strict '* ]]
[[ $options == *' InaccessiblePaths=/var/lib/folkstead /etc/folkstead -/opt/virtue-crew -/var/lib/virtue-crew -/etc/virtue-crew '* ]]
[[ $options == *' RestrictAddressFamilies=AF_INET '* && $options == *' StandardOutput=null '* && $options == *' StandardError=null '* ]]
[[ $options == *'/folkstead-restore-health.ts '*"/opt/folkstead/releases/$EXPECTED_RELEASE /tmp/folkstead-restore "* ]]
for argument in "$@"; do
  case "$argument" in BindPaths=*:*) scratch=${argument#BindPaths=}; scratch=${scratch%%:*} ;; esac
done
[[ $(sqlite3 "$scratch/folkstead.sqlite" 'SELECT message FROM messages') == 'committed in WAL' ]]
[[ $(<"$scratch/logos/$EXPECTED_LOGO") == "fixture $EXPECTED_LOGO" ]]
[[ $(find "$scratch" -type f | wc -l) == 2 ]]
[[ ${FAIL_DRILL:-0} != 1 ]]
printf 'drill\n' >> "$FAKE_CLOUD/events"
EOF
printf '#!/bin/bash\nexit 0\n' > "$fixture/bin/chgrp"
chmod +x "$fixture/bin/"*
export EXPECTED_RELEASE=$release EXPECTED_LOGO=$logo

database="$data/folkstead.sqlite"
coproc WAL_WRITER { sqlite3 -batch -bail "$database"; }
exec {writer}>&"${WAL_WRITER[1]}" {reader}<&"${WAL_WRITER[0]}"
printf '%s\n' 'PRAGMA journal_mode=WAL;' 'PRAGMA wal_autocheckpoint=0;' \
  'CREATE TABLE messages(message TEXT);' "INSERT INTO messages VALUES ('committed in WAL');" \
  'CREATE TABLE parents(id INTEGER PRIMARY KEY);' 'CREATE TABLE children(parent REFERENCES parents(id));' \
  "SELECT 'ready';" >&"$writer"
while read -r -u "$reader" line && [[ $line != ready ]]; do :; done
[[ $line == ready && -s "$database-wal" ]]

fail() { printf '%s\n' "$*" >&2; exit 1; }
empty_staging() {
  [[ -z $(find "$RUNTIME_DIRECTORY" -mindepth 1 -print -quit) ]] || fail 'Job left sensitive staging behind'
}
# SQLite readers update the shared-memory index, so it is excluded.
data_listing() { (cd "$FOLKSTEAD_BACKUP_ROOT" && find . ! -name '*-shm' -exec stat -c '%n %a %s %Y' {} + | sort); }
before=$(data_listing)

bash "$script" backup || fail 'Expected a successful WAL backup upload and success metric'
[[ $(<"$FAKE_CLOUD/events") == $'upload\nbackup metric' ]]
empty_staging
archives=("$FAKE_CLOUD/hourly/"*.tar.gz)
[[ ${#archives[@]} == 1 && ${archives[0]##*/} =~ ^[0-9]{8}T[0-9]{6}Z-[0-9a-f-]{36}\.tar\.gz$ ]]
tar -xOzf "${archives[0]}" folkstead.sqlite > "$fixture/restored.sqlite"
[[ $(sqlite3 "$fixture/restored.sqlite" 'SELECT message FROM messages') == 'committed in WAL' ]]
[[ $(tar -xOzf "${archives[0]}" release.txt) == "$release" ]]
[[ $(tar -xOzf "${archives[0]}" config/app.env) == 'fixture app.env' ]]
[[ $(tar -xOzf "${archives[0]}" dropins/90-operator.conf) == 'fixture 90-operator.conf' ]]
[[ $(tar -xOzf "${archives[0]}" "logos/$logo") == "fixture $logo" ]]
[[ $(tar -xOzf "${archives[0]}" .demo-owner) == $(<"$data/.demo-owner") ]]
[[ $(tar -tzf "${archives[0]}" | sort | tr '\n' ' ') == \
  ".demo-owner config/app.env config/egress.nft dropins/60-limits.conf dropins/90-operator.conf folkstead.service folkstead.sqlite logos/$logo release.txt " ]] ||
  fail 'The archive must contain only the expected Folkstead files'
diff <(printf '%s\n' "$before") <(data_listing) >&2 || fail 'The backup changed host files'

: > "$FAKE_CLOUD/events"
if FAIL_UPLOAD=1 bash "$script" backup; then fail 'Failed upload returned success'; fi
[[ ! -s "$FAKE_CLOUD/events" ]]
empty_staging
sqlite3 "$database" 'PRAGMA foreign_keys=OFF; INSERT INTO children VALUES (99);'
if bash "$script" backup; then fail 'Foreign key violation returned success'; fi
[[ ! -s "$FAKE_CLOUD/events" ]]
empty_staging

bash "$script" restore || fail 'Expected the restored WAL backup to pass the isolated drill'
[[ $(<"$FAKE_CLOUD/events") == $'drill\nrestore metric' ]]
empty_staging
: > "$FAKE_CLOUD/events"
if FAIL_DRILL=1 bash "$script" restore; then fail 'Failed health drill returned success'; fi
[[ ! -s "$FAKE_CLOUD/events" ]]
empty_staging

# A newer archive with an unsafe entry must fail before the app or success metric runs.
bad_archive="$FAKE_CLOUD/hourly/29991231T000000Z-00000000-0000-0000-0000-000000000000.tar.gz"
mkdir "$fixture/bad-archive"
tar -xzf "${archives[0]}" -C "$fixture/bad-archive"
mapfile -t members < <(tar -tzf "${archives[0]}")
touch "$fixture/bad-archive/extra.sqlite"
tar -czf "$bad_archive" -C "$fixture/bad-archive" --transform='s|^extra.sqlite$|../escaped.sqlite|' \
  "${members[@]}" extra.sqlite
if output=$(bash "$script" restore 2>&1); then fail 'Unsafe archive returned success'; fi
[[ $output == 'Unexpected backup archive path' ]]
[[ ! -s "$FAKE_CLOUD/events" && ! -e "$RUNTIME_DIRECTORY/escaped.sqlite" ]]
empty_staging

printf '.quit\n' >&"$writer"
printf 'SQLite WAL backup, failure cleanup, and restore tests passed\n'
