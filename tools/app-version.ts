import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { defaultBaseline, releaseHistory } from "./app-version-history.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { changelog: { type: "string" }, pr: { type: "string" } },
});
const [baseline = defaultBaseline] = positionals;
if (values.pr !== undefined && values.changelog === undefined) throw new Error("--pr needs --changelog.");
const prNumber = values.pr === undefined ? undefined : Number(values.pr);
if (prNumber !== undefined && !(Number.isInteger(prNumber) && prNumber > 0)) throw new Error("--pr must be a pull request number.");

const releases = releaseHistory(baseline, prNumber === undefined ? {} : { prNumber });
if (values.changelog === undefined) {
  console.log(releases[0]?.version);
} else {
  writeFileSync(values.changelog, JSON.stringify(releases) + "\n");
}
