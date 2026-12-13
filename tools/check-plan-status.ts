import { readdirSync, readFileSync } from "node:fs";
import { checkPlanDocs } from "./plan-status.ts";

// Usage: node tools/check-plan-status.ts, from the repository root.
const names = readdirSync("docs/plans")
  .filter((name) => name.endsWith(".md"))
  .sort();
const plans = names.map((name) => ({ name, text: readFileSync(`docs/plans/${name}`, "utf8") }));
const result = checkPlanDocs(readFileSync("docs/plans.md", "utf8"), plans);
if (result.problems.length > 0) {
  for (const problem of result.problems) console.error(problem);
  console.error(`${result.problems.length} plan status problem(s). See docs/plans/plan-status-format.md.`);
  process.exit(1);
}
console.log(`Plan status check passed: ${result.plans} plans, ${result.slices} slices.`);
