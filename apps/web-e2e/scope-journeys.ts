// Prints the features a pull request's changes reach, comma-separated, for `nx run web-e2e:e2e --changed-features=...`,
// or `all` when every journey must run. The reason goes to stderr. Run after `nx graph --file=<graph.json>`:
//
//   node apps/web-e2e/scope-journeys.ts <event> <base sha> <graph.json>
//
// Ignore Markdown, docs images, and standalone plan mockups, matching the CI docs-only check.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readProjectGraph, scopeJourneys } from "./journey-scope.ts";

const [event, base, graphPath] = process.argv.slice(2);
if (event === undefined || base === undefined || graphPath === undefined) {
  throw new Error("Usage: node apps/web-e2e/scope-journeys.ts <event> <base sha> <graph.json>");
}

const ignored = ["**/*.md", "docs/plans/mockups/**/*.html", ...["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"].map((extension) => `docs/**/*.${extension}`)];
const diff = execFileSync(
  "git",
  ["diff", "--name-only", "--no-renames", base, "HEAD", "--", ".", ...ignored.map((glob) => `:(exclude,glob)${glob}`)],
  { encoding: "utf8" },
);
const changedFiles = diff.split("\n").filter((file) => file !== "");
const graph: unknown = JSON.parse(readFileSync(graphPath, "utf8"));
const scope = scopeJourneys({ event, changedFiles, ...readProjectGraph(graph) });

if (scope.kind === "all") {
  console.error(`Running every journey: ${scope.reason}`);
  console.log("all");
} else {
  console.error(`Changes reach ${scope.features.join(", ")}; skipping ${scope.skipped.length} journey files: ${scope.skipped.join(", ")}`);
  console.log(scope.features.join(","));
}
