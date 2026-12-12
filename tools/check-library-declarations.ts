import { declarationErrors } from "./library-declarations.ts";

// Usage: node tools/check-library-declarations.ts <library folder>, after `tsc -p <library folder>` has emitted.
const [library] = process.argv.slice(2);
if (library === undefined) {
  console.error("Usage: node tools/check-library-declarations.ts <library folder>");
  process.exit(2);
}
const problems = declarationErrors(`${library}/tsconfig.json`);
for (const problem of problems) console.error(problem);
if (problems.length > 0) {
  console.error("Consumers would read these types as `any`. Add each missing package to the root package.json, or give the export an explicit type.");
  process.exit(1);
}
