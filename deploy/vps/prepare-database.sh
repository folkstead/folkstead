#!/usr/bin/env bash
# Runs as folkstead before SQLite opens the VPS database.
set -euo pipefail
umask 0007

db=/var/lib/folkstead/folkstead.sqlite
# SQLite derives WAL and SHM permissions from the database file's mode.
if [[ ! -e $db ]]; then
  (set -o noclobber; : >"$db")
fi
for file in "$db" "$db-wal" "$db-shm"; do
  if [[ -L $file || ( -e $file && ! -f $file ) ]]; then
    printf 'Unexpected SQLite file type: %s\n' "$file" >&2
    exit 1
  fi
  if [[ -f $file && $(stat -c %a -- "$file") != 660 ]]; then
    chmod 0660 -- "$file" || [[ $file != "$db" && ! -e $file ]]
  fi
done
