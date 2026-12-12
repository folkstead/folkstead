/**
 * Decides whether a `master` push can reuse the merge queue's verdict: the pushed
 * commit must already have a `CI` job that completed successfully in a
 * `merge_group` run of ci.yml for that exact commit. Anything else, including a
 * failed lookup or a response of an unexpected shape, means "not verified", and
 * the push runs every check.
 */

export const workflowPath = ".github/workflows/ci.yml";
export const gateJobName = "CI";

export interface VerdictRequest {
  /** GitHub REST API root, for example https://api.github.com. */
  apiUrl: string;
  /** owner/name. */
  repository: string;
  /** The pushed commit. */
  sha: string;
}

/** Fetches a GitHub API URL and returns its parsed JSON body, or throws. */
export type FetchJson = (url: string) => Promise<unknown>;

export interface Verdict {
  verified: boolean;
  reason: string;
}

interface WorkflowRun {
  id: number;
  headSha: string;
  event: string;
  path: string;
  htmlUrl: string;
}

interface Job {
  name: string;
  status: string;
  conclusion: string | null;
  headSha: string;
  runId: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function listField(body: unknown, field: string): unknown[] {
  if (!isRecord(body)) throw new Error("The response is not a JSON object.");
  const list = body[field];
  if (!Array.isArray(list)) throw new Error(`The response has no ${field} list.`);
  return list;
}

function parseRun(value: unknown): WorkflowRun {
  if (!isRecord(value)) throw new Error("A workflow run is not a JSON object.");
  const { id, head_sha: headSha, event, path, html_url: htmlUrl } = value;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || typeof headSha !== "string" || typeof event !== "string" || typeof path !== "string" || typeof htmlUrl !== "string") {
    throw new Error("A workflow run is missing its id, head_sha, event, path, or html_url.");
  }
  return { id, headSha, event, path, htmlUrl };
}

function parseJob(value: unknown): Job {
  if (!isRecord(value)) throw new Error("A job is not a JSON object.");
  const { name, status, conclusion, head_sha: headSha, run_id: runId } = value;
  if (typeof name !== "string" || typeof status !== "string" || !(typeof conclusion === "string" || conclusion === null) || typeof headSha !== "string" || typeof runId !== "number") {
    throw new Error("A job is missing its name, status, conclusion, head_sha, or run_id.");
  }
  return { name, status, conclusion, headSha, runId };
}

const shaPattern = /^[0-9a-f]{40}$/;
const repositoryPattern = /^(?!\.{1,2}\/)[A-Za-z0-9_.-]+\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/;

async function lookUp(request: VerdictRequest, fetchJson: FetchJson): Promise<Verdict> {
  const { apiUrl, repository, sha } = request;
  if (!shaPattern.test(sha)) return { verified: false, reason: `"${sha}" is not a full commit SHA.` };
  if (!repositoryPattern.test(repository)) return { verified: false, reason: `"${repository}" is not an owner/name repository.` };
  if (!/^https:\/\/[^/?#]+(\/[^?#]*)?$/.test(apiUrl)) return { verified: false, reason: `"${apiUrl}" is not an HTTPS API URL.` };
  const root = `${apiUrl.replace(/\/+$/, "")}/repos/${repository}`;

  // The query filters on the server; every field is checked again here.
  const runsBody = await fetchJson(`${root}/actions/workflows/ci.yml/runs?event=merge_group&head_sha=${sha}&per_page=100`);
  const runs = listField(runsBody, "workflow_runs")
    .map(parseRun)
    .filter((run) => run.headSha === sha && run.event === "merge_group" && run.path === workflowPath);
  if (runs.length === 0) return { verified: false, reason: `No merge queue run of ${workflowPath} exists for ${sha}.` };

  for (const run of runs) {
    // Every attempt: a re-run whose gate passed proves the queue verified the commit.
    const jobsBody = await fetchJson(`${root}/actions/runs/${run.id}/jobs?filter=all&per_page=100`);
    const passed = listField(jobsBody, "jobs")
      .map(parseJob)
      .some(
        (job) =>
          job.name === gateJobName && job.status === "completed" && job.conclusion === "success" && job.headSha === sha && job.runId === run.id,
      );
    if (passed) return { verified: true, reason: `The merge queue's ${gateJobName} job passed for ${sha} in ${run.htmlUrl}.` };
  }
  return { verified: false, reason: `No merge queue run of ${workflowPath} for ${sha} has a successful ${gateJobName} job.` };
}

/** Never throws: any failure is reported as an unverified commit. */
export async function lookUpQueueVerdict(request: VerdictRequest, fetchJson: FetchJson): Promise<Verdict> {
  try {
    return await lookUp(request, fetchJson);
  } catch (error) {
    return { verified: false, reason: `The lookup failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}
