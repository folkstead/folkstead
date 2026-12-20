import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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

it("requires a valid deletion manifest and every receipt it names before recovering", () => {
  const root = realpathSync(tmpdir());
  const scratch = realpathSync(mkdtempSync(join(root, "folkstead-ledger-backup-")));
  expect(dirname(scratch)).toBe(root);
  expect(basename(scratch)).toMatch(/^folkstead-ledger-backup-/);
  try {
    const bash = process.platform === "win32"
      ? resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "../../../bin/bash.exe")
      : "bash";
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
