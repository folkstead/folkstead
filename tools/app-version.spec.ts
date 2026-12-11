import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("./app-version.ts", import.meta.url));

function repo() {
  const cwd = mkdtempSync(join(tmpdir(), "folkstead-version-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Version Test", "-c", "user.email=version@example.test", "-c", "commit.gpgsign=false", ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const commit = (...message: string[]) => git("commit", "--allow-empty", ...message.flatMap((part) => ["-m", part]));
  git("init", "--initial-branch=master", "--template=");
  commit("feat!: legacy release");
  const baseline = git("rev-parse", "HEAD");
  const run = (base: string = baseline) => spawnSync(process.execPath, [script, base], { cwd, encoding: "utf8" });
  const version = (expected: string) => {
    const result = run();
    expect(result.stderr).toBe("");
    expect(result.stdout.trim()).toBe(expected);
    expect(result.status).toBe(0);
  };
  return { cwd, git, commit, run, version };
}

describe("app version", () => {
  it("applies the strongest bump once per first-parent integration", () => {
    const { cwd, git, commit, run, version } = repo();
    try {
      version("1.0.0");
      commit("docs: explain migration", "This example illustrates a footer:\nBREAKING CHANGE: sample text");
      version("1.0.1");

      git("switch", "-c", "feature");
      commit("feat(schedule): add availability");
      commit("feat: add exceptions");
      commit("fix: correct an overlap");
      const featureCommit = git("rev-parse", "HEAD");
      git("switch", "master");
      git("merge", "--no-ff", "-m", "feat!: ignore this merge subject", "feature");
      version("1.1.0");
      version("1.1.0");

      const offFirstParent = run(featureCommit);
      expect(offFirstParent.status).not.toBe(0);
      expect(offFirstParent.stderr).toMatch(/first-parent history/);

      git("switch", "-c", "breaking");
      commit("feat: add a format");
      commit("fix: simplify format", "BREAKING CHANGE: remove the old format\n\nClients must switch formats.");
      git("switch", "master");
      git("merge", "--no-ff", "-m", "Merge pull request #2", "breaking");
      version("2.0.0");
      commit("refactor: update storage", "Reviewed-by: A. Developer\nBREAKING-CHANGE: remove a legacy field");
      version("3.0.0");
      commit("fix(api)!: remove another legacy field");
      version("4.0.0");
      commit("feat: add a command");
      version("4.1.0");
      commit("fix: repair error handling");
      version("4.1.1");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("uses the squash subject and footers, not body bullets", () => {
    const { cwd, commit, version } = repo();
    try {
      commit("feat: add x (#5)", "* feat: add x\n\n* fix: y");
      version("1.1.0");
      commit("fix: z (#6)", "* feat: w");
      version("1.1.1");
      commit("fix: q (#7)", "* fix: q\n\nBREAKING CHANGE: drop the old route");
      version("2.0.0");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
