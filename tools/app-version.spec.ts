import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const script = fileURLToPath(new URL("./app-version.ts", import.meta.url));

function repo() {
  const cwd = mkdtempSync(join(tmpdir(), "folkstead-version-"));
  let date = "2025-01-01";
  const on = (next: string) => {
    date = next;
  };
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Version Test", "-c", "user.email=version@example.test", "-c", "commit.gpgsign=false", ...args], {
      cwd,
      env: { ...process.env, GIT_AUTHOR_DATE: "2025-01-01T12:00:00Z", GIT_COMMITTER_DATE: `${date}T12:00:00Z` },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const commit = (...message: string[]) => git("commit", "--allow-empty", ...message.flatMap((part) => ["-m", part]));
  git("init", "--initial-branch=master", "--template=");
  commit("feat!: legacy release");
  const baseline = git("rev-parse", "HEAD");
  const run = (...args: string[]) => spawnSync(process.execPath, [script, ...(args.length ? args : [baseline])], { cwd, encoding: "utf8" });
  const version = (expected: string) => {
    const result = run();
    expect(result.stderr).toBe("");
    expect(result.stdout.trim()).toBe(expected);
    expect(result.status).toBe(0);
  };
  return { cwd, git, commit, run, version, on };
}

describe("app version", () => {
  it("applies the strongest bump once per first-parent integration", () => {
    const { cwd, git, commit, run, version } = repo();
    try {
      version("0.0.0");
      commit("docs: explain migration", "This example illustrates a footer:\nBREAKING CHANGE: sample text");
      version("0.0.1");

      git("switch", "-c", "feature");
      commit("feat(schedule): add availability");
      commit("feat: add exceptions");
      commit("fix: correct an overlap");
      const featureCommit = git("rev-parse", "HEAD");
      git("switch", "master");
      git("merge", "--no-ff", "-m", "feat!: ignore this merge subject", "feature");
      version("0.1.0");
      version("0.1.0");

      const offFirstParent = run(featureCommit);
      expect(offFirstParent.status).not.toBe(0);
      expect(offFirstParent.stderr).toMatch(/first-parent history/);

      git("switch", "-c", "breaking");
      commit("feat: add a format");
      commit("fix: simplify format", "BREAKING CHANGE: remove the old format\n\nClients must switch formats.");
      git("switch", "master");
      git("merge", "--no-ff", "-m", "Merge pull request #2", "breaking");
      version("1.0.0");
      commit("refactor: update storage", "Reviewed-by: A. Developer\nBREAKING-CHANGE: remove a legacy field");
      version("2.0.0");
      commit("fix(api)!: remove another legacy field");
      version("3.0.0");
      commit("feat: add a command");
      version("3.1.0");
      commit("fix: repair error handling");
      version("3.1.1");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("uses the squash subject and footers, not body bullets", () => {
    const { cwd, commit, version } = repo();
    try {
      commit("feat: add x (#5)", "* feat: add x\n\n* fix: y");
      version("0.1.0");
      commit("fix: z (#6)", "* feat: w");
      version("0.1.1");
      commit("fix: q (#7)", "* fix: q\n\nBREAKING CHANGE: drop the old route");
      version("1.0.0");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("lists a release per integration, newest first, with the baseline and each pull request", () => {
    const { cwd, git, commit, run, on } = repo();
    try {
      git("switch", "-c", "baseline-changes");
      on("2025-01-02");
      commit("style: use the first colors");
      git("switch", "master");
      on("2025-01-03");
      git("merge", "--no-ff", "-m", "feat!: baseline merge", "baseline-changes");
      const baseline = git("rev-parse", "HEAD");
      on("2025-01-04");
      commit("fix: allow sign-in (#17)", "* fix: allow sign-in");
      git("switch", "-c", "feature");
      on("2025-01-05");
      commit("feat: schedule meetups");
      on("2025-01-06");
      commit("style: polish meetup cards");
      git("switch", "master");
      on("2025-01-07");
      commit("docs: explain meetup setup (#18) in the guide");
      const direct = git("rev-parse", "HEAD");
      git("switch", "feature");
      on("2025-01-08");
      git("merge", "--no-ff", "-m", "Merge pull request #19 from test/master", "master");
      git("switch", "master");
      on("2025-01-09");
      git("merge", "--no-ff", "-m", "Merge pull request #20: integrate the feature", "feature");
      on("2025-01-10");
      commit("style: wrap long subjects");
      const latest = git("rev-parse", "HEAD");
      on("2025-01-11");
      commit("feat: add a test merge (#21)");

      const output = join(cwd, "changelog.json");
      const result = run("--changelog", output, baseline);
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(readFileSync(output, "utf8"))).toEqual([
        { version: "0.2.0", date: "2025-01-11", changes: ["feat: add a test merge"], prNumber: 21 },
        { version: "0.1.1", date: "2025-01-10", changes: ["style: wrap long subjects"], commitSha: latest },
        { version: "0.1.0", date: "2025-01-09", changes: ["style: polish meetup cards", "feat: schedule meetups"], prNumber: 20 },
        { version: "0.0.2", date: "2025-01-07", changes: ["docs: explain meetup setup (#18) in the guide"], commitSha: direct },
        { version: "0.0.1", date: "2025-01-04", changes: ["fix: allow sign-in"], prNumber: 17 },
        { version: "0.0.0", date: "2025-01-03", changes: ["style: use the first colors", "feat!: legacy release"], commitSha: baseline },
      ]);

      // The version and the changelog agree, and a pull request build names its own pull request.
      expect(run(baseline).stdout.trim()).toBe("0.2.0");
      const pull = run("--changelog", output, "--pr", "22", baseline);
      expect(pull.status).toBe(0);
      expect(z.array(z.unknown()).parse(JSON.parse(readFileSync(output, "utf8")))[0]).toEqual({ version: "0.2.0", date: "2025-01-11", changes: ["feat: add a test merge"], prNumber: 22 });
      expect(run("--pr", "22", baseline).status).not.toBe(0);
      expect(run("--changelog", output, "--pr", "x", baseline).status).not.toBe(0);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
