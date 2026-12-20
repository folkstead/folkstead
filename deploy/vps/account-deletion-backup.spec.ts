import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { expect, it } from "vitest";

const copyFixture = `#!/usr/bin/env bash
set -euo pipefail
while [[ $1 == --* ]]; do shift 2; done
case "$1:$2" in
  copyto:folkstead:folkstead-backups/account-deletions.sha256)
    cp -- "$FIXTURE_REMOTE/account-deletions.sha256" "$3" ;;
  copy:folkstead:folkstead-backups)
    mkdir -p -- "$3/account-deletions"
    shopt -s nullglob
    for file in "$FIXTURE_REMOTE/account-deletions/"*.json; do
      cp -- "$file" "$3/account-deletions/"
    done ;;
  copy:folkstead:folkstead-backups/files) ;;
  *) exit 2 ;;
esac
`;

function pathForBash(path: string) {
  return process.platform === "win32"
    ? path.replaceAll("\\", "/").replace(/^([a-z]):/i, "/$1")
    : path;
}

function bashExecutable() {
  return process.platform === "win32"
    ? resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "../../../bin/bash.exe")
    : "bash";
}

it("requires a valid deletion manifest and every receipt it names before recovering", () => {
  const root = realpathSync(tmpdir());
  const scratch = realpathSync(mkdtempSync(join(root, "folkstead-ledger-backup-")));
  expect(dirname(scratch)).toBe(root);
  expect(basename(scratch)).toMatch(/^folkstead-ledger-backup-/);
  try {
    const bash = bashExecutable();
    const script = join(scratch, "backup-files.sh");
    const copyCommand = join(scratch, "copy-fixture.sh");
    const remote = join(scratch, "remote");
    const receipts = join(remote, "account-deletions");
    const manifest = join(remote, "account-deletions.sha256");
    mkdirSync(receipts, { recursive: true });
    writeFileSync(copyCommand, copyFixture);
    writeFileSync(script, readFileSync(new URL("./backup-files.sh", import.meta.url), "utf8")
      .replaceAll("/opt/folkstead/backup/rclone", '/bin/bash "$FIXTURE_COPY"'));
    const restore = () => {
      const staged = mkdtempSync(join(scratch, "staged-"));
      const result = spawnSync(bash, [pathForBash(script), "restore", pathForBash(staged)], {
        env: {
          ...process.env, FIXTURE_COPY: pathForBash(copyCommand), FIXTURE_REMOTE: pathForBash(remote),
          AWS_ACCESS_KEY_ID: "fixture", AWS_SECRET_ACCESS_KEY: "fixture", R2_ENDPOINT: `https://${"0".repeat(32)}.r2.cloudflarestorage.com`,
        },
        encoding: "utf8",
      });
      if (result.error) throw result.error;
      if (result.status === 0) {
        const ledger = join(staged, "account-deletions");
        expect(readFileSync(join(ledger, ".ledger-v1"), "utf8")).toBe("Folkstead account deletions v1\n");
        if (process.platform !== "win32") expect(statSync(ledger).mode & 0o7777).toBe(0o2770);
      }
      return result.status;
    };

    expect(restore()).toBe(1);
    const version = "Folkstead account deletions v1\n";
    writeFileSync(manifest, version);
    expect(restore()).toBe(0);

    const id = "a".repeat(64) + ".json";
    const receipt = '{"accountId":"fixture","profilePhotos":[]}\n';
    const digest = createHash("sha256").update(receipt).digest("hex");
    writeFileSync(manifest, version + digest + "  account-deletions/" + id + "\n");
    expect(restore()).toBe(1);
    writeFileSync(join(receipts, id), receipt);
    expect(restore()).toBe(0);
    writeFileSync(join(receipts, id), "damaged");
    expect(restore()).toBe(1);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

it("keeps setgid on the staged receipt directory after assigning app ownership", () => {
  const root = realpathSync(tmpdir());
  const scratch = realpathSync(mkdtempSync(join(root, "folkstead-ledger-recovery-")));
  expect(dirname(scratch)).toBe(root);
  expect(basename(scratch)).toMatch(/^folkstead-ledger-recovery-/);
  try {
    const stage = join(scratch, "recovery");
    const live = join(scratch, "live");
    mkdirSync(stage);
    mkdirSync(join(live, "account-deletions"), { recursive: true });
    const controller = join(scratch, "restore.sh");
    const fixtures = join(scratch, "system-fixture.sh");
    const restoredMode = join(scratch, "restored-mode");
    writeFileSync(fixtures, `
stat() { printf '0:0:700\n'; }
flock() { :; }
systemd-run() {
  local argument target
  for argument; do
    if [[ $argument == BindPaths=* ]]; then
      target=\${argument#BindPaths=}
      mkdir -p -- "\${target%:*}/account-deletions"
    fi
  done
}
install() {
  if [[ $FIXTURE_WINDOWS == true ]]; then mkdir -p -- "\${!#}"; return; fi
  local -a arguments=()
  while (( $# )); do
    case $1 in
      -o|-g) shift 2 ;;
      *) arguments+=("$1"); shift ;;
    esac
  done
  command install "\${arguments[@]}"
}
chmod() {
  if [[ $FIXTURE_WINDOWS != true ]]; then command chmod "$@"; return; fi
  if [[ \${!#} == */account-deletions ]]; then printf "%s\\n" "$1" > "$FIXTURE_MODE"; fi
}
chown() { chmod 0770 -- "\${!#}/account-deletions"; }
`);
    writeFileSync(controller, readFileSync(new URL("./restore.sh", import.meta.url), "utf8")
      .replace("set -euo pipefail", 'set -euo pipefail\nsource "$FIXTURE_SHELL"')
      .replace("$EUID -eq 0 && ", "")
      .replace("base=/var/lib/folkstead-restore", 'base="$FIXTURE_STAGE"')
      .replaceAll("/var/lib/folkstead/account-deletions", '"$FIXTURE_LIVE"/account-deletions'));
    const staged = execFileSync(bashExecutable(), [pathForBash(controller), "recover"], {
      env: {
        ...process.env, FIXTURE_SHELL: pathForBash(fixtures), FIXTURE_STAGE: pathForBash(stage), FIXTURE_LIVE: pathForBash(live),
        FIXTURE_WINDOWS: String(process.platform === "win32"), FIXTURE_MODE: pathForBash(restoredMode),
      },
      encoding: "utf8",
    }).trim().replace("Verified recovery data staged at ", "");
    const ledger = statSync(join(stage, basename(dirname(staged)), "data", "account-deletions"));
    expect(ledger.isDirectory()).toBe(true);
    if (process.platform === "win32") expect(readFileSync(restoredMode, "utf8").trim()).toBe("2770");
    else expect(ledger.mode & 0o7777).toBe(0o2770);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
