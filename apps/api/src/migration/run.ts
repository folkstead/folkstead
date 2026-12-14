import { parseArgs } from "node:util";
import { openDatabase } from "../db/database.js";
import { importIdentities } from "./import-identities.js";
import { crewDemoFixture, identityFixture } from "./synthetic-fixtures.js";

function options(): { fixture: "identities" | "crew-demo"; mode: "commit" | "dry-run" } | undefined {
  try {
    const { values } = parseArgs({ options: { fixture: { type: "string" }, mode: { type: "string" } } });
    const { fixture = "identities", mode = "dry-run" } = values;
    if ((fixture === "identities" || fixture === "crew-demo") && (mode === "commit" || mode === "dry-run")) return { fixture, mode };
  } catch {
    // Argument values can contain paths or other private text.
  }
}

function main() {
  const parsed = options();
  if (!parsed) {
    console.error(JSON.stringify({ outcome: "refused", issues: [{ reason: "invalid-options" }] }));
    return 2;
  }
  try {
    const storage = openDatabase(":memory:");
    try {
      const source = parsed.fixture === "identities" ? identityFixture() : crewDemoFixture();
      const report = importIdentities(storage.db, source, parsed.mode);
      console.log(JSON.stringify(report));
      return report.outcome === "refused" ? 1 : 0;
    } finally {
      storage.close();
    }
  } catch {
    console.error(JSON.stringify({ outcome: "refused", issues: [{ reason: "destination-unavailable" }] }));
    return 1;
  }
}

process.exitCode = main();
