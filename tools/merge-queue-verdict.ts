// Prints `true` when the merge queue already passed CI for GITHUB_SHA, and
// `false` otherwise, with the reason on stderr. Always exits 0 after printing a
// verdict, so a failed lookup falls back to running every check.
// Needs GITHUB_TOKEN with `actions: read`.
import { lookUpQueueVerdict } from "./merge-queue-verdict-lookup.ts";

const timeoutMs = 15_000;

async function fetchJson(url: string): Promise<unknown> {
  const token = process.env["GITHUB_TOKEN"] ?? "";
  if (token === "") throw new Error("GITHUB_TOKEN is not set.");
  const response = await fetch(url, {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`GET ${url} returned ${response.status}.`);
  const body: unknown = await response.json();
  return body;
}

const verdict = await lookUpQueueVerdict(
  {
    apiUrl: process.env["GITHUB_API_URL"] ?? "https://api.github.com",
    repository: process.env["GITHUB_REPOSITORY"] ?? "",
    sha: process.env["GITHUB_SHA"] ?? "",
  },
  fetchJson,
);
console.error(verdict.reason);
console.log(verdict.verified ? "true" : "false");
