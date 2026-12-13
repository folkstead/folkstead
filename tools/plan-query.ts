import { readdirSync, readFileSync } from "node:fs";
import { runQuery } from "./plan-queries.ts";

// Usage: node tools/plan-query.ts status [plan | plan/id] [--json] | ready [--all] [--json], from the repository root.
const names = readdirSync("docs/plans")
  .filter((name) => name.endsWith(".md"))
  .sort();
const plans = names.map((name) => ({ name, text: readFileSync(`docs/plans/${name}`, "utf8") }));
const result = runQuery(process.argv.slice(2), readFileSync("docs/plans.md", "utf8"), plans);
if (result.stdout !== "") console.log(result.stdout);
if (result.stderr !== "") console.error(result.stderr);
process.exit(result.code);
