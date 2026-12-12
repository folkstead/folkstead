import { describe, expect, it } from "vitest";
import { type FetchJson, lookUpQueueVerdict } from "./merge-queue-verdict-lookup.ts";

const sha = "6844ebf8c68c85ed90abbffffa087b2d9b84ad58";
const otherSha = "abc1f43000000000000000000000000000000000";
const request = { apiUrl: "https://api.github.com", repository: "folkstead/folkstead", sha };
const runsUrl = `https://api.github.com/repos/folkstead/folkstead/actions/workflows/ci.yml/runs?event=merge_group&head_sha=${sha}&per_page=100`;
const jobsUrl = (id: number): string => `https://api.github.com/repos/folkstead/folkstead/actions/runs/${id}/jobs?filter=all&per_page=100`;

function run(id: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, head_sha: sha, event: "merge_group", path: ".github/workflows/ci.yml", html_url: `https://github.com/folkstead/folkstead/actions/runs/${id}`, ...overrides };
}

function job(runId: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { name: "CI", status: "completed", conclusion: "success", head_sha: sha, run_id: runId, ...overrides };
}

/** Serves fixed bodies by URL and records each request. */
function server(bodies: Map<string, unknown>): { fetchJson: FetchJson; requested: string[] } {
  const requested: string[] = [];
  return {
    requested,
    fetchJson: (url) => {
      requested.push(url);
      if (!bodies.has(url)) return Promise.reject(new Error(`Unexpected request ${url}`));
      return Promise.resolve(bodies.get(url));
    },
  };
}

function withRuns(runs: unknown[], jobs: Map<number, unknown[]> = new Map()): Map<string, unknown> {
  const bodies = new Map<string, unknown>([[runsUrl, { total_count: runs.length, workflow_runs: runs }]]);
  for (const [id, list] of jobs) bodies.set(jobsUrl(id), { total_count: list.length, jobs: list });
  return bodies;
}

describe("lookUpQueueVerdict", () => {
  it("reuses the verdict when the merge queue's CI job passed for the same commit", async () => {
    const { fetchJson, requested } = server(withRuns([run(1)], new Map([[1, [job(1, { name: "Hygiene" }), job(1)]]])));
    const verdict = await lookUpQueueVerdict(request, fetchJson);
    expect(verdict.verified).toBe(true);
    expect(verdict.reason).toContain("actions/runs/1");
    expect(requested).toEqual([runsUrl, jobsUrl(1)]);
  });

  it("reuses the verdict while later jobs of the queue run are still running", async () => {
    const jobs = [job(1), job(1, { name: "Production release", status: "in_progress", conclusion: null })];
    const verdict = await lookUpQueueVerdict(request, server(withRuns([run(1)], new Map([[1, jobs]]))).fetchJson);
    expect(verdict.verified).toBe(true);
  });

  it("accepts a later queue run when an earlier one failed", async () => {
    const jobs = new Map([
      [1, [job(1, { conclusion: "failure" })]],
      [2, [job(2)]],
    ]);
    const verdict = await lookUpQueueVerdict(request, server(withRuns([run(1), run(2)], jobs)).fetchJson);
    expect(verdict.verified).toBe(true);
    expect(verdict.reason).toContain("actions/runs/2");
  });

  it("runs everything when no merge queue run exists, as after a direct merge", async () => {
    const verdict = await lookUpQueueVerdict(request, server(withRuns([])).fetchJson);
    expect(verdict).toEqual({ verified: false, reason: `No merge queue run of .github/workflows/ci.yml exists for ${sha}.` });
  });

  it.each([
    ["failed", { conclusion: "failure" }],
    ["was cancelled", { conclusion: "cancelled" }],
    ["was skipped", { conclusion: "skipped" }],
    ["is still running", { status: "in_progress", conclusion: null }],
    ["ran for another commit", { head_sha: otherSha }],
    ["belongs to another run", { run_id: 2 }],
  ])("runs everything when the queue's CI job %s", async (_case, overrides) => {
    const verdict = await lookUpQueueVerdict(request, server(withRuns([run(1)], new Map([[1, [job(1, overrides)]]]))).fetchJson);
    expect(verdict.verified).toBe(false);
  });

  it("does not accept a successful job with another name", async () => {
    const jobs = [job(1, { name: "Lint, type check, test, and build" }), job(1, { name: "ci" })];
    const verdict = await lookUpQueueVerdict(request, server(withRuns([run(1)], new Map([[1, jobs]]))).fetchJson);
    expect(verdict.verified).toBe(false);
  });

  it.each([
    ["a pull request run", { event: "pull_request" }],
    ["a push run", { event: "push" }],
    ["a run for another commit", { head_sha: otherSha }],
    ["a run of another workflow", { path: ".github/workflows/other.yml" }],
  ])("ignores %s even when its CI job passed", async (_case, overrides) => {
    const { fetchJson, requested } = server(withRuns([run(1, overrides)], new Map([[1, [job(1)]]])));
    const verdict = await lookUpQueueVerdict(request, fetchJson);
    expect(verdict.verified).toBe(false);
    expect(requested).toEqual([runsUrl]);
  });

  it("runs everything when the lookup fails or times out", async () => {
    const verdict = await lookUpQueueVerdict(request, () => Promise.reject(new Error("The operation was aborted due to timeout")));
    expect(verdict).toEqual({ verified: false, reason: "The lookup failed: The operation was aborted due to timeout" });
  });

  it("runs everything when the jobs lookup fails", async () => {
    const verdict = await lookUpQueueVerdict(request, server(withRuns([run(1)])).fetchJson);
    expect(verdict.verified).toBe(false);
    expect(verdict.reason).toMatch(/^The lookup failed: Unexpected request/);
  });

  it.each([
    ["not an object", "oops"],
    ["missing its list", { total_count: 1 }],
    ["carrying a malformed run", { workflow_runs: [{ id: "1" }] }],
  ])("runs everything when the runs response is %s", async (_case, body) => {
    const verdict = await lookUpQueueVerdict(request, server(new Map([[runsUrl, body]])).fetchJson);
    expect(verdict.verified).toBe(false);
    expect(verdict.reason).toMatch(/^The lookup failed:/);
  });

  it("runs everything when a job is malformed", async () => {
    const verdict = await lookUpQueueVerdict(request, server(withRuns([run(1)], new Map([[1, [{ name: "CI" }]]]))).fetchJson);
    expect(verdict.verified).toBe(false);
    expect(verdict.reason).toMatch(/^The lookup failed:/);
  });

  it.each([
    ["an abbreviated commit", { sha: "6844ebf" }],
    ["an empty commit", { sha: "" }],
    ["a repository with a path", { repository: "folkstead/folkstead/../other" }],
    ["a parent-directory repository", { repository: "../.." }],
    ["a plain HTTP API", { apiUrl: "http://api.github.com" }],
  ])("runs everything without a request for %s", async (_case, overrides) => {
    const { fetchJson, requested } = server(new Map());
    const verdict = await lookUpQueueVerdict({ ...request, ...overrides }, fetchJson);
    expect(verdict.verified).toBe(false);
    expect(requested).toEqual([]);
  });
});
